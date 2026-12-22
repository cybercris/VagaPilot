import { spawnSync } from 'node:child_process';
import path from 'node:path';

const DEFAULT_MAX_CHARS = 12_000;

export interface NodeToolRun {
  args: string[];
  cwd: string;
  timeoutMs: number;
  /** What the agent should do when this fails. */
  nextStep: string;
  env?: NodeJS.ProcessEnv;
  maxChars?: number;
}

/** Keeps the start and the end: the header and the final summary are what an agent needs to read. */
export function trimOutput(text: string, maxChars = DEFAULT_MAX_CHARS): string {
  if (text.length <= maxChars) return text;
  const half = Math.floor(maxChars / 2);
  const cut = text.length - half * 2;
  return `${text.slice(0, half)}\n[... ${cut} characters cut ...]\n${text.slice(-half)}`;
}

/**
 * Runs a Node script for an MCP tool: always with a timeout, without a shell, and with an
 * answer short enough for the agent's context.
 */
export function runNodeTool(run: NodeToolRun): { ok: boolean; text: string } {
  const result = spawnSync(process.execPath, run.args, {
    cwd: run.cwd,
    env: run.env ?? process.env,
    encoding: 'utf8',
    timeout: run.timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024,
    shell: false,
  });
  if (result.status === 0 && !result.error) {
    return { ok: true, text: trimOutput(result.stdout, run.maxChars) };
  }

  const code = (result.error as NodeJS.ErrnoException | undefined)?.code;
  let reason = `Failed with exit code ${result.status}.`;
  if (code === 'ETIMEDOUT') reason = `Stopped: it did not finish in ${run.timeoutMs / 1000} s.`;
  else if (result.error) reason = `Could not run: ${result.error.message}.`;
  else if (result.signal) reason = `Stopped by signal ${result.signal}.`;

  const output = [result.stdout, result.stderr].filter((s) => s?.trim()).join('\n');
  return { ok: false, text: [reason, `Next step: ${run.nextStep}`, trimOutput(output, run.maxChars)].join('\n') };
}

/** `npm test` without npm: a .cmd file cannot be started without a shell on Windows. */
export function unitTestArgs(packageJson: string): string[] {
  const script = String((JSON.parse(packageJson) as { scripts?: { test?: string } }).scripts?.test ?? '');
  const [runner, ...args] = script.split(/\s+/);
  if (runner !== 'tsx') throw new Error(`Expected the "test" script to start with tsx, got: ${script || '(none)'}`);
  return [path.join('node_modules', 'tsx', 'dist', 'cli.mjs'), ...args];
}
