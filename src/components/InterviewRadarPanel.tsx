import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarPlus,
  Check,
  ExternalLink,
  Loader2,
  MailSearch,
  MessageSquareText,
  RefreshCw,
  Video,
  X,
} from 'lucide-react';
import type {
  InterviewSuggestion,
  InterviewSuggestionsStore,
  TrackedJob,
  TrackedJobSnapshot,
} from '../core/types';
import {
  decideInterviewSuggestionApi,
  detectInterviewFromConversationApi,
  fetchInterviewSuggestionsApi,
  ingestInterviewEmailsApi,
} from '../core/geminiService';
import {
  buildGoogleCalendarTemplateUrl,
  createGoogleCalendarEvent,
  fetchRecentInterviewEmails,
} from '../core/googleWorkspaceService';

const TZ_OFFSET = '-03:00';
const TZ_NAME = 'America/Fortaleza';
const DEFAULT_DURATION_MIN = 45;

interface InterviewRadarPanelProps {
  jobs: TrackedJob[];
  gmailAccessToken?: string | null;
  onConnectGoogle?: () => Promise<string | null>;
  onAddJob: (job: TrackedJob) => void;
  onUpdateJob: (job: TrackedJob) => void;
}

export function buildTrackedSnapshot(jobs: TrackedJob[]): TrackedJobSnapshot[] {
  return jobs
    .filter((j) => j.stage !== 'Closed')
    .map((j) => {
      const emailMatch = (j.notes || '').match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      return {
        id: j.id,
        company: j.company,
        title: j.title,
        url: j.url,
        recruiterEmail: emailMatch ? emailMatch[0].toLowerCase() : undefined,
        stage: j.stage,
      };
    });
}

function isoToLocalInput(iso?: string): string {
  if (!iso) return '';
  // ISO strings are stored in -03:00 wall time, so the first 16 chars are the local slot
  if (/[+-]03:00$/.test(iso)) return iso.slice(0, 16);
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const shifted = new Date(ms - 3 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

function localInputToRange(value: string): { startIso: string; endIso: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const startIso = `${value}:00${TZ_OFFSET}`;
  const startMs = Date.parse(startIso);
  if (!Number.isFinite(startMs)) return null;
  const endLocal = new Date(startMs + DEFAULT_DURATION_MIN * 60_000 - 3 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
  return { startIso, endIso: `${endLocal}:00${TZ_OFFSET}` };
}

function formatPtDateTime(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('pt-BR', {
    timeZone: TZ_NAME,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function InterviewRadarPanel({
  jobs,
  gmailAccessToken,
  onConnectGoogle,
  onAddJob,
  onUpdateJob,
}: InterviewRadarPanelProps) {
  const [store, setStore] = useState<InterviewSuggestionsStore | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slotEdits, setSlotEdits] = useState<Record<string, string>>({});
  // Deep link from the extension's LinkedIn safe-mode card opens the paste box directly.
  const [pasteOpen, setPasteOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#paste-conversation');
  const [pasteText, setPasteText] = useState('');
  const [pasteBusy, setPasteBusy] = useState(false);

  const loadStore = useCallback(async () => {
    try {
      setStore(await fetchInterviewSuggestionsApi());
    } catch {
      // Keep panel usable even if backend store is temporarily unavailable
    }
  }, []);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  const pending = useMemo(
    () => (store?.suggestions || []).filter((s) => s.status === 'pending'),
    [store]
  );

  const handleScan = async () => {
    setError(null);
    setNotice(null);
    setScanning(true);
    try {
      let token = gmailAccessToken || null;
      if (!token && onConnectGoogle) token = await onConnectGoogle();
      if (!token) {
        setError('Conecte sua conta Google (Gmail + Agenda) para verificar convites de entrevista.');
        return;
      }
      const messages = await fetchRecentInterviewEmails(token);
      const next = await ingestInterviewEmailsApi({
        messages,
        trackedJobs: buildTrackedSnapshot(jobs),
      });
      setStore(next);
      const newPending = next.suggestions.filter((s) => s.status === 'pending').length;
      setNotice(
        messages.length === 0
          ? 'Nenhum e-mail recente com sinais de entrevista nos últimos 3 dias.'
          : `${messages.length} e-mail(s) analisado(s) · ${newPending} convite(s) aguardando sua aprovação.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao verificar o Gmail.');
    } finally {
      setScanning(false);
    }
  };

  const handleDetectConversation = async () => {
    setError(null);
    setNotice(null);
    if (pasteText.trim().length < 20) {
      setError('Cole o texto da conversa do LinkedIn (pelo menos algumas mensagens).');
      return;
    }
    setPasteBusy(true);
    try {
      const result = await detectInterviewFromConversationApi({
        text: pasteText,
        trackedJobs: buildTrackedSnapshot(jobs),
      });
      setStore(result.store);
      const who = result.summary.counterpartName || 'o recrutador';
      if (result.suggestion && result.suggestion.status === 'pending') {
        setNotice(
          `Entrevista detectada na conversa com ${who}${result.summary.company ? ` (${result.summary.company})` : ''}. Confira o horário abaixo e aprove.`
        );
        setPasteText('');
        setPasteOpen(false);
      } else if (result.suggestion) {
        setNotice(`Essa conversa já foi tratada antes (${result.suggestion.status === 'approved' ? 'aprovada' : 'ignorada'}).`);
      } else if (result.alreadyDismissed) {
        setNotice('Você já ignorou essa conversa antes, então ela não volta para a lista.');
      } else {
        setError(
          `Não encontramos uma proposta de horário ou link de reunião na conversa com ${who} (${result.summary.messageCount} mensagem(ns) lidas). Se já combinaram o horário, cole também a mensagem com o dia e a hora.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao analisar a conversa.');
    } finally {
      setPasteBusy(false);
    }
  };

  const applyInterviewToTracker = (s: InterviewSuggestion, startIso?: string) => {
    const when = startIso ? formatPtDateTime(startIso) : 'data a confirmar';
    const isDm = s.channel === 'linkedin_dm';
    const recruiterLine = s.recruiterName
      ? `Recrutador(a): ${s.recruiterName}${s.recruiterAgency ? ` · ${s.recruiterAgency}` : ''}${s.viaHunter ? ' (hunter)' : ''}`
      : '';
    const noteLines = [
      `📅 Entrevista detectada ${isDm ? 'em conversa do LinkedIn' : 'no Gmail'} (${s.interviewTypeLabel || 'Entrevista'}): ${when}`,
      isDm ? recruiterLine : `De: ${s.fromName ? `${s.fromName} <${s.fromEmail}>` : s.fromEmail}`,
      ...(isDm ? [] : [`Assunto: ${s.subject}`]),
      ...(s.meetingUrl ? [`Link da reunião: ${s.meetingUrl}`] : []),
      ...(s.sourceUrl ? [`Conversa: ${s.sourceUrl}`] : []),
    ]
      .filter(Boolean)
      .join('\n');
    const recruiterFields = {
      ...(s.recruiterName ? { recruiterName: s.recruiterName } : {}),
      ...(s.recruiterAgency ? { recruiterAgency: s.recruiterAgency } : {}),
      ...(s.viaHunter ? { viaHunter: true } : {}),
    };

    const target = s.matchedTrackedJobId ? jobs.find((j) => j.id === s.matchedTrackedJobId) : undefined;
    if (target) {
      onUpdateJob({
        ...target,
        stage: 'Interview',
        closedSubStatus: undefined,
        followUpDate: startIso || target.followUpDate,
        notes: target.notes ? `${target.notes}\n\n${noteLines}` : noteLines,
        ...recruiterFields,
      });
      return target.company;
    }
    const nowIso = new Date().toISOString();
    onAddJob({
      id: `track-int-${Date.now()}`,
      title: s.roleTitle || (isDm ? 'Vaga a confirmar' : s.subject.slice(0, 120)),
      company: s.company,
      location: 'A confirmar',
      salary: 'Não informado',
      atsType: 'Other',
      language: 'pt-BR',
      url: s.sourceUrl,
      description: s.snippet || s.subject,
      stage: 'Interview',
      createdAt: nowIso,
      followUpDate: startIso,
      notes: noteLines,
      ...recruiterFields,
    });
    return s.company;
  };

  const handleApprove = async (s: InterviewSuggestion, withCalendar: boolean) => {
    setError(null);
    setNotice(null);
    setBusyId(s.id);
    try {
      const slotValue = slotEdits[s.id] ?? isoToLocalInput(s.proposedStartIso);
      const range = localInputToRange(slotValue);
      let calendarEventLink: string | undefined;

      if (withCalendar) {
        if (!range) {
          setError('Defina a data e o horário da entrevista antes de criar o evento na Agenda.');
          return;
        }
        const calParams = {
          title: `Entrevista — ${s.company}${s.roleTitle ? ` (${s.roleTitle})` : ''}`,
          startIso: range.startIso,
          endIso: range.endIso,
          description: [
            s.interviewTypeLabel || 'Entrevista',
            s.channel === 'linkedin_dm'
              ? `Combinado no LinkedIn com ${s.recruiterName || 'recrutador(a)'}${s.recruiterAgency ? ` (${s.recruiterAgency})` : ''}`
              : `De: ${s.fromEmail}`,
            s.channel === 'linkedin_dm' ? '' : `Assunto: ${s.subject}`,
            s.meetingUrl ? `Link: ${s.meetingUrl}` : '',
            '',
            'Criado pelo VagaPilot após sua aprovação.',
          ]
            .filter(Boolean)
            .join('\n'),
          location: s.meetingUrl,
          timezone: TZ_NAME,
        };
        let token = gmailAccessToken || null;
        if (!token && onConnectGoogle) token = await onConnectGoogle();
        if (token) {
          try {
            const created = await createGoogleCalendarEvent(token, calParams);
            calendarEventLink = created.htmlLink;
          } catch {
            // Zero-Dead-End: fall back to pre-filled template so the user can still save in 1 click
            window.open(buildGoogleCalendarTemplateUrl(calParams), '_blank', 'noopener,noreferrer');
          }
        } else {
          window.open(buildGoogleCalendarTemplateUrl(calParams), '_blank', 'noopener,noreferrer');
        }
      }

      const company = applyInterviewToTracker(s, range?.startIso);
      const next = await decideInterviewSuggestionApi({
        id: s.id,
        decision: 'approved',
        calendarEventLink,
        proposedStartIso: range?.startIso,
        proposedEndIso: range?.endIso,
      });
      setStore(next);
      setNotice(
        calendarEventLink
          ? `${company} movida para Entrevista e evento criado no Google Agenda.`
          : withCalendar
            ? `${company} movida para Entrevista. Confirme o evento na aba do Google Agenda que abrimos.`
            : `${company} movida para Entrevista.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao aprovar convite.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (s: InterviewSuggestion) => {
    setError(null);
    setBusyId(s.id);
    try {
      setStore(await decideInterviewSuggestionApi({ id: s.id, decision: 'dismissed' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ignorar convite.');
    } finally {
      setBusyId(null);
    }
  };

  const lastScanLabel = store?.lastScanAt
    ? `Última verificação: ${formatPtDateTime(store.lastScanAt)} (${store.lastScanSource === 'automation' ? 'automação' : 'manual'})`
    : 'Ainda não verificado';

  return (
    <section
      data-testid="interview-suggestions-panel"
      aria-labelledby="interview-radar-title"
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="interview-radar-title"
            className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2"
          >
            <CalendarCheck className="w-4 h-4 text-emerald-500" />
            Radar de Entrevistas (Gmail e LinkedIn → Agenda)
            {pending.length > 0 && (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                {pending.length} pendente{pending.length > 1 ? 's' : ''}
              </span>
            )}
          </h2>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Verificação automática diária às 23:00 · {lastScanLabel}. Nada é movido ou agendado sem a sua aprovação.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="paste-conversation-toggle-btn"
          onClick={() => setPasteOpen((v) => !v)}
          aria-expanded={pasteOpen}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <MessageSquareText className="w-3.5 h-3.5" /> Colar conversa do LinkedIn
        </button>
        <button
          type="button"
          data-testid="scan-gmail-interviews-btn"
          onClick={handleScan}
          disabled={scanning}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MailSearch className="w-3.5 h-3.5" />}
          {scanning ? 'Verificando…' : 'Verificar Gmail agora'}
        </button>
        </div>
      </div>

      {pasteOpen && (
        <div data-testid="paste-conversation-box" className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2">
          <label htmlFor="paste-conversation-text" className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
            Cole a conversa inteira (no LinkedIn: selecione as mensagens e copie). A leitura é local, sem IA.
          </label>
          <textarea
            id="paste-conversation-text"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={6}
            maxLength={20000}
            placeholder={'Ex.: Fulana sent the following message at 4:18 PM\nVc tem disponibilidade para conversarmos amanhã às 15:30h?'}
            className="w-full px-2 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="detect-conversation-btn"
              onClick={handleDetectConversation}
              disabled={pasteBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {pasteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarCheck className="w-3.5 h-3.5" />}
              {pasteBusy ? 'Analisando…' : 'Detectar entrevista'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPasteOpen(false);
                setPasteText('');
              }}
              className="px-3 py-1.5 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 text-xs rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-3 py-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 min-w-0">{error}</span>
          {onConnectGoogle && (
            <button
              type="button"
              onClick={async () => {
                const t = await onConnectGoogle();
                if (t) setError(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/40 hover:bg-rose-500/10 font-medium"
            >
              <RefreshCw className="w-3 h-3" /> Conectar Google
            </button>
          )}
        </div>
      )}
      {notice && !error && (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      )}

      {pending.length === 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Nenhum convite de entrevista pendente. Quando um recrutador enviar um convite, ele aparece aqui para você aprovar em 1 clique.
        </p>
      ) : (
        <ul className="space-y-2">
          {pending.map((s) => {
            const slotValue = slotEdits[s.id] ?? isoToLocalInput(s.proposedStartIso);
            const busy = busyId === s.id;
            return (
              <li
                key={s.id}
                data-testid="interview-suggestion-card"
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                      {s.company}
                      {s.roleTitle && (
                        <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {s.roleTitle}</span>
                      )}
                    </p>
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 break-words">{s.subject}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {s.channel === 'linkedin_dm' ? (
                        <>
                          LinkedIn · {s.recruiterName || 'recrutador(a)'}
                          {s.recruiterAgency ? ` (${s.recruiterAgency})` : ''}
                          {s.viaHunter ? ' · hunter' : ''} · proposta em {formatPtDateTime(s.receivedAt)}
                          {s.sourceUrl && (
                            <>
                              {' · '}
                              <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                                abrir conversa
                              </a>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          {s.fromName ? `${s.fromName} · ` : ''}
                          {s.fromEmail} · recebido em {formatPtDateTime(s.receivedAt)}
                        </>
                      )}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                      s.confidence === 'high'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {s.confidence === 'high' ? 'Alta confiança' : 'Confira antes'}
                  </span>
                </div>

                {s.snippet && (
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-2">{s.snippet}</p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5">
                    Data e hora:
                    <input
                      type="datetime-local"
                      value={slotValue}
                      onChange={(e) => setSlotEdits((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      aria-label={`Data e hora da entrevista com ${s.company}`}
                      className="px-2 py-1 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                  </label>
                  {!slotValue && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      Horário não encontrado na mensagem. Preencha para agendar.
                    </span>
                  )}
                  {s.meetingUrl && (
                    <a
                      href={s.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:underline"
                    >
                      <Video className="w-3 h-3" /> Link da reunião <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {s.calendarConflictWarning && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> {s.calendarConflictWarning}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="approve-interview-btn"
                    disabled={busy}
                    onClick={() => handleApprove(s, true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
                    Aprovar: Entrevista + Google Agenda
                  </button>
                  <button
                    type="button"
                    data-testid="approve-interview-tracker-only-btn"
                    disabled={busy}
                    onClick={() => handleApprove(s, false)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" /> Só mover para Entrevista
                  </button>
                  <button
                    type="button"
                    data-testid="dismiss-interview-btn"
                    disabled={busy}
                    onClick={() => handleDismiss(s)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <X className="w-3.5 h-3.5" /> Ignorar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
