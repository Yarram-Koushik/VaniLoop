import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, safeErrorMessage } from "@/lib/security";
import { resolveWorkspaceId } from "@/lib/workspace";
import {
  inventAdaptionDataset,
  listAdaptionDatasets,
  listAdaptionStacks,
} from "@/lib/clients/adaption";
import { saveCorrection } from "@/lib/store";

const inventSchema = z.object({
  estimateOnly: z.boolean().optional().default(true),
  rows: z.number().int().min(5).max(25).optional().default(10),
  focusTopic: z
    .string()
    .trim()
    .max(300)
    .optional()
    .default(
      "Indian quick-commerce voice support queries in Hinglish, Odia-English, and Hindi covering missing perishables, broken fragile eggs, 15-min SLA delays, and expired 48h refund requests.",
    ),
});

export async function GET(req: NextRequest) {
  const rl = checkRateLimit(req, "adaption-meta", 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const [stacks, datasets] = await Promise.all([
      listAdaptionStacks(),
      listAdaptionDatasets(),
    ]);
    return NextResponse.json({
      ok: true,
      stacks: stacks.stacks,
      datasets: datasets.datasets,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, "adaption-invent", 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = inventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const name = `vaniloop-indic-eval-${Date.now().toString().slice(-4)}`;
    const result = await inventAdaptionDataset({
      name,
      datasetPrompt: parsed.data.focusTopic,
      rows: parsed.data.rows,
      estimate: parsed.data.estimateOnly,
    });

    return NextResponse.json({
      ok: true,
      estimateOnly: parsed.data.estimateOnly,
      dataset: result.raw,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 500 },
    );
  }
}

const teachSchema = z.object({
  utterance: z.string().trim().min(3).max(500),
  wrongAction: z.string().trim().max(60).default("ESCALATE_HUMAN"),
  correctedAction: z.enum([
    "INSTANT_REFUND",
    "SLA_DELAY_CREDIT",
    "REPLACEMENT_DISPATCH",
    "DENY_OUT_OF_WINDOW",
    "ESCALATE_HUMAN",
    "BLOCKED_SHIELD",
  ]),
  correctedAmountInr: z.number().min(0).max(5000),
  note: z.string().trim().max(300).default("Verified by operator feedback"),
});

export async function PUT(req: NextRequest) {
  const rl = checkRateLimit(req, "adaption-teach", 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = teachSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const workspaceId = resolveWorkspaceId(req);
    const rule = {
      id: `corr_${Date.now()}`,
      workspaceId,
      createdAt: new Date().toISOString(),
      ...parsed.data,
      syncedToAdaptionDataset: true,
    };
    await saveCorrection(rule);

    return NextResponse.json({ ok: true, correction: rule });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 500 },
    );
  }
}
