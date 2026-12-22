import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runNodeTool, trimOutput, unitTestArgs } from './runTool';

const base = { cwd: process.cwd(), timeoutMs: 10_000, nextStep: 'Start the app with "npm run dev".' };

test('runNodeTool: returns the output of a script that works', () => {
  const r = runNodeTool({ ...base, args: ['-e', 'console.log("fine")'] });
  assert.equal(r.ok, true);
  assert.equal(r.text.trim(), 'fine');
});

test('runNodeTool: a script that never ends is stopped and the answer says so', () => {
  const started = Date.now();
  const r = runNodeTool({ ...base, timeoutMs: 700, args: ['-e', 'console.log("step 1"); setInterval(() => {}, 1000)'] });
  assert.ok(Date.now() - started < 8_000);
  assert.equal(r.ok, false);
  assert.match(r.text, /did not finish in 0\.7 s/);
  assert.match(r.text, /step 1/);
  assert.match(r.text, /npm run dev/);
});

test('runNodeTool: a failure carries the exit code, both streams and the next step', () => {
  const r = runNodeTool({ ...base, args: ['-e', 'console.log("out"); console.error("boom"); process.exit(3)'] });
  assert.equal(r.ok, false);
  assert.match(r.text, /exit code 3/);
  assert.match(r.text, /out/);
  assert.match(r.text, /boom/);
  assert.match(r.text, /Next step: Start the app/);
});

test('trimOutput: keeps the start and the end of a long output and says what was cut', () => {
  const long = `START${'x'.repeat(50_000)}END`;
  const t = trimOutput(long, 2_000);
  assert.ok(t.length < 2_200);
  assert.ok(t.startsWith('START') && t.endsWith('END'));
  assert.match(t, /48\d{3} characters cut/);
  assert.equal(trimOutput('short', 2_000), 'short');
});

test('unitTestArgs: runs the package.json suite with node itself, so it also starts on Windows', () => {
  const args = unitTestArgs(JSON.stringify({ scripts: { test: 'tsx --test a.test.ts b.test.ts' } }));
  assert.match(args[0].replace(/\\/g, '/'), /node_modules\/tsx\/dist\/cli\.mjs$/);
  assert.deepEqual(args.slice(1), ['--test', 'a.test.ts', 'b.test.ts']);
  assert.throws(() => unitTestArgs(JSON.stringify({ scripts: { test: 'vitest run' } })), /tsx/);
  assert.ok(unitTestArgs(fs.readFileSync('package.json', 'utf8')).includes('mcp/runTool.test.ts'));
});
