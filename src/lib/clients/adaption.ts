import { getServerEnv } from "@/lib/env";

export interface AdaptionStackSummary {
  id: string;
  name: string;
  modelId: string;
  selfImprovement: boolean;
  raw: Record<string, unknown>;
}

async function adaptionFetch(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: unknown; rawText: string }> {
  const env = getServerEnv();
  if (!env.ADAPTION_API_KEY) {
    throw new Error("ADAPTION_API_KEY is not configured.");
  }

  const response = await fetch(`${env.ADAPTION_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.ADAPTION_API_KEY}`,
      ...(init.headers || {}),
    },
  });

  const rawText = await response.text();
  let data: unknown = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = rawText;
  }

  return { status: response.status, data, rawText };
}

export async function listAdaptionStacks(): Promise<{
  status: number;
  stacks: AdaptionStackSummary[];
  raw: unknown;
}> {
  const res = await adaptionFetch("/api/v1/stacks", { method: "GET" });
  if (res.status >= 400) {
    throw new Error(
      `Adaption listStacks failed (${res.status}): ${res.rawText.slice(0, 220)}`,
    );
  }

  const items = Array.isArray(res.data)
    ? res.data
    : res.data &&
        typeof res.data === "object" &&
        Array.isArray((res.data as Record<string, unknown>).data)
      ? ((res.data as Record<string, unknown>).data as unknown[])
      : [];

  const stacks: AdaptionStackSummary[] = items
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object"),
    )
    .map((item) => ({
      id: String(item.id ?? ""),
      name: String(item.name ?? "unnamed"),
      modelId: String(item.model_id ?? ""),
      selfImprovement: Boolean(item.self_improvement),
      raw: item,
    }));

  return { status: res.status, stacks, raw: res.data };
}

export async function ensureAdaptionOpsStack(): Promise<string> {
  const env = getServerEnv();
  if (env.ADAPTION_STACK_SLUG) {
    return env.ADAPTION_STACK_SLUG;
  }

  const existing = await listAdaptionStacks();
  const match = existing.stacks.find(
    (s) => s.name === "vaniloop-ops-fast" || s.modelId === "stack/vaniloop-ops-fast",
  );
  if (match?.modelId) return match.modelId;

  const created = await adaptionFetch("/api/v1/stacks", {
    method: "POST",
    body: JSON.stringify({
      name: "vaniloop-ops-fast",
      model: "glm-5.2",
      tools: [],
      agentic_memory: true,
      self_improvement: true,
    }),
  });
  if (created.status >= 400) {
    throw new Error(
      `Adaption createStack failed (${created.status}): ${created.rawText.slice(0, 220)}`,
    );
  }
  const obj = created.data as Record<string, unknown>;
  return String(obj.model_id || "stack/vaniloop-ops-fast");
}

export async function listAdaptionDatasets(): Promise<{
  status: number;
  datasets: Array<Record<string, unknown>>;
  raw: unknown;
}> {
  const res = await adaptionFetch("/api/v1/datasets", { method: "GET" });
  if (res.status >= 400) {
    throw new Error(
      `Adaption listDatasets failed (${res.status}): ${res.rawText.slice(0, 220)}`,
    );
  }
  const obj = res.data as Record<string, unknown> | null;
  const datasets = Array.isArray(obj?.datasets)
    ? (obj.datasets as Array<Record<string, unknown>>)
    : [];
  return { status: res.status, datasets, raw: res.data };
}

export async function inventAdaptionDataset(params: {
  name: string;
  datasetPrompt: string;
  rows?: number;
  estimate?: boolean;
}): Promise<{ status: number; raw: Record<string, unknown> }> {
  const res = await adaptionFetch("/api/v1/datasets/invent", {
    method: "POST",
    body: JSON.stringify({
      name: params.name,
      dataset_prompt: params.datasetPrompt,
      rows: params.rows ?? 10,
      estimate: params.estimate ?? true,
    }),
  });
  if (res.status >= 400) {
    throw new Error(
      `Adaption inventDataset failed (${res.status}): ${res.rawText.slice(0, 220)}`,
    );
  }
  return {
    status: res.status,
    raw: (res.data as Record<string, unknown>) || {},
  };
}

export async function invokeAdaptionResponses(params: {
  modelId?: string;
  input: string;
  instructions?: string;
}): Promise<{
  status: number;
  responseId: string | null;
  modelReported: string | null;
  outputText: string;
  raw: Record<string, unknown>;
  latencyMs: number;
}> {
  const modelId = params.modelId || (await ensureAdaptionOpsStack());
  const startedAt = Date.now();
  const res = await adaptionFetch("/api/v1/responses", {
    method: "POST",
    body: JSON.stringify({
      model: modelId,
      input: params.input,
      ...(params.instructions ? { instructions: params.instructions } : {}),
    }),
  });
  const latencyMs = Date.now() - startedAt;

  if (res.status >= 400) {
    throw new Error(
      `Adaption responses failed (${res.status}): ${res.rawText.slice(0, 240)}`,
    );
  }

  const obj = (res.data as Record<string, unknown>) || {};
  let outputText = "";
  if (typeof obj.output_text === "string") {
    outputText = obj.output_text;
  } else if (Array.isArray(obj.output)) {
    const parts: string[] = [];
    for (const item of obj.output) {
      if (
        item &&
        typeof item === "object" &&
        Array.isArray((item as Record<string, unknown>).content)
      ) {
        for (const c of (item as Record<string, unknown>).content as unknown[]) {
          if (
            c &&
            typeof c === "object" &&
            typeof (c as Record<string, unknown>).text === "string"
          ) {
            parts.push((c as Record<string, unknown>).text as string);
          }
        }
      }
    }
    outputText = parts.join("\n").trim();
  }

  return {
    status: res.status,
    responseId: typeof obj.id === "string" ? obj.id : null,
    modelReported: typeof obj.model === "string" ? obj.model : null,
    outputText,
    raw: obj,
    latencyMs,
  };
}
