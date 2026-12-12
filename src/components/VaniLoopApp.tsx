"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AudioLines,
  BarChart3,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { VoiceAgentTab } from "@/components/VoiceAgentTab";
import { AdaptionLabTab } from "@/components/AdaptionLabTab";
import { TrustCenterTab } from "@/components/TrustCenterTab";
import type { CorrectionRule, EvalRunRecord, TraceRecord } from "@/lib/store";

type TabId = "voice" | "adaption" | "trust";

interface TracesPayload {
  ok: boolean;
  workspaceId: string;
  integrations: {
    prune: boolean;
    adaption: boolean;
    adaptionStack: boolean;
    gnani: boolean;
    geminiFallback: boolean;
    database: boolean;
  };
  summary: {
    totalTraces: number;
    shieldBlocks: number;
    piiEventsRedacted: number;
    cacheHits: number;
    signedReceipts: number;
    totalCostWithoutPruneUsd: number;
    totalCostWithPruneUsd: number;
    totalSavedUsd: number;
  };
  traces: TraceRecord[];
  corrections: CorrectionRule[];
  evalRuns: EvalRunRecord[];
  securityAudit: Array<{ check: string; status: string; detail: string }>;
}

const DEFAULT_SUMMARY = {
  totalTraces: 0,
  shieldBlocks: 0,
  piiEventsRedacted: 0,
  cacheHits: 0,
  signedReceipts: 0,
  totalCostWithoutPruneUsd: 0,
  totalCostWithPruneUsd: 0,
  totalSavedUsd: 0,
};

export function VaniLoopApp() {
  const [activeTab, setActiveTab] = useState<TabId>("voice");
  const [data, setData] = useState<TracesPayload | null>(null);
  const [smokeLoading, setSmokeLoading] = useState(false);
  const [smokeResult, setSmokeResult] = useState<{
    prune?: { ok?: boolean; modelServed?: string; latencyMs?: number };
    adaption?: { ok?: boolean; stackCount?: number };
    gnani?: { ok?: boolean; latencyMs?: number };
  } | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/traces", { cache: "no-store" });
      const json = (await res.json()) as TracesPayload;
      if (json.ok) {
        setData(json);
      }
    } catch {
      // ignore transient network error
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/traces", { cache: "no-store" })
      .then((res) => res.json())
      .then((json: TracesPayload) => {
        if (active && json.ok) {
          setData(json);
        }
      })
      .catch(() => {
        // ignore transient network error
      });
    return () => {
      active = false;
    };
  }, []);

  async function runSmokeTest() {
    setSmokeLoading(true);
    try {
      const res = await fetch("/api/smoke-test", { method: "POST" });
      const json = await res.json();
      setSmokeResult(json);
    } finally {
      setSmokeLoading(false);
    }
  }

  const integrations = data?.integrations;
  const allLive = Boolean(
    integrations?.gnani && integrations?.prune && integrations?.adaption,
  );

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-zinc-900">
      {/* Crisp Single-Row Top Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900 text-white">
                <AudioLines className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-zinc-950">
                VaniLoop
              </span>
              <span className="hidden text-xs text-zinc-400 sm:inline">
                / Quick-Commerce Voice Ops
              </span>
            </div>

            {/* Clean Segmented Navigation */}
            <nav className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
              {[
                {
                  id: "voice" as const,
                  label: "Operations Desk",
                  icon: AudioLines,
                },
                {
                  id: "adaption" as const,
                  label: "Eval & Adaptation",
                  icon: BarChart3,
                },
                {
                  id: "trust" as const,
                  label: "Security & Receipts",
                  icon: ShieldCheck,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-white text-zinc-950 shadow-xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-1.5 text-xs text-zinc-500 md:flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  allLive ? "bg-emerald-500" : "bg-zinc-300"
                }`}
              />
              <span>
                {allLive ? "Gnani · Prune · Adaption Connected" : "Checking APIs"}
              </span>
            </div>

            <button
              type="button"
              onClick={runSmokeTest}
              disabled={smokeLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 shadow-2xs transition hover:bg-zinc-50 disabled:opacity-50"
            >
              {smokeLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Check Status</span>
            </button>
          </div>
        </div>

        {/* Minimal Status Strip when Checked */}
        {smokeResult && (
          <div className="border-t border-zinc-200 bg-zinc-50 px-4 py-1.5 text-[11px] sm:px-6">
            <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-5 font-mono text-zinc-700">
              <span className="inline-flex items-center gap-1.5">
                {smokeResult.gnani?.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                )}
                Gnani Speech ({smokeResult.gnani?.latencyMs ?? "-"}ms)
              </span>
              <span className="inline-flex items-center gap-1.5">
                {smokeResult.prune?.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                )}
                Prune → {smokeResult.prune?.modelServed ?? "Gemini"} (
                {smokeResult.prune?.latencyMs ?? "-"}ms)
              </span>
              <span className="inline-flex items-center gap-1.5">
                {smokeResult.adaption?.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                )}
                Adaption Stacks ({smokeResult.adaption?.stackCount ?? 0} active)
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
        {activeTab === "voice" && <VoiceAgentTab onTraceCreated={loadState} />}
        {activeTab === "adaption" && (
          <AdaptionLabTab
            evalRuns={data?.evalRuns || []}
            corrections={data?.corrections || []}
            onRefresh={loadState}
          />
        )}
        {activeTab === "trust" && (
          <TrustCenterTab
            summary={data?.summary || DEFAULT_SUMMARY}
            traces={data?.traces || []}
            securityAudit={data?.securityAudit || []}
            onRefresh={loadState}
          />
        )}
      </main>
    </div>
  );
}
