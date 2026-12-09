import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Link2, Unlink, Wallet } from 'lucide-react';
import { NETWORK_FAMILY_LABEL } from '@kolis/shared';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, Modal, PageHeader, Spinner, StatusBadge, errorMessage, formatDateTime, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { isKycApproved, useAuth } from '../lib/auth.tsx';
import { hasEvmWallet, hasTronWallet, walletError, type Family } from '../lib/wallet.ts';
import { connectWallet, proveWallet } from '../lib/walletProof.ts';

interface WalletsData {
  connections: Array<{ id: string; family: Family; address: string; walletType: string; verifiedAt: string; lastUsedAt: string }>;
  receivingAddresses: Array<{ id: string; family: Family; address: string; label: string | null; status: string; activatesAt: string; createdAt: string; revokedAt: string | null }>;
  history: Array<{ action: string; details: string | null; createdAt: string; family: Family; address: string }>;
  cooldownHours: number;
}

const ADDRESS_STATUS: Record<string, string> = { ACTIVE: 'Active', PENDING: 'En attente d\'activation', REVOKED: 'Révoquée', REPLACED: 'Remplacée' };
const HISTORY_LABEL: Record<string, string> = { ADDED: 'Ajout demandé', CONFIRMED: 'Propriété prouvée', ACTIVATED: 'Activée', REVOKED: 'Révoquée', REPLACED: 'Remplacée' };
const FAMILIES: Family[] = ['BSC', 'TRON'];

export function WalletsPage() {
  const me = useAuth().me?.user;
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<WalletsData>('/api/wallets') });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replace, setReplace] = useState<Family | null>(null);
  const [password, setPassword] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['wallets'] });

  async function connect(family: Family) {
    setError(null);
    setBusy(`connect-${family}`);
    try {
      await connectWallet(family);
      toast('success', 'Wallet connecté et vérifié.');
      await refresh();
    } catch (e) {
      setError(walletError(e));
    } finally {
      setBusy(null);
    }
  }

  async function register(family: Family, pwd?: string) {
    setError(null);
    setBusy(`receive-${family}`);
    try {
      const p = await proveWallet(family, 'RECEIVING_ADDRESS');
      const r = await api.post<{ receivingAddress: { status: string; activatesAt: string } }>('/api/wallets/receiving', { challengeId: p.challengeId, signature: p.signature, password: pwd });
      toast('success', r.receivingAddress.status === 'ACTIVE' ? 'Adresse de réception active.' : `Nouvelle adresse active le ${formatDateTime(r.receivingAddress.activatesAt)}.`);
      setReplace(null);
      setPassword('');
      await refresh();
    } catch (e) {
      setError(walletError(e));
    } finally {
      setBusy(null);
    }
  }

  const disconnect = useMutation({ mutationFn: (id: string) => api.del(`/api/wallets/connections/${id}`), onSuccess: () => (toast('success', 'Wallet déconnecté.'), refresh()) });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/api/wallets/receiving/${id}/cancel`), onSuccess: () => (toast('success', 'Demande annulée.'), refresh()) });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const available = (f: Family) => (f === 'BSC' ? hasEvmWallet() : hasTronWallet());

  return (
    <>
      <PageHeader title="Wallets" subtitle="KOLIS-BF ne détient jamais vos fonds et ne vous demandera jamais votre phrase de récupération ni votre clé privée." />
      <Alert tone="info" className="mb-6" title="Comment ça marche">
        Connecter un wallet consiste à signer un message de preuve de propriété : cette signature n'autorise aucune dépense. Chaque paiement est signé explicitement par vous, pour un montant exact.
      </Alert>
      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        {FAMILIES.map((family) => {
          const conns = d.connections.filter((c) => c.family === family);
          const addresses = d.receivingAddresses.filter((a) => a.family === family && a.status !== 'REVOKED');
          const active = addresses.find((a) => a.status === 'ACTIVE');
          return (
            <Card key={family} title={NETWORK_FAMILY_LABEL[family]} actions={<Badge tone="warning">Réseau de test</Badge>}>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Wallets de paiement</h3>
              {conns.length === 0 ? (
                <p className="mb-3 text-sm text-slate-500">Aucun wallet connecté.</p>
              ) : (
                <ul className="mb-3 divide-y divide-slate-100">
                  {conns.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{c.walletType}</span>
                        <span className="block truncate font-mono text-xs text-slate-500">{c.address}</span>
                      </span>
                      <Button size="sm" variant="ghost" onClick={() => disconnect.mutate(c.id)} aria-label={`Déconnecter ${c.address}`}>
                        <Unlink className="size-4" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {available(family) ? (
                <Button variant="outline" size="sm" onClick={() => connect(family)} loading={busy === `connect-${family}`}>
                  <Link2 className="size-4" aria-hidden /> Connecter {family === 'BSC' ? 'MetaMask / Trust / SafePal' : 'TronLink'}
                </Button>
              ) : (
                <p className="text-sm text-slate-500">{family === 'BSC' ? 'Aucun wallet compatible détecté (MetaMask, Trust Wallet, SafePal).' : 'TronLink non détecté dans ce navigateur.'}</p>
              )}

              <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-700">Adresse de réception (ventes)</h3>
              {addresses.length === 0 && <p className="mb-3 text-sm text-slate-500">Aucune adresse : vos acheteurs ne peuvent pas payer sur ce réseau.</p>}
              <ul className="mb-3 space-y-2">
                {addresses.map((a) => (
                  <li key={a.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={a.status} labels={ADDRESS_STATUS} />
                      {a.status === 'PENDING' && (
                        <Button size="sm" variant="ghost" onClick={() => cancel.mutate(a.id)} loading={cancel.isPending}>
                          Annuler
                        </Button>
                      )}
                    </div>
                    <p className="mt-1 break-all font-mono text-xs">{a.address}</p>
                    {a.status === 'PENDING' && <p className="mt-1 text-xs text-amber-700">Activation le {formatDateTime(a.activatesAt)} (délai de sécurité de {d.cooldownHours} h).</p>}
                  </li>
                ))}
              </ul>
              {!isKycApproved(me) ? (
                <p className="text-sm text-slate-600">
                  Une identité vérifiée est requise pour recevoir des paiements. <Link to="/app/kyc" className="underline">Vérifier mon identité</Link>
                </p>
              ) : available(family) ? (
                <Button size="sm" onClick={() => (active ? setReplace(family) : register(family))} loading={busy === `receive-${family}`}>
                  <Wallet className="size-4" aria-hidden /> {active ? 'Changer l\'adresse de réception' : 'Enregistrer l\'adresse du wallet connecté'}
                </Button>
              ) : null}
            </Card>
          );
        })}
      </div>
      <Card title="Historique des adresses" className="mt-6">
        {d.history.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun changement.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {d.history.map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {HISTORY_LABEL[h.action] ?? h.action} — {NETWORK_FAMILY_LABEL[h.family]} <span className="font-mono text-xs">{h.address}</span>
                  {h.details && <span className="block text-xs text-slate-500">{h.details}</span>}
                </span>
                <span className="text-xs text-slate-500">{formatDateTime(h.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Modal
        open={!!replace}
        onClose={() => setReplace(null)}
        title="Changer l'adresse de réception"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReplace(null)}>Annuler</Button>
            <Button disabled={!password} loading={!!busy} onClick={() => replace && register(replace, password)}>
              <KeyRound className="size-4" aria-hidden /> Confirmer et signer
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert tone="warning">
            Par sécurité, la nouvelle adresse ne sera active qu'après un délai de {d.cooldownHours} heures. Un e-mail vous est envoyé : si vous n'êtes pas à l'origine de la demande, annulez-la. Les commandes déjà payées restent liées à l'ancienne adresse.
          </Alert>
          <Field label="Mot de passe du compte KOLIS-BF" hint="Il s'agit du mot de passe de votre compte, jamais de celui de votre wallet.">
            {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
        </div>
      </Modal>
    </>
  );
}
