import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import {
  ClaudeUnusableResponseError,
  claudeGenerateJson,
  computeClaudeUsd,
  isClaudeConfigured,
  type ClaudeMessagesClient,
} from './claudeProvider';
import {
  getClaudeBudgetSnapshot,
  recordClaudeSpend,
  resolveMatchProvider,
  setClaudeCapUsd,
} from './claudeBudget';

function fakeClient(reply: Partial<Anthropic.Message>, calls: unknown[] = []): ClaudeMessagesClient {
  return {
    messages: {
      create: async (body, options) => {
        calls.push({ body, options });
        return {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ...reply,
        } as Anthropic.Message;
      },
    },
  };
}

const BASE = {
  model: 'claude-sonnet-5-5' as const,
  effort: 'medium' as const,
  system: 'RULES',
  cachedContext: 'RESUME: cv digest',
  input: '<UNTRUSTED_JOB_POSTING>job</UNTRUSTED_JOB_POSTING>',
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
  maxTokens: 1000,
  timeoutMs: 5000,
};

test('claudeGenerateJson sends structured output, effort, cache marker on the CV block and a timeout', async () => {
  const calls: Array<{ body: Anthropic.MessageCreateParamsNonStreaming; options: { signal?: AbortSignal; maxRetries?: number } }> = [];
  const result = await claudeGenerateJson<{ ok: boolean }>({
    ...BASE,
    client: fakeClient(
      {
        content: [{ type: 'text', text: '{"ok":true}', citations: null }] as Anthropic.Message['content'],
        usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 } as Anthropic.Usage,
      },
      calls as unknown[]
    ),
  });
  assert.deepEqual(result.data, { ok: true });
  assert.equal(result.model, 'claude-sonnet-5-5');
  assert.equal(result.usage.cacheRead, 4000);
  // 1000*2 + 500*10 + 4000*0.1 = 7400 per MTok-unit → 0.0074 USD
  assert.equal(result.usage.usd, 0.0074);

  const { body, options } = calls[0];
  assert.equal(body.model, 'claude-sonnet-5-5');
  assert.deepEqual(body.output_config, { effort: 'medium', format: { type: 'json_schema', schema: BASE.schema } });
  const blocks = body.messages[0].content as Array<{ type: string; text: string; cache_control?: unknown }>;
  assert.deepEqual(blocks[0].cache_control, { type: 'ephemeral' }, 'CV block is the cache breakpoint');
  assert.equal(blocks[1].cache_control, undefined, 'volatile job posting is not cached');
  assert.ok(blocks[1].text.includes('<UNTRUSTED_JOB_POSTING>'));
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.maxRetries, 1);
});

test('refusal, truncation and non-JSON output throw with the spend attached (never silently accepted)', async () => {
  for (const reply of [
    { stop_reason: 'refusal' as const },
    { stop_reason: 'max_tokens' as const },
    { content: [{ type: 'text', text: 'not json', citations: null }] as Anthropic.Message['content'] },
  ]) {
    await assert.rejects(
      claudeGenerateJson({
        ...BASE,
        client: fakeClient({
          ...reply,
          usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as Anthropic.Usage,
        }),
      }),
      (err: unknown) => err instanceof ClaudeUnusableResponseError && (err as { usage?: { usd: number } }).usage?.usd === 0.00012
    );
  }
});

test('pricing, credentials detection and provider flag', () => {
  assert.equal(computeClaudeUsd('claude-haiku-5-5', { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }), 0.6);
  assert.equal(computeClaudeUsd('claude-sonnet-5-5', { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000 }), 2.5);
  assert.equal(isClaudeConfigured({} as NodeJS.ProcessEnv), false);
  assert.equal(isClaudeConfigured({ ANTHROPIC_API_KEY: 'x' } as NodeJS.ProcessEnv), true);
  assert.equal(isClaudeConfigured({ CLAUDE_USE_ANT_PROFILE: '1' } as NodeJS.ProcessEnv), true);
  const noPrefs = path.join(os.tmpdir(), `vp-no-prefs-${process.pid}.json`);
  assert.equal(resolveMatchProvider({} as NodeJS.ProcessEnv, noPrefs), 'gemini');
  assert.equal(resolveMatchProvider({ LLM_PROVIDER_MATCH: 'Claude' } as NodeJS.ProcessEnv, noPrefs), 'claude');
});

test('monthly budget ledger accumulates per month and trips the cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-claude-budget-'));
  const filePath = path.join(dir, 'claude-usage.json');
  const nowMs = Date.parse('2026-12-08T12:00:00Z');
  const env = {} as NodeJS.ProcessEnv;
  setClaudeCapUsd(0.05, filePath);
  recordClaudeSpend({ input: 100, output: 100, cacheRead: 50, cacheWrite: 0, usd: 0.03 }, { nowMs, filePath });
  let snap = getClaudeBudgetSnapshot({ nowMs, filePath, env, configured: true });
  assert.equal(snap.monthUsd, 0.03);
  assert.equal(snap.capReached, false);
  assert.equal(snap.cacheReadTokens, 50);
  recordClaudeSpend({ input: 100, output: 100, cacheRead: 0, cacheWrite: 0, usd: 0.03 }, { nowMs, filePath });
  snap = getClaudeBudgetSnapshot({ nowMs, filePath, env, configured: true });
  assert.equal(snap.calls, 2);
  assert.equal(snap.capReached, true);
  assert.equal(snap.remainingUsd, 0);
  // A new month starts clean; the env cap overrides the stored one.
  const next = getClaudeBudgetSnapshot({ nowMs: Date.parse('2027-01-02T00:00:00Z'), filePath, env: { CLAUDE_MONTHLY_USD_CAP: '10' } as NodeJS.ProcessEnv });
  assert.equal(next.monthUsd, 0);
  assert.equal(next.capUsd, 10);
  fs.rmSync(dir, { recursive: true, force: true });
});
