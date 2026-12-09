/**
 * Marketplace KOLIS-BF : annonces (produits et services), images, recherche,
 * profils vendeurs, signalements.
 *
 *  - Consultation publique (sans compte) des annonces ACTIVES uniquement.
 *  - Brouillons libres ; PUBLICATION réservée aux vendeurs à l'identité vérifiée
 *    (KYC approuvé), compte non restreint.
 *  - Prix saisi en FCFA (≥ minimum de commande) ; prix stablecoin calculé côté
 *    serveur au taux indicatif paramétré (jamais fourni par le client).
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { LISTING_KINDS } from '@kolis/shared';
import { db, newId, nowIso, type Param } from '../../db/database.ts';
import { getSetting } from '../../db/seed.ts';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.ts';
import { audit } from '../../lib/audit.ts';
import { hit } from '../../lib/rateLimit.ts';
import { notifyAdminsWithPermission } from '../../lib/events.ts';
import { decodeUpload, storePublicImage } from '../../lib/storage.ts';
import { clientIp, pageSchema, validate } from '../../http/core.ts';
import { assertKycApproved, assertNotRestricted, currentUser, optionalUser, requireUser } from '../auth/userSession.ts';
import { xofToUsdCents } from '../orders/pricing.ts';

interface ListingRow {
  id: string;
  rowid?: number;
  seller_id: string;
  category_id: string;
  kind: string;
  title: string;
  description: string;
  price_xof: number;
  price_usd_cents: number;
  quantity: number;
  availability: string;
  city: string;
  country_code: string;
  status: string;
  moderation_reason: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

const SELECT_LISTING = `SELECT l.*, c.name AS category_name, c.slug AS category_slug,
    p.display_name AS seller_name, p.city AS seller_city, u.kyc_status AS seller_kyc,
    (SELECT path FROM listing_images i WHERE i.listing_id = l.id ORDER BY sort_order, created_at LIMIT 1) AS cover
  FROM listings l
  JOIN categories c ON c.id = l.category_id
  JOIN users u ON u.id = l.seller_id
  LEFT JOIN user_profiles p ON p.user_id = l.seller_id`;

type JoinedListing = ListingRow & { category_name: string; category_slug: string; seller_name: string | null; seller_city: string | null; seller_kyc: string; cover: string | null };

export function serializeListing(r: JoinedListing) {
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    priceXof: r.price_xof,
    priceUsdCents: r.price_usd_cents,
    city: r.city,
    countryCode: r.country_code,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categorySlug: r.category_slug,
    status: r.status,
    quantity: r.quantity,
    availability: r.availability,
    coverImage: r.cover,
    seller: { id: r.seller_id, displayName: r.seller_name ?? 'Vendeur', kycVerified: r.seller_kyc === 'APPROVED', city: r.seller_city },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    isDemo: r.is_demo === 1
  };
}

function images(listingId: string) {
  return db().all<{ id: string; path: string; sort_order: number }>('SELECT id, path, sort_order FROM listing_images WHERE listing_id = ? ORDER BY sort_order, created_at', listingId).map((i) => ({ id: i.id, url: i.path, sortOrder: i.sort_order }));
}

function detail(r: JoinedListing) {
  return { ...serializeListing(r), description: r.description, moderationReason: r.moderation_reason, images: images(r.id) };
}

function loadJoined(id: string): JoinedListing | undefined {
  return db().one<JoinedListing>(`${SELECT_LISTING} WHERE l.id = ?`, id);
}

/* ======================================================= Consultation publique */

export const publicRouter = Router();

publicRouter.get('/categories', (_req, res) => {
  const rows = db().all<{ id: string; slug: string; name: string; icon: string; n: number }>(
    `SELECT c.id, c.slug, c.name, c.icon, (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id AND l.status = 'ACTIVE') AS n
       FROM categories c ORDER BY c.sort_order`
  );
  res.json({ categories: rows.map((c) => ({ id: c.id, slug: c.slug, name: c.name, icon: c.icon, activeListings: c.n })) });
});

const searchSchema = pageSchema.extend({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(60).optional(),
  city: z.string().trim().max(80).optional(),
  kind: z.enum(LISTING_KINDS).optional(),
  minXof: z.coerce.number().int().min(0).optional(),
  maxXof: z.coerce.number().int().min(0).optional(),
  verifiedOnly: z.enum(['true', 'false']).optional(),
  sort: z.enum(['recent', 'price_asc', 'price_desc', 'relevance']).default('recent'),
  sellerId: z.string().max(60).optional()
});

/** Échappe une saisie libre pour FTS5 (chaque mot devient un préfixe littéral). */
function ftsQuery(q: string): string | null {
  const words = q
    .normalize('NFKC')
    .split(/\s+/)
    .map((w) => w.replace(/["*^:()]/g, '').trim())
    .filter((w) => w.length > 0)
    .slice(0, 8);
  return words.length ? words.map((w) => `"${w}"*`).join(' ') : null;
}

publicRouter.get('/listings', (req, res) => {
  const q = validate(searchSchema, req.query);
  const where = ["l.status = 'ACTIVE'", "u.account_status <> 'SUSPENDED'"];
  const params: Param[] = [];
  let joinFts = '';
  if (q.q) {
    const fts = ftsQuery(q.q);
    if (fts) {
      joinFts = 'JOIN listings_fts f ON f.rowid = l.rowid';
      where.push('listings_fts MATCH ?');
      params.push(fts);
    }
  }
  if (q.category) {
    where.push('(c.slug = ? OR c.id = ?)');
    params.push(q.category, q.category);
  }
  if (q.city) {
    where.push('l.city = ? COLLATE NOCASE');
    params.push(q.city);
  }
  if (q.kind) {
    where.push('l.kind = ?');
    params.push(q.kind);
  }
  if (q.minXof !== undefined) {
    where.push('l.price_xof >= ?');
    params.push(q.minXof);
  }
  if (q.maxXof !== undefined) {
    where.push('l.price_xof <= ?');
    params.push(q.maxXof);
  }
  if (q.verifiedOnly === 'true') where.push("u.kyc_status = 'APPROVED'");
  if (q.sellerId) {
    where.push('l.seller_id = ?');
    params.push(q.sellerId);
  }
  const order =
    q.sort === 'price_asc' ? 'l.price_xof ASC' : q.sort === 'price_desc' ? 'l.price_xof DESC' : q.sort === 'relevance' && joinFts ? 'rank' : 'l.created_at DESC';
  const from = `FROM listings l ${joinFts} JOIN categories c ON c.id = l.category_id JOIN users u ON u.id = l.seller_id LEFT JOIN user_profiles p ON p.user_id = l.seller_id WHERE ${where.join(' AND ')}`;
  const total = db().one<{ n: number }>(`SELECT COUNT(*) n ${from}`, ...params)!.n;
  const rows = db().all<JoinedListing>(
    `SELECT l.*, c.name AS category_name, c.slug AS category_slug, p.display_name AS seller_name, p.city AS seller_city, u.kyc_status AS seller_kyc,
       (SELECT path FROM listing_images i WHERE i.listing_id = l.id ORDER BY sort_order, created_at LIMIT 1) AS cover
     ${from} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params,
    q.pageSize,
    (q.page - 1) * q.pageSize
  );
  res.json({ items: rows.map(serializeListing), total, page: q.page, pageSize: q.pageSize });
});

publicRouter.get('/listings/:id', optionalUser, (req, res) => {
  const r = loadJoined(String(req.params.id));
  const viewer = req.user?.id;
  // Une annonce non active n'est visible que par son vendeur.
  if (!r || (r.status !== 'ACTIVE' && r.seller_id !== viewer)) throw notFound('Annonce introuvable.');
  res.json({ listing: detail(r) });
});

publicRouter.get('/sellers/:id', (req, res) => {
  const id = String(req.params.id);
  const u = db().one<{ id: string; kyc_status: string; created_at: string; account_status: string; display_name: string | null; bio: string | null; city: string | null; country_code: string | null }>(
    `SELECT u.id, u.kyc_status, u.created_at, u.account_status, p.display_name, p.bio, p.city, p.country_code
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = ?`,
    id
  );
  if (!u || u.account_status === 'SUSPENDED') throw notFound('Vendeur introuvable.');
  const stats = db().one<{ completed: number; disputes: number }>(
    `SELECT (SELECT COUNT(*) FROM orders WHERE seller_id = ? AND status = 'COMPLETED') AS completed,
            (SELECT COUNT(*) FROM disputes d JOIN orders o ON o.id = d.order_id WHERE o.seller_id = ?) AS disputes`,
    id,
    id
  )!;
  const active = db().one<{ n: number }>("SELECT COUNT(*) n FROM listings WHERE seller_id = ? AND status = 'ACTIVE'", id)!.n;
  res.json({
    seller: {
      id: u.id,
      displayName: u.display_name ?? 'Vendeur',
      bio: u.bio,
      city: u.city,
      countryCode: u.country_code,
      kycVerified: u.kyc_status === 'APPROVED',
      memberSince: u.created_at,
      completedSales: stats.completed,
      disputes: stats.disputes,
      activeListings: active
    }
  });
});

/* =========================================================== Espace vendeur */

export const sellerRouter = Router();
sellerRouter.use(requireUser);

const listingSchema = z.object({
  title: z.string().trim().min(5).max(120).refine((s) => !/[<>]/.test(s), 'Caractères non autorisés.'),
  description: z.string().trim().min(20).max(5000),
  kind: z.enum(LISTING_KINDS),
  categoryId: z.string().min(1),
  priceXof: z.number().int().positive().max(1_000_000_000),
  quantity: z.number().int().min(0).max(100_000),
  availability: z.enum(['IN_STOCK', 'ON_ORDER', 'UNAVAILABLE']).default('IN_STOCK'),
  city: z.string().trim().min(2).max(80),
  countryCode: z.string().trim().length(2).toUpperCase().default('BF')
});

function ownListing(req: Request): ListingRow {
  const u = currentUser(req);
  const row = db().one<ListingRow>('SELECT * FROM listings WHERE id = ?', String(req.params.id));
  if (!row || row.seller_id !== u.id) throw notFound('Annonce introuvable.');
  return row;
}

function assertCanPublish(req: Request) {
  const u = currentUser(req);
  assertNotRestricted(u);
  assertKycApproved(u);
}

function checkPrice(priceXof: number) {
  const min = getSetting<number>('pricing.minOrderXof');
  if (priceXof < min) throw badRequest('PRICE_TOO_LOW', `Le prix minimum est de ${min} FCFA.`);
}

sellerRouter.get('/', (req, res) => {
  const u = currentUser(req);
  const q = validate(pageSchema.extend({ status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED', 'SUSPENDED']).optional() }), req.query);
  const where = q.status ? 'AND l.status = ?' : '';
  const params: Param[] = q.status ? [u.id, q.status] : [u.id];
  const total = db().one<{ n: number }>(`SELECT COUNT(*) n FROM listings l WHERE l.seller_id = ? ${where}`, ...params)!.n;
  const rows = db().all<JoinedListing>(`${SELECT_LISTING} WHERE l.seller_id = ? ${where} ORDER BY l.updated_at DESC LIMIT ? OFFSET ?`, ...params, q.pageSize, (q.page - 1) * q.pageSize);
  res.json({ items: rows.map((r) => ({ ...serializeListing(r), moderationReason: r.moderation_reason })), total, page: q.page, pageSize: q.pageSize });
});

sellerRouter.get('/:id', (req, res) => {
  const row = ownListing(req);
  res.json({ listing: detail(loadJoined(row.id)!) });
});

sellerRouter.post('/', (req, res) => {
  const u = currentUser(req);
  hit(`listing-create:${u.id}`, 30, 3_600_000);
  assertNotRestricted(u);
  const input = validate(listingSchema.extend({ publish: z.boolean().default(false) }), req.body);
  if (!db().one('SELECT 1 FROM categories WHERE id = ?', input.categoryId)) throw badRequest('INVALID_CATEGORY', 'Catégorie inconnue.');
  checkPrice(input.priceXof);
  if (input.publish) assertCanPublish(req);
  const id = newId();
  const now = nowIso();
  db().insert('listings', {
    id,
    seller_id: u.id,
    category_id: input.categoryId,
    kind: input.kind,
    title: input.title,
    description: input.description,
    price_xof: input.priceXof,
    price_usd_cents: xofToUsdCents(input.priceXof),
    quantity: input.quantity,
    availability: input.availability,
    city: input.city,
    country_code: input.countryCode,
    status: input.publish ? 'ACTIVE' : 'DRAFT',
    created_at: now,
    updated_at: now
  });
  audit({ actorType: 'USER', actorId: u.id, action: 'LISTING_CREATED', resourceType: 'LISTING', resourceId: id, newValue: { title: input.title, status: input.publish ? 'ACTIVE' : 'DRAFT' }, ip: clientIp(req) });
  res.status(201).json({ listing: detail(loadJoined(id)!) });
});

sellerRouter.patch('/:id', (req, res) => {
  const u = currentUser(req);
  const row = ownListing(req);
  if (row.status === 'SUSPENDED') throw forbidden('Annonce suspendue par la modération : modification impossible.', 'LISTING_SUSPENDED');
  const input = validate(listingSchema.partial(), req.body);
  if (input.categoryId && !db().one('SELECT 1 FROM categories WHERE id = ?', input.categoryId)) throw badRequest('INVALID_CATEGORY', 'Catégorie inconnue.');
  if (input.priceXof !== undefined) checkPrice(input.priceXof);
  const patch: Record<string, Param> = { updated_at: nowIso() };
  const map: Record<string, string> = { title: 'title', description: 'description', kind: 'kind', categoryId: 'category_id', quantity: 'quantity', availability: 'availability', city: 'city', countryCode: 'country_code' };
  for (const [k, col] of Object.entries(map)) {
    const v = (input as Record<string, unknown>)[k];
    if (v !== undefined) patch[col] = v as Param;
  }
  if (input.priceXof !== undefined) {
    patch.price_xof = input.priceXof;
    patch.price_usd_cents = xofToUsdCents(input.priceXof);
  }
  db().update('listings', patch, 'id = ?', row.id);
  audit({ actorType: 'USER', actorId: u.id, action: 'LISTING_UPDATED', resourceType: 'LISTING', resourceId: row.id, newValue: { fields: Object.keys(input) }, ip: clientIp(req) });
  res.json({ listing: detail(loadJoined(row.id)!) });
});

sellerRouter.post('/:id/status', (req, res) => {
  const u = currentUser(req);
  const row = ownListing(req);
  const { status } = validate(z.object({ status: z.enum(['ACTIVE', 'ARCHIVED', 'DRAFT']) }), req.body);
  if (row.status === 'SUSPENDED') throw forbidden('Annonce suspendue par la modération.', 'LISTING_SUSPENDED');
  if (status === 'ACTIVE') {
    assertCanPublish(req);
    checkPrice(row.price_xof);
  }
  db().run('UPDATE listings SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), row.id);
  audit({ actorType: 'USER', actorId: u.id, action: `LISTING_${status}`, resourceType: 'LISTING', resourceId: row.id, oldValue: { status: row.status }, newValue: { status }, ip: clientIp(req) });
  res.json({ listing: detail(loadJoined(row.id)!) });
});

sellerRouter.post('/:id/images', (req, res) => {
  const u = currentUser(req);
  const row = ownListing(req);
  hit(`listing-image:${u.id}`, 60, 3_600_000);
  const { image } = validate(z.object({ image: z.string().min(10) }), req.body);
  const count = db().one<{ n: number }>('SELECT COUNT(*) n FROM listing_images WHERE listing_id = ?', row.id)!.n;
  const max = getSetting<number>('marketplace.maxImagesPerListing');
  if (count >= max) throw conflict('TOO_MANY_IMAGES', `Maximum ${max} images par annonce.`);
  const file = decodeUpload(image, { maxBytes: 4 * 1024 * 1024, allowed: ['image/jpeg', 'image/png', 'image/webp'], field: 'image' });
  const path = storePublicImage(file);
  db().insert('listing_images', { id: newId(), listing_id: row.id, path, sort_order: count, created_at: nowIso() });
  db().run('UPDATE listings SET updated_at = ? WHERE id = ?', nowIso(), row.id);
  res.status(201).json({ images: images(row.id) });
});

sellerRouter.delete('/:id/images/:imageId', (req, res) => {
  const row = ownListing(req);
  const r = db().run('DELETE FROM listing_images WHERE id = ? AND listing_id = ?', String(req.params.imageId), row.id);
  if (!r.changes) throw notFound('Image introuvable.');
  res.json({ images: images(row.id) });
});

/* ============================================================== Signalements */

export const reportsRouter = Router();
reportsRouter.use(requireUser);

reportsRouter.post('/', (req, res) => {
  const u = currentUser(req);
  hit(`report:${u.id}`, 20, 86_400_000);
  const input = validate(
    z
      .object({
        targetType: z.enum(['LISTING', 'USER', 'MESSAGE']),
        listingId: z.string().optional(),
        userId: z.string().optional(),
        messageId: z.string().optional(),
        reason: z.enum(['FRAUD', 'PROHIBITED', 'MISLEADING', 'OFFENSIVE', 'SPAM', 'OTHER']),
        details: z.string().trim().max(1000).optional()
      })
      .refine((d) => (d.targetType === 'LISTING' ? !!d.listingId : d.targetType === 'USER' ? !!d.userId : !!d.messageId), { message: 'Cible du signalement manquante.' }),
    req.body
  );
  let reportedUser: string | null = input.userId ?? null;
  if (input.targetType === 'LISTING') {
    const l = db().one<{ seller_id: string }>('SELECT seller_id FROM listings WHERE id = ?', input.listingId!);
    if (!l) throw notFound('Annonce introuvable.');
    reportedUser = l.seller_id;
  } else if (input.targetType === 'MESSAGE') {
    const m = db().one<{ sender_id: string; order_id: string }>(
      'SELECT m.sender_id, c.order_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ?',
      input.messageId!
    );
    const participant = m && db().one('SELECT 1 FROM orders WHERE id = ? AND (buyer_id = ? OR seller_id = ?)', m.order_id, u.id, u.id);
    if (!m || !participant) throw notFound('Message introuvable.');
    reportedUser = m.sender_id;
  } else if (!db().one('SELECT 1 FROM users WHERE id = ?', input.userId!)) {
    throw notFound('Utilisateur introuvable.');
  }
  if (reportedUser === u.id) throw badRequest('SELF_REPORT', 'Vous ne pouvez pas vous signaler vous-même.');
  const id = newId();
  db().insert('listing_reports', {
    id,
    listing_id: input.listingId ?? null,
    reported_user_id: reportedUser,
    reporter_id: u.id,
    target_type: input.targetType,
    message_id: input.messageId ?? null,
    reason: input.reason,
    details: input.details ?? null,
    created_at: nowIso()
  });
  notifyAdminsWithPermission('reports.manage', { type: 'REPORT_CREATED', title: 'Nouveau signalement', body: `Signalement (${input.reason}) sur ${input.targetType.toLowerCase()}.`, link: `/reports/${id}` });
  res.status(201).json({ id, status: 'OPEN' });
});
