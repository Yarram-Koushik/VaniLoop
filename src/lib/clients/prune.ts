import { getServerEnv } from "@/lib/env";

export interface PruneReceipt {
  requestId: string | null;
  signingKeyId: string | null;
  signature: string | null;
  signedAt: string | null;
  requestSha256: string | null;
  responseSha256: string | null;
  provider: string | null;
  modelRequested: string;
  modelServed: string;
  cacheHit: boolean;
  cacheType: string | null;
  tokensOriginal: number | null;
  tokensOptimized: number | null;
  tokensSaved: number;
  costWithoutPruneUsd: number;
  costWithPruneUsd: number;
  costSavedUsd: number;
  piiEntitiesRedacted: number;
  shieldContentScanned: boolean;
  shieldCanaryInjected: boolean;
  shieldStatus: "PASS" | "BLOCKED";
  latencyMs: number;
  raw: Record<string, unknown> | null;
}

export interface PruneChatResult {
  ok: boolean;
  content: string;
  blockedByShield: boolean;
  blockReason: string | null;
  blockCode: string | null;
  receipt: PruneReceipt;
}

function extractTextFromPruneResponse(body: Record<string, unknown>): string {
  // 1. Gemini-native shape (when Prune routes to Gemini Vault)
  if (Array.isArray(body.candidates) && body.candidates.length > 0) {
    const first = body.candidates[0] as Record<string, unknown>;
    const content = first?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    const text = parts
      .map((p) => (p && typeof p === "object" && typeof (p as Record<string, unknown>).text === "string" ? (p as Record<string, unknown>).text : ""))
      .join("")
      .trim();
    if (text) return text;
  }

  // 2. OpenAI-compatible shape
  if (Array.isArray(body.choices) && body.choices.length > 0) {
    const first = body.choices[0] as Record<string, unknown>;
    const msg = first?.message as Record<string, unknown> | undefined;
    if (msg && typeof msg.content === "string") {
      return msg.content.trim();
    }
  }

  return "";
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

export async function callViaPrune(params: {
  systemPrompt: string;
  userPrompt: string;
  featureId?: string;
  customerId?: string;
  runId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  semanticCache?: boolean;
}): Promise<PruneChatResult> {
  const env = getServerEnv();
  if (!env.PRUNE_API_KEY) {
    throw new Error("PRUNE_API_KEY is not configured.");
  }

  const model = params.model || env.PRUNE_MODEL;
  const startedAt = Date.now();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${env.PRUNE_API_KEY}`,
    "X-Prune-Feature-Id": params.featureId || "vaniloop-voice-ops",
    "X-Prune-Customer-Id": params.customerId || "judge-sandbox",
  };
  if (params.semanticCache !== false) {
    headers["X-Prune-Cache"] = "semantic";
  }
  if (params.runId) {
    headers["X-Prune-Run-Id"] = params.runId;
  }

  const response = await fetch(`${env.PRUNE_BASE_URL}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature: params.temperature ?? 0.2,
      max_tokens: params.maxTokens ?? 400,
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
  });

  const latencyMs = Date.now() - startedAt;
  const rawText = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }

  if (!response.ok) {
    const errObj =
      body.error && typeof body.error === "object"
        ? (body.error as Record<string, unknown>)
        : null;
    const errMsg = str(errObj?.message) || `Prune gateway returned ${response.status}`;
    const errCode = str(errObj?.code);
    const errReqId = str(errObj?.request_id);

    const isShieldBlock =
      response.status === 403 ||
      response.status === 400 ||
      response.status === 422 ||
      errCode === "prompt_injection" ||
      /shield|blocked|injection|pii|cap/i.test(errMsg);

    if (isShieldBlock) {
      return {
        ok: false,
        content: "",
        blockedByShield: true,
        blockReason: errMsg,
        blockCode: errCode || "shield_blocked",
        receipt: {
          requestId: errReqId,
          signingKeyId: null,
          signature: response.headers.get("x-prune-receipt-signature"),
          signedAt: new Date().toISOString(),
          requestSha256: null,
          responseSha256: null,
          provider: response.headers.get("x-prune-provider") || "prune-shield",
          modelRequested: model,
          modelServed: "blocked-before-upstream",
          cacheHit: false,
          cacheType: "blocked",
          tokensOriginal: null,
          tokensOptimized: 0,
          tokensSaved: 0,
          costWithoutPruneUsd: 0,
          costWithPruneUsd: 0,
          costSavedUsd: 0,
          piiEntitiesRedacted: 0,
          shieldContentScanned: true,
          shieldCanaryInjected: false,
          shieldStatus: "BLOCKED",
          latencyMs,
          raw: body,
        },
      };
    }

    throw new Error(`Prune error (${response.status}): ${errMsg}`);
  }

  const meta =
    body.prune_metadata && typeof body.prune_metadata === "object"
      ? (body.prune_metadata as Record<string, unknown>)
      : null;

  const content = extractTextFromPruneResponse(body);

  return {
    ok: true,
    content,
    blockedByShield: false,
    blockReason: null,
    blockCode: null,
    receipt: {
      requestId: str(meta?.receipt_request_id),
      signingKeyId: str(meta?.receipt_signing_key_id),
      signature:
        str(meta?.receipt_signature) ||
        response.headers.get("x-prune-receipt-signature"),
      signedAt:
        str(meta?.receipt_signed_at) ||
        response.headers.get("x-prune-receipt-signed-at"),
      requestSha256: str(meta?.receipt_request_sha256),
      responseSha256: str(meta?.receipt_response_sha256),
      provider:
        str(meta?.provider) || response.headers.get("x-prune-provider"),
      modelRequested: model,
      modelServed:
        str(meta?.receipt_model) ||
        str(body.modelVersion) ||
        response.headers.get("x-prune-served-model") ||
        model,
      cacheHit:
        Boolean(meta?.cache_hit) ||
        response.headers.get("x-prune-cache-hit") === "true",
      cacheType:
        str(meta?.cache_type) || response.headers.get("x-prune-cache-type"),
      tokensOriginal:
        typeof meta?.original_tokens === "number" ? meta.original_tokens : null,
      tokensOptimized:
        typeof meta?.optimized_tokens === "number" ? meta.optimized_tokens : null,
      tokensSaved: num(meta?.tokens_saved, 0),
      costWithoutPruneUsd: num(meta?.cost_without_prune_usd, 0),
      costWithPruneUsd: num(meta?.cost_with_prune_usd, 0),
      costSavedUsd: num(
        meta?.total_effective_savings_usd ?? meta?.cost_saved_usd,
        0,
      ),
      piiEntitiesRedacted: num(meta?.pii_entities_redacted, 0),
      shieldContentScanned: Boolean(meta?.shield_content_scanned),
      shieldCanaryInjected: Boolean(meta?.shield_canary_injected),
      shieldStatus: "PASS",
      latencyMs,
      raw: meta,
    },
  };
}
