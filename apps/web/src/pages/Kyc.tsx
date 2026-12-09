import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Lock } from 'lucide-react';
import { KYC_DOCUMENT_LABEL, KYC_DOCUMENT_NEEDS_BACK, KYC_DOCUMENT_TYPES, KYC_STATUS_LABEL, OTHER_COUNTRY, OTHER_COUNTRY_LABEL, UEMOA_COUNTRIES, countryLabel, type KycDocumentType } from '@kolis/shared';
import { Alert, Button, Card, DefinitionList, ErrorState, Field, Input, PageHeader, Select, Spinner, StatusBadge, Textarea, ApiError, errorMessage, fileToBase64, formatDateTime, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';

interface Submission {
  id: string;
  status: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  countryCode: string;
  countryOther: string | null;
  documentType: KycDocumentType;
  documentNumberMasked: string;
  documentExpiry: string | null;
  decisionReason: string | null;
  infoRequest: string | null;
  submittedAt: string;
  decidedAt: string | null;
}

const EDITABLE = ['NOT_STARTED', 'REJECTED', 'INFO_REQUESTED'];

export function KycPage() {
  const q = useQuery({ queryKey: ['kyc'], queryFn: () => api.get<{ kycStatus: string; submission: Submission | null }>('/api/kyc') });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { kycStatus, submission } = q.data!;
  return (
    <>
      <PageHeader title="Vérification d'identité" subtitle="Nécessaire pour publier des annonces et recevoir des paiements." actions={<StatusBadge status={kycStatus} labels={KYC_STATUS_LABEL} />} />
      <Alert tone="info" className="mb-6" title="Vos documents sont protégés">
        <span className="flex items-start gap-2">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          Les documents sont stockés de façon privée et chiffrée, uniquement consultables par les vérificateurs habilités de KOLIS ; chaque consultation est journalisée. Documents acceptés : carte nationale d'identité, permis de conduire ou passeport.
        </span>
      </Alert>
      {kycStatus === 'APPROVED' && (
        <Alert tone="success" title="Identité vérifiée">
          <span className="flex items-center gap-2"><BadgeCheck className="size-4" aria-hidden /> Vous pouvez publier des annonces et enregistrer vos adresses de réception.</span>
        </Alert>
      )}
      {['PENDING', 'IN_REVIEW'].includes(kycStatus) && (
        <Alert tone="info" title={kycStatus === 'PENDING' ? 'Demande reçue' : 'Examen en cours'}>
          Un vérificateur examine votre demande. Vous serez notifié de la décision.
        </Alert>
      )}
      {kycStatus === 'REJECTED' && submission?.decisionReason && <Alert tone="danger" title="Demande refusée" className="mb-6">{submission.decisionReason}</Alert>}
      {kycStatus === 'INFO_REQUESTED' && submission?.infoRequest && <Alert tone="warning" title="Informations complémentaires demandées" className="mb-6">{submission.infoRequest}</Alert>}
      {submission && !EDITABLE.includes(kycStatus) && (
        <Card title="Dernière demande" className="mt-6">
          <DefinitionList
            items={[
              ['Nom', `${submission.firstName} ${submission.lastName}`],
              ['Pays', countryLabel(submission.countryCode, submission.countryOther)],
              ['Document', `${KYC_DOCUMENT_LABEL[submission.documentType]} ${submission.documentNumberMasked}`],
              ['Soumise le', formatDateTime(submission.submittedAt)],
              ['Décision', submission.decidedAt ? formatDateTime(submission.decidedAt) : '—']
            ]}
          />
        </Card>
      )}
      {EDITABLE.includes(kycStatus) && <KycForm previous={submission} />}
    </>
  );
}

function KycForm({ previous }: { previous: Submission | null }) {
  const { me: session, refresh } = useAuth();
  const me = session?.user;
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    firstName: previous?.firstName ?? me?.firstName ?? '',
    lastName: previous?.lastName ?? me?.lastName ?? '',
    birthDate: previous?.birthDate ?? '',
    countryCode: previous?.countryCode ?? 'BF',
    countryOther: previous?.countryOther ?? '',
    address: '',
    documentType: (previous?.documentType ?? 'NATIONAL_ID') as KycDocumentType,
    documentNumber: '',
    documentExpiry: ''
  });
  const [files, setFiles] = useState<{ front?: File; back?: File; selfie?: File }>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const needsBack = KYC_DOCUMENT_NEEDS_BACK[f.documentType];
  const m = useMutation({
    mutationFn: async () =>
      api.post('/api/kyc/submissions', {
        ...f,
        countryOther: f.countryCode === OTHER_COUNTRY ? f.countryOther : null,
        documentExpiry: f.documentExpiry || null,
        front: files.front ? await fileToBase64(files.front) : '',
        back: needsBack && files.back ? await fileToBase64(files.back) : null,
        selfie: files.selfie ? await fileToBase64(files.selfie) : ''
      }),
    onSuccess: () => {
      toast('success', 'Demande envoyée. Vous serez notifié de la décision.');
      void qc.invalidateQueries({ queryKey: ['kyc'] });
      void refresh();
    }
  });
  const errs = (m.error instanceof ApiError ? m.error.fields : {}) as Record<string, string>;
  const ready = files.front && files.selfie && (!needsBack || files.back);
  const fileInput = (key: 'front' | 'back' | 'selfie', accept: string) => (p: { id: string }) => (
    <Input {...p} type="file" accept={accept} onChange={(e) => setFiles((s) => ({ ...s, [key]: e.target.files?.[0] }))} />
  );

  return (
    <Card title="Ma demande" className="mt-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Prénom(s)" required error={errs.firstName}>{(p) => <Input {...p} value={f.firstName} onChange={set('firstName')} autoComplete="given-name" />}</Field>
          <Field label="Nom" required error={errs.lastName}>{(p) => <Input {...p} value={f.lastName} onChange={set('lastName')} autoComplete="family-name" />}</Field>
          <Field label="Date de naissance" required error={errs.birthDate}>{(p) => <Input {...p} type="date" value={f.birthDate} onChange={set('birthDate')} />}</Field>
          <Field label="Pays de résidence" required error={errs.countryCode}>
            {(p) => (
              <Select {...p} value={f.countryCode} onChange={set('countryCode')}>
                {UEMOA_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
                <option value={OTHER_COUNTRY}>{OTHER_COUNTRY_LABEL}</option>
              </Select>
            )}
          </Field>
          {f.countryCode === OTHER_COUNTRY && (
            <Field label="Précisez le pays" required error={errs.countryOther}>{(p) => <Input {...p} value={f.countryOther} onChange={set('countryOther')} maxLength={80} />}</Field>
          )}
        </div>
        <Field label="Adresse" required error={errs.address}>{(p) => <Textarea {...p} rows={2} value={f.address} onChange={set('address')} maxLength={300} autoComplete="street-address" />}</Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Type de document" required>
            {(p) => (
              <Select {...p} value={f.documentType} onChange={set('documentType')}>
                {KYC_DOCUMENT_TYPES.map((t) => (
                  <option key={t} value={t}>{KYC_DOCUMENT_LABEL[t]}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Numéro du document" required error={errs.documentNumber}>{(p) => <Input {...p} value={f.documentNumber} onChange={set('documentNumber')} maxLength={40} autoComplete="off" />}</Field>
          <Field label="Date d'expiration" error={errs.documentExpiry}>{(p) => <Input {...p} type="date" value={f.documentExpiry} onChange={set('documentExpiry')} />}</Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Recto du document" required error={errs.front} hint="JPEG, PNG, WebP ou PDF, 6 Mo max.">{fileInput('front', 'image/jpeg,image/png,image/webp,application/pdf')}</Field>
          {needsBack && <Field label="Verso du document" required error={errs.back}>{fileInput('back', 'image/jpeg,image/png,image/webp,application/pdf')}</Field>}
          <Field label="Selfie" required error={errs.selfie} hint="Photo de vous tenant le document, visage visible.">{fileInput('selfie', 'image/jpeg,image/png,image/webp')}</Field>
        </div>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        <Button type="submit" loading={m.isPending} disabled={!ready}>
          Envoyer ma demande
        </Button>
      </form>
    </Card>
  );
}
