/**
 * Validation renforcée (« step-up ») : les opérations sensibles exigent un code
 * MFA frais. Quand le serveur répond STEP_UP_REQUIRED, une fenêtre demande le
 * code, ouvre le mode élevé (5 min, côté serveur) puis rejoue l'opération une fois.
 */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Alert, ApiError, Button, Field, Input, Modal, errorMessage } from '@kolis/ui';
import { api } from './api.ts';

type Elevated = <T>(fn: () => Promise<T>) => Promise<T>;

const Ctx = createContext<Elevated>((fn) => fn());

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);

  const ask = () =>
    new Promise<void>((resolve, reject) => {
      pending.current = { resolve, reject };
      setCode('');
      setError(null);
      setOpen(true);
    });

  const elevated = useCallback<Elevated>(async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'STEP_UP_REQUIRED') throw e;
      await ask();
      return fn();
    }
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/admin-api/auth/step-up', { code });
      setOpen(false);
      pending.current?.resolve();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setOpen(false);
    pending.current?.reject(new ApiError(0, 'STEP_UP_CANCELLED', 'Opération annulée : validation renforcée non effectuée.'));
  }

  return (
    <Ctx.Provider value={elevated}>
      {children}
      <Modal
        open={open}
        onClose={cancel}
        title="Validation renforcée"
        footer={
          <>
            <Button variant="ghost" onClick={cancel}>Annuler</Button>
            <Button onClick={submit} loading={busy} disabled={code.length !== 6}>
              <ShieldCheck className="size-4" aria-hidden /> Valider
            </Button>
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void submit();
          }}
        >
          <p className="text-sm text-slate-700">Cette opération est sensible. Saisissez le code actuel de votre application d'authentification. La validation reste active 5 minutes pour cette session.</p>
          <Field label="Code à 6 chiffres">
            {(p) => <Input {...p} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
          </Field>
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
      </Modal>
    </Ctx.Provider>
  );
}

/** Exécute une opération sensible, en demandant le code MFA si le serveur l'exige. */
export function useElevated(): Elevated {
  return useContext(Ctx);
}
