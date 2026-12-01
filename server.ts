import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { GenerateContentParameters, GenerateContentResponse } from '@google/genai';
import { sanitizePiiPayload } from './src/core/piiSanitizer.ts';
import { validatePublicJobUrl } from './src/core/urlUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-4-hydrogen';
const FAST_MATCH_MODEL = 'gemini-3.1-flash-lite';

interface CachedMatchEntry {
  evidence: Record<string, unknown>;
  createdAt: number;
}
const MATCH_CACHE = new Map<string, CachedMatchEntry>();
const MATCH_CACHE_MAX = 200;
const MATCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function compactResumeForMatch(resume: Record<string, unknown>): string {
  const basics = (resume.basics || {}) as Record<string, string>;
  const skills = Array.isArray(resume.skills) ? resume.skills.join(', ') : '';
  const summary = typeof resume.summary === 'string' ? resume.summary.slice(0, 700) : '';
  const exps = Array.isArray(resume.experiences)
    ? resume.experiences
        .slice(0, 8)
        .map((e: Record<string, unknown>) => {
          const bullets = Array.isArray(e.bullets)
            ? e.bullets.slice(0, 6).map((b) => `  - ${String(b).slice(0, 220)}`).join('\n')
            : '';
          return `${e.role || ''} @ ${e.company || ''} (${e.startDate || ''} - ${e.current ? 'Present' : e.endDate || ''})\n${bullets}`;
        })
        .join('\n')
    : '';
  const edu = Array.isArray(resume.education)
    ? resume.education
        .slice(0, 3)
        .map((ed: Record<string, unknown>) => `${ed.degree || ''} ${ed.field || ''} - ${ed.institution || ''}`)
        .join('; ')
    : '';
  const langs = Array.isArray(resume.languages)
    ? resume.languages
        .slice(0, 4)
        .map((l: Record<string, unknown>) => `${l.name || ''} (${l.proficiency || ''})`)
        .join(', ')
    : '';
  const links = [basics.github, basics.portfolio, basics.linkedin].filter(Boolean).join(' | ');
  return [
    `Name/Headline: ${basics.fullName || ''} — ${basics.headline || ''}`,
    `Location: ${basics.location || ''}${links ? ` | Links: ${links}` : ''}`,
    summary ? `Summary: ${summary}` : '',
    skills ? `Skills: ${skills}` : '',
    exps ? `Experience:\n${exps}` : '',
    edu ? `Education: ${edu}` : '',
    langs ? `Languages: ${langs}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function getMatchCache(key: string): Record<string, unknown> | null {
  const hit = MATCH_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.createdAt > MATCH_CACHE_TTL_MS) {
    MATCH_CACHE.delete(key);
    return null;
  }
  return hit.evidence;
}

function setMatchCache(key: string, evidence: Record<string, unknown>): void {
  if (MATCH_CACHE.size >= MATCH_CACHE_MAX) {
    const oldestKey = MATCH_CACHE.keys().next().value;
    if (oldestKey) MATCH_CACHE.delete(oldestKey);
  }
  MATCH_CACHE.set(key, { evidence, createdAt: Date.now() });
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add a Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: GenerateContentParameters,
  maxAttempts = 3
): Promise<GenerateContentResponse> {
  const mergedParams: GenerateContentParameters = {
    ...params,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      ...(params.config ?? {}),
    },
  };

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await ai.models.generateContent(mergedParams);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastErr;
}

function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Unexpected server error while calling Gemini API.';
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Raw message is already plain text
  }
  return raw;
}

function handleError(res: express.Response, err: unknown) {
  const message = extractReadableError(err);
  const status =
    message.includes('GEMINI_API_KEY') ||
    message.includes('high demand') ||
    message.includes('UNAVAILABLE')
      ? 503
      : 500;
  res.status(status).json({ error: message });
}

function parseJsonSafe<T>(text: string | undefined, fallbackMsg: string): T {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    throw new Error(fallbackMsg);
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
    }
    throw new Error(fallbackMsg);
  }
}

function sanitizeIfRequested<T>(body: T): T {
  if (body && typeof body === 'object' && (body as Record<string, unknown>).autoRedact) {
    return sanitizePiiPayload(body).sanitized;
  }
  return body;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Allow the VagaPilot Chrome Side Panel extension (chrome-extension://) to call /api/* directly
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.startsWith('chrome-extension://')) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  // 1. Match Evidence Analysis (Fast minimal-thinking extraction + SHA-256 server cache; deterministic scoring in TS)
  app.post('/api/ai/match', async (req, res) => {
    const startedAt = Date.now();
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, forceRefresh } = body ?? {};
      if (!resume || !job || typeof job.description !== 'string') {
        res.status(400).json({ error: 'Both active resume and job description are required.' });
        return;
      }

      const resumeDigest = compactResumeForMatch(resume as Record<string, unknown>);
      const cleanDescription = job.description
        .replace(/\r/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, 7500);

      const cacheKey = createHash('sha256')
        .update(`${job.language || 'en'}::${job.title || ''}::${cleanDescription}::${resumeDigest}`)
        .digest('hex');

      if (!forceRefresh) {
        const cachedHit = getMatchCache(cacheKey);
        if (cachedHit) {
          res.json({ ...cachedHit, cached: true, elapsedMs: Date.now() - startedAt });
          return;
        }
      }

      const ai = getAiClient();
      const prompt = `You are a strict, evidence-based technical recruiter and ATS analyzer.
Evaluate the candidate resume against the job posting below. Be fast, concise, and strictly factual.
RULES:
- Return ONLY evidence explicitly present in the resume. Never invent skills, live URLs, or experience.
- skills: Extract 8 to 12 distinct core technical skills from the job posting. Mark matched=true ONLY if supported by the resume; evidence <= 12 words (or null if missing).
- requirements: Extract 5 to 8 concrete requirements from the posting. Classify criticality="critical" for Must-Haves/Required items and "preferred" for Nice-to-Haves. Set status="met", "partial", or "missing". Keep reason <= 18 words.
- responsibilities: Extract 4 to 6 key day-to-day responsibilities from the posting. Set status="aligned" (direct track record), "partial" (adjacent/indirect), or "missing" (no evidence), aligned=(status==="aligned"), and reason <= 14 words.
- summaryAdvice: At most 2 crisp sentences in ${job.language === 'pt-BR' ? 'Portuguese PT-BR' : 'English'} highlighting the top gap or tailoring move.
- Do NOT compute percentages or scores.

JOB: ${job.title || 'Role'} @ ${job.company || 'Company'} (${job.location || ''})
${cleanDescription}

RESUME:
${resumeDigest}`;

      const matchSchema = {
        type: Type.OBJECT,
        required: ['skills', 'requirements', 'responsibilities', 'summaryAdvice'],
        properties: {
          skills: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['name', 'matched'],
              properties: {
                name: { type: Type.STRING },
                matched: { type: Type.BOOLEAN },
                evidence: { type: Type.STRING, nullable: true },
              },
            },
          },
          requirements: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['text', 'criticality', 'status', 'reason'],
              properties: {
                text: { type: Type.STRING },
                criticality: { type: Type.STRING, enum: ['critical', 'preferred'] },
                status: { type: Type.STRING, enum: ['met', 'partial', 'missing'] },
                reason: { type: Type.STRING },
              },
            },
          },
          responsibilities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['text', 'aligned', 'status', 'reason'],
              properties: {
                text: { type: Type.STRING },
                aligned: { type: Type.BOOLEAN },
                status: { type: Type.STRING, enum: ['aligned', 'partial', 'missing'] },
                reason: { type: Type.STRING },
              },
            },
          },
          summaryAdvice: { type: Type.STRING },
        },
      };

      let response: GenerateContentResponse;
      try {
        // Use gemini-3.1-flash-lite with ThinkingLevel.MINIMAL for sub-10s latency
        response = await generateWithRetry(
          ai,
          {
            model: FAST_MATCH_MODEL,
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: matchSchema,
            },
          },
          2
        );
      } catch (fastErr) {
        const msg = fastErr instanceof Error ? fastErr.message : String(fastErr);
        if (msg.includes('404') || msg.includes('NOT_FOUND') || msg.includes('400')) {
          response = await generateWithRetry(ai, {
            model: MODEL_NAME,
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: matchSchema,
            },
          });
        } else {
          throw fastErr;
        }
      }

      const parsed = parseJsonSafe<Record<string, unknown>>(
        response.text,
        'Model returned empty match analysis.'
      );
      setMatchCache(cacheKey, parsed);
      res.json({ ...parsed, cached: false, elapsedMs: Date.now() - startedAt });
    } catch (err) {
      handleError(res, err);
    }
  });

  // 2. Extract structured job metadata from pasted text / URL
  app.post('/api/ai/extract-job', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { rawText, url } = body ?? {};
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 20) {
        res.status(400).json({ error: 'Please paste at least 20 characters of job description text.' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Extract structured metadata from this job posting. Detect the ATS platform from the URL or text (Ashby, Greenhouse, Lever, LinkedIn, Workday, Gupy, or Other) and detect language ("pt-BR" if Portuguese, otherwise "en"). If salary is not stated, return "Not specified". Keep cleanedDescription concise and readable.

URL: ${url || 'None'}
RAW TEXT:
${rawText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['title', 'company', 'location', 'salary', 'atsType', 'language', 'cleanedDescription'],
            properties: {
              title: { type: Type.STRING },
              company: { type: Type.STRING },
              location: { type: Type.STRING },
              salary: { type: Type.STRING },
              atsType: {
                type: Type.STRING,
                enum: ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'],
              },
              language: { type: Type.STRING, enum: ['en', 'pt-BR'] },
              cleanedDescription: { type: Type.STRING },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to extract job metadata.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 3. Stage 2 AI Autofill for unresolved dropdowns & open-ended screening questions
  app.post('/api/ai/autofill', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, settings, fields } = body ?? {};
      if (!resume || !job || !Array.isArray(fields) || fields.length === 0) {
        res.status(400).json({ error: 'Missing resume, job, or unresolved fields.' });
        return;
      }

      const ai = getAiClient();
      const prompt = `You are an ethical, strictly truthful job application assistant.
Answer ONLY the listed unresolved ATS application fields using the candidate's real resume and preferences.
RULES:
- NEVER fabricate experience, metrics, or skills that are not in the resume. If a skill is missing, acknowledge it honestly and highlight adjacent experience.
- For "select" fields, you MUST return one of the exact option strings provided in "options".
- For "textarea" open-ended screening questions, write concise, specific 2–4 sentence answers referencing concrete projects/metrics from the resume, in the job's language (${job.language === 'pt-BR' ? 'Portuguese PT-BR' : 'English'}).
- Provide a brief 1-sentence reasoning for each mapping.

CANDIDATE SETTINGS:
${JSON.stringify(settings)}

CANDIDATE RESUME:
${JSON.stringify(resume)}

JOB POSTING:
${job.title} at ${job.company} (${job.location})
${job.description}

FIELDS TO RESOLVE:
${JSON.stringify(fields)}`;

      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['mappings'],
            properties: {
              mappings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['fieldId', 'value', 'reasoning'],
                  properties: {
                    fieldId: { type: Type.STRING },
                    value: { type: Type.STRING },
                    reasoning: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to resolve autofill screening fields.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 4. Cover Letter Generator (180-240 words, cliché-free)
  app.post('/api/ai/cover-letter', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, language, tone } = body ?? {};
      if (!resume || !job) {
        res.status(400).json({ error: 'Resume and job posting are required.' });
        return;
      }

      const ai = getAiClient();
      const langLabel = language === 'pt-BR' ? 'Brazilian Portuguese (PT-BR)' : 'English';
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Write a sharp, cliché-free cover letter of 180 to 240 words in ${langLabel} with a "${tone}" tone.
STRICT RULES:
- Ban generic phrases like "I am writing to express my keen interest", "passionate team player", "Venho por meio desta", or "fast-paced environment".
- Tie 2–3 concrete quantified achievements directly from the candidate's resume to the job's real technical priorities.
- Never fabricate skills or metrics.
- Include a clean greeting and sign-off using the candidate's real name (${resume.basics?.fullName || 'Candidate'}).

JOB:
${job.title} at ${job.company}
${job.description}

RESUME:
${JSON.stringify(resume)}`,
      });

      res.json({ letter: (response.text ?? '').trim() });
    } catch (err) {
      handleError(res, err);
    }
  });

  // 5. Contextual Career Chat
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, settings, history, message } = body ?? {};
      if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const ai = getAiClient();
      const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
      const transcript = recentHistory
        .map((m: { role: string; content: string }) => `${m.role === 'user' ? 'Candidate' : 'Coach'}: ${m.content}`)
        .join('\n');

      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `${transcript ? `CONVERSATION SO FAR:\n${transcript}\n\n` : ''}Candidate: ${message}`,
        config: {
          systemInstruction: `You are VagaPilot Career Coach, a pragmatic senior engineering recruiter and career strategist familiar with both US/EU remote tech hiring (Ashby, Greenhouse, Lever, USD contractor/EOR) and the Brazilian market (Gupy, CLT vs PJ tax trade-offs, BRL salaries).
Answer concisely, practically, and truthfully grounded in this candidate's resume and active job posting. Reply in the same language the user writes in.

ACTIVE RESUME:
${JSON.stringify(resume)}

ACTIVE JOB:
${JSON.stringify({ title: job?.title, company: job?.company, location: job?.location, salary: job?.salary, description: job?.description })}

USER PREFERENCES:
${JSON.stringify(settings)}`,
        },
      });

      res.json({ reply: (response.text ?? '').trim() });
    } catch (err) {
      handleError(res, err);
    }
  });

  // 6. Parse raw resume text (PDF or pasted) into structured ResumeProfile
  app.post('/api/ai/parse-resume', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { rawText, sourcePdfName } = body ?? {};
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 30) {
        res.status(400).json({ error: 'Please provide resume text (at least 30 characters).' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Parse the following raw resume text into a clean structured JSON profile. Preserve all real numbers, companies, dates, and bullet points faithfully without inventing details. Detect language ("pt-BR" or "en" or ISO code).

RAW RESUME TEXT:
${rawText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['label', 'language', 'basics', 'summary', 'experiences', 'skills', 'education', 'languages'],
            properties: {
              label: { type: Type.STRING },
              language: { type: Type.STRING },
              sourcePdfName: { type: Type.STRING },
              basics: {
                type: Type.OBJECT,
                required: ['fullName', 'headline', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio'],
                properties: {
                  fullName: { type: Type.STRING },
                  headline: { type: Type.STRING },
                  email: { type: Type.STRING },
                  phone: { type: Type.STRING },
                  location: { type: Type.STRING },
                  linkedin: { type: Type.STRING },
                  github: { type: Type.STRING },
                  portfolio: { type: Type.STRING },
                },
              },
              summary: { type: Type.STRING },
              experiences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'company', 'role', 'location', 'startDate', 'endDate', 'current', 'bullets'],
                  properties: {
                    id: { type: Type.STRING },
                    company: { type: Type.STRING },
                    role: { type: Type.STRING },
                    location: { type: Type.STRING },
                    startDate: { type: Type.STRING },
                    endDate: { type: Type.STRING },
                    current: { type: Type.BOOLEAN },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
              skills: { type: Type.ARRAY, items: { type: Type.STRING } },
              education: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'institution', 'degree', 'field', 'startDate', 'endDate'],
                  properties: {
                    id: { type: Type.STRING },
                    institution: { type: Type.STRING },
                    degree: { type: Type.STRING },
                    field: { type: Type.STRING },
                    startDate: { type: Type.STRING },
                    endDate: { type: Type.STRING },
                  },
                },
              },
              languages: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'name', 'proficiency'],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    proficiency: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = parseJsonSafe<Record<string, unknown>>(response.text, 'Failed to parse resume.');
      if (sourcePdfName && !parsed.sourcePdfName) {
        parsed.sourcePdfName = sourcePdfName;
      }
      res.json(parsed);
    } catch (err) {
      handleError(res, err);
    }
  });

  // 7. ATS Resume Checker & Actionable Fix Diffs
  app.post('/api/ai/ats-audit', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job } = body ?? {};
      if (!resume) {
        res.status(400).json({ error: 'Active resume is required for ATS audit.' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Audit this structured resume for ATS parseability, keyword alignment, quantified impact, and readability.
Provide 4 scores (0-100) for Structure, Keywords, Quantified Impact, Readability, an overallScore (0-100), a 2-sentence summary, and 3–6 concrete actionable issues.
For each issue, include targetField ("summary" | "experience" | "skills"), and when targetField is "experience", provide the exact targetExpId and 0-based targetBulletIndex from the resume, plus originalText and a truthful, strictly non-fabricated suggestedFix that improves clarity, action verbs, or ATS keywords.

RESUME:
${JSON.stringify(resume)}

${job ? `TARGET JOB FOR KEYWORD CONTEXT:\n${job.title} at ${job.company}\n${job.description}` : ''}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'overallScore',
              'structureScore',
              'keywordsScore',
              'impactScore',
              'readabilityScore',
              'summary',
              'issues',
            ],
            properties: {
              overallScore: { type: Type.INTEGER },
              structureScore: { type: Type.INTEGER },
              keywordsScore: { type: Type.INTEGER },
              impactScore: { type: Type.INTEGER },
              readabilityScore: { type: Type.INTEGER },
              summary: { type: Type.STRING },
              issues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'severity', 'category', 'title', 'detail', 'targetField', 'originalText', 'suggestedFix'],
                  properties: {
                    id: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ['critical', 'warning', 'suggestion'] },
                    category: {
                      type: Type.STRING,
                      enum: ['Structure', 'Keywords', 'Quantified Impact', 'Readability'],
                    },
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    targetField: { type: Type.STRING, enum: ['summary', 'experience', 'skills'] },
                    targetExpId: { type: Type.STRING },
                    targetBulletIndex: { type: Type.INTEGER },
                    originalText: { type: Type.STRING },
                    suggestedFix: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to generate ATS audit.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 8. AI Tailor: Truthful Bullet or Summary Optimizer
  app.post('/api/ai/optimize-bullet', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, targetType, originalText, missingKeywords } = body ?? {};
      if (!originalText || !job) {
        res.status(400).json({ error: 'Original text and target job are required.' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Rewrite the following resume ${targetType === 'summary' ? 'professional summary' : 'experience bullet point'} to maximize ATS alignment with the target job.
CRITICAL TRUTHFULNESS RULES:
- NEVER fabricate skills, tools, job scopes, or numbers that are not already true in the candidate's resume.
- You may naturally surface relevant keywords ONLY if they accurately describe work already evidenced in the resume.
- Use strong action verbs, concise phrasing, and highlight existing quantified impact.
- Keep the same language as the original text.

ORIGINAL TEXT:
${originalText}

CANDIDATE MISSING / TARGET KEYWORDS TO CONSIDER (ONLY IF TRUTHFUL):
${JSON.stringify(missingKeywords || [])}

TARGET JOB:
${job.title} at ${job.company}
${job.description}

FULL RESUME CONTEXT (for truthfulness verification):
${JSON.stringify(resume)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['original', 'optimized', 'addedKeywords', 'rationale'],
            properties: {
              original: { type: Type.STRING },
              optimized: { type: Type.STRING },
              addedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              rationale: { type: Type.STRING },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to optimize text.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 9. Non-Destructive AI Resume Translator
  app.post('/api/ai/translate-resume', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, targetLanguage } = body ?? {};
      if (!resume || !targetLanguage) {
        res.status(400).json({ error: 'Resume and targetLanguage are required.' });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Translate this structured resume into ${targetLanguage}.
STRICT FIDELITY RULES:
1. Keep candidate fullName, email, phone, URLs, company names, technical tool/framework names (React, TypeScript, Node.js, PostgreSQL, AWS, etc.), and ALL numeric metrics/percentages/currencies EXACTLY intact.
2. Preserve the EXACT same number of experience entries, the EXACT same experience IDs, and the EXACT same bullet count inside every experience entry.
3. Translate headline, summary, job roles, locations (when natural), bullets, education degrees/fields, language names/proficiencies, and create an updated descriptive label ending with the language code/name (e.g., "Lucas Ferreira — Senior Full-Stack (PT-BR)").

SOURCE RESUME:
${JSON.stringify(resume)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['label', 'language', 'basics', 'summary', 'experiences', 'skills', 'education', 'languages'],
            properties: {
              label: { type: Type.STRING },
              language: { type: Type.STRING },
              sourcePdfName: { type: Type.STRING },
              basics: {
                type: Type.OBJECT,
                required: ['fullName', 'headline', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio'],
                properties: {
                  fullName: { type: Type.STRING },
                  headline: { type: Type.STRING },
                  email: { type: Type.STRING },
                  phone: { type: Type.STRING },
                  location: { type: Type.STRING },
                  linkedin: { type: Type.STRING },
                  github: { type: Type.STRING },
                  portfolio: { type: Type.STRING },
                },
              },
              summary: { type: Type.STRING },
              experiences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'company', 'role', 'location', 'startDate', 'endDate', 'current', 'bullets'],
                  properties: {
                    id: { type: Type.STRING },
                    company: { type: Type.STRING },
                    role: { type: Type.STRING },
                    location: { type: Type.STRING },
                    startDate: { type: Type.STRING },
                    endDate: { type: Type.STRING },
                    current: { type: Type.BOOLEAN },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
              },
              skills: { type: Type.ARRAY, items: { type: Type.STRING } },
              education: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'institution', 'degree', 'field', 'startDate', 'endDate'],
                  properties: {
                    id: { type: Type.STRING },
                    institution: { type: Type.STRING },
                    degree: { type: Type.STRING },
                    field: { type: Type.STRING },
                    startDate: { type: Type.STRING },
                    endDate: { type: Type.STRING },
                  },
                },
              },
              languages: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'name', 'proficiency'],
                  properties: {
                    id: { type: Type.STRING },
                    name: { type: Type.STRING },
                    proficiency: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to translate resume.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 10. 1-Click 7-Day Follow-Up Message Generator
  app.post('/api/ai/follow-up', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, channel, language } = body ?? {};
      if (!resume || !job || !channel) {
        res.status(400).json({ error: 'Resume, job, and channel are required.' });
        return;
      }

      const ai = getAiClient();
      const langLabel = language === 'pt-BR' ? 'Portuguese (PT-BR)' : 'English';
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Generate a polite, concise, high-signal 7-day post-application follow-up message for channel "${channel}" in ${langLabel}.
Reference 1 concrete strength from the candidate's resume relevant to the role.
- If channel is "Email", provide a crisp subject line and a 90–130 word email body.
- If channel is "LinkedIn DM", keep it under 75 words (no subject needed, set subject="").
- If channel is "WhatsApp", keep it warm, professional, and under 65 words (set subject="").

CANDIDATE: ${resume.basics?.fullName} — ${resume.basics?.headline}
SUMMARY: ${resume.summary}
JOB: ${job.title} at ${job.company}
NOTES: ${job.notes || 'Applied 7 days ago'}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['channel', 'subject', 'body'],
            properties: {
              channel: { type: Type.STRING, enum: ['Email', 'LinkedIn DM', 'WhatsApp'] },
              subject: { type: Type.STRING },
              body: { type: Type.STRING },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to generate follow-up message.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 11. Mock Interview Questions Generator
  app.post('/api/ai/interview-questions', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, interviewType, language, questionCount } = body ?? {};
      const count = questionCount === 5 ? 5 : 3;
      const langLabel = language === 'pt-BR' ? 'Portuguese (PT-BR)' : 'English';

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Generate exactly ${count} realistic pre-interview practice questions in ${langLabel} for a "${interviewType}" round.
Tailor the questions specifically to the intersection of the job requirements and the candidate's real resume (including probing any gaps or major achievements).
For each question, include a short focusArea label and a 1-sentence coaching tip (e.g. STAR structure or system trade-offs).

JOB: ${job?.title} at ${job?.company}
DESCRIPTION: ${job?.description}
RESUME: ${JSON.stringify(resume)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['questions'],
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['id', 'question', 'focusArea', 'tip'],
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    focusArea: { type: Type.STRING },
                    tip: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to generate interview questions.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 12. Mock Interview Evaluator
  app.post('/api/ai/interview-evaluate', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, job, interviewType, language, answers } = body ?? {};
      if (!Array.isArray(answers) || answers.length === 0) {
        res.status(400).json({ error: 'Interview answers are required for evaluation.' });
        return;
      }

      const ai = getAiClient();
      const langLabel = language === 'pt-BR' ? 'Portuguese (PT-BR)' : 'English';
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Evaluate this completed pre-interview rehearsal for a "${interviewType}" round in ${langLabel}.
Score each answer honestly (0-100), compute an overallScore (0-100), provide a 2-3 sentence executiveSummary, and for every question explain:
- whatWorked (specific strengths)
- missingElements (missing STAR components, metrics, or technical depth)
- sampleRewrite (a stronger, concise answer strictly grounded in the candidate's real resume — never fabricating experience).

JOB: ${job?.title} at ${job?.company}
RESUME: ${JSON.stringify(resume)}
CANDIDATE ANSWERS:
${JSON.stringify(answers)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['overallScore', 'executiveSummary', 'questionReviews'],
            properties: {
              overallScore: { type: Type.INTEGER },
              executiveSummary: { type: Type.STRING },
              questionReviews: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['questionId', 'question', 'score', 'whatWorked', 'missingElements', 'sampleRewrite'],
                  properties: {
                    questionId: { type: Type.STRING },
                    question: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    whatWorked: { type: Type.STRING },
                    missingElements: { type: Type.STRING },
                    sampleRewrite: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      res.json(parseJsonSafe(response.text, 'Failed to evaluate interview session.'));
    } catch (err) {
      handleError(res, err);
    }
  });

  // 13. Live Job URL Fetcher & Structured Extractor (Gemini urlContext + SSRF guard)
  app.post('/api/ai/fetch-job-url', async (req, res) => {
    try {
      const { url } = req.body ?? {};
      const check = validatePublicJobUrl(typeof url === 'string' ? url : '');
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Read the public job posting at this exact URL: ${check.url}

Extract the complete job details from that page and return ONLY a valid JSON object (no markdown commentary outside the JSON) with these exact keys:
{
  "accessible": boolean,
  "reason": string,
  "title": string,
  "company": string,
  "location": string,
  "salary": string,
  "atsType": "Ashby" | "Greenhouse" | "Lever" | "LinkedIn" | "Workday" | "Gupy" | "Other",
  "language": "en" | "pt-BR",
  "description": string
}

RULES:
- Set "accessible" to false ONLY if the page requires login, returned an error, or does not contain a job posting; put a brief explanation in "reason".
- Keep "description" thorough (responsibilities, requirements, skills, benefits) faithfully reflecting the real page content.
- If salary is not listed on the page, set "salary" to "Not specified".
- Detect language as "pt-BR" if the posting is in Portuguese, otherwise "en".`,
        config: {
          tools: [{ urlContext: {} }],
        },
      });

      const parsed = parseJsonSafe<{
        accessible?: boolean;
        reason?: string;
        title?: string;
        company?: string;
        location?: string;
        salary?: string;
        atsType?: string;
        language?: string;
        description?: string;
      }>(response.text, 'Could not read structured job details from that URL.');

      if (parsed.accessible === false || !parsed.description || parsed.description.trim().length < 30) {
        res.status(422).json({
          error:
            parsed.reason ||
            'That page could not be read automatically (it may require sign-in or block bots). Copy & paste the job description text below instead.',
        });
        return;
      }

      const validAts = ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'];
      res.json({
        title: parsed.title || 'Untitled Role',
        company: parsed.company || new URL(check.url).hostname.replace(/^www\./, ''),
        location: parsed.location || 'Remote / Not specified',
        salary: parsed.salary || 'Not specified',
        atsType: validAts.includes(parsed.atsType || '') ? parsed.atsType : 'Other',
        language: parsed.language === 'pt-BR' ? 'pt-BR' : 'en',
        description: parsed.description.trim(),
        url: check.url,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // 14. Explore Real Jobs with AI (Gemini Google Search Grounding)
  app.post('/api/ai/explore-jobs', async (req, res) => {
    try {
      const body = sanitizeIfRequested(req.body);
      const { resume, query, market, workMode } = body ?? {};
      if (!resume) {
        res.status(400).json({ error: 'An active resume is required to explore matching jobs.' });
        return;
      }

      const safeQuery =
        typeof query === 'string' && query.trim().length > 0
          ? query.trim().slice(0, 140)
          : `${resume.basics?.headline || 'Software Engineer'}`;
      const marketLabel =
        market === 'Brazil'
          ? 'Brazil (Gupy, Brazilian tech companies, CLT or PJ, remote Brazil)'
          : market === 'International'
          ? 'International remote tech companies (Ashby, Greenhouse, Lever, Breezy, USD/EUR remote)'
          : 'Both International remote tech jobs and Brazil tech jobs (Ashby, Greenhouse, Lever, Breezy, Gupy)';
      const modeLabel =
        workMode === 'Remote'
          ? 'Remote'
          : workMode === 'Hybrid'
          ? 'Hybrid or Remote'
          : 'Any work arrangement';

      const ai = getAiClient();
      const response = await generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: `Use Google Search to find 5 to 6 real, currently open tech job postings matching this candidate's resume and search query.
Search Query: "${safeQuery}"
Target Market: ${marketLabel}
Work Mode: ${modeLabel}

CANDIDATE PROFILE SUMMARY:
Headline: ${resume.basics?.headline || ''}
Skills: ${JSON.stringify((resume.skills || []).slice(0, 25))}
Summary: ${(resume.summary || '').slice(0, 600)}

Return ONLY a valid JSON object (no extra prose outside the JSON) with this exact shape:
{
  "searchNote": "1 concise sentence summarizing what live boards were searched",
  "jobs": [
    {
      "id": "lead-1",
      "title": "Exact role title",
      "company": "Company name",
      "location": "Location or Remote region",
      "salary": "Salary range or Not specified",
      "atsType": "Ashby" | "Greenhouse" | "Lever" | "LinkedIn" | "Workday" | "Gupy" | "Other",
      "language": "en" | "pt-BR",
      "url": "https://... direct job posting or careers URL from search results",
      "summary": "3-5 sentence realistic summary of responsibilities and key requirements from the posting",
      "whyItFits": "1 concise sentence explaining why this candidate's real skills match",
      "matchedSkills": ["Skill1", "Skill2", "Skill3"]
    }
  ]
}

CRITICAL RULES:
- Include ONLY real companies and URLs surfaced via Google Search results. Never invent fake URLs.
- Prefer direct ATS pages (jobs.ashbyhq.com, boards.greenhouse.io, jobs.lever.co, *.breezy.hr, *.gupy.io, company careers pages).`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const parsed = parseJsonSafe<{
        searchNote?: string;
        jobs?: Array<Record<string, unknown>>;
      }>(response.text, 'Failed to parse discovered job leads.');

      const rawChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources: Array<{ title: string; uri: string }> = [];
      const seenUris = new Set<string>();
      for (const chunk of rawChunks) {
        const uri = chunk?.web?.uri;
        if (typeof uri === 'string' && /^https?:\/\//i.test(uri) && !seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({
            title: chunk?.web?.title || new URL(uri).hostname,
            uri,
          });
        }
      }

      const validAts = ['Ashby', 'Greenhouse', 'Lever', 'LinkedIn', 'Workday', 'Gupy', 'Other'];
      const jobs = (parsed.jobs || []).slice(0, 8).map((j, idx) => ({
        id: `explore-${Date.now()}-${idx}`,
        title: typeof j.title === 'string' && j.title.trim() ? j.title.trim() : 'Open Engineering Role',
        company: typeof j.company === 'string' && j.company.trim() ? j.company.trim() : 'Tech Company',
        location: typeof j.location === 'string' ? j.location : 'Remote',
        salary: typeof j.salary === 'string' && j.salary.trim() ? j.salary : 'Not specified',
        atsType: validAts.includes(String(j.atsType)) ? String(j.atsType) : 'Other',
        language: j.language === 'pt-BR' ? 'pt-BR' : 'en',
        url:
          typeof j.url === 'string' && /^https?:\/\//i.test(j.url)
            ? j.url
            : sources[idx]?.uri || '',
        summary: typeof j.summary === 'string' ? j.summary : '',
        whyItFits: typeof j.whyItFits === 'string' ? j.whyItFits : '',
        matchedSkills: Array.isArray(j.matchedSkills)
          ? j.matchedSkills.filter((s): s is string => typeof s === 'string').slice(0, 8)
          : [],
      }));

      res.json({
        searchNote: parsed.searchNote || 'Live web results grounded via Google Search.',
        jobs,
        sources,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VagaPilot server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start VagaPilot server:', err);
  process.exit(1);
});
