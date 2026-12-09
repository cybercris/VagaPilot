import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { describePostSignals, type PostSignals } from '../core/postSignals';

interface PostSignalsNoteProps {
  signals?: Pick<PostSignals, 'salary' | 'community'>;
  isPt: boolean;
  /** Show up to 3 short comment quotes. */
  showQuotes?: boolean;
}

/** Salary-vs-market and community feedback for a pasted job post (0 tokens, local parsing). */
export function PostSignalsNote({ signals, isPt, showQuotes = true }: PostSignalsNoteProps) {
  if (!signals) return null;
  const lines = describePostSignals(signals, isPt);
  if (lines.length === 0) return null;
  const quotes = showQuotes ? (signals.community?.quotes || []).slice(0, 3) : [];
  return (
    <div data-testid="post-signals-note" className="space-y-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/40 px-2 py-1.5">
      {lines.map((l) => {
        const Icon = l.tone === 'warn' ? AlertTriangle : l.tone === 'ok' ? CheckCircle2 : Info;
        const color =
          l.tone === 'warn'
            ? 'text-amber-800 dark:text-amber-300'
            : l.tone === 'ok'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-zinc-600 dark:text-zinc-300';
        return (
          <p key={l.text} className={`flex items-start gap-1.5 text-[11px] ${color}`}>
            <Icon className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
            <span>{l.text}</span>
          </p>
        );
      })}
      {quotes.length > 0 && (
        <ul className="pl-5 space-y-0.5" aria-label={isPt ? 'Trechos dos comentários' : 'Comment excerpts'}>
          {quotes.map((q) => (
            <li key={q.text} className="text-[11px] italic text-zinc-500 dark:text-zinc-400">
              “{q.text}”
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
