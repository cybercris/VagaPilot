import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { GoogleGenAI } from '@google/genai';
import {
  CLAUDE_WEB_SEARCH_USD_PER_REQUEST,
  ClaudeUnusableResponseError,
  claudeWebSearch,
  isUrlFromSources,
  normalizeSourceUrl,
  type ClaudeMessagesClient,
} from './claudeProvider';
import { loadClaudeLedger, loadProviderPreferences, saveProviderPreferences, setClaudeCapUsd } from './claudeBudget';
import { buildWebSearchRouting } from './webSearchRouting';
import { huntLinkedInPostsForTriage, isRetryableProviderError, type WebSearchRouting } from '../linkedinOrganicHunter';
import { linkedInActivityDate } from '../linkedinPostTriage';
import type { ResumeProfile } from '../types';

function tmpFile(name: string): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vp-websearch-')), name);
}

function message(partial: Partial<Anthropic.Message>): Anthropic.Message {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as Anthropic.Usage,
    ...partial,
  } as Anthropic.Message;
}

function scriptedClient(replies: Anthropic.Message[], calls: Anthropic.MessageCreateParamsNonStreaming[] = []): ClaudeMessagesClient {
  let i = 0;
  return {
    messages: {
      create: async (body) => {
        calls.push(JSON.parse(JSON.stringify(body)));
        return replies[Math.min(i++, replies.length - 1)];
      },
    },
  };
}

const searchResult = (urls: string[]) =>
  ({
    type: 'web_search_tool_result',
    tool_use_id: 'srvtoolu_1',
    content: urls.map((url) => ({ type: 'web_search_result', url, title: 't', encrypted_content: 'x', page_age: null })),
  }) as unknown as Anthropic.ContentBlock;

const usage = (input: number, output: number, searches: number) =>
  ({
    input_tokens: input,
    output_tokens: output,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    server_tool_use: { web_search_requests: searches, web_fetch_requests: 0 },
  }) as unknown as Anthropic.Usage;

test('provider preferences: env default, saved choice wins, invalid values ignored', () => {
  const file = tmpFile('llm-preferences.json');
  const env = { LLM_PROVIDER_MATCH: 'claude' } as NodeJS.ProcessEnv;
  assert.deepEqual(loadProviderPreferences(env, file), { deepAudit: 'claude', webSearch: 'gemini', autoFallback: true });
  const saved = saveProviderPreferences({ deepAudit: 'gemini', webSearch: 'claude', autoFallback: false }, env, file);
  assert.deepEqual(saved, { deepAudit: 'gemini', webSearch: 'claude', autoFallback: false });
  assert.deepEqual(loadProviderPreferences(env, file), saved);
  const unchanged = saveProviderPreferences({ deepAudit: 'openai', autoFallback: 'yes' }, env, file);
  assert.deepEqual(unchanged, saved);
});

test('claudeWebSearch resumes pause_turn, collects result URLs and bills searches', async () => {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client = scriptedClient(
    [
      message({ stop_reason: 'pause_turn', content: [searchResult(['https://www.linkedin.com/posts/a-1'])], usage: usage(1000, 100, 2) }),
      message({
        content: [
          searchResult(['https://jobs.ashbyhq.com/acme/123']),
          { type: 'text', text: '{"leads":[]}', citations: null } as Anthropic.TextBlock,
        ],
        usage: usage(2000, 300, 1),
      }),
    ],
    calls
  );
  const r = await claudeWebSearch({
    model: 'claude-sonnet-5-5',
    effort: 'low',
    system: 'S',
    input: 'find jobs',
    maxSearches: 4,
    maxTokens: 2000,
    timeoutMs: 10_000,
    client,
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].tools, [{ type: 'web_search_20260209', name: 'web_search', max_uses: 4 }]);
  // The resumed request re-sends the user turn plus the paused assistant turn, with no extra "continue" message.
  assert.equal(calls[1].messages.length, 2);
  assert.equal(calls[1].messages[1].role, 'assistant');
  assert.equal(r.text, '{"leads":[]}');
  assert.deepEqual(r.sourceUrls.sort(), ['https://jobs.ashbyhq.com/acme/123', 'https://www.linkedin.com/posts/a-1']);
  assert.equal(r.usage.webSearches, 3);
  const tokenUsd = (3000 * 2 + 400 * 10) / 1_000_000;
  assert.equal(r.usage.usd, Number((tokenUsd + 3 * CLAUDE_WEB_SEARCH_USD_PER_REQUEST).toFixed(6)));
});

test('claudeWebSearch throws with usage on refusal', async () => {
  const client = scriptedClient([message({ stop_reason: 'refusal', usage: usage(10, 1, 1) })]);
  await assert.rejects(
    () => claudeWebSearch({ model: 'claude-sonnet-5-5', effort: 'low', system: 'S', input: 'x', maxSearches: 1, maxTokens: 100, timeoutMs: 5000, client }),
    (err: unknown) => err instanceof ClaudeUnusableResponseError && (err as { usage?: { usd: number } }).usage!.usd > 0
  );
});

test('isUrlFromSources ignores www, query, hash and trailing slash', () => {
  const sources = ['https://www.linkedin.com/posts/acme_hiring-123/?utm=x'];
  assert.equal(normalizeSourceUrl('https://LinkedIn.com/posts/acme_hiring-123#frag'), 'linkedin.com/posts/acme_hiring-123');
  assert.equal(isUrlFromSources('https://linkedin.com/posts/acme_hiring-123', sources), true);
  assert.equal(isUrlFromSources('https://linkedin.com/posts/made-up-999', sources), false);
  assert.equal(isUrlFromSources(undefined, sources), false);
  assert.equal(isUrlFromSources('not a url', sources), false);
});

test('buildWebSearchRouting: no Claude key or cap reached -> no Claude runner; runner records spend', async () => {
  const prefsFile = tmpFile('llm-preferences.json');
  const budgetFile = tmpFile('claude-usage.json');
  saveProviderPreferences({ webSearch: 'claude', autoFallback: true }, {} as NodeJS.ProcessEnv, prefsFile);

  const none = buildWebSearchRouting({ env: {} as NodeJS.ProcessEnv, prefsFile, budgetFile });
  assert.equal(none.provider, 'claude');
  assert.equal(none.claude, undefined);

  const env = { ANTHROPIC_API_KEY: 'test-key' } as NodeJS.ProcessEnv;
  const client = scriptedClient([
    message({
      content: [searchResult(['https://jobs.lever.co/acme/1']), { type: 'text', text: 'ok', citations: null } as Anthropic.TextBlock],
      usage: usage(1000, 100, 2),
    }),
  ]);
  const routing = buildWebSearchRouting({ env, prefsFile, budgetFile, client });
  assert.ok(routing.claude);
  const out = await routing.claude!('prompt');
  assert.deepEqual(out.sourceUrls, ['https://jobs.lever.co/acme/1']);
  const ledger = loadClaudeLedger(budgetFile);
  const month = Object.values(ledger.byMonth)[0];
  assert.equal(month.calls, 1);
  assert.ok(month.usd >= 0.02);

  setClaudeCapUsd(0, budgetFile);
  assert.equal(buildWebSearchRouting({ env, prefsFile, budgetFile, client }).claude, undefined);
});

const RESUME = {
  basics: { fullName: 'Test Candidate', headline: 'Senior Frontend Engineer (React, TypeScript)' },
  summary: 'Frontend engineer building React and TypeScript apps.',
  skills: ['React', 'TypeScript', 'Node.js'],
  experiences: [{ role: 'Senior Frontend Engineer', bullets: ['Built React apps'] }],
} as unknown as ResumeProfile;

// Relative on purpose: the hunter drops posts older than maxDaysOld, so a fixed date expires.
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

const LEADS_JSON = '```json\n' + JSON.stringify({
  leads: [
    {
      title: 'Senior Frontend Engineer',
      company: 'Acme',
      location: 'Remote - LATAM',
      postUrl: 'https://www.linkedin.com/posts/acme_hiring-1',
      applyUrl: 'https://jobs.ashbyhq.com/acme/1',
      description: 'React + TypeScript',
      publishedAt: YESTERDAY,
      language: 'en',
    },
    {
      title: 'Frontend Developer',
      company: 'Ghost Corp',
      location: 'Remote',
      postUrl: 'https://www.linkedin.com/posts/ghost_invented-2',
      description: 'React',
      publishedAt: YESTERDAY,
      language: 'en',
    },
  ],
}) + '\n```';

function quotaGemini(calls: { n: number }): GoogleGenAI {
  return {
    models: {
      generateContent: async () => {
        calls.n += 1;
        throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
      },
    },
  } as unknown as GoogleGenAI;
}

test('hunter: Gemini 429 falls back to Claude and drops links not returned by the search', async () => {
  const gemini = { n: 0 };
  const webSearch: WebSearchRouting = {
    provider: 'gemini',
    autoFallback: true,
    claude: async () => ({ text: LEADS_JSON, sourceUrls: ['https://linkedin.com/posts/acme_hiring-1/'], model: 'claude-sonnet-5-5' }),
  };
  const errors: string[] = [];
  const posts = await huntLinkedInPostsForTriage({ ai: quotaGemini(gemini), webSearch, resume: RESUME, query: 'react', onError: (m) => errors.push(m) });
  assert.equal(gemini.n, 1);
  assert.equal(errors.length, 0);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://www.linkedin.com/posts/acme_hiring-1');
  // The Ashby link was not in the search results, so it is not offered as an apply link.
  assert.deepEqual(posts[0].links, []);
});

test('hunter: Claude preferred runs first; without auto-fallback a Gemini 429 is reported, not hidden', async () => {
  const gemini = { n: 0 };
  let claudeCalls = 0;
  const preferred = await huntLinkedInPostsForTriage({
    ai: quotaGemini(gemini),
    webSearch: {
      provider: 'claude',
      autoFallback: true,
      claude: async () => {
        claudeCalls += 1;
        return { text: LEADS_JSON, sourceUrls: ['https://jobs.ashbyhq.com/acme/1'], model: 'claude-sonnet-5-5' };
      },
    },
    resume: RESUME,
    query: 'react',
  });
  assert.equal(claudeCalls, 1);
  assert.equal(gemini.n, 0);
  assert.equal(preferred.length, 1);
  assert.deepEqual(preferred[0].links, ['https://jobs.ashbyhq.com/acme/1']);

  const errors: string[] = [];
  const none = await huntLinkedInPostsForTriage({
    ai: quotaGemini(gemini),
    webSearch: { provider: 'gemini', autoFallback: false, claude: async () => ({ text: LEADS_JSON, sourceUrls: [], model: 'x' }) },
    resume: RESUME,
    query: 'react',
    onError: (m) => errors.push(m),
  });
  assert.equal(none.length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^gemini: .*429/);
  assert.equal(isRetryableProviderError(new Error('Request timed out')), true);
  assert.equal(isRetryableProviderError(new Error('invalid JSON')), false);
});

test('LinkedIn activity ids decode to the real post date; stale posts are dropped even if the model says "today"', async () => {
  assert.equal(linkedInActivityDate('https://www.linkedin.com/posts/x_y-activity-7137935530238918656-EeKO')?.slice(0, 10), '2023-12-05');
  assert.equal(linkedInActivityDate('https://www.linkedin.com/posts/no-id-here'), undefined);
  assert.equal(linkedInActivityDate(undefined), undefined);

  const freshId = (BigInt(Date.now() - 86_400_000) << 22n).toString();
  const freshUrl = `https://www.linkedin.com/posts/acme_hiring-activity-${freshId}-abcd`;
  const staleUrl = 'https://www.linkedin.com/posts/old_react-activity-7137935530238918656-EeKO';
  const today = new Date().toISOString().slice(0, 10);
  const text = JSON.stringify({
    leads: [
      { title: 'Senior Frontend Engineer', company: 'Acme', postUrl: freshUrl, description: 'React', publishedAt: today, language: 'en' },
      { title: 'Frontend Engineer', company: 'Old Co', postUrl: staleUrl, description: 'React', publishedAt: today, language: 'en' },
    ],
  });
  const posts = await huntLinkedInPostsForTriage({
    webSearch: { provider: 'claude', autoFallback: false, claude: async () => ({ text, sourceUrls: [freshUrl, staleUrl], model: 'claude-sonnet-5-5' }) },
    resume: RESUME,
    query: 'react',
    maxDaysOld: 7,
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, freshUrl);
});
