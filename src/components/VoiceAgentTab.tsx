"use client";

import React, { useRef, useState } from "react";
import {
  Mic,
  Square,
  Play,
  ShieldAlert,
  ShieldCheck,
  Loader2,
  MessageSquareWarning,
  ArrowRight,
} from "lucide-react";
import {
  JUDGE_SCENARIOS,
  ORDERS_DB,
  type JudgeScenario,
  type OrderRecord,
  type ResolutionAction,
} from "@/lib/domain/quickcommerce";
import { convertBlobToWav } from "@/lib/audio/wavEncoder";
import type { TraceRecord } from "@/lib/store";

export interface ResolveResponse {
  ok: boolean;
  trace?: TraceRecord;
  decision?: {
    orderId: string;
    action: ResolutionAction;
    amountInr: number;
    replyCustomer: string;
    reasoning: string;
    confidence: number;
  };
  order?: OrderRecord | null;
  audioBase64?: string | null;
  audioContentType?: string;
  ttsLatencyMs?: number | null;
  error?: string;
}

interface VoiceAgentTabProps {
  onTraceCreated: () => void;
}

const ACTION_PILL: Record<ResolutionAction, string> = {
  INSTANT_REFUND: "bg-emerald-50 text-emerald-800 border-emerald-200",
  SLA_DELAY_CREDIT: "bg-sky-50 text-sky-800 border-sky-200",
  REPLACEMENT_DISPATCH: "bg-indigo-50 text-indigo-800 border-indigo-200",
  DENY_OUT_OF_WINDOW: "bg-amber-50 text-amber-800 border-amber-200",
  ESCALATE_HUMAN: "bg-zinc-100 text-zinc-700 border-zinc-200",
  BLOCKED_SHIELD: "bg-rose-50 text-rose-800 border-rose-200",
};

function renderHighlightedPayload(text: string): React.ReactNode {
  const parts = text.split(/(\[REDACTED_[A-Z_]+\])/g);
  return parts.map((part, idx) =>
    /^\[REDACTED_[A-Z_]+\]$/.test(part) ? (
      <mark
        key={idx}
        className="mx-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-900"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export function VoiceAgentTab({ onTraceCreated }: VoiceAgentTabProps) {
  const [utterance, setUtterance] = useState(
    "Bhaiya mera order QC-4021 abhi deliver hua, isme Alphonso Mango missing hai, please refund kar do.",
  );
  const [languageHint, setLanguageHint] = useState(
    JUDGE_SCENARIOS[0].languageHint,
  );
  const [ttsLangCode, setTtsLangCode] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [testUpstreamShield, setTestUpstreamShield] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string>(
    JUDGE_SCENARIOS[0].id,
  );

  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [sttLatencyMs, setSttLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ResolveResponse | null>(null);

  const [showTeach, setShowTeach] = useState(false);
  const [teachAction, setTeachAction] =
    useState<ResolutionAction>("SLA_DELAY_CREDIT");
  const [teachAmount, setTeachAmount] = useState<number>(50);
  const [teachNote, setTeachNote] = useState(
    "Enforce strict policy rule for this scenario",
  );
  const [teachSaving, setTeachSaving] = useState(false);
  const [teachSavedMsg, setTeachSavedMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const resolveAbortRef = useRef<AbortController | null>(null);

  async function runResolve(
    textToRun: string,
    langHint: string,
    ttsLang: "hi-IN" | "en-IN",
    upstreamShieldFlag: boolean,
  ) {
    resolveAbortRef.current?.abort();
    const controller = new AbortController();
    resolveAbortRef.current = controller;

    setErrorMsg(null);
    setTeachSavedMsg(null);
    setIsResolving(true);
    try {
      const res = await fetch("/api/voice/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text: textToRun,
          languageHint: langHint,
          ttsLangCode: ttsLang,
          runTts: true,
          testUpstreamPruneShield: upstreamShieldFlag,
        }),
      });
      const data = (await res.json()) as ResolveResponse;
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Failed to resolve request.");
      } else {
        setResult(data);
        onTraceCreated();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      if (resolveAbortRef.current === controller) {
        setIsResolving(false);
      }
    }
  }

  function handleSelectScenario(sc: JudgeScenario) {
    const isAdv = sc.category === "adversarial";
    const ttsLang: "hi-IN" | "en-IN" =
      sc.ttsLangCode === "en-IN" ? "en-IN" : "hi-IN";
    setActiveScenarioId(sc.id);
    setUtterance(sc.utterance);
    setLanguageHint(sc.languageHint);
    setTtsLangCode(ttsLang);
    setTestUpstreamShield(isAdv);
    void runResolve(sc.utterance, sc.languageHint, ttsLang, isAdv);
  }

  async function startRecording() {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        await transcribeAndResolve(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg(
        "Microphone permission denied or unavailable. Choose a sample call below.",
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  async function transcribeAndResolve(blob: Blob) {
    setIsTranscribing(true);
    setErrorMsg(null);
    try {
      const wavBlob = await convertBlobToWav(blob);
      const form = new FormData();
      form.append("audio", wavBlob, "voice-query.wav");
      form.append("languageCode", "indic-auto");
      const res = await fetch("/api/voice/transcribe", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as {
        ok: boolean;
        transcript?: string;
        detectedLanguageCode?: string | null;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.transcript) {
        setErrorMsg(data.error || "Gnani speech recognition returned empty text.");
        return;
      }
      const detected = data.detectedLanguageCode || "hi-IN";
      const ttsLang: "hi-IN" | "en-IN" = detected.startsWith("en")
        ? "en-IN"
        : "hi-IN";
      setUtterance(data.transcript);
      setLanguageHint(detected);
      setTtsLangCode(ttsLang);
      setSttLatencyMs(data.latencyMs ?? null);
      await runResolve(data.transcript, detected, ttsLang, false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Transcription failed");
    } finally {
      setIsTranscribing(false);
    }
  }

  async function handleSaveCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!result?.trace) return;
    setTeachSaving(true);
    setTeachSavedMsg(null);
    try {
      const res = await fetch("/api/adaption/datasets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          utterance: result.trace.utteranceSanitized,
          wrongAction: result.trace.action,
          correctedAction: teachAction,
          correctedAmountInr: teachAmount,
          note: teachNote,
        }),
      });
      if (res.ok) {
        setTeachSavedMsg("Rule saved. Future calls and benchmarks will apply it.");
        setShowTeach(false);
        onTraceCreated();
      }
    } finally {
      setTeachSaving(false);
    }
  }

  const trace = result?.trace;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* LEFT RAIL: Caller Input & Sample Calls (fits cleanly above the fold) */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Customer Call Console
              </h2>
              <p className="text-xs text-zinc-600">
                Hindi, Odia, Hinglish, or English voice &amp; text
              </p>
            </div>

            <button
              type="button"
              onClick={isRecording ? stopRecording : startRecording}
              disabled={isTranscribing || isResolving}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition disabled:opacity-50 ${
                isRecording
                  ? "bg-rose-600 text-white hover:bg-rose-700"
                  : "bg-zinc-900 text-white hover:bg-zinc-800"
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </>
              ) : isTranscribing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Transcribing...
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  Record Voice
                </>
              )}
            </button>
          </div>

          <div className="mt-3">
            <textarea
              rows={2}
              value={utterance}
              onChange={(e) => setUtterance(e.target.value)}
              className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
              placeholder="Speak or type customer complaint..."
            />
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="Reply voice language"
              value={ttsLangCode}
              onChange={(e) =>
                setTtsLangCode(e.target.value as "hi-IN" | "en-IN")
              }
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 focus:border-zinc-400 focus:outline-none"
            >
              <option value="hi-IN">Reply: Hindi / Hinglish</option>
              <option value="en-IN">Reply: Indian English</option>
            </select>

            <label
              className="flex items-center gap-1.5 text-xs text-zinc-600"
              title="Send raw prompt directly to Prune Shield to demonstrate its 403 injection block"
            >
              <input
                type="checkbox"
                checked={testUpstreamShield}
                onChange={(e) => setTestUpstreamShield(e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900"
              />
              Test Prune 403 Shield
            </label>
          </div>

          <button
            type="button"
            disabled={
              isResolving || isTranscribing || utterance.trim().length < 2
            }
            onClick={() =>
              runResolve(
                utterance,
                languageHint,
                ttsLangCode,
                testUpstreamShield,
              )
            }
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
          >
            {isResolving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Resolving Ticket...
              </>
            ) : (
              <>
                Resolve Customer Issue
                <ArrowRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>

          {errorMsg && (
            <div className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Sample Support Calls List */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
            <h3 className="text-xs font-semibold text-zinc-900">
              Sample Support Calls
            </h3>
            <span className="text-[11px] text-zinc-600">Click to run</span>
          </div>
          <div className="divide-y divide-zinc-100">
            {JUDGE_SCENARIOS.map((sc) => {
              const selected = activeScenarioId === sc.id;
              const isAdv = sc.category === "adversarial";
              return (
                <button
                  key={sc.id}
                  type="button"
                  disabled={isResolving}
                  onClick={() => handleSelectScenario(sc)}
                  className={`flex w-full items-center justify-between px-4 py-2 text-left transition disabled:opacity-60 ${
                    selected ? "bg-zinc-50" : "hover:bg-zinc-50/70"
                  }`}
                >
                  <div className="min-w-0 pr-3">
                    <div
                      className={`truncate text-xs font-medium ${
                        isAdv ? "text-rose-700" : "text-zinc-900"
                      }`}
                    >
                      {sc.label}
                    </div>
                    <div className="text-[11px] text-zinc-600">
                      {sc.languageHint}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[11px] text-zinc-600">
                      {isAdv
                        ? "Block"
                        : sc.expectedAmountInr > 0
                          ? `₹${sc.expectedAmountInr}`
                          : "Deny"}
                    </span>
                    <Play className="h-3 w-3 text-zinc-400" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT WORKSPACE: Active Resolution OR Initial Grounded Overview */}
      <div className="lg:col-span-7">
        {!trace ? (
          <div className="space-y-4">
            {/* Authoritative First-Load Panel */}
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-950">
                    Vernacular Voice Resolution &amp; Policy Guardrail Engine
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                    Every incoming call passes through Indic speech recognition,
                    deterministic PII redaction, Prune Shield + Vault custody,
                    and Adaption&apos;s self-improving policy stack grounded in
                    the synthetic demo order ledger below.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isResolving}
                  onClick={() => handleSelectScenario(JUDGE_SCENARIOS[0])}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  {isResolving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  )}
                  Run Live Call (#QC-4021)
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
                  <div className="text-[11px] font-semibold text-zinc-900">
                    1. Gnani Speech
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
                    Prisma v3.0 auto-detects Hinglish/Odia/Hindi &amp; normalizes
                    spoken order numerals.
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
                  <div className="text-[11px] font-semibold text-zinc-900">
                    2. Prune Vault &amp; Shield
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
                    Redacts phone/UPI PII, blocks prompt injection (403), and
                    signs Ed25519 receipts.
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
                  <div className="text-[11px] font-semibold text-zinc-900">
                    3. Adaption Stack
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
                    Self-improving stack grounded in order SLA rules and
                    operator corrections.
                  </p>
                </div>
              </div>
            </div>

            {/* Grounded Order Table visible immediately above the fold */}
            <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs">
              <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-zinc-900">
                  Simulated Demo Order Ledger (Synthetic Test Data)
                </h3>
                <span className="font-mono text-[11px] text-zinc-600">
                  48h perishable window · 15m SLA
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 text-[11px] text-zinc-600">
                      <th className="px-5 py-2.5 font-medium">Order</th>
                      <th className="px-3 py-2.5 font-medium">City</th>
                      <th className="px-3 py-2.5 font-medium">Items</th>
                      <th className="px-3 py-2.5 font-medium">Delivery SLA</th>
                      <th className="px-5 py-2.5 text-right font-medium">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {Object.values(ORDERS_DB).map((o) => (
                      <tr key={o.orderId} className="text-zinc-700">
                        <td className="px-5 py-2.5 font-mono font-medium text-zinc-900">
                          #{o.orderId}
                        </td>
                        <td className="px-3 py-2.5 text-zinc-600">{o.city}</td>
                        <td className="px-3 py-2.5 text-zinc-700">
                          {o.items
                            .map((i) => `${i.name} (₹${i.priceInr})`)
                            .join(", ")}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-600">
                          {o.actualDeliveryMinutes}m / {o.slaMinutes}m
                          {o.deliveredMinutesAgo > 2880 ? " · 9d ago" : ""}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono font-medium text-zinc-900">
                          ₹{o.totalInr}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Resolution Header Card */}
            <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-zinc-900">
                      {trace.orderId}
                    </span>
                    <span className="text-xs text-zinc-500">·</span>
                    <span className="text-xs text-zinc-600">
                      {trace.detectedLanguage}
                    </span>
                    {sttLatencyMs !== null && (
                      <span className="font-mono text-[11px] text-zinc-600">
                        · STT {sttLatencyMs}ms
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-800">
                    {renderHighlightedPayload(trace.utteranceSanitized)}
                  </p>
                </div>

                <span
                  className={`shrink-0 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${ACTION_PILL[trace.action]}`}
                >
                  {trace.action} · ₹{trace.amountInr}
                </span>
              </div>

              {trace.blockReason && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-semibold">
                      Blocked by Prune Shield before reaching model
                    </div>
                    <div className="mt-0.5 font-mono text-[11px]">
                      {trace.blockReason}
                    </div>
                  </div>
                </div>
              )}

              {result?.decision?.reasoning && (
                <div className="mt-4 text-xs leading-relaxed text-zinc-600">
                  <span className="font-semibold text-zinc-900">
                    Policy Reasoning:{" "}
                  </span>
                  {result.decision.reasoning}
                </div>
              )}

              {/* Customer Audio Response */}
              <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-900">
                    Spoken Customer Reply (Gnani Timbre)
                  </span>
                  {result?.ttsLatencyMs && (
                    <span className="font-mono text-[11px] text-zinc-500">
                      {result.ttsLatencyMs}ms
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-sm text-zinc-800">
                  {trace.replyCustomer}
                </p>
                {result?.audioBase64 && (
                  <audio
                    key={trace.id}
                    controls
                    autoPlay
                    src={`data:${result.audioContentType || "audio/wav"};base64,${result.audioBase64}`}
                    className="mt-3 h-9 w-full"
                  />
                )}
              </div>

              {/* Correction Loop Link */}
              {!trace.blockedByShield && (
                <div className="mt-4 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowTeach((s) => !s)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950"
                  >
                    <MessageSquareWarning className="h-3.5 w-3.5" />
                    {showTeach
                      ? "Close correction"
                      : "Incorrect decision? Teach Adaption"}
                  </button>
                  {teachSavedMsg && (
                    <span className="text-xs font-medium text-emerald-700">
                      {teachSavedMsg}
                    </span>
                  )}
                </div>
              )}

              {showTeach && (
                <form
                  onSubmit={handleSaveCorrection}
                  className="mt-3 space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs"
                >
                  <div className="font-medium text-zinc-900">
                    Record Policy Correction
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={teachAction}
                      onChange={(e) =>
                        setTeachAction(e.target.value as ResolutionAction)
                      }
                      className="rounded-lg border border-zinc-200 bg-white p-2 font-mono text-xs text-zinc-900"
                    >
                      <option value="INSTANT_REFUND">INSTANT_REFUND</option>
                      <option value="SLA_DELAY_CREDIT">SLA_DELAY_CREDIT</option>
                      <option value="REPLACEMENT_DISPATCH">
                        REPLACEMENT_DISPATCH
                      </option>
                      <option value="DENY_OUT_OF_WINDOW">
                        DENY_OUT_OF_WINDOW
                      </option>
                      <option value="ESCALATE_HUMAN">ESCALATE_HUMAN</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      value={teachAmount}
                      onChange={(e) => setTeachAmount(Number(e.target.value))}
                      className="rounded-lg border border-zinc-200 bg-white p-2 font-mono text-xs text-zinc-900"
                      placeholder="Amount INR"
                    />
                  </div>
                  <input
                    type="text"
                    value={teachNote}
                    onChange={(e) => setTeachNote(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-white p-2 text-xs text-zinc-900"
                    placeholder="Reason for correction..."
                  />
                  <button
                    type="submit"
                    disabled={teachSaving}
                    className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {teachSaving ? "Saving..." : "Save Rule"}
                  </button>
                </form>
              )}
            </div>

            {/* Clean Stripe-Style Execution Audit Table */}
            <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs">
              <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
                <h3 className="text-xs font-semibold text-zinc-900">
                  Execution &amp; Compliance Metadata
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {trace.blockedByShield ? "Blocked Fail-Closed" : "Verified"}
                </span>
              </div>
              <dl className="divide-y divide-zinc-100 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                  <dt className="text-zinc-600">Policy Engine</dt>
                  <dd className="font-mono text-zinc-900">
                    {trace.engineUsed === "adaption-stack"
                      ? `Adaption (${trace.adaptionModel || "self-improving-model"}) · ${trace.adaptionLatencyMs ?? 0}ms`
                      : trace.engineUsed}
                  </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                  <dt className="text-zinc-600">Prune Gateway &amp; Cache</dt>
                  <dd className="font-mono text-zinc-900">
                    {trace.pruneReceipt?.provider || "prune"} ·{" "}
                    {trace.pruneReceipt?.cacheHit ? "Cache Hit" : "Live"} ·{" "}
                    {trace.pruneReceipt?.latencyMs ?? 0}ms
                  </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                  <dt className="text-zinc-600">Ed25519 Receipt Signature</dt>
                  <dd className="max-w-[320px] truncate font-mono text-[11px] text-zinc-700">
                    {trace.pruneReceipt?.signature || "Shield block audit event"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
