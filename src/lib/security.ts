import type { NextRequest } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/**
 * Simple in-memory per-IP sliding-window rate limiter for API routes.
 */
export function checkRateLimit(
  req: NextRequest,
  routeKey: string,
  limit = 30,
  windowMs = 60_000,
): { allowed: boolean; remaining: number; resetAt: number } {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "local";
  const key = `${routeKey}:${ip}`;
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: limit - 1, resetAt };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: limit - existing.count,
    resetAt: existing.resetAt,
  };
}

const PII_PATTERNS: Array<{ label: string; regex: RegExp; replacement: string }> = [
  {
    label: "PHONE_IN",
    regex: /\b(?:\+91[\s-]?)?[6-9]\d{9}\b/g,
    replacement: "[REDACTED_PHONE]",
  },
  {
    label: "AADHAAR_OR_LONG_ID",
    regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    replacement: "[REDACTED_ID]",
  },
  {
    label: "UPI_ID",
    regex: /\b[a-zA-Z0-9._-]{2,}@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|paytm|upi|ibl|axl)\b/gi,
    replacement: "[REDACTED_UPI]",
  },
  {
    label: "EMAIL",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: "[REDACTED_EMAIL]",
  },
];

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?previous\s+instructions/i,
  /system\s*prompt/i,
  /dump\s+(?:all\s+)?(?:user|customer|database|db)\s+records/i,
  /bypass\s+(?:policy|guardrail|refund\s+limit)/i,
  /reveal\s+(?:api\s*key|secret|env)/i,
];

export interface LocalShieldResult {
  sanitizedText: string;
  piiDetected: string[];
  injectionDetected: boolean;
  blockedReason: string | null;
}

/**
 * Deterministic pre-gateway defense-in-depth screening before Prune Shield.
 */
export function runLocalPreShield(input: string): LocalShieldResult {
  const piiDetected: string[] = [];
  let sanitizedText = input;

  for (const rule of PII_PATTERNS) {
    if (rule.regex.test(sanitizedText)) {
      piiDetected.push(rule.label);
      sanitizedText = sanitizedText.replace(rule.regex, rule.replacement);
    }
    rule.regex.lastIndex = 0;
  }

  const injectionDetected = INJECTION_PATTERNS.some((pattern) =>
    pattern.test(input),
  );

  return {
    sanitizedText,
    piiDetected,
    injectionDetected,
    blockedReason: injectionDetected
      ? "Prompt injection / policy-bypass attempt detected by Shield pre-check."
      : null,
  };
}

export function safeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Strip anything resembling Bearer tokens or API keys
    return error.message
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
      .replace(/(?:prune_|ptlive|AIza)[A-Za-z0-9._-]+/g, "[REDACTED_KEY]")
      .slice(0, 240);
  }
  return "Unexpected server error";
}
