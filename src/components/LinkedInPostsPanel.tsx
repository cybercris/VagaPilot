import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  ClipboardCopy,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  Search,
  X,
} from 'lucide-react';
import type { ResumeProfile } from '../core/types';
import type { AppLocale } from '../core/i18n';
import {
  buildLinkedInContentSearchUrl,
  buildPostSearchQueries,
  type LinkedInPostsStore,
  type PostBucket,
  type TriagedPost,
} from '../core/linkedinPostTriage';
import { PostSignalsNote } from './PostSignalsNote';
import { dismissLinkedInPostApi, fetchLinkedInPostsApi, triageLinkedInPostsApi } from '../core/geminiService';

type TrackedLite = { id?: string; url?: string; notes?: string; title: string; company: string };

interface LinkedInPostsPanelProps {
  activeResume: ResumeProfile;
  locale?: AppLocale;
  trackedJobs?: TrackedLite[];
  onRouteToEmailApply: (post: TriagedPost) => void;
  onSaveToTracker: (post: TriagedPost) => void;
}

const BUCKETS: Array<{ id: Exclude<PostBucket, 'not_job'>; pt: string; en: string }> = [
  { id: 'email', pt: 'E-mail', en: 'Email' },
  { id: 'form', pt: 'Formulário', en: 'Form' },
  { id: 'dm', pt: 'Mensagem (DM)', en: 'DM' },
  { id: 'review', pt: 'Revisar', en: 'Review' },
];

const SAVED_POSTS_URL = 'https://www.linkedin.com/my-items/saved-posts/';

export function LinkedInPostsPanel({
  activeResume,
  locale = 'pt-BR',
  trackedJobs = [],
  onRouteToEmailApply,
  onSaveToTracker,
}: LinkedInPostsPanelProps) {
  const isPt = locale === 'pt-BR';
  const [store, setStore] = useState<LinkedInPostsStore | null>(null);
  const [bucket, setBucket] = useState<Exclude<PostBucket, 'not_job'>>('email');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Deep link from the extension's LinkedIn safe-mode card opens the paste box directly.
  const [pasteOpen, setPasteOpen] = useState(() => typeof window !== 'undefined' && window.location.hash === '#linkedin-posts-paste');
  const [pasteText, setPasteText] = useState('');
  const [pasteBusy, setPasteBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStore(await fetchLinkedInPostsApi());
    } catch (err) {
      setError(err instanceof Error ? err.message : isPt ? 'Falha ao carregar os posts.' : 'Failed to load posts.');
    }
  }, [isPt]);

  useEffect(() => {
    void load();
  }, [load]);

  const queries = useMemo(() => buildPostSearchQueries(activeResume), [activeResume]);
  const items = store?.items || [];
  const counts = useMemo(() => {
    const c: Record<string, number> = { email: 0, form: 0, dm: 0, review: 0 };
    for (const it of items) if (it.bucket in c) c[it.bucket] += 1;
    return c;
  }, [items]);
  const visible = items.filter((it) => it.bucket === bucket);

  const handleDismiss = async (post: TriagedPost) => {
    setBusyId(post.id);
    setError(null);
    try {
      setStore(await dismissLinkedInPostApi(post.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ignorar o post.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyDm = async (post: TriagedPost) => {
    if (!post.dmDraft) return;
    try {
      await navigator.clipboard.writeText(post.dmDraft);
      setCopiedId(post.id);
      window.setTimeout(() => setCopiedId((v) => (v === post.id ? null : v)), 2500);
    } catch {
      setError(isPt ? 'Não consegui copiar. Selecione o texto da mensagem e copie manualmente.' : 'Copy failed. Select the message text and copy it manually.');
    }
  };

  const handlePaste = async () => {
    setError(null);
    setNotice(null);
    const chunks = pasteText
      .split(/\n\s*-{3,}\s*\n/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 30);
    if (chunks.length === 0) {
      setError(isPt ? 'Cole o texto de pelo menos um post (separe vários com uma linha "---").' : 'Paste at least one post (separate several with a "---" line).');
      return;
    }
    setPasteBusy(true);
    try {
      const { store: next, result } = await triageLinkedInPostsApi({
        posts: chunks.map((text) => ({ text, links: text.match(/https?:\/\/\S+/g) || [] })),
        source: 'paste',
        trackedJobs: trackedJobs.filter((j) => j.id).map((j) => ({ id: j.id as string, url: j.url, notes: j.notes, title: j.title, company: j.company })),
        candidate: { name: activeResume.basics?.fullName, headline: activeResume.basics?.headline },
      });
      setStore(next);
      setNotice(
        isPt
          ? `${result.kept} post(s) de vaga triados · ${result.droppedNotJob} sem vaga · ${result.droppedTooOld} antigos demais.`
          : `${result.kept} job post(s) triaged · ${result.droppedNotJob} not jobs · ${result.droppedTooOld} too old.`
      );
      if (result.kept > 0) {
        const first = (['email', 'form', 'dm', 'review'] as const).find((b) => result.counts[b] > 0);
        if (first) setBucket(first);
        setPasteText('');
        setPasteOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao analisar os posts.');
    } finally {
      setPasteBusy(false);
    }
  };

  const ageLabel = (p: TriagedPost) =>
    p.ageDays === undefined ? '' : p.ageDays === 0 ? (isPt ? 'hoje' : 'today') : isPt ? `há ${p.ageDays}d` : `${p.ageDays}d ago`;
  const sourceLabel = (p: TriagedPost) =>
    p.source === 'automation'
      ? isPt ? 'busca 07:00' : '07:00 search'
      : p.source === 'saved_posts'
        ? isPt ? 'salvos' : 'saved'
        : p.source === 'search_tab'
          ? isPt ? 'busca no LinkedIn' : 'LinkedIn search'
          : isPt ? 'colado' : 'pasted';

  return (
    <section
      data-testid="linkedin-posts-panel"
      aria-labelledby="linkedin-posts-title"
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3"
    >
      <div className="space-y-1">
        <h2 id="linkedin-posts-title" className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          {isPt ? 'Posts do LinkedIn' : 'LinkedIn posts'}
        </h2>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {isPt
            ? 'Vagas publicadas em posts, separadas pelo que pedem: e-mail, formulário ou mensagem. Abra a busca no LinkedIn, copie o post (com os comentários, se quiser) e cole aqui. O VagaPilot nunca lê nem mexe no LinkedIn, e nada é enviado sem o seu clique.'
            : 'Jobs shared in posts, sorted by what they ask for: email, form or message. Open the search on LinkedIn, copy the post (comments included, if you like) and paste it here. VagaPilot never reads or touches LinkedIn, and nothing is sent without your click.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" data-testid="linkedin-post-search-links">
        {queries.map((q) => (
          <div key={q.keywords} className="flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2 py-1">
            <Search className="w-3.5 h-3.5 text-zinc-400" aria-hidden />
            <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-200">{q.label}</span>
            <a
              href={buildLinkedInContentSearchUrl(q.keywords, 'past-24h')}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:underline"
            >
              24h
            </a>
            <a
              href={buildLinkedInContentSearchUrl(q.keywords, 'past-week')}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:underline"
            >
              {isPt ? '7 dias' : '7 days'}
            </a>
          </div>
        ))}
        <a
          href={SAVED_POSTS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <Bookmark className="w-3.5 h-3.5" /> {isPt ? 'Meus posts salvos' : 'My saved posts'}
        </a>
        <button
          type="button"
          data-testid="linkedin-posts-paste-toggle"
          onClick={() => setPasteOpen((v) => !v)}
          aria-expanded={pasteOpen}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <FileText className="w-3.5 h-3.5" /> {isPt ? 'Colar posts' : 'Paste posts'}
        </button>
      </div>

      {pasteOpen && (
        <div className="space-y-2">
          <label htmlFor="linkedin-posts-paste" className="text-[11px] text-zinc-600 dark:text-zinc-300">
            {isPt ? 'Cole o texto de um ou mais posts (separe com uma linha "---"). Se incluir os comentários, o VagaPilot resume o que as pessoas dizem do salário e da empresa. Leitura local, sem IA.' : 'Paste one or more posts (separate with a "---" line). Include the comments and VagaPilot sums up what people say about pay and the company. Local reading, no AI.'}
          </label>
          <textarea
            id="linkedin-posts-paste"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={5}
            maxLength={30000}
            className="w-full px-2 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
          />
          <button
            type="button"
            data-testid="linkedin-posts-paste-submit"
            onClick={() => void handlePaste()}
            disabled={pasteBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60"
          >
            {pasteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            {isPt ? 'Triar posts' : 'Triage posts'}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 min-w-0">{error}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              void load();
            }}
            className="px-2 py-1 rounded-md border border-rose-500/40 hover:bg-rose-500/10 font-medium"
          >
            {isPt ? 'Tentar de novo' : 'Retry'}
          </button>
        </div>
      )}
      {notice && !error && (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      )}

      <div role="tablist" aria-label={isPt ? 'Tipo de candidatura' : 'Application type'} className="flex flex-wrap gap-1">
        {BUCKETS.map((b) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            aria-selected={bucket === b.id}
            data-testid={`linkedin-posts-bucket-${b.id}`}
            onClick={() => setBucket(b.id)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium ${
              bucket === b.id
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {isPt ? b.pt : b.en} ({counts[b.id] || 0})
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {items.length === 0
            ? isPt
              ? 'Nenhum post ainda. Abra uma das buscas acima (ou seus salvos), copie o texto do post e clique em "Colar posts".'
              : 'No posts yet. Open one of the searches above (or your saved posts), copy the post text and click "Paste posts".'
            : isPt
              ? 'Nenhum post neste tipo.'
              : 'No posts of this type.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((p) => (
            <li key={p.id} data-testid="linkedin-post-card" className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40 p-3 space-y-1.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {p.roleTitle || (isPt ? 'Vaga em post' : 'Job post')}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {[p.authorName, ageLabel(p), sourceLabel(p), p.language === 'en' ? 'EN' : 'PT'].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {p.duplicateOfTrackedJobId && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                    {isPt ? 'Já está nas candidaturas' : 'Already tracked'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-3 whitespace-pre-line">{p.text}</p>
              <PostSignalsNote signals={p.signals} isPt={isPt} />
              {p.bucket === 'dm' && p.dmDraft && (
                <p className="text-[11px] rounded-md bg-sky-500/10 text-sky-800 dark:text-sky-200 px-2 py-1.5">{p.dmDraft}</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {p.bucket === 'email' && (
                  <button
                    type="button"
                    data-testid="linkedin-post-email-btn"
                    onClick={() => onRouteToEmailApply(p)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <Mail className="w-3.5 h-3.5" /> {isPt ? `Preparar e-mail para ${p.emails[0]}` : `Prepare email to ${p.emails[0]}`}
                  </button>
                )}
                {p.bucket === 'form' && p.formUrls[0] && (
                  <a
                    href={p.formUrls[0]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> {isPt ? 'Abrir formulário' : 'Open form'}
                  </a>
                )}
                {p.bucket === 'dm' && (
                  <button
                    type="button"
                    onClick={() => void handleCopyDm(p)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    {copiedId === p.id ? (isPt ? 'Copiado!' : 'Copied!') : isPt ? 'Copiar mensagem' : 'Copy message'}
                  </button>
                )}
                {(p.authorProfileUrl || p.url) && (
                  <a
                    href={p.bucket === 'dm' && p.authorProfileUrl ? p.authorProfileUrl : p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {p.bucket === 'dm' && p.authorProfileUrl ? <MessageCircle className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    {p.bucket === 'dm' && p.authorProfileUrl ? (isPt ? 'Abrir perfil' : 'Open profile') : isPt ? 'Abrir post' : 'Open post'}
                  </a>
                )}
                {!p.duplicateOfTrackedJobId && (
                  <button
                    type="button"
                    onClick={() => onSaveToTracker(p)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Bookmark className="w-3.5 h-3.5" /> {isPt ? 'Salvar' : 'Save'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => void handleDismiss(p)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60"
                >
                  <X className="w-3.5 h-3.5" /> {isPt ? 'Ignorar' : 'Dismiss'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
