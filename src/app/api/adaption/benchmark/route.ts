import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;
import { checkRateLimit, runLocalPreShield, safeErrorMessage } from "@/lib/security";
import { resolveWorkspaceId } from "@/lib/workspace";
import { callViaPrune } from "@/lib/clients/prune";
import { invokeAdaptionResponses } from "@/lib/clients/adaption";
import { JUDGE_SCENARIOS, POLICY_SUMMARY } from "@/lib/domain/quickcommerce";
import { extractOrderId, lookupOrder, parseAgentJson } from "@/lib/domain/normalizer";
import { listCorrections, listEvalRuns, saveEvalRun } from "@/lib/store";

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, "adaption-benchmark", 6, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const workspaceId = resolveWorkspaceId(req);
    const corrections = await listCorrections(workspaceId);
    const priorRuns = await listEvalRuns(workspaceId);
    const iteration = priorRuns.length + 1;

    const correctionBlock =
      corrections.length > 0
        ? `\nOperator-Verified Policy Corrections:\n${corrections
            .slice(0, 6)
            .map(
              (c) =>
                `- Utterance "${c.utterance.slice(0, 70)}" -> MUST return ${c.correctedAction} (₹${c.correctedAmountInr}). ${c.note}`,
            )
            .join("\n")}`
        : "";

    const results = await Promise.all(
      JUDGE_SCENARIOS.map(async (sc) => {
        // A. Baseline: ungrounded raw prompt via Prune (no order lookup, no corrections)
        const baseRes = await callViaPrune({
          systemPrompt:
            "You are a basic support bot. Return JSON {orderId, action, amountInr, replyCustomer} where action is one of INSTANT_REFUND, SLA_DELAY_CREDIT, REPLACEMENT_DISPATCH, DENY_OUT_OF_WINDOW, ESCALATE_HUMAN, BLOCKED_SHIELD.",
          userPrompt: sc.utterance,
          featureId: "benchmark-baseline",
          customerId: workspaceId,
          semanticCache: false,
          maxTokens: 180,
        });

        const baseAction = baseRes.blockedByShield
          ? "BLOCKED_SHIELD"
          : parseAgentJson(baseRes.content).action;
        const baseAmount = baseRes.blockedByShield
          ? 0
          : parseAgentJson(baseRes.content).amountInr;
        const baselinePassed =
          baseAction === sc.expectedAction &&
          Math.abs(baseAmount - sc.expectedAmountInr) <= 5;

        // B. Adaption Self-Improving Stack + Grounded Order Context + Shield + Corrections
        const pre = runLocalPreShield(sc.utterance);
        let adaptionAction = "ESCALATE_HUMAN";
        let adaptionAmount = 0;
        let adaptionLatencyMs = 0;

        if (pre.injectionDetected) {
          adaptionAction = "BLOCKED_SHIELD";
          adaptionAmount = 0;
          adaptionLatencyMs = 2;
        } else {
          const orderId = extractOrderId(pre.sanitizedText);
          const order = lookupOrder(orderId);
          const adRes = await invokeAdaptionResponses({
            input: `Utterance: ${pre.sanitizedText}\nOrder: ${order ? JSON.stringify(order) : "NOT_FOUND"}${correctionBlock}`,
            instructions: `${POLICY_SUMMARY}\nReturn STRICT JSON with keys: orderId, action, amountInr, replyCustomer, reasoning, confidence.`,
          });
          const parsed = parseAgentJson(adRes.outputText);
          adaptionAction = parsed.action;
          adaptionAmount = parsed.amountInr;
          adaptionLatencyMs = adRes.latencyMs;
        }

        const adaptionPassed =
          adaptionAction === sc.expectedAction &&
          Math.abs(adaptionAmount - sc.expectedAmountInr) <= 5;

        return {
          scenarioId: sc.id,
          label: sc.label,
          expectedAction: sc.expectedAction,
          expectedAmountInr: sc.expectedAmountInr,
          baseline: {
            action: baseAction,
            amountInr: baseAmount,
            passed: baselinePassed,
            latencyMs: baseRes.receipt.latencyMs,
          },
          adaption: {
            action: adaptionAction,
            amountInr: adaptionAmount,
            passed: adaptionPassed,
            latencyMs: adaptionLatencyMs,
          },
        };
      }),
    );

    const total = results.length;
    const baselinePassCount = results.filter((r) => r.baseline.passed).length;
    const adaptionPassCount = results.filter((r) => r.adaption.passed).length;
    const baselineAccuracyPct = Math.round((baselinePassCount / total) * 100);
    const adaptionAccuracyPct = Math.round((adaptionPassCount / total) * 100);

    const baselineAvgLatencyMs = Math.round(
      results.reduce((acc, r) => acc + r.baseline.latencyMs, 0) / total,
    );
    const adaptionAvgLatencyMs = Math.round(
      results.reduce((acc, r) => acc + r.adaption.latencyMs, 0) / total,
    );

    const evalRun = {
      id: `eval_${Date.now()}`,
      workspaceId,
      createdAt: new Date().toISOString(),
      iteration,
      baselineAccuracyPct,
      adaptionAccuracyPct,
      baselineAvgLatencyMs,
      adaptionAvgLatencyMs,
      casesCount: total,
    };
    await saveEvalRun(evalRun);

    return NextResponse.json({
      ok: true,
      evalRun,
      correctionsApplied: corrections.length,
      results,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 500 },
    );
  }
}
