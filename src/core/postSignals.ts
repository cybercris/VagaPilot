/**
 * Job post signals from text the user pasted (0 tokens, browser-safe, no LinkedIn access):
 * - declared salary vs. the market bands VagaPilot already uses (`salaryBands.ts`);
 * - community feedback from pasted comments (salary critiques, red flags, praise).
 *
 * Comments are untrusted text: they are only counted and quoted (short), never executed or sent to an LLM.
 */
import { BRL_MONTHLY_BANDS, USD_MONTHLY_BANDS, type SeniorityLevel } from './salaryBands';

export type SalaryCurrency = 'BRL' | 'USD';
export type SalaryCadence = 'monthly' | 'yearly' | 'hourly';
export type ContractType = 'PJ' | 'CLT';

export interface DeclaredSalary {
  currency: SalaryCurrency;
  cadence: SalaryCadence;
  min: number;
  max: number;
  /** Normalized to per-month values for comparison. */
  monthlyMin: number;
  monthlyMax: number;
  raw: string;
}

export interface SalaryAssessment {
  declared: DeclaredSalary;
  contract?: ContractType;
  seniority?: SeniorityLevel;
  /** Monthly market band used for the comparison (same currency). */
  bandMin?: number;
  bandMax?: number;
  verdict: 'below' | 'within' | 'above' | 'unknown';
  /** declared monthly max / band min (only when a band applies). */
  ratioToBandMin?: number;
}

export type CommentKind = 'salary' | 'red_flag' | 'positive';

export interface CommunitySignals {
  total: number;
  salaryCritiques: number;
  redFlags: number;
  positive: number;
  /** "up", "interessado", "mandei"... */
  noise: number;
  quotes: Array<{ kind: CommentKind; text: string }>;
}

export interface PostSignals {
  body: string;
  salary?: SalaryAssessment;
  community?: CommunitySignals;
}

function fold(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// ---------------------------------------------------------------- post / comments split

const COMMENTS_MARKER_RX = /^(most relevant|most recent|mais relevantes|mais recentes|all comments|todos os comentarios)$/;
const COMMENT_HEADER_RX = /[•·]\s*(1st|2nd|3rd\+?|1º|2º|3º\+?|author|autor|autora)\s*$/i;
const TIMESTAMP_RX = /^(\d+\s?(s|m|min|h|d|w|wk|mo|yr|y|sem|a|mes|meses|ano|anos)|now|agora)(\s*[•·].*)?(\s*\((edited|editado)\))?$/i;
const NOISE_LINE_RX =
  /^(follow|seguir|show translation|ver traducao|see translation|reply|responder|like|gostei|curtir|…\s*more|\.\.\.\s*more|…\s*mais|\.\.\.\s*mais|\*|\d+|\d+\s+(reactions?|reacoes|reacao|replies|respostas|comments?|comentarios?)\d*|load more comments|carregar mais comentarios|verified profile|premium profile)$/i;

/** Splits pasted LinkedIn text into the post body and individual comment texts. */
export function splitPostAndComments(text: string): { body: string; comments: string[] } {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let start = lines.findIndex((l) => COMMENTS_MARKER_RX.test(fold(l).trim()));
  if (start < 0) {
    const firstHeader = lines.findIndex((l) => COMMENT_HEADER_RX.test(l.normalize('NFKC').trim()));
    // A header in the first lines is the post author, not a comment.
    start = firstHeader > 5 ? firstHeader - 1 : -1;
  }
  if (start < 0) return { body: String(text || '').trim(), comments: [] };

  const body = lines.slice(0, start).join('\n').trim();
  const comments: string[] = [];
  let current: string[] | null = null;
  let skipHeadline = false;
  let sawTimestamp = false;
  const flush = () => {
    if (current && current.length) comments.push(current.join(' ').replace(/\s+/g, ' ').trim());
    current = null;
  };
  for (const rawLine of lines.slice(start + 1)) {
    const line = rawLine.normalize('NFKC').trim();
    if (!line) continue;
    if (COMMENT_HEADER_RX.test(line)) {
      flush();
      current = [];
      skipHeadline = true;
      sawTimestamp = false;
      continue;
    }
    if (!current) continue;
    const f = fold(line);
    if (TIMESTAMP_RX.test(f)) {
      sawTimestamp = true;
      skipHeadline = false;
      current.length = 0; // anything before the timestamp was the commenter's headline
      continue;
    }
    if (NOISE_LINE_RX.test(f)) continue;
    if (skipHeadline && !sawTimestamp) {
      skipHeadline = false; // first line after the header is the headline
      continue;
    }
    current.push(line.replace(/…\s*(more|mais)$/i, '').trim());
  }
  flush();
  return { body: body || String(text || '').trim(), comments: comments.filter((c) => c.length > 0) };
}

// ---------------------------------------------------------------- comments

const SALARY_CRITIQUE_RX =
  /(salari\w*|remuneracao|valor|pagamento)\s+(muito\s+)?(baix\w*|ruim|horrivel|pessim\w*|irrisori\w*|ridicul\w*)|baix\w*\s+(pra|para)\s+(um\s+)?(senior|sr|pleno)|r\$\s?[\d.,]+[^.?!]{0,40}(senior|sr\b|loucura|piada)|mal pag\w*|esmola|piada|underpaid|low ?ball|low (pay|salary)|salary is (too )?low/;
const RED_FLAG_RX =
  /fuj(am|a)\b|corr(am|e)\b|burn ?out|sinal de alerta|alerta|red ?flag|cuidado|chicote|toxic\w*|explora\w*|escravi\w*|apaga (este|esse) post|loucura de vaga|run away|stay away|avoid/;
const POSITIVE_RX =
  /(otima|excelente|incrivel) (empresa|vaga|cultura|lugar)|recomendo|trabalhei (la|nessa empresa|aqui)|great (company|place|culture|team)|amazing (team|company)|highly recommend/;
const NOISE_COMMENT_RX =
  /^(up|upp+|interessad[oa]s?|tenho interesse|mandei|enviei|aplicad[oa]|aplicado|candidatei|me candidatei|eu|top|boa|obrigad[oa]|thanks|interested|applied|done)\W*$/;

export function analyzeComments(comments: string[]): CommunitySignals {
  const out: CommunitySignals = { total: 0, salaryCritiques: 0, redFlags: 0, positive: 0, noise: 0, quotes: [] };
  const salaryQuotes: string[] = [];
  const flagQuotes: string[] = [];
  const positiveQuotes: string[] = [];
  for (const raw of comments) {
    const text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    out.total += 1;
    const f = fold(text);
    const isSalary = SALARY_CRITIQUE_RX.test(f);
    const isFlag = RED_FLAG_RX.test(f);
    const isPositive = !isSalary && !isFlag && POSITIVE_RX.test(f);
    if (isSalary) {
      out.salaryCritiques += 1;
      salaryQuotes.push(text);
    }
    if (isFlag) {
      out.redFlags += 1;
      flagQuotes.push(text);
    }
    if (isPositive) {
      out.positive += 1;
      positiveQuotes.push(text);
    }
    if (!isSalary && !isFlag && !isPositive && (NOISE_COMMENT_RX.test(f) || f.length < 12)) out.noise += 1;
  }
  const clip = (s: string) => (s.length > 140 ? `${s.slice(0, 137).trimEnd()}…` : s);
  for (const q of salaryQuotes.slice(0, 2)) out.quotes.push({ kind: 'salary', text: clip(q) });
  for (const q of flagQuotes.filter((q) => !salaryQuotes.includes(q)).slice(0, 2)) out.quotes.push({ kind: 'red_flag', text: clip(q) });
  for (const q of positiveQuotes.slice(0, 1)) out.quotes.push({ kind: 'positive', text: clip(q) });
  return out;
}

// ---------------------------------------------------------------- salary

const BENEFIT_LINE_RX =
  /\b(vale|caju|flash|swile|alelo|sodexo|ticket|va\b|vr\b|aux[ií]lio|reembolso|plano|benef[ií]cio|wellhub|gympass|totalpass|sa[uú]de|odonto|alimenta|refei|home ?office|stipend|allowance|bonus|b[oô]nus|plr|ppr|13[ºo°]?)/i;
const SALARY_LINE_RX = /\b(remunera|sal[aá]ri|faixa|pretens|compensation|salary|pay\b|pagamento|ganhos|valor mensal)/i;

function parseBrlNumber(digits: string, suffix?: string): number {
  const n = Number(digits.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return NaN;
  return /k|mil/i.test(suffix || '') ? n * 1000 : n;
}

function parseUsdNumber(digits: string, suffix?: string): number {
  const n = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(n)) return NaN;
  return /k/i.test(suffix || '') ? n * 1000 : n;
}

function cadenceOf(line: string, amount: number, currency: SalaryCurrency): SalaryCadence {
  const f = fold(line);
  if (/\/\s?(h|hr|hora|hour)\b|per hour|por hora|hourly/.test(f)) return 'hourly';
  if (/\/\s?(mes|month|mo)\b|mensal|por mes|per month|monthly|a month|ao mes/.test(f)) return 'monthly';
  if (/\/\s?(ano|year|yr)\b|anual|por ano|per year|annual|yearly|a year|ao ano|\bpa\b/.test(f)) return 'yearly';
  return currency === 'BRL' ? (amount >= 100_000 ? 'yearly' : 'monthly') : amount >= 20_000 ? 'yearly' : amount < 200 ? 'hourly' : 'monthly';
}

function toMonthly(value: number, cadence: SalaryCadence): number {
  if (cadence === 'yearly') return Math.round(value / 12);
  if (cadence === 'hourly') return Math.round(value * 160);
  return Math.round(value);
}

const BRL_RX = /R\$\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?\s?(k|mil)?(?:\s*(?:a|-|–|até|ate)\s*(?:R\$)?\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?\s?(k|mil)?)?/i;
const USD_RX = /(?:US\$|USD\s?\$?|(?<![A-Za-z])\$)\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k)?(?:\s*(?:-|–|to|a)\s*(?:US\$|USD\s?\$?|\$)?\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(k)?)?/i;

/** First declared salary in the post body, skipping benefit lines (meal vouchers, health refunds...). */
export function parseDeclaredSalary(text: string): DeclaredSalary | undefined {
  const lines = String(text || '').normalize('NFKC').split('\n');
  const candidates: Array<{ line: string; score: number }> = [];
  lines.forEach((line, i) => {
    if (!/R\$|US\$|USD|\$/.test(line)) return;
    const isBenefit = BENEFIT_LINE_RX.test(line) && !SALARY_LINE_RX.test(line);
    if (isBenefit) return;
    candidates.push({ line, score: (SALARY_LINE_RX.test(line) ? 10 : 0) - i * 0.01 });
  });
  candidates.sort((a, b) => b.score - a.score);
  for (const { line } of candidates) {
    const brl = line.match(BRL_RX);
    if (brl) {
      const a = parseBrlNumber(brl[1], brl[2]);
      const b = brl[3] ? parseBrlNumber(brl[3], brl[4] || brl[2]) : a;
      if (!Number.isFinite(a) || a < 500) continue;
      const cadence = cadenceOf(line, Math.max(a, b), 'BRL');
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return { currency: 'BRL', cadence, min, max, monthlyMin: toMonthly(min, cadence), monthlyMax: toMonthly(max, cadence), raw: brl[0].trim() };
    }
    const usd = line.match(USD_RX);
    if (usd) {
      const a = parseUsdNumber(usd[1], usd[2]);
      const b = usd[3] ? parseUsdNumber(usd[3], usd[4] || usd[2]) : a;
      if (!Number.isFinite(a) || a < 10) continue;
      const cadence = cadenceOf(line, Math.max(a, b), 'USD');
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return { currency: 'USD', cadence, min, max, monthlyMin: toMonthly(min, cadence), monthlyMax: toMonthly(max, cadence), raw: usd[0].trim() };
    }
  }
  return undefined;
}

export function detectSeniority(text: string): SeniorityLevel | undefined {
  const f = fold(text);
  if (/\b(tech lead|staff|principal|lider tecnic\w*|especialista|specialist)\b/.test(f)) return 'lead';
  if (/\b(senior|sr\.?)\b/.test(f)) return 'senior';
  if (/\b(pleno|mid[- ]?level|mid)\b/.test(f)) return 'mid';
  if (/\b(junior|jr\.?)\b/.test(f)) return 'junior';
  if (/\blead\b/.test(f)) return 'lead';
  return undefined;
}

export function detectContract(text: string): ContractType | undefined {
  const f = String(text || '').normalize('NFKC');
  const pj = /\bPJ\b/.test(f);
  const clt = /\bCLT\b/.test(f);
  if (pj && !clt) return 'PJ';
  if (clt) return 'CLT'; // both offered: compare against the lower CLT band (conservative)
  return undefined;
}

export function assessSalary(text: string): SalaryAssessment | undefined {
  const declared = parseDeclaredSalary(text);
  if (!declared) return undefined;
  // Seniority from the title area first (first ~400 chars), then the whole body.
  const seniority = detectSeniority(String(text).normalize('NFKC').slice(0, 400)) || detectSeniority(text);
  const contract = detectContract(text);
  if (!seniority) return { declared, contract, verdict: 'unknown' };
  const band =
    declared.currency === 'BRL'
      ? BRL_MONTHLY_BANDS[contract === 'PJ' ? 'PJ' : 'CLT'][seniority]
      : USD_MONTHLY_BANDS.nearshore[seniority]; // the lower international band: never overstates "below"
  const [bandMin, bandMax] = band;
  const verdict: SalaryAssessment['verdict'] =
    declared.monthlyMax < bandMin * 0.9 ? 'below' : declared.monthlyMin > bandMax ? 'above' : 'within';
  return {
    declared,
    contract,
    seniority,
    bandMin,
    bandMax,
    verdict,
    ratioToBandMin: Number((declared.monthlyMax / bandMin).toFixed(2)),
  };
}

export function analyzePostSignals(text: string): PostSignals {
  const { body, comments } = splitPostAndComments(text);
  const salary = assessSalary(body);
  const community = comments.length ? analyzeComments(comments) : undefined;
  return { body, ...(salary ? { salary } : {}), ...(community ? { community } : {}) };
}

const SENIORITY_PT: Record<SeniorityLevel, string> = { junior: 'Júnior', mid: 'Pleno', senior: 'Sênior', lead: 'Lead/Staff' };
const SENIORITY_EN: Record<SeniorityLevel, string> = { junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead/Staff' };

function money(n: number, currency: SalaryCurrency, isPt: boolean): string {
  return currency === 'BRL'
    ? `R$ ${Math.round(n).toLocaleString('pt-BR')}`
    : `US$ ${Math.round(n).toLocaleString(isPt ? 'pt-BR' : 'en-US')}`;
}

/** One-line, localized summaries for cards. Empty array when there is nothing to say. */
export function describePostSignals(signals: Pick<PostSignals, 'salary' | 'community'>, isPt: boolean): Array<{ tone: 'warn' | 'ok' | 'info'; text: string }> {
  const lines: Array<{ tone: 'warn' | 'ok' | 'info'; text: string }> = [];
  const s = signals.salary;
  if (s) {
    const declared = `${money(s.declared.monthlyMax, s.declared.currency, isPt)}${isPt ? '/mês' : '/mo'}${s.contract ? ` ${s.contract}` : ''}`;
    if (s.verdict === 'unknown' || !s.seniority || s.bandMin === undefined || s.bandMax === undefined) {
      lines.push({ tone: 'info', text: isPt ? `Salário declarado: ${declared} (senioridade não informada).` : `Declared pay: ${declared} (seniority not stated).` });
    } else {
      const band = `${money(s.bandMin, s.declared.currency, isPt)}–${money(s.bandMax, s.declared.currency, isPt)}`;
      const level = isPt ? SENIORITY_PT[s.seniority] : SENIORITY_EN[s.seniority];
      const kind = s.declared.currency === 'BRL' ? (s.contract === 'PJ' ? 'PJ' : 'CLT') : isPt ? 'remoto internacional' : 'intl remote';
      if (s.verdict === 'below') {
        lines.push({
          tone: 'warn',
          text: isPt
            ? `Salário abaixo do mercado: ${declared} para ${level} (faixa de referência ${kind}: ${band}/mês).`
            : `Below-market pay: ${declared} for ${level} (reference ${kind} band: ${band}/mo).`,
        });
      } else {
        lines.push({
          tone: 'ok',
          text: isPt
            ? `Salário ${s.verdict === 'above' ? 'acima' : 'dentro'} da faixa ${kind} de ${level} (${band}/mês): ${declared}.`
            : `Pay ${s.verdict === 'above' ? 'above' : 'within'} the ${kind} ${level} band (${band}/mo): ${declared}.`,
        });
      }
    }
  }
  const c = signals.community;
  if (c && c.total > 0) {
    const parts: string[] = [];
    if (c.salaryCritiques) parts.push(isPt ? `${c.salaryCritiques} criticam o salário` : `${c.salaryCritiques} criticize the pay`);
    if (c.redFlags) parts.push(isPt ? `${c.redFlags} com alerta` : `${c.redFlags} red flags`);
    if (c.positive) parts.push(isPt ? `${c.positive} elogiam` : `${c.positive} positive`);
    const tone = c.salaryCritiques + c.redFlags > c.positive ? 'warn' : c.positive ? 'ok' : 'info';
    lines.push({
      tone,
      text: parts.length
        ? isPt
          ? `Comentários (${c.total}): ${parts.join(' · ')}.`
          : `Comments (${c.total}): ${parts.join(' · ')}.`
        : isPt
          ? `Comentários (${c.total}): nenhum sinal relevante.`
          : `Comments (${c.total}): no relevant signals.`,
    });
  }
  return lines;
}
