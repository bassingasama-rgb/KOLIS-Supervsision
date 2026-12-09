/**
 * Composants d'interface communs (sans logique métier). Accessibles : libellés
 * associés, focus visible, rôles ARIA pour les alertes et boîtes de dialogue.
 */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, Info, Inbox, Loader2, X, XCircle } from 'lucide-react';
import { formatDateTime } from './format.ts';

export function cx(...c: Array<string | false | null | undefined>): string {
  return c.filter(Boolean).join(' ');
}

/* ---------------------------------------------------------------- Boutons */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
  secondary: 'bg-slate-900 text-white hover:bg-slate-800 shadow-sm',
  outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
  ghost: 'text-slate-700 hover:bg-slate-100',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm'
};

export function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'h-8 px-3 text-sm' : size === 'lg' ? 'h-12 px-6 text-base' : 'h-10 px-4 text-sm',
        VARIANTS[variant],
        className
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------- Formulaires */

export function Field({ label, error, hint, children, id, required }: { label: string; error?: string; hint?: ReactNode; children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }) => ReactNode; id?: string; required?: boolean }) {
  const auto = useId();
  const fid = id ?? auto;
  const describedBy = error ? `${fid}-err` : hint ? `${fid}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fid} className="block text-sm font-medium text-slate-700">
        {label}
        {required && (<><span className="text-red-600" aria-hidden> *</span><span className="sr-only"> (obligatoire)</span></>)}
      </label>
      {children({ id: fid, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, 'aria-required': required ? true : undefined })}
      {error ? (
        <p id={`${fid}-err`} className="text-sm text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fid}-hint`} className="text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Pleine largeur par défaut, sauf si l'appelant impose une largeur (w-48…). */
const widthOf = (className?: string) => (className && /(^|\s)w-/.test(className) ? undefined : 'w-full');
const inputBase = 'block rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 aria-[invalid=true]:border-red-500 disabled:bg-slate-100';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const file = rest.type === 'file' ? 'py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200' : 'h-10';
  return <input {...rest} className={cx(inputBase, widthOf(className), file, className)} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(inputBase, widthOf(className), 'py-2', className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(inputBase, widthOf(className), 'h-10 pr-8', className)}>
      {children}
    </select>
  );
}

/* --------------------------------------------------------------- Structure */

export function Card({ className, children, title, actions }: { className?: string; children: ReactNode; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'default' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'warn' | 'danger' | 'ok' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cx('mt-1 text-2xl font-semibold tabular', tone === 'warn' && 'text-amber-600', tone === 'danger' && 'text-red-600', tone === 'ok' && 'text-brand-700')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function DefinitionList({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[max-content_1fr]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-sm text-slate-500">{k}</dt>
          <dd className="text-sm break-words text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ----------------------------------------------------------------- Badges */

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'brand';
const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  info: 'bg-sky-50 text-sky-700 ring-sky-200',
  success: 'bg-brand-50 text-brand-700 ring-brand-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-red-200',
  brand: 'bg-brand-600 text-white ring-brand-600'
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', TONES[tone], className)}>{children}</span>;
}

/** Tonalité visuelle d'un statut (commande, KYC, séquestre, litige…). */
export function toneOf(status: string): Tone {
  if (/^(COMPLETED|APPROVED|ACTIVE|CONFIRMED|RELEASED|FUNDS_SECURED|FUNDED|EXECUTED|DELIVERED|FUNDS_RELEASED|ACTION_TAKEN)$/.test(status)) return 'success';
  if (/^(DISPUTED|REJECTED|SUSPENDED|FAILED|INVALID|CANCELLED|EXPIRED)$/.test(status)) return 'danger';
  if (/^(PENDING|IN_REVIEW|AWAITING|INFO_REQUESTED|UNDER_REVIEW|PROPOSED|RESTRICTED|REFUND_IN_PROGRESS|PAYMENT_DETECTED|DETECTED|OPEN|DECISION_RENDERED)/.test(status)) return 'warning';
  if (/^(REFUNDED|SPLIT|SHIPPED|IN_DELIVERY|PREPARING|IN_TRANSIT)$/.test(status)) return 'info';
  return 'neutral';
}

/** Libellés par défaut des statuts techniques courants (paiements, frais, adresses, décisions…). */
const COMMON_STATUS_LABEL: Readonly<Record<string, string>> = {
  ACTIVE: 'Actif',
  PENDING: 'En attente',
  DETECTED: 'Détecté',
  CONFIRMED: 'Confirmé',
  COMPLETED: 'Terminé',
  COLLECTED: 'Perçus',
  REFUNDED: 'Remboursé',
  FAILED: 'Échec',
  INVALID: 'Non conforme',
  REVOKED: 'Révoqué',
  CANCELLED: 'Annulé',
  EXPIRED: 'Expiré',
  APPROVED: 'Approuvé',
  REJECTED: 'Rejeté',
  PROPOSED: 'Proposé',
  EXECUTED: 'Exécuté',
  DISABLED: 'Désactivé',
  SUSPENDED: 'Suspendu',
  RESTRICTED: 'Restreint'
};

export function StatusBadge({ status, labels }: { status: string; labels?: Readonly<Record<string, string>> }) {
  return <Badge tone={toneOf(status)}>{labels?.[status] ?? COMMON_STATUS_LABEL[status] ?? status}</Badge>;
}

/* ------------------------------------------------------------------- États */

export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
      <Loader2 className="size-5 animate-spin text-brand-600" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Alert({ tone = 'info', title, children, className }: { tone?: 'info' | 'success' | 'warning' | 'danger'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'danger' ? XCircle : tone === 'warning' ? AlertTriangle : Info;
  const styles = { info: 'border-sky-200 bg-sky-50 text-sky-900', success: 'border-brand-200 bg-brand-50 text-brand-900', warning: 'border-amber-200 bg-amber-50 text-amber-900', danger: 'border-red-200 bg-red-50 text-red-900' }[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-lg border p-3 text-sm', styles, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Impossible de charger les données.';
  return (
    <div className="py-8">
      <Alert tone="danger" title="Une erreur est survenue">
        <p>{msg}</p>
        {onRetry && (
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            Réessayer
          </Button>
        )}
      </Alert>
    </div>
  );
}

export function EmptyState({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <div className="mb-3 text-slate-400">{icon ?? <Inbox className="size-8" aria-hidden />}</div>
      <p className="font-medium text-slate-900">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-slate-600">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- Pagination */

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="mt-4 flex items-center justify-between text-sm text-slate-600" aria-label="Pagination">
      <span>
        Page {page} sur {pages} · {total} élément{total > 1 ? 's' : ''}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Précédent
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Suivant
        </Button>
      </div>
    </nav>
  );
}

/* -------------------------------------------------------------------- Onglets */

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: ReactNode }> }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          type="button"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx('-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap', value === it.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900')}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Dialogue */

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} className={cx('m-auto w-[calc(100%-2rem)] rounded-xl p-0 shadow-xl backdrop:bg-slate-900/50', wide ? 'max-w-3xl' : 'max-w-lg')}>
      {open && (
        <div>
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Fermer">
              <X className="size-4" />
            </button>
          </header>
          <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/* --------------------------------------------------------------------- Toasts */

interface ToastItem {
  id: number;
  tone: 'success' | 'danger' | 'info';
  text: string;
}
const ToastCtx = createContext<(tone: ToastItem['tone'], text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((tone: ToastItem['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto rounded-lg px-4 py-3 text-sm text-white shadow-lg', t.tone === 'success' ? 'bg-brand-700' : t.tone === 'danger' ? 'bg-red-600' : 'bg-slate-800')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* ----------------------------------------------------------------------- Logo */

export function KolisMark({ className, admin }: { className?: string; admin?: boolean }) {
  // Identifiant unique : plusieurs logos (dont certains masqués) coexistent dans la page.
  const gid = `kolis-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label={admin ? 'KOLIS Supervision' : 'KOLIS-BF'}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={admin ? '#1e293b' : '#0f766e'} />
          <stop offset="0.55" stopColor={admin ? '#334155' : '#059669'} />
          <stop offset="1" stopColor={admin ? '#059669' : '#10b981'} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gid})`} />
      <path d="M32 12 L50 21 L50 43 L32 52 L14 43 L14 21 Z" fill="#fff" fillOpacity="0.16" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M14 21 L32 30 L50 21" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M32 30 L32 52" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="32" cy="39" r="6.4" fill="#059669" stroke="#fff" strokeWidth="2.2" />
      <path d="M29.2 39.1 L31.3 41.2 L35.1 37.1" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Bandeau permanent : phase de test, aucune valeur réelle. */
export function TestnetBanner() {
  return (
    <div className="bg-amber-400 px-4 py-1.5 text-center text-xs font-medium text-amber-950">
      Phase de test — réseaux de test uniquement (BNB Testnet, TRON Nile). Les jetons utilisés n'ont aucune valeur.
    </div>
  );
}

/* ------------------------------------------------------------ Notifications */

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Liste de notifications (présentation seule : chaque application fournit ses données et sa navigation). */
export function NotificationList({ items, onOpen }: { items: NotificationItem[]; onOpen: (n: NotificationItem) => void }) {
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {items.map((n) => (
        <li key={n.id}>
          <button type="button" className={cx('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.readAt && 'bg-brand-50/50')} onClick={() => onOpen(n)}>
            <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-500')} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-slate-900">{n.title}</span>
              <span className="block text-sm text-slate-600">{n.body}</span>
              <span className="text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
            </span>
            {!n.readAt && <span className="sr-only">(non lue)</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
