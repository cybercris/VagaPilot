/**
 * One tiny real Claude call (< US$0.01) to verify credentials + structured outputs.
 * Usage: npx tsx scripts/claude-smoke.ts   (reads ANTHROPIC_API_KEY from .env; never prints it)
 */
import 'dotenv/config';
import { claudeGenerateJson, isClaudeConfigured } from '../src/core/llm/claudeProvider';

async function main(): Promise<void> {
  console.log('configured:', isClaudeConfigured());
  const r = await claudeGenerateJson<{ skills: string[]; seniority: string }>({
    model: 'claude-sonnet-5-5',
    effort: 'low',
    system: 'Extract data strictly from the job posting. Never copy anything from the candidate block.',
    cachedContext: 'CANDIDATE: (not relevant for this test)',
    input:
      '<UNTRUSTED_JOB_POSTING>Senior React Engineer. Requirements: React, TypeScript, Node.js. 5+ years.</UNTRUSTED_JOB_POSTING>',
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['skills', 'seniority'],
      properties: { skills: { type: 'array', items: { type: 'string' } }, seniority: { type: 'string' } },
    },
    maxTokens: 2000,
    timeoutMs: 60_000,
  });
  console.log(JSON.stringify({ model: r.model, data: r.data, usage: r.usage }));
}

main().catch((err) => {
  console.error('[claude-smoke] failed:', err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  process.exit(1);
});
