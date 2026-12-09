import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Alert, ApiError, Button, Field, Input, KolisMark, Spinner, errorMessage } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { useAdmin } from '../lib/auth.tsx';

function Shell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <KolisMark admin className="size-12" />
          <p className="mt-3 text-xs font-semibold uppercase tracking-widest text-slate-500">KOLIS Supervision</p>
          <h1 className="mt-1 font-display text-xl font-semibold text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
        <p className="mt-6 flex items-center justify-center gap-1 text-center text-xs text-slate-500">
          <Lock className="size-3" aria-hidden /> Accès strictement réservé au personnel autorisé. Toutes les connexions sont journalisées.
        </p>
      </div>
    </div>
  );
}

const safeNext = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/');

export function LoginPage() {
  const { me, loading, refresh } = useAdmin();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: () => api.post<{ next: 'MFA_SETUP' | 'MFA_VERIFY'; mustChangePassword: boolean }>('/admin-api/auth/login', { email, password }),
    onSuccess: () => refresh()
  });
  if (loading) return <Spinner />;
  if (me?.mfaPassed) return <Navigate to={me.admin.mustChangePassword ? '/password' : safeNext(params.get('next'))} replace />;
  if (me && !me.admin.mfaEnabled) return <MfaSetup onDone={() => nav(me.admin.mustChangePassword ? '/password' : '/', { replace: true })} />;
  if (me) return <MfaVerify />;
  return (
    <Shell title="Connexion administrateur" subtitle="Aucune inscription publique : les comptes sont créés par le Super Admin.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <Field label="E-mail professionnel">{(p) => <Input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
        <Field label="Mot de passe">{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}</Field>
        {login.error ? <Alert tone="danger">{errorMessage(login.error)}</Alert> : null}
        <Button type="submit" className="w-full" loading={login.isPending}>Continuer</Button>
      </form>
    </Shell>
  );
}

function MfaVerify() {
  const { refresh, logout } = useAdmin();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const verify = useMutation({
    mutationFn: () => api.post('/admin-api/auth/mfa/verify', recovery ? { recoveryCode: code } : { code }),
    onSuccess: () => refresh()
  });
  return (
    <Shell title="Double authentification" subtitle="Saisissez le code de votre application d'authentification.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          verify.mutate();
        }}
      >
        <Field label={recovery ? 'Code de secours' : 'Code à 6 chiffres'}>
          {(p) => (
            <Input
              {...p}
              autoFocus
              autoComplete="one-time-code"
              inputMode={recovery ? 'text' : 'numeric'}
              maxLength={recovery ? 20 : 6}
              value={code}
              onChange={(e) => setCode(recovery ? e.target.value.trim() : e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
        {verify.error ? <Alert tone="danger">{errorMessage(verify.error)}</Alert> : null}
        <Button type="submit" className="w-full" loading={verify.isPending} disabled={recovery ? code.length < 6 : code.length !== 6}>
          <ShieldCheck className="size-4" aria-hidden /> Valider
        </Button>
        <div className="flex justify-between text-sm">
          <button type="button" className="text-slate-600 underline" onClick={() => (setRecovery(!recovery), setCode(''))}>
            {recovery ? 'Utiliser l\'application' : 'Utiliser un code de secours'}
          </button>
          <button type="button" className="text-slate-600 underline" onClick={() => void logout()}>Annuler</button>
        </div>
      </form>
    </Shell>
  );
}

function MfaSetup({ onDone }: { onDone: () => void }) {
  const { refresh, logout } = useAdmin();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const setup = useMutation({ mutationFn: () => api.post<{ secret: string; otpauthUri: string }>('/admin-api/auth/mfa/setup') });
  const enable = useMutation({ mutationFn: () => api.post<{ recoveryCodes: string[] }>('/admin-api/auth/mfa/enable', { code }), onSuccess: (r) => setCodes(r.recoveryCodes) });
  if (codes) {
    return (
      <Shell title="Codes de secours" subtitle="Notez-les maintenant : ils ne seront plus jamais affichés.">
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
          {codes.map((c) => (
            <li key={c} className="rounded bg-slate-100 px-2 py-1 text-center">{c}</li>
          ))}
        </ul>
        <Alert tone="warning" className="mt-4">Chaque code ne sert qu'une fois, en cas de perte du téléphone. Conservez-les hors ligne, en lieu sûr.</Alert>
        <Button
          className="mt-4 w-full"
          onClick={async () => {
            await refresh();
            onDone();
          }}
        >
          J'ai conservé mes codes
        </Button>
      </Shell>
    );
  }
  return (
    <Shell title="Configurer la double authentification" subtitle="Obligatoire pour tout compte administrateur.">
      {!setup.data ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">Installez une application d'authentification (Google Authenticator, Aegis, 2FAS, Microsoft Authenticator…) puis générez votre clé.</p>
          {setup.error ? <Alert tone="danger">{errorMessage(setup.error)}</Alert> : null}
          <Button className="w-full" onClick={() => setup.mutate()} loading={setup.isPending}>
            <KeyRound className="size-4" aria-hidden /> Générer ma clé
          </Button>
          <button type="button" className="w-full text-sm text-slate-600 underline" onClick={() => void logout()}>Annuler</button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            enable.mutate();
          }}
        >
          <p className="text-sm text-slate-700">Ajoutez un compte dans l'application avec cette clé (affichée une seule fois) :</p>
          <p className="break-all rounded bg-slate-100 p-3 text-center font-mono text-sm tracking-wider">{setup.data.secret}</p>
          <a href={setup.data.otpauthUri} className="block text-center text-sm text-slate-700 underline">Ouvrir dans l'application (sur mobile)</a>
          <Field label="Code affiché par l'application">{(p) => <Input {...p} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}</Field>
          {enable.error ? <Alert tone="danger">{errorMessage(enable.error)}</Alert> : null}
          <Button type="submit" className="w-full" loading={enable.isPending} disabled={code.length !== 6}>Activer</Button>
        </form>
      )}
    </Shell>
  );
}

export function ChangePasswordPage() {
  const { me, loading, refresh } = useAdmin();
  const nav = useNavigate();
  const [f, setF] = useState({ currentPassword: '', password: '', passwordConfirm: '' });
  const m = useMutation({
    mutationFn: () => api.post('/admin-api/auth/password/change', f),
    onSuccess: async () => {
      await refresh();
      nav('/', { replace: true });
    }
  });
  if (loading) return <Spinner />;
  if (!me || !me.mfaPassed) return <Navigate to="/login" replace />;
  const errs = (m.error instanceof ApiError ? m.error.fields : {}) as Record<string, string>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Shell title="Définissez votre mot de passe" subtitle={me.admin.mustChangePassword ? 'Le mot de passe provisoire doit être remplacé avant tout accès.' : undefined}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="Mot de passe actuel (provisoire)" error={errs.currentPassword}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} />}</Field>
        <Field label="Nouveau mot de passe" error={errs.password} hint="12 caractères minimum, avec des lettres et des chiffres.">{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />}</Field>
        <Field label="Confirmation" error={errs.passwordConfirm}>{(p) => <Input {...p} type="password" autoComplete="new-password" value={f.passwordConfirm} onChange={set('passwordConfirm')} />}</Field>
        {m.error && !Object.keys(errs).length ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null}
        <Button type="submit" className="w-full" loading={m.isPending}>Enregistrer</Button>
      </form>
    </Shell>
  );
}
