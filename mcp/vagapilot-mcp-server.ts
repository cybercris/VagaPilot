#!/usr/bin/env tsx
/**
 * VagaPilot Local MCP Server (Model Context Protocol — JSON-RPC 2.0 over stdio)
 *
 * Exposes automated verification, QA screenshot capture, URL security validation,
 * and Chrome Side Panel extension bundling tools to Google Antigravity or any
 * MCP-compatible coding agent.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  buildChromeExtensionFiles,
  buildHiringCafeUrl,
  validatePublicJobUrl,
} from '../src/core/urlUtils.ts';
import { createSampleSeniorFullStackResume } from '../src/core/sampleData.ts';

const WORKSPACE_ROOT = process.cwd();

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: 'vagapilot_run_unit_tests',
    description:
      'Run VagaPilot TypeScript unit tests (deterministic match scoring, LGPD PII sanitizer, autofill heuristics, URL SSRF guard, and Firestore security rules invariants).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_run_qa_suite',
    description:
      'Run the full Playwright end-to-end QA agent against the running VagaPilot app, capture screenshots across all workspaces into qa-artifacts/, verify zero console errors and layout integrity, and return qa-artifacts/report.json.',
    inputSchema: {
      type: 'object',
      properties: {
        baseUrl: {
          type: 'string',
          description: 'Optional base URL (defaults to http://localhost:3000)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_validate_job_url',
    description:
      'Validate a public job posting URL against SSRF/private-network rules and generate a pre-encoded Hiring.cafe search link.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Job posting URL to validate' },
        searchQuery: {
          type: 'string',
          description: 'Optional Hiring.cafe query string (e.g., "front end")',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_build_extension_bundle',
    description:
      'Write the unpacked native Chrome Side Panel Extension v2.4 files (including bridge.js real-time CV auto-sync) directly into ./vagapilot-extension/ pointed at the given VagaPilot origin.',
    inputSchema: {
      type: 'object',
      properties: {
        origin: {
          type: 'string',
          description: 'VagaPilot backend origin (defaults to http://localhost:3000)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_sim_user_journey',
    description:
      'Simulate a real first-time Brazilian developer (Recife, PE / PT-BR) using VagaPilot v1.0 in Playwright Chrome (Auth Gate, real PDF upload, 4-tab v1.0 navigation, Explore Jobs, Email Apply, My Resumes, Applications Tracker) and capture screenshots + telemetry into public/qa-reports/user-sim/journey.json.',
    inputSchema: {
      type: 'object',
      properties: {
        baseUrl: {
          type: 'string',
          description: 'Optional base URL (defaults to http://127.0.0.1:3000)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_critique_ux_as_user',
    description:
      'Send the latest Real-User Playwright screenshots and interaction trace to an independent Gemini Vision UX Critic prompted as a skeptical first-time user, returning structured P0 blockers, P1 UX/i18n frictions, and P2 polish improvements for autonomous fixing.',
    inputSchema: {
      type: 'object',
      properties: {
        runFreshJourney: {
          type: 'boolean',
          description: 'If true, runs a fresh Playwright journey before invoking the Vision UX Critic (default: false).',
        },
        baseUrl: {
          type: 'string',
          description: 'Optional base URL (defaults to http://127.0.0.1:3000)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_security_audit',
    description:
      'Run the VagaPilot Autonomous Security Agent (secrets leak scan, SAST, Express CSRF/DNS-rebinding/headers/SSRF audit, OWASP LLM01 prompt injection boundary check, Chrome MV3 extension hardening, Firestore/LGPD invariant tests, and npm supply-chain audit) and output structured findings + score.',
    inputSchema: {
      type: 'object',
      properties: {
        strict: {
          type: 'boolean',
          description: 'If true, fails when any CRITICAL or HIGH finding exists (default: false).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_run_agent_fleet',
    description:
      'Run the complete Parallel Multi-Agent Quality Gate (Security Guardian + Dependency Guardian + TypeScript + Unit Tests + Clean-Room Black-Box QA double-click/adversarial probes) and return the unified Fleet Scorecard.',
    inputSchema: {
      type: 'object',
      properties: {
        baseUrl: {
          type: 'string',
          description: 'Optional running app URL for live Clean-Room Black-Box QA (defaults to http://127.0.0.1:3000)',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'vagapilot_get_live_findings',
    description:
      'Reads deduplicated P0/P1/P2 QA, UX Vision, and performance latency findings captured live inside the browser via the In-Screen QA + UX Live HUD (?qa-live=1).',
    inputSchema: {
      type: 'object',
      properties: {
        severity: {
          type: 'string',
          description: 'Optional severity filter: P0, P1, P2, or ALL (default: ALL)',
        },
      },
      additionalProperties: false,
    },
  },
];

function send(message: Record<string, unknown>) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendResult(id: string | number | null | undefined, result: unknown) {
  if (id === undefined) return;
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id: string | number | null | undefined, code: number, message: string) {
  if (id === undefined) return;
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function handleToolCall(name: string, args: Record<string, unknown>) {
  if (name === 'vagapilot_run_unit_tests') {
    try {
      const output = execFileSync('npm', ['test'], {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        maxBuffer: 5 * 1024 * 1024,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ passed: true, output }, null, 2) }],
      };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { passed: false, stdout: e.stdout || '', stderr: e.stderr || e.message || '' },
              null,
              2
            ),
          },
        ],
      };
    }
  }

  if (name === 'vagapilot_run_qa_suite') {
    const baseUrl =
      typeof args.baseUrl === 'string' && args.baseUrl.trim()
        ? args.baseUrl.trim()
        : 'http://localhost:3000';
    try {
      const output = execFileSync('node', ['scripts/qa-agent.mjs'], {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        env: { ...process.env, QA_BASE_URL: baseUrl },
        maxBuffer: 10 * 1024 * 1024,
      });
      return {
        content: [{ type: 'text', text: output }],
      };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: e.stdout || e.stderr || e.message || 'QA suite failed',
          },
        ],
      };
    }
  }

  if (name === 'vagapilot_validate_job_url') {
    const url = typeof args.url === 'string' ? args.url : '';
    const query = typeof args.searchQuery === 'string' ? args.searchQuery : 'front end';
    const validation = validatePublicJobUrl(url);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              validation,
              hiringCafeUrl: buildHiringCafeUrl(query),
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'vagapilot_build_extension_bundle') {
    const origin =
      typeof args.origin === 'string' && /^https?:\/\//i.test(args.origin)
        ? args.origin.trim()
        : 'http://localhost:3000';
    const outDir = path.resolve(WORKSPACE_ROOT, 'vagapilot-extension');
    fs.mkdirSync(outDir, { recursive: true });
    const sample = createSampleSeniorFullStackResume();
    const files = buildChromeExtensionFiles({
      appOrigin: origin,
      resumes: [sample],
      activeResumeId: sample.id,
    });
    for (const f of files) {
      fs.writeFileSync(path.join(outDir, f.filename), f.content, 'utf8');
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              outDir,
              origin,
              files: files.map((f) => f.filename),
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'vagapilot_sim_user_journey' || name === 'vagapilot_critique_ux_as_user') {
    const baseUrl =
      typeof args.baseUrl === 'string' && args.baseUrl.trim()
        ? args.baseUrl.trim()
        : 'http://127.0.0.1:3000';
    const cliFlags =
      name === 'vagapilot_sim_user_journey'
        ? ['scripts/sim-user-critic.mjs', '--journey']
        : args.runFreshJourney
          ? ['scripts/sim-user-critic.mjs']
          : ['scripts/sim-user-critic.mjs', '--critique'];
    try {
      const output = execFileSync('node', cliFlags, {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        env: { ...process.env, SIM_BASE_URL: baseUrl },
        maxBuffer: 16 * 1024 * 1024,
      });
      return { content: [{ type: 'text', text: output }] };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: e.stdout || e.stderr || e.message || 'Real-User Simulator failed',
          },
        ],
      };
    }
  }

  if (name === 'vagapilot_security_audit') {
    const cliFlags = ['scripts/security-agent.mjs'];
    if (args.strict) cliFlags.push('--strict');
    try {
      const output = execFileSync('node', cliFlags, {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        maxBuffer: 12 * 1024 * 1024,
      });
      return { content: [{ type: 'text', text: output }] };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: e.stdout || e.stderr || e.message || 'Security audit failed',
          },
        ],
      };
    }
  }

  if (name === 'vagapilot_run_agent_fleet') {
    const baseUrl =
      typeof args.baseUrl === 'string' && args.baseUrl.trim()
        ? args.baseUrl.trim()
        : 'http://127.0.0.1:3000';
    try {
      const output = execFileSync('node', ['scripts/agents-orchestrator.mjs'], {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        env: { ...process.env, QA_BASE_URL: baseUrl },
        maxBuffer: 16 * 1024 * 1024,
      });
      return { content: [{ type: 'text', text: output }] };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: e.stdout || e.stderr || e.message || 'Multi-Agent Fleet Gate failed',
          },
        ],
      };
    }
  }

  if (name === 'vagapilot_get_live_findings') {
    const file = path.resolve(WORKSPACE_ROOT, 'data', 'live-findings.json');
    if (!fs.existsSync(file)) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                findings: [],
                summary: { total: 0, p0: 0, p1: 0, p2: 0 },
                note: 'Open http://localhost:3000/?qa-live=1 and click Auditar QA + UX to collect live findings.',
              },
              null,
              2
            ),
          },
        ],
      };
    }
    const store = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      updatedAt?: string;
      findings?: Array<{ severity?: string }>;
    };
    const sev = typeof args.severity === 'string' ? args.severity.toUpperCase() : 'ALL';
    const all = Array.isArray(store.findings) ? store.findings : [];
    const filtered =
      sev === 'P0' || sev === 'P1' || sev === 'P2' ? all.filter((f) => f.severity === sev) : all;
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              updatedAt: store.updatedAt,
              filter: sev,
              count: filtered.length,
              findings: filtered,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req: JsonRpcRequest;
  try {
    req = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }

  try {
    if (req.method === 'initialize') {
      sendResult(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'vagapilot-mcp', version: '1.0.0' },
      });
    } else if (req.method === 'notifications/initialized') {
      // Notification — no response required
    } else if (req.method === 'tools/list') {
      sendResult(req.id, { tools: TOOLS });
    } else if (req.method === 'tools/call') {
      const name = String(req.params?.name || '');
      const args = (req.params?.arguments as Record<string, unknown>) || {};
      const result = handleToolCall(name, args);
      sendResult(req.id, result);
    } else {
      sendError(req.id, -32601, `Method not found: ${req.method}`);
    }
  } catch (err) {
    sendError(req.id, -32603, err instanceof Error ? err.message : String(err));
  }
});
