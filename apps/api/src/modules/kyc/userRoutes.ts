/**
 * KYC côté utilisateur (KOLIS-BF).
 *
 * Documents acceptés : UNIQUEMENT carte nationale d'identité, permis de conduire,
 * passeport. Pays : UEMOA + « Autre — Pays hors UEMOA » avec saisie du pays.
 * Les images sont chiffrées dès réception et ne sont jamais servies publiquement.
 *
 * Contrôles antifraude automatiques (ils SIGNALENT à l'examinateur, ils ne décident
 * pas seuls) : numéro de document déjà utilisé par un autre compte, image déjà
 * soumise par un autre compte, nom différent de celui du compte, document proche de
 * l'expiration. Des contrôles bloquants refusent les soumissions incohérentes
 * (mineur, document expiré, recto identique au verso ou au selfie).
 */
import { Router } from 'express';
import { z } from 'zod';
import { KYC_COUNTRY_CODES, KYC_DOCUMENT_NEEDS_BACK, KYC_DOCUMENT_TYPES, OTHER_COUNTRY } from '@kolis/shared';
import { db, newId, nowIso } from '../../db/database.ts';
import { encrypt, hmacHex } from '../../lib/crypto.ts';
import { badRequest, conflict, tooMany } from '../../lib/errors.ts';
import { hit } from '../../lib/rateLimit.ts';
import { audit } from '../../lib/audit.ts';
import { emitEvent, notifyAdminsWithPermission } from '../../lib/events.ts';
import { decodeUpload, storePrivate } from '../../lib/storage.ts';
import { clientIp, validate } from '../../http/core.ts';
import { getSetting } from '../../db/seed.ts';
import { assertContactVerified, currentUser, requireUser } from '../auth/userSession.ts';

export const router = Router();
router.use(requireUser);

const MAX_DOC_BYTES = 6 * 1024 * 1024;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ.');

const submissionSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    birthDate: isoDate,
    countryCode: z.enum(KYC_COUNTRY_CODES as unknown as [string, ...string[]]),
    countryOther: z.string().trim().max(80).optional().nullable(),
    address: z.string().trim().min(5).max(300),
    documentType: z.enum(KYC_DOCUMENT_TYPES),
    documentNumber: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9\-/ ]+$/, 'Caractères non autorisés.'),
    documentExpiry: isoDate.optional().nullable(),
    front: z.string().min(10),
    back: z.string().min(10).optional().nullable(),
    selfie: z.string().min(10)
  })
  .refine((d) => d.countryCode !== OTHER_COUNTRY || (d.countryOther && d.countryOther.length >= 2), {
    path: ['countryOther'],
    message: 'Précisez votre pays.'
  })
  .refine((d) => !KYC_DOCUMENT_NEEDS_BACK[d.documentType] || !!d.back, { path: ['back'], message: 'Le verso du document est obligatoire.' });

function ageOn(birthDate: string, today = new Date()): number {
  const b = new Date(`${birthDate}T00:00:00Z`);
  let age = today.getUTCFullYear() - b.getUTCFullYear();
  const m = today.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

function serializeSubmission(row: Record<string, unknown>) {
  return {
    id: row.id,
    status: row.status,
    firstName: row.first_name,
    lastName: row.last_name,
    birthDate: row.birth_date,
    countryCode: row.country_code,
    countryOther: row.country_other,
    address: row.address,
    documentType: row.document_type,
    documentNumberMasked: `••••${row.document_number_last4}`,
    documentExpiry: row.document_expiry,
    decisionReason: row.decision_reason,
    infoRequest: row.info_request,
    submittedAt: row.submitted_at,
    decidedAt: row.decided_at
  };
}

router.get('/', (req, res) => {
  const u = currentUser(req);
  const latest = db().one<Record<string, unknown>>(
    "SELECT * FROM kyc_submissions WHERE user_id = ? AND status <> 'SUPERSEDED' ORDER BY submitted_at DESC LIMIT 1",
    u.id
  );
  res.json({ kycStatus: u.row.kyc_status, submission: latest ? serializeSubmission(latest) : null });
});

router.post('/submissions', (req, res) => {
  const u = currentUser(req);
  assertContactVerified(u);
  // Tentatives (y compris refusées par validation) : limite large anti-abus.
  hit(`kyc-attempt:${u.id}`, 20, 3_600_000);
  // Soumissions acceptées : quota quotidien configurable par le propriétaire.
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const recent = db().one<{ n: number }>('SELECT COUNT(*) n FROM kyc_submissions WHERE user_id = ? AND submitted_at > ?', u.id, since)!.n;
  if (recent >= getSetting<number>('kyc.maxSubmissionsPerDay')) throw tooMany('Nombre maximal de soumissions atteint pour aujourd\'hui. Réessayez demain.');
  if (['PENDING', 'IN_REVIEW', 'APPROVED'].includes(u.row.kyc_status)) {
    throw conflict('KYC_NOT_EDITABLE', u.row.kyc_status === 'APPROVED' ? 'Votre identité est déjà vérifiée.' : 'Une demande est déjà en cours d\'examen.');
  }
  const input = validate(submissionSchema, req.body);

  // Contrôles bloquants.
  const today = new Date().toISOString().slice(0, 10);
  if (input.birthDate >= today || ageOn(input.birthDate) < 18) throw badRequest('KYC_UNDERAGE', 'Vous devez être majeur (18 ans révolus).');
  if (ageOn(input.birthDate) > 120) throw badRequest('KYC_INVALID_BIRTHDATE', 'Date de naissance invalide.');
  if (input.documentExpiry && input.documentExpiry <= today) throw badRequest('KYC_DOCUMENT_EXPIRED', 'Le document d\'identité est expiré.');

  const docTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
  const front = decodeUpload(input.front, { maxBytes: MAX_DOC_BYTES, allowed: docTypes, field: 'recto' });
  const back = input.back ? decodeUpload(input.back, { maxBytes: MAX_DOC_BYTES, allowed: docTypes, field: 'verso' }) : null;
  const selfie = decodeUpload(input.selfie, { maxBytes: MAX_DOC_BYTES, allowed: ['image/jpeg', 'image/png', 'image/webp'], field: 'selfie' });
  if (back && back.sha256 === front.sha256) throw badRequest('KYC_SAME_IMAGES', 'Le recto et le verso sont identiques.');
  if (selfie.sha256 === front.sha256 || (back && selfie.sha256 === back.sha256)) throw badRequest('KYC_SAME_IMAGES', 'Le selfie doit être une photo distincte du document.');

  // Signalements antifraude (pour l'examinateur).
  const docHash = hmacHex(`${input.documentType}:${input.documentNumber.replace(/\s+/g, '').toUpperCase()}`);
  const flags: string[] = [];
  if (db().one('SELECT 1 FROM kyc_submissions WHERE document_number_hash = ? AND user_id <> ?', docHash, u.id)) flags.push('DUPLICATE_DOCUMENT_NUMBER');
  const images = [front, back, selfie].filter((x): x is NonNullable<typeof x> => !!x);
  for (const img of images) {
    const dup = db().one(
      'SELECT 1 FROM kyc_documents d JOIN kyc_submissions s ON s.id = d.submission_id WHERE d.sha256 = ? AND s.user_id <> ?',
      img.sha256,
      u.id
    );
    if (dup) {
      flags.push('DUPLICATE_IMAGE');
      break;
    }
  }
  if (normalize(input.firstName + input.lastName) !== normalize(u.row.first_name + u.row.last_name)) flags.push('NAME_DIFFERS_FROM_ACCOUNT');
  if (input.documentExpiry && Date.parse(input.documentExpiry) - Date.now() < 90 * 86_400_000) flags.push('DOCUMENT_EXPIRES_SOON');
  if (input.countryCode === OTHER_COUNTRY) flags.push('NON_UEMOA_COUNTRY');

  const id = newId();
  const now = nowIso();
  db().tx(() => {
    db().run("UPDATE kyc_submissions SET status = 'SUPERSEDED', updated_at = ? WHERE user_id = ? AND status = 'INFO_REQUESTED'", now, u.id);
    db().insert('kyc_submissions', {
      id,
      user_id: u.id,
      status: 'PENDING',
      first_name: input.firstName,
      last_name: input.lastName,
      birth_date: input.birthDate,
      country_code: input.countryCode,
      country_other: input.countryCode === OTHER_COUNTRY ? input.countryOther ?? null : null,
      address: input.address,
      document_type: input.documentType,
      document_number_enc: encrypt(input.documentNumber),
      document_number_hash: docHash,
      document_number_last4: input.documentNumber.replace(/\s+/g, '').slice(-4),
      document_expiry: input.documentExpiry ?? null,
      fraud_flags: JSON.stringify(flags),
      submitted_at: now,
      updated_at: now
    });
    const docs: Array<[string, NonNullable<typeof back>]> = [['FRONT', front], ['SELFIE', selfie]];
    if (back) docs.push(['BACK', back]);
    for (const [kind, file] of docs) {
      db().insert('kyc_documents', {
        id: newId(),
        submission_id: id,
        kind,
        storage_key: storePrivate(file.buffer),
        mime_type: file.mime,
        size_bytes: file.size,
        sha256: file.sha256,
        created_at: now
      });
    }
    db().run("UPDATE users SET kyc_status = 'PENDING', updated_at = ? WHERE id = ?", now, u.id);
    audit({
      actorType: 'USER',
      actorId: u.id,
      action: 'KYC_SUBMITTED',
      resourceType: 'KYC_SUBMISSION',
      resourceId: id,
      oldValue: { kycStatus: u.row.kyc_status },
      newValue: { kycStatus: 'PENDING', documentType: input.documentType, flags },
      ip: clientIp(req)
    });
    emitEvent({ type: 'KYC_SUBMITTED', aggregateType: 'KYC_SUBMISSION', aggregateId: id, payload: { userId: u.id }, idempotencyKey: `kyc-submitted:${id}` });
    notifyAdminsWithPermission('kyc.view', {
      type: 'KYC_SUBMITTED',
      title: 'Nouvelle demande KYC',
      body: `${input.firstName} ${input.lastName} a soumis une vérification d'identité${flags.length ? ` (${flags.length} signalement(s))` : ''}.`,
      link: `/kyc/${id}`
    });
  });
  const row = db().one<Record<string, unknown>>('SELECT * FROM kyc_submissions WHERE id = ?', id)!;
  res.status(201).json({ kycStatus: 'PENDING', submission: serializeSubmission(row) });
});
