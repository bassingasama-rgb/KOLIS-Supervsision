import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCheck, Flag, Lock, Paperclip, Send } from 'lucide-react';
import { Alert, Button, Spinner, Textarea, cx, errorMessage, fileToBase64, formatDateTime, useToast } from '@kolis/ui';
import { api } from '../lib/api.ts';
import { ReportModal } from '../pages/Marketplace.tsx';

interface Message {
  id: string;
  senderType: 'USER' | 'SYSTEM' | 'ADMIN';
  senderId: string | null;
  body: string;
  attachment: { id: string; name: string; mimeType: string; size: number } | null;
  createdAt: string;
}

export function OrderMessages({ orderId, viewerId }: { orderId: string; viewerId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ['messages', orderId], queryFn: () => api.get<{ encryption: string; messages: Message[]; counterpartReadAt: string | null }>(`/api/orders/${orderId}/messages`), refetchInterval: 15_000 });
  const send = useMutation({
    mutationFn: async () => api.post(`/api/orders/${orderId}/messages`, { body: body.trim(), attachment: file ? { name: file.name, data: await fileToBase64(file) } : undefined }),
    onSuccess: () => {
      setBody('');
      setFile(null);
      void qc.invalidateQueries({ queryKey: ['messages', orderId] });
    }
  });
  const report = useMutation({
    mutationFn: (b: { reason: string; details: string }) => api.post('/api/reports', { targetType: 'MESSAGE', messageId: reportId, ...b }),
    onSuccess: () => {
      setReportId(null);
      toast('success', 'Message signalé à la modération.');
    }
  });
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [q.data?.messages.length]);
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  return (
    <div>
      <p className="mb-3 flex items-start gap-2 text-xs text-slate-500">
        <Lock className="mt-0.5 size-3 shrink-0" aria-hidden /> {q.data!.encryption}
      </p>
      <div className="max-h-[420px] space-y-3 overflow-y-auto rounded-lg bg-slate-50 p-3">
        {q.data!.messages.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Aucun message. Échangez ici avec l'autre partie : la conversation sert de preuve en cas de litige.</p>}
        {q.data!.messages.map((m) => {
          const mine = m.senderId === viewerId;
          const readAt = q.data!.counterpartReadAt;
          const read = mine && readAt !== null && readAt >= m.createdAt;
          return (
            <div key={m.id} className={cx('flex', mine ? 'justify-end' : 'justify-start')}>
              <div className={cx('group max-w-[80%] rounded-xl px-3 py-2 text-sm', mine ? 'bg-brand-600 text-white' : m.senderType === 'USER' ? 'bg-white text-slate-800 ring-1 ring-slate-200' : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200')}>
                {m.senderType !== 'USER' && <p className="mb-1 text-xs font-semibold">{m.senderType === 'ADMIN' ? 'Équipe KOLIS' : 'Système'}</p>}
                {m.body && <p className="whitespace-pre-line">{m.body}</p>}
                {m.attachment && (
                  <a href={api.url(`/api/orders/${orderId}/messages/attachments/${m.attachment.id}`)} target="_blank" rel="noreferrer" className={cx('mt-1 flex items-center gap-1 text-xs underline', mine ? 'text-white' : 'text-brand-700')}>
                    <Paperclip className="size-3" aria-hidden /> {m.attachment.name}
                  </a>
                )}
                <p className={cx('mt-1 flex items-center gap-2 text-[10px]', mine ? 'text-white/70' : 'text-slate-400')}>
                  {formatDateTime(m.createdAt)}
                  {mine && (read ? (
                    <span className="flex items-center gap-0.5" title={`Lu le ${formatDateTime(readAt!)}`}>
                      <CheckCheck className="size-3" aria-hidden /> Lu
                    </span>
                  ) : (
                    <span className="flex items-center gap-0.5" title="Envoyé, pas encore lu">
                      <Check className="size-3" aria-hidden /> Envoyé
                    </span>
                  ))}
                  {!mine && m.senderType === 'USER' && (
                    <button type="button" onClick={() => setReportId(m.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label="Signaler ce message">
                      <Flag className="size-3" />
                    </button>
                  )}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim() || file) send.mutate();
        }}
      >
        <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} placeholder="Votre message…" aria-label="Message" />
        <div className="flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
            <Paperclip className="size-4" aria-hidden />
            <span className="max-w-48 truncate">{file ? file.name : 'Joindre (image ou PDF, 8 Mo max)'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <Button type="submit" loading={send.isPending} disabled={!body.trim() && !file}>
            <Send className="size-4" aria-hidden /> Envoyer
          </Button>
        </div>
        {send.error ? <Alert tone="danger">{errorMessage(send.error)}</Alert> : null}
      </form>
      <ReportModal open={!!reportId} onClose={() => setReportId(null)} pending={report.isPending} error={report.error} onSubmit={(b) => report.mutate(b)} />
    </div>
  );
}
