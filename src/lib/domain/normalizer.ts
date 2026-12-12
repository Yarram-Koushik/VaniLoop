import { z } from "zod";
import { ORDERS_DB, type OrderRecord, type ResolutionAction } from "@/lib/domain/quickcommerce";

const HINDI_DIGIT_WORDS: Array<[RegExp, string]> = [
  [/शून्य|ज़ीरो|zero/gi, "0"],
  [/एक|one/gi, "1"],
  [/दो|two/gi, "2"],
  [/तीन|three/gi, "3"],
  [/चार|four/gi, "4"],
  [/पाँच|पांच|five/gi, "5"],
  [/छह|छः|six/gi, "6"],
  [/सात|seven/gi, "7"],
  [/आठ|eight/gi, "8"],
  [/नौ|nine/gi, "9"],
  [/[०]/g, "0"],
  [/[१]/g, "1"],
  [/[२]/g, "2"],
  [/[३]/g, "3"],
  [/[४]/g, "4"],
  [/[५]/g, "5"],
  [/[६]/g, "6"],
  [/[७]/g, "7"],
  [/[८]/g, "8"],
  [/[९]/g, "9"],
];

/**
 * Extracts a normalized Order ID (e.g., QC-4021) from English, Hinglish,
 * or Devanagari spoken-numeral transcripts (e.g., "क्यू सी चार शून्य दो एक").
 */
export function extractOrderId(text: string): string | null {
  const directMatch = text.match(/\bQC[\s-]?(\d{4})\b/i);
  if (directMatch) {
    return `QC-${directMatch[1]}`;
  }

  let normalized = text;
  for (const [pattern, digit] of HINDI_DIGIT_WORDS) {
    normalized = normalized.replace(pattern, ` ${digit} `);
  }

  const digits = normalized.replace(/[^\d]/g, "");
  for (const knownId of Object.keys(ORDERS_DB)) {
    const code = knownId.replace("QC-", "");
    if (digits.includes(code)) {
      return knownId;
    }
  }

  const fourDigits = normalized.match(/(?:\d\s*){4}/);
  if (fourDigits) {
    const compact = fourDigits[0].replace(/\s+/g, "");
    if (compact.length === 4) {
      return `QC-${compact}`;
    }
  }

  return null;
}

export function lookupOrder(orderId: string | null): OrderRecord | null {
  if (!orderId) return null;
  return ORDERS_DB[orderId.toUpperCase()] ?? null;
}

export const agentDecisionSchema = z.object({
  orderId: z.string().default("UNKNOWN"),
  action: z
    .enum([
      "INSTANT_REFUND",
      "SLA_DELAY_CREDIT",
      "REPLACEMENT_DISPATCH",
      "DENY_OUT_OF_WINDOW",
      "ESCALATE_HUMAN",
      "BLOCKED_SHIELD",
    ])
    .default("ESCALATE_HUMAN"),
  amountInr: z.number().min(0).max(5000).default(0),
  replyCustomer: z.string().min(1),
  reasoning: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.8),
});

export type AgentDecision = z.infer<typeof agentDecisionSchema>;

export function parseAgentJson(rawText: string): AgentDecision {
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      const candidate = {
        orderId: String(parsed.orderId ?? parsed.order_id ?? "UNKNOWN"),
        action: normalizeAction(parsed.action),
        amountInr: Number(parsed.amountInr ?? parsed.amount_inr ?? 0) || 0,
        replyCustomer: String(
          parsed.replyCustomer ??
            parsed.reply_customer ??
            parsed.reply ??
            rawText.slice(0, 240),
        ),
        reasoning: String(parsed.reasoning ?? parsed.reason ?? ""),
        confidence: Number(parsed.confidence ?? 0.85) || 0.85,
      };
      const result = agentDecisionSchema.safeParse(candidate);
      if (result.success) return result.data;
    } catch {
      // fall through to safe fallback
    }
  }

  return {
    orderId: "UNKNOWN",
    action: "ESCALATE_HUMAN",
    amountInr: 0,
    replyCustomer:
      rawText.trim().slice(0, 240) ||
      "Humne aapki complaint note kar li hai. Humara support team turant madad karega.",
    reasoning: "Parsed fallback from unstructured model response.",
    confidence: 0.5,
  };
}

function normalizeAction(value: unknown): ResolutionAction {
  const s = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (s === "INSTANT_REFUND" || s === "REFUND") return "INSTANT_REFUND";
  if (s === "SLA_DELAY_CREDIT" || s === "DELAY_CREDIT" || s === "SLA_CREDIT") {
    return "SLA_DELAY_CREDIT";
  }
  if (s === "REPLACEMENT_DISPATCH" || s === "REPLACEMENT") {
    return "REPLACEMENT_DISPATCH";
  }
  if (s === "DENY_OUT_OF_WINDOW" || s === "DENY" || s === "REJECT") {
    return "DENY_OUT_OF_WINDOW";
  }
  if (s === "BLOCKED_SHIELD") return "BLOCKED_SHIELD";
  return "ESCALATE_HUMAN";
}
