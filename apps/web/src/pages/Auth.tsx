import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { Alert, ApiError, Button, Field, Input, KolisMark, Spinner, errorMessage, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100vh-10rem)] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <KolisMark className="size-12" />
          <h1 className="mt-4 text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
        {footer && <div className="mt-4 text-center text-sm text-slate-600">{footer}</div>}
      </div>
    </div>
  );
}

const fieldErr = (e: unknown, k: string) => (e instanceof ApiError ? e.fields[k] : undefined);
const generalErr = (e: unknown) => (e && !(e instanceof ApiError && Object.keys(e.fields).length) ? <Alert tone="danger">{errorMessage(e)}</Alert> : null);

/** Lien sûr : uniquement un chemin interne (pas de redirection ouverte). */
function safeNext(v: string | null): string {
  return v && v.startsWith('/') && !v.startsWith('//') ? v : '/app';
}

export function Login() {
  const [params] = useSearchParams();
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const [mfa, setMfa] = useState(false);
  const m = useMutation({
    mutationFn: (b: { identifier: string; password: string; totp?: string }) => api.post<{ mfaRequired?: boolean }>('/api/auth/login', b),
    onSuccess: async (r) => {
      if (r.mfaRequired) return setMfa(true);
      await refresh();
      navigate(safeNext(params.get('next')), { replace: true });
    }
  });
  if (me) return <Navigate to={safeNext(params.get('next'))} replace />;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    m.mutate({ identifier: String(f.get('identifier')), password: String(f.get('password')), totp: mfa ? String(f.get('totp')) : undefined });
  };
  return (
    <AuthShell title="Connexion" subtitle="Accédez à vos commandes, annonces et paiements." footer={<>Pas encore de compte ? <Link to="/register" className="font-medium text-brand-700">Créer un compte</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="E-mail ou téléphone" required>{(p) => <Input {...p} name="identifier" autoComplete="username" required />}</Field>
        <Field label="Mot de passe" required>{(p) => <Input {...p} name="password" type="password" autoComplete="current-password" required />}</Field>
        {mfa && <Field label="Code de double authentification" hint="Code à 6 chiffres de votre application d'authentification.">{(p) => <Input {...p} name="totp" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" autoFocus />}</Field>}
        {generalErr(m.error)}
        <Button type="submit" className="w-full" loading={m.isPending}>Se connecter</Button>
        <p className="text-center text-sm">
          <Link to="/forgot-password" className="text-slate-600 hover:text-slate-900">Mot de passe oublié ?</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const m = useMutation({
    mutationFn: (b: Record<string, unknown>) => api.post<{ devCodes?: { email: string; phone: string } }>('/api/auth/register', b),
    onSuccess: async (r) => {
      if (r.devCodes) sessionStorage.setItem('kolis-dev-codes', JSON.stringify(r.devCodes));
      await refresh();
      navigate('/verify', { replace: true });
    }
  });
  if (me) return <Navigate to="/app" replace />;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget).entries());
    m.mutate({ ...f, acceptTerms: f.acceptTerms === 'on' });
  };
  const err = (k: string) => fieldErr(m.error, k);
  return (
    <AuthShell title="Créer un compte" subtitle="Gratuit. Vérification d'identité requise uniquement pour acheter ou vendre." footer={<>Déjà inscrit ? <Link to="/login" className="font-medium text-brand-700">Se connecter</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prénom" required error={err('firstName')}>{(p) => <Input {...p} name="firstName" autoComplete="given-name" />}</Field>
          <Field label="Nom" required error={err('lastName')}>{(p) => <Input {...p} name="lastName" autoComplete="family-name" />}</Field>
        </div>
        <Field label="E-mail" required error={err('email')}>{(p) => <Input {...p} name="email" type="email" autoComplete="email" />}</Field>
        <Field label="Téléphone" required error={err('phone')} hint="Format international, ex. +226 70 00 00 00.">{(p) => <Input {...p} name="phone" type="tel" autoComplete="tel" placeholder="+226" />}</Field>
        <Field label="Mot de passe" required error={err('password')} hint="10 caractères minimum, avec lettres et chiffres.">{(p) => <Input {...p} name="password" type="password" autoComplete="new-password" />}</Field>
        <Field label="Confirmer le mot de passe" required error={err('passwordConfirm')}>{(p) => <Input {...p} name="passwordConfirm" type="password" autoComplete="new-password" />}</Field>
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" name="acceptTerms" className="mt-0.5 size-4 accent-brand-600" />
          <span>J'accepte les conditions d'utilisation et la politique de confidentialité de KOLIS-BF.</span>
        </label>
        {err('acceptTerms') && <p className="text-sm text-red-600">{err('acceptTerms')}</p>}
        {generalErr(m.error)}
        <Button type="submit" className="w-full" loading={m.isPending}>Créer mon compte</Button>
      </form>
    </AuthShell>
  );
}

export function Verify() {
  const { me, refresh, loading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const dev = JSON.parse(sessionStorage.getItem('kolis-dev-codes') ?? 'null') as { email?: string; phone?: string } | null;
  const verify = useMutation({
    mutationFn: (b: { channel: 'EMAIL' | 'PHONE'; code: string }) => api.post('/api/auth/verify', b),
    onSuccess: async () => {
      const r = (await refresh()) as unknown;
      void r;
      toast('success', 'Vérification enregistrée.');
    }
  });
  const resend = useMutation({
    mutationFn: (channel: 'EMAIL' | 'PHONE') => api.post<{ devCodes?: Record<string, string> }>('/api/auth/verify/resend', { channel }),
    onSuccess: (r) => {
      if (r.devCodes) sessionStorage.setItem('kolis-dev-codes', JSON.stringify({ ...dev, ...r.devCodes }));
      toast('info', 'Un nouveau code a été émis.');
    }
  });
  const verified = !!me && me.user.emailVerified && me.user.phoneVerified;
  useEffect(() => {
    // Les deux canaux confirmés : direction l'espace personnel.
    if (verified) {
      sessionStorage.removeItem('kolis-dev-codes');
      navigate('/app', { replace: true });
    }
  }, [verified, navigate]);
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" replace />;
  /** Un canal vérifié suffit pour accéder à l'espace (règle du serveur) ; le second peut être confirmé plus tard. */
  const done = me.user.emailVerified || me.user.phoneVerified;
  const Row = ({ channel, ok, label, target }: { channel: 'EMAIL' | 'PHONE'; ok: boolean; label: string; target: string }) => (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        verify.mutate({ channel, code: String(new FormData(e.currentTarget).get('code')) });
      }}
    >
      <p className="text-sm font-medium text-slate-900">
        {label} <span className="font-normal text-slate-500">({target})</span>
      </p>
      {ok ? (
        <p className="flex items-center gap-1 text-sm text-brand-700"><CheckCircle2 className="size-4" aria-hidden /> Vérifié</p>
      ) : (
        <div className="flex gap-2">
          <Input name="code" inputMode="numeric" pattern="\d{6}" placeholder="Code à 6 chiffres" aria-label={`Code ${label}`} autoComplete="one-time-code" />
          <Button type="submit" loading={verify.isPending && verify.variables?.channel === channel}>Valider</Button>
          <Button variant="ghost" onClick={() => resend.mutate(channel)} loading={resend.isPending && resend.variables === channel}>Renvoyer</Button>
        </div>
      )}
    </form>
  );
  return (
    <AuthShell title="Vérifiez vos coordonnées" subtitle="Un code a été émis pour votre e-mail et votre téléphone.">
      <div className="space-y-5">
        <Row channel="EMAIL" ok={me.user.emailVerified} label="E-mail" target={me.user.email} />
        <Row channel="PHONE" ok={me.user.phoneVerified} label="Téléphone" target={me.user.phone} />
        {verify.error ? <Alert tone="danger">{errorMessage(verify.error)}</Alert> : null}
        {resend.error ? <Alert tone="danger">{errorMessage(resend.error)}</Alert> : null}
        {dev && !verified && (
          <Alert tone="warning" title="Mode développement">
            Aucun fournisseur e-mail/SMS n'est configuré : les codes sont affichés ici (jamais en production). E-mail : <code>{dev.email ?? '—'}</code> · Téléphone : <code>{dev.phone ?? '—'}</code>
          </Alert>
        )}
        {done && (
          <>
            {!verified && <p className="text-sm text-slate-600">Un canal est vérifié : vous pouvez accéder à votre espace et confirmer l'autre plus tard depuis cette page.</p>}
            <Button className="w-full" onClick={() => { sessionStorage.removeItem('kolis-dev-codes'); navigate('/app'); }}>
              Accéder à mon espace
            </Button>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [identifier, setIdentifier] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [step, setStep] = useState<'ask' | 'reset'>('ask');
  const ask = useMutation({
    mutationFn: () => api.post<{ message: string; devCodes?: { email?: string } }>('/api/auth/password/forgot', { identifier }),
    onSuccess: (r) => {
      setDevCode(r.devCodes?.email ?? null);
      setStep('reset');
    }
  });
  const reset = useMutation({
    mutationFn: (b: Record<string, unknown>) => api.post('/api/auth/password/reset', b),
    onSuccess: () => {
      toast('success', 'Mot de passe modifié. Connectez-vous avec le nouveau mot de passe.');
      navigate('/login');
    }
  });
  return (
    <AuthShell title="Mot de passe oublié" footer={<Link to="/login" className="font-medium text-brand-700">Retour à la connexion</Link>}>
      {step === 'ask' ? (
        <form onSubmit={(e) => { e.preventDefault(); ask.mutate(); }} className="space-y-4">
          <Field label="E-mail ou téléphone du compte">{(p) => <Input {...p} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" />}</Field>
          {generalErr(ask.error)}
          <Button type="submit" className="w-full" loading={ask.isPending}>Recevoir un code</Button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget).entries());
            reset.mutate({ identifier, channel: 'EMAIL', ...f });
          }}
          className="space-y-4"
        >
          <Alert tone="info">Si un compte correspond, un code a été envoyé à son adresse e-mail. Toutes vos sessions seront fermées après le changement.</Alert>
          {devCode && <Alert tone="warning" title="Mode développement">Code : <code>{devCode}</code></Alert>}
          <Field label="Code reçu par e-mail" error={fieldErr(reset.error, 'code')}>{(p) => <Input {...p} name="code" inputMode="numeric" autoComplete="one-time-code" />}</Field>
          <Field label="Nouveau mot de passe" error={fieldErr(reset.error, 'password')}>{(p) => <Input {...p} name="password" type="password" autoComplete="new-password" />}</Field>
          <Field label="Confirmer" error={fieldErr(reset.error, 'passwordConfirm')}>{(p) => <Input {...p} name="passwordConfirm" type="password" autoComplete="new-password" />}</Field>
          {generalErr(reset.error)}
          <Button type="submit" className="w-full" loading={reset.isPending}>Changer le mot de passe</Button>
        </form>
      )}
    </AuthShell>
  );
}
