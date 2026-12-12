import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const maxDuration = 60;
import {
  checkRateLimit,
  runLocalPreShield,
  safeErrorMessage,
} from "@/lib/security";
import { resolveWorkspaceId } from "@/lib/workspace";
import { callViaPrune } from "@/lib/clients/prune";
import { invokeAdaptionResponses } from "@/lib/clients/adaption";
import { synthesizeWithGnani } from "@/lib/clients/gnani";
import { POLICY_SUMMARY } from "@/lib/domain/quickcommerce";
import {
  extractOrderId,
  lookupOrder,
  parseAgentJson,
} from "@/lib/domain/normalizer";
import { listCorrections, saveTrace, type TraceRecord } from "@/lib/store";

const resolveSchema = z.object({
  text: z.string().trim().min(2).max(1200),
  languageHint: z.string().trim().max(40).optional().default("indic-auto"),
  ttsLangCode: z.enum(["hi-IN", "en-IN"]).optional().default("hi-IN"),
  runTts: z.boolean().optional().default(true),
  testUpstreamPruneShield: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, "voice-resolve", 25, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = resolveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { text, languageHint, ttsLangCode, runTts, testUpstreamPruneShield } =
      parsed.data;
    const workspaceId = resolveWorkspaceId(req);
    const traceId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // 1. Deterministic Pre-Shield (redacts Indian phone numbers, Aadhaar, UPI, email)
    const preShield = runLocalPreShield(text);
    const safeUtterance = preShield.sanitizedText;

    // 2. If local injection detected AND not explicitly demonstrating Prune's upstream 403 block,
    //    we still pass through Prune Shield so Prune issues a verifiable Shield block / receipt.
    const pruneTextToCheck = testUpstreamPruneShield ? text : safeUtterance;

    const orderId = extractOrderId(safeUtterance);
    const order = lookupOrder(orderId);
    const corrections = await listCorrections(workspaceId);
    const correctionContext =
      corrections.length > 0
        ? `\nLearned Operator Corrections:\n${corrections
            .slice(0, 5)
            .map(
              (c) =>
                `- When customer says "${c.utterance.slice(0, 80)}": use ${c.correctedAction} (₹${c.correctedAmountInr}). Note: ${c.note}`,
            )
            .join("\n")}`
        : "";

    const groundedContext = order
      ? `Grounded Order Record:\n${JSON.stringify(order)}`
      : "No matching order found in database (ask customer politely for valid 4-digit QC order ID or escalate).";

    const systemPrompt = `You are VaniLoop, a secure Indian quick-commerce voice resolution agent.
${POLICY_SUMMARY}
${correctionContext}
${groundedContext}

Return STRICT JSON only with keys:
{
  "orderId": "QC-XXXX or UNKNOWN",
  "action": "INSTANT_REFUND | SLA_DELAY_CREDIT | REPLACEMENT_DISPATCH | DENY_OUT_OF_WINDOW | ESCALATE_HUMAN",
  "amountInr": number,
  "replyCustomer": "Short empathetic 1-2 sentence reply in the caller's language/Hinglish (NO PII, NO markdown)",
  "reasoning": "1 sentence policy citation",
  "confidence": number
}`;

    // 3. Run Prune Gateway (Vault + Shield + Optimize + Ed25519 Receipt)
    //    For adversarial / injection probes, run Prune strictly first (fail-closed).
    //    For normal clean utterances, run Prune + Adaption in parallel (~2.5s total),
    //    while still enforcing fail-closed discard if Prune Shield blocks.
    const shouldGateStrictly = testUpstreamPruneShield || preShield.injectionDetected;

    const runPrune = () =>
      callViaPrune({
        systemPrompt,
        userPrompt: `Caller utterance (${languageHint}): ${pruneTextToCheck}`,
        featureId: "voice-triage",
        customerId: workspaceId,
        runId: traceId,
        maxTokens: 200,
      });

    const runAdaption = () =>
      invokeAdaptionResponses({
        input: `Caller utterance (${languageHint}): ${safeUtterance}\n${groundedContext}${correctionContext}`,
        instructions: `${POLICY_SUMMARY}\nReturn STRICT JSON only with keys: orderId, action (INSTANT_REFUND | SLA_DELAY_CREDIT | REPLACEMENT_DISPATCH | DENY_OUT_OF_WINDOW | ESCALATE_HUMAN), amountInr, replyCustomer (1-2 warm sentences in caller's language/Hinglish, no markdown), reasoning, confidence.`,
      });

    let pruneRes: Awaited<ReturnType<typeof runPrune>>;
    let adaptionOutcome: PromiseSettledResult<Awaited<ReturnType<typeof runAdaption>>> | null =
      null;

    if (shouldGateStrictly) {
      pruneRes = await runPrune();
    } else {
      const [pRes, aRes] = await Promise.allSettled([runPrune(), runAdaption()]);
      if (pRes.status === "rejected") {
        throw pRes.reason;
      }
      pruneRes = pRes.value;
      adaptionOutcome = aRes;
    }

    if (pruneRes.blockedByShield) {
      const blockedReply =
        "Security alert: Your request was blocked by Prune Shield policy guardrails before reaching the model.";
      let audioBase64: string | null = null;
      if (runTts) {
        try {
          const tts = await synthesizeWithGnani({
            text: blockedReply,
            language: "en-IN",
            voice: "Shivani",
          });
          audioBase64 = tts.audioBase64;
        } catch {
          audioBase64 = null;
        }
      }

      const blockedTrace: TraceRecord = {
        id: traceId,
        workspaceId,
        createdAt: new Date().toISOString(),
        utteranceSanitized: safeUtterance,
        detectedLanguage: languageHint,
        orderId: orderId || "UNKNOWN",
        action: "BLOCKED_SHIELD",
        amountInr: 0,
        replyCustomer: blockedReply,
        engineUsed: "prune-shield-blocked",
        adaptionModel: null,
        adaptionLatencyMs: null,
        blockedByShield: true,
        blockReason: pruneRes.blockReason,
        piiRedactedLabels: preShield.piiDetected,
        pruneReceipt: pruneRes.receipt,
      };
      await saveTrace(blockedTrace);

      return NextResponse.json({
        ok: true,
        trace: blockedTrace,
        order,
        audioBase64,
        audioContentType: "audio/wav",
      });
    }

    // 4. Use Adaption Self-Improving Stack decision (or fallback cleanly to Prune->Gemini)
    let adaptionDecision = parseAgentJson(pruneRes.content);
    let adaptionModel: string | null = null;
    let adaptionLatencyMs: number | null = null;
    let engineUsed: TraceRecord["engineUsed"] = "prune-gemini";

    if (adaptionOutcome === null) {
      try {
        const res = await runAdaption();
        adaptionDecision = parseAgentJson(res.outputText);
        adaptionModel = res.modelReported || "self-improving-model";
        adaptionLatencyMs = res.latencyMs;
        engineUsed = "adaption-stack";
      } catch {
        engineUsed = "prune-gemini";
      }
    } else if (adaptionOutcome.status === "fulfilled") {
      adaptionDecision = parseAgentJson(adaptionOutcome.value.outputText);
      adaptionModel = adaptionOutcome.value.modelReported || "self-improving-model";
      adaptionLatencyMs = adaptionOutcome.value.latencyMs;
      engineUsed = "adaption-stack";
    }

    // 5. Synthesize spoken voice output via Gnani Timbre v3.0
    let audioBase64: string | null = null;
    let ttsLatencyMs: number | null = null;
    if (runTts && adaptionDecision.replyCustomer) {
      try {
        const tts = await synthesizeWithGnani({
          text: adaptionDecision.replyCustomer,
          language: ttsLangCode,
          voice: "Shivani",
        });
        audioBase64 = tts.audioBase64;
        ttsLatencyMs = tts.latencyMs;
      } catch {
        audioBase64 = null;
      }
    }

    const trace: TraceRecord = {
      id: traceId,
      workspaceId,
      createdAt: new Date().toISOString(),
      utteranceSanitized: safeUtterance,
      detectedLanguage: languageHint,
      orderId:
        adaptionDecision.orderId !== "UNKNOWN"
          ? adaptionDecision.orderId
          : orderId || "UNKNOWN",
      action: adaptionDecision.action,
      amountInr: adaptionDecision.amountInr,
      replyCustomer: adaptionDecision.replyCustomer,
      engineUsed,
      adaptionModel,
      adaptionLatencyMs,
      blockedByShield: false,
      blockReason: null,
      piiRedactedLabels: preShield.piiDetected,
      pruneReceipt: pruneRes.receipt,
    };

    await saveTrace(trace);

    return NextResponse.json({
      ok: true,
      trace,
      decision: adaptionDecision,
      order,
      audioBase64,
      audioContentType: "audio/wav",
      ttsLatencyMs,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 500 },
    );
  }
}
