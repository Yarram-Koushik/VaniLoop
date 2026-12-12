"use client";

import React, { useEffect, useState } from "react";
import {
  Play,
  Database,
  Loader2,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import type { CorrectionRule, EvalRunRecord } from "@/lib/store";

interface BenchmarkCaseResult {
  scenarioId: string;
  label: string;
  expectedAction: string;
  expectedAmountInr: number;
  baseline: {
    action: string;
    amountInr: number;
    passed: boolean;
    latencyMs: number;
  };
  adaption: {
    action: string;
    amountInr: number;
    passed: boolean;
    latencyMs: number;
  };
}

interface AdaptionLabTabProps {
  evalRuns: EvalRunRecord[];
  corrections: CorrectionRule[];
  onRefresh: () => void;
}

export function AdaptionLabTab({
  evalRuns,
  corrections,
  onRefresh,
}: AdaptionLabTabProps) {
  const [stacks, setStacks] = useState<
    Array<{ id: string; name: string; modelId: string; selfImprovement: boolean }>
  >([]);
  const [datasets, setDatasets] = useState<Array<Record<string, unknown>>>([]);
  const [runningBench, setRunningBench] = useState(false);
  const [benchResult, setBenchResult] = useState<{
    evalRun: EvalRunRecord;
    correctionsApplied: number;
    results: BenchmarkCaseResult[];
  } | null>(null);

  const [inventing, setInventing] = useState(false);
  const [inventResult, setInventResult] = useState<Record<string, unknown> | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refreshMeta = async () => {
    try {
      const res = await fetch("/api/adaption/datasets");
      const data = (await res.json()) as {
        ok: boolean;
        stacks?: Array<{
          id: string;
          name: string;
          modelId: string;
          selfImprovement: boolean;
        }>;
        datasets?: Array<Record<string, unknown>>;
      };
      if (data.ok) {
        setStacks(data.stacks || []);
        setDatasets(data.datasets || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/adaption/datasets")
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        setStacks(data.stacks || []);
        setDatasets(data.datasets || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function runBenchmark() {
    setRunningBench(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/adaption/benchmark", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Benchmark failed");
      } else {
        setBenchResult(data);
        onRefresh();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setRunningBench(false);
    }
  }

  async function runDatasetInvent(estimateOnly: boolean) {
    setInventing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/adaption/datasets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estimateOnly, rows: 10 }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Adaption dataset invent failed");
      } else {
        setInventResult(data.dataset);
        if (!estimateOnly) void refreshMeta();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setInventing(false);
    }
  }

  const latestRun = benchResult?.evalRun || evalRuns[evalRuns.length - 1];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Benchmark Summary Card */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Policy Accuracy Benchmark
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Live comparison between ungrounded Gemini and Adaption Self-Improving Stack across 5 multilingual cases.
              </p>
            </div>
            <button
              type="button"
              disabled={runningBench}
              onClick={runBenchmark}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
            >
              {runningBench ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Evaluating 5 Cases...
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Run Live Benchmark
                </>
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          {latestRun && (
            <div className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <div className="text-[11px] text-zinc-500">Baseline</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-zinc-800">
                    {latestRun.baselineAccuracyPct}%
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                  <div className="text-[11px] text-emerald-800">Adaption Stack</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700">
                    {latestRun.adaptionAccuracyPct}%
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <div className="text-[11px] text-zinc-500">Accuracy Lift</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-zinc-900">
                    {latestRun.adaptionAccuracyPct - latestRun.baselineAccuracyPct >= 0
                      ? "+"
                      : ""}
                    {latestRun.adaptionAccuracyPct - latestRun.baselineAccuracyPct}%
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                  <div className="text-[11px] text-zinc-500">Learned Rules</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-zinc-900">
                    {corrections.length}
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/60 p-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[11px] text-zinc-600">
                    <span>Ungrounded Baseline (Gemini)</span>
                    <span>{latestRun.baselineAccuracyPct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className="h-full bg-zinc-500 transition-all"
                      style={{ width: `${latestRun.baselineAccuracyPct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[11px] text-emerald-800">
                    <span>Adaption Self-Improving Stack</span>
                    <span>{latestRun.adaptionAccuracyPct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className="h-full bg-emerald-600 transition-all"
                      style={{ width: `${latestRun.adaptionAccuracyPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Adaption Stack & Dataset Invent */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <h3 className="text-sm font-semibold text-zinc-950">
            Adaption Configuration
          </h3>
          <div className="mt-3 space-y-2 text-xs">
            {stacks.length === 0 ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-zinc-700">
                stack/vaniloop-ops-fast
              </div>
            ) : (
              stacks.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5"
                >
                  <div className="font-mono font-medium text-zinc-900">
                    {s.modelId}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">
                    self_improvement: {String(s.selfImprovement)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              disabled={inventing}
              onClick={() => runDatasetInvent(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              Estimate Synthetic Dataset
            </button>
            <button
              type="button"
              disabled={inventing}
              onClick={() => runDatasetInvent(false)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {inventing ? "Generating..." : "Invent 10 Indic Eval Rows"}
            </button>
          </div>
        </div>
      </div>

      {/* Case-by-case table */}
      {benchResult && (
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs">
          <div className="border-b border-zinc-100 px-5 py-3">
            <h3 className="text-xs font-semibold text-zinc-900">
              Scenario Breakdown (Run #{benchResult.evalRun.iteration})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-100 text-[11px] text-zinc-500">
                  <th className="px-5 py-2.5 font-medium">Scenario</th>
                  <th className="px-3 py-2.5 font-medium">Ground Truth</th>
                  <th className="px-3 py-2.5 font-medium">Baseline</th>
                  <th className="px-5 py-2.5 font-medium">Adaption Stack</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {benchResult.results.map((r) => (
                  <tr key={r.scenarioId}>
                    <td className="px-5 py-3 font-medium text-zinc-900">
                      {r.label}
                    </td>
                    <td className="px-3 py-3 font-mono text-zinc-600">
                      {r.expectedAction} · ₹{r.expectedAmountInr}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-1.5 font-mono text-zinc-700">
                        {r.baseline.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        )}
                        {r.baseline.action} · ₹{r.baseline.amountInr}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-flex items-center gap-1.5 font-mono text-zinc-900">
                        {r.adaption.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        )}
                        {r.adaption.action} · ₹{r.adaption.amountInr}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* History & Datasets */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <h3 className="text-xs font-semibold text-zinc-900">
            Evaluation Run History
          </h3>
          {evalRuns.length === 0 ? (
            <p className="mt-2 text-xs text-zinc-500">
              Run the benchmark above to record your first evaluation.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {evalRuns.map((run) => (
                <div
                  key={run.id}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs"
                >
                  <div className="flex justify-between font-mono">
                    <span className="text-zinc-700">Run #{run.iteration}</span>
                    <span className="font-medium text-emerald-700">
                      Adaption {run.adaptionAccuracyPct}% vs Baseline {run.baselineAccuracyPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className="h-full bg-emerald-600"
                      style={{ width: `${run.adaptionAccuracyPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-zinc-900">
              Adaption Datasets ({datasets.length}) &amp; Operator Rules ({corrections.length})
            </h3>
            <button
              type="button"
              onClick={() => void refreshMeta()}
              className="text-[11px] font-medium text-zinc-600 hover:text-zinc-950"
            >
              Refresh
            </button>
          </div>
          {inventResult && (
            <pre className="mt-3 max-h-44 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] text-zinc-200">
              {JSON.stringify(inventResult, null, 2)}
            </pre>
          )}
          {datasets.length > 0 && (
            <div className="mt-3 space-y-2 text-xs">
              {datasets.slice(0, 4).map((ds, i) => (
                <div
                  key={String(ds.dataset_id ?? ds.id ?? i)}
                  className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2"
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-mono text-zinc-900">
                      {String(ds.name ?? ds.dataset_id ?? "dataset")}
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {String(ds.kind ?? "invented")}
                      {ds.row_count ? ` · ${ds.row_count} rows` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-emerald-700">
                    {String(ds.status ?? "active")}
                  </span>
                </div>
              ))}
            </div>
          )}
          {corrections.length > 0 && (
            <div className="mt-3 space-y-1.5 text-xs">
              {corrections.slice(0, 4).map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-700"
                >
                  <span className="font-mono font-medium text-zinc-900">
                    {c.correctedAction} ₹{c.correctedAmountInr}
                  </span>{" "}
                  — {c.note}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
