import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTokenUsageSnapshot,
  recordGeminiUsage,
  resolveActionFromRoute,
  tokenContext,
} from './tokenTracker';

test('tokenTracker: resolves route names accurately including Deep (default) vs Fast Match', () => {
  assert.equal(resolveActionFromRoute('/match').actionKey, 'match_deep');
  assert.equal(resolveActionFromRoute('/match', { mode: 'deep' }).actionKey, 'match_deep');
  assert.equal(resolveActionFromRoute('/match', { mode: 'fast' }).actionKey, 'match_fast');
  assert.equal(resolveActionFromRoute('/autofill').actionKey, 'autofill_ai');
  assert.equal(resolveActionFromRoute('/linkedin-organic').actionKey, 'linkedin_organic');
});

test('tokenTracker: records usageMetadata with AsyncLocalStorage action context', () => {
  const before = getTokenUsageSnapshot().today.totalTokens;
  const ev = tokenContext.run(
    { actionKey: 'unit_test_action', actionLabel: 'Teste Unitário IA' },
    () =>
      recordGeminiUsage({
        model: 'gemini-3.1-flash-lite',
        usageMetadata: {
          promptTokenCount: 1000,
          candidatesTokenCount: 400,
          thoughtsTokenCount: 100,
          totalTokenCount: 1500,
        },
      })
  );
  assert.ok(ev);
  assert.equal(ev.totalTokens, 1500);
  assert.equal(ev.actionKey, 'unit_test_action');
  const after = getTokenUsageSnapshot();
  assert.ok(after.today.totalTokens >= before + 1500);
  assert.ok(after.week.totalTokens >= after.today.totalTokens);
  assert.ok(after.month.totalTokens >= after.today.totalTokens);
  assert.ok(after.budget.weeklyTokenLimit >= 25_000);
  assert.ok(typeof after.budget.remainingWeek === 'number');
  assert.ok(typeof after.budget.percentUsedWeek === 'number');
  assert.ok(after.estimates.some((e) => e.actionKey === 'match_deep'));
});
