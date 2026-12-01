/**
 * LGPD Privacy Guard: Sanitizes Brazilian CPF and RG identifiers before any outbound LLM call.
 */

export interface PiiSanitizeResult {
  sanitized: string;
  redactedCount: number;
}

// Formatted CPF: 000.000.000-00
const FORMATTED_CPF_REGEX = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;

// Labeled unformatted or loosely punctuated CPF: "CPF: 12345678900" or "CPF 123 456 789 00"
const LABELED_CPF_REGEX = /\b(CPF\s*[:#-]?\s*)(\d{3}[.\s-]?\d{3}[.\s-]?\d{3}[.\s-]?\d{2})\b/gi;

// Formatted RG: 00.000.000-0 or 00.000.000-X
const FORMATTED_RG_REGEX = /\b\d{1,2}\.\d{3}\.\d{3}-[\dXx]\b/g;

// Labeled RG: "RG: 123456789" or "RG 12.345.678-X" or "RG SSP/SP 12345678-9"
const LABELED_RG_REGEX =
  /\b(RG(?:\s+[A-Z]{2,5}(?:\/[A-Z]{2})?)?\s*[:#-]?\s*)(\d{1,2}\.?\d{3}\.?\d{3}-?[\dXx]|\d{7,10}[\dXx]?)\b/gi;

export function sanitizeBrazilianPiiText(input: string): PiiSanitizeResult {
  if (!input || typeof input !== 'string') {
    return { sanitized: input ?? '', redactedCount: 0 };
  }

  let redactedCount = 0;
  let output = input;

  output = output.replace(LABELED_CPF_REGEX, (_match, prefix: string) => {
    redactedCount += 1;
    return `${prefix}[REDACTED_CPF]`;
  });

  output = output.replace(FORMATTED_CPF_REGEX, () => {
    redactedCount += 1;
    return '[REDACTED_CPF]';
  });

  output = output.replace(LABELED_RG_REGEX, (_match, prefix: string) => {
    redactedCount += 1;
    return `${prefix}[REDACTED_RG]`;
  });

  output = output.replace(FORMATTED_RG_REGEX, () => {
    redactedCount += 1;
    return '[REDACTED_RG]';
  });

  return { sanitized: output, redactedCount };
}

export function sanitizePiiPayload<T>(payload: T): { sanitized: T; redactedCount: number } {
  let totalRedacted = 0;

  function walk(value: unknown): unknown {
    if (typeof value === 'string') {
      const res = sanitizeBrazilianPiiText(value);
      totalRedacted += res.redactedCount;
      return res.sanitized;
    }
    if (Array.isArray(value)) {
      return value.map((item) => walk(item));
    }
    if (value !== null && typeof value === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        result[key] = walk(val);
      }
      return result;
    }
    return value;
  }

  return {
    sanitized: walk(payload) as T,
    redactedCount: totalRedacted,
  };
}
