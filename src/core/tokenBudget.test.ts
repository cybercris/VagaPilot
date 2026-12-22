import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The tracker stores data/token-usage.json under the working directory: use a throwaway one,
// so this test never touches the real usage history or limits.
const home = process.cwd();
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'vagapilot-budget-'));
process.chdir(sandbox);
const tracker = await import('./tokenTracker');
test.after(() => {
  process.chdir(home);
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const spend = (totalTokenCount: number) =>
  tracker.recordGeminiUsage({ model: 'gemini-3.1-flash-lite', usageMetadata: { totalTokenCount } });

test('token budget: a call is allowed until the limit and blocked from there on', () => {
  tracker.updateTokenBudget({ dailyTokenLimit: 10_000 });
  spend(9_999);
  assert.doesNotThrow(() => tracker.assertWithinTokenBudget());
  spend(1);
  assert.throws(
    () => tracker.assertWithinTokenBudget(),
    (err: unknown) => {
      assert.ok(err instanceof tracker.TokenBudgetExceededError);
      assert.equal(err.period, 'daily');
      // "cota" is what sends /api/ai/match to its deterministic local fallback.
      assert.match(err.message, /cota diária/i);
      return true;
    }
  );
});

test('token budget: weekly and monthly limits also block', () => {
  tracker.updateTokenBudget({ resetStats: true, dailyTokenLimit: 1_000_000, weeklyTokenLimit: 25_000 });
  spend(25_000);
  assert.throws(() => tracker.assertWithinTokenBudget(), /cota semanal/i);
  tracker.updateTokenBudget({ resetStats: true, weeklyTokenLimit: 1_000_000, monthlyTokenLimit: 50_000 });
  spend(50_000);
  assert.throws(() => tracker.assertWithinTokenBudget(), /cota mensal/i);
});

test('token usage: records latency and the model a fallback replaced', () => {
  const ev = tracker.recordGeminiUsage({
    model: 'gemini-3.1-flash-lite',
    usageMetadata: { totalTokenCount: 10 },
    latencyMs: 1234.6,
    fallbackFrom: 'gemini-3.5-flash',
  });
  assert.equal(ev?.latencyMs, 1235);
  assert.equal(ev?.fallbackFrom, 'gemini-3.5-flash');
  assert.equal(tracker.getTokenUsageSnapshot().recentEvents[0].latencyMs, 1235);
});
