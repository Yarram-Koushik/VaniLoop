import { NextRequest, NextResponse } from "next/server";
import { getIntegrationStatus } from "@/lib/env";
import { checkRateLimit, safeErrorMessage } from "@/lib/security";
import { callViaPrune } from "@/lib/clients/prune";
import { synthesizeWithGnani } from "@/lib/clients/gnani";
import { listAdaptionDatasets, listAdaptionStacks } from "@/lib/clients/adaption";

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, "smoke-test", 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const status = getIntegrationStatus();
  const results: Record<string, unknown> = { status };

  if (status.prune) {
    try {
      const pruneRes = await callViaPrune({
        systemPrompt: "Reply with the exact word OK.",
        userPrompt: "Ping",
        featureId: "vaniloop-smoke-test",
      });
      results.prune = {
        ok: pruneRes.ok,
        provider: pruneRes.receipt.provider,
        modelServed: pruneRes.receipt.modelServed,
        latencyMs: pruneRes.receipt.latencyMs,
        cacheHit: pruneRes.receipt.cacheHit,
        hasSignature: Boolean(pruneRes.receipt.signature),
        sampleContent: pruneRes.content.slice(0, 60),
      };
    } catch (err) {
      results.prune = { ok: false, error: safeErrorMessage(err) };
    }
  } else {
    results.prune = { ok: false, error: "PRUNE_API_KEY not set" };
  }

  if (status.adaption) {
    try {
      const [stacksRes, datasetsRes] = await Promise.all([
        listAdaptionStacks(),
        listAdaptionDatasets(),
      ]);
      results.adaption = {
        ok: true,
        stackCount: stacksRes.stacks.length,
        stacks: stacksRes.stacks.map((s) => ({
          id: s.id,
          name: s.name,
          modelId: s.modelId,
          selfImprovement: s.selfImprovement,
        })),
        datasetCount: datasetsRes.datasets.length,
      };
    } catch (err) {
      results.adaption = { ok: false, error: safeErrorMessage(err) };
    }
  } else {
    results.adaption = { ok: false, error: "ADAPTION_API_KEY not set" };
  }

  if (status.gnani) {
    try {
      const ttsRes = await synthesizeWithGnani({
        text: "Namaste, VaniLoop connected.",
        language: "en-IN",
        voice: "Shivani",
      });
      results.gnani = {
        ok: true,
        latencyMs: ttsRes.latencyMs,
        audioBytesApprox: Math.floor((ttsRes.audioBase64.length * 3) / 4),
        contentType: ttsRes.contentType,
      };
    } catch (err) {
      results.gnani = { ok: false, error: safeErrorMessage(err) };
    }
  } else {
    results.gnani = { ok: false, error: "GNANI_API_KEY not set" };
  }

  return NextResponse.json(results);
}
