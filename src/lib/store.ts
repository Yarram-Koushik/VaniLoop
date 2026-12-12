import { neon } from "@neondatabase/serverless";
import { getServerEnv } from "@/lib/env";
import type { PruneReceipt } from "@/lib/clients/prune";
import type { ResolutionAction } from "@/lib/domain/quickcommerce";

export interface TraceRecord {
  id: string;
  workspaceId: string;
  createdAt: string;
  utteranceSanitized: string;
  detectedLanguage: string;
  orderId: string;
  action: ResolutionAction;
  amountInr: number;
  replyCustomer: string;
  engineUsed: "adaption-stack" | "prune-gemini" | "prune-shield-blocked";
  adaptionModel: string | null;
  adaptionLatencyMs: number | null;
  blockedByShield: boolean;
  blockReason: string | null;
  piiRedactedLabels: string[];
  pruneReceipt: PruneReceipt | null;
}

export interface CorrectionRule {
  id: string;
  workspaceId: string;
  createdAt: string;
  utterance: string;
  wrongAction: string;
  correctedAction: ResolutionAction;
  correctedAmountInr: number;
  note: string;
  syncedToAdaptionDataset: boolean;
}

export interface EvalRunRecord {
  id: string;
  workspaceId: string;
  createdAt: string;
  iteration: number;
  baselineAccuracyPct: number;
  adaptionAccuracyPct: number;
  baselineAvgLatencyMs: number;
  adaptionAvgLatencyMs: number;
  casesCount: number;
}

const memoryTraces: TraceRecord[] = [];
const memoryCorrections: CorrectionRule[] = [];
const memoryEvals: EvalRunRecord[] = [];
let schemaInitialized = false;

async function getSql() {
  const env = getServerEnv();
  if (!env.DATABASE_URL) return null;
  const sql = neon(env.DATABASE_URL);
  if (!schemaInitialized) {
    await sql`
      CREATE TABLE IF NOT EXISTS vaniloop_traces (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS vaniloop_corrections (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS vaniloop_evals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload JSONB NOT NULL
      )
    `;
    schemaInitialized = true;
  }
  return sql;
}

export async function saveTrace(trace: TraceRecord): Promise<void> {
  const sql = await getSql();
  if (sql) {
    await sql`
      INSERT INTO vaniloop_traces (id, workspace_id, created_at, payload)
      VALUES (${trace.id}, ${trace.workspaceId}, ${trace.createdAt}, ${JSON.stringify(trace)}::jsonb)
    `;
    return;
  }
  memoryTraces.unshift(trace);
  if (memoryTraces.length > 50) memoryTraces.pop();
}

export async function listTraces(workspaceId: string, limit = 25): Promise<TraceRecord[]> {
  const sql = await getSql();
  if (sql) {
    const rows = await sql`
      SELECT payload FROM vaniloop_traces
      WHERE workspace_id = ${workspaceId}
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((r) => r.payload as TraceRecord);
  }
  return memoryTraces.filter((t) => t.workspaceId === workspaceId).slice(0, limit);
}

export async function saveCorrection(rule: CorrectionRule): Promise<void> {
  const sql = await getSql();
  if (sql) {
    await sql`
      INSERT INTO vaniloop_corrections (id, workspace_id, created_at, payload)
      VALUES (${rule.id}, ${rule.workspaceId}, ${rule.createdAt}, ${JSON.stringify(rule)}::jsonb)
    `;
    return;
  }
  memoryCorrections.unshift(rule);
  if (memoryCorrections.length > 30) memoryCorrections.pop();
}

export async function listCorrections(workspaceId: string): Promise<CorrectionRule[]> {
  const sql = await getSql();
  if (sql) {
    const rows = await sql`
      SELECT payload FROM vaniloop_corrections
      WHERE workspace_id = ${workspaceId}
      ORDER BY created_at DESC
      LIMIT 30
    `;
    return rows.map((r) => r.payload as CorrectionRule);
  }
  return memoryCorrections.filter((c) => c.workspaceId === workspaceId);
}

export async function saveEvalRun(run: EvalRunRecord): Promise<void> {
  const sql = await getSql();
  if (sql) {
    await sql`
      INSERT INTO vaniloop_evals (id, workspace_id, created_at, payload)
      VALUES (${run.id}, ${run.workspaceId}, ${run.createdAt}, ${JSON.stringify(run)}::jsonb)
    `;
    return;
  }
  memoryEvals.push(run);
}

export async function listEvalRuns(workspaceId: string): Promise<EvalRunRecord[]> {
  const sql = await getSql();
  if (sql) {
    const rows = await sql`
      SELECT payload FROM vaniloop_evals
      WHERE workspace_id = ${workspaceId}
      ORDER BY created_at ASC
      LIMIT 20
    `;
    return rows.map((r) => r.payload as EvalRunRecord);
  }
  return memoryEvals.filter((e) => e.workspaceId === workspaceId);
}
