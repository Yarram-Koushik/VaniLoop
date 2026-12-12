import { getServerEnv } from "@/lib/env";

export interface GnaniSttResult {
  transcript: string;
  detectedLanguageCode: string | null;
  raw: Record<string, unknown>;
  latencyMs: number;
}

export interface GnaniTtsResult {
  audioBase64: string;
  contentType: string;
  latencyMs: number;
}

export async function transcribeWithGnani(params: {
  audioBytes: Uint8Array;
  filename: string;
  mimeType: string;
  languageCode?: string;
}): Promise<GnaniSttResult> {
  const env = getServerEnv();
  if (!env.GNANI_API_KEY) {
    throw new Error("GNANI_API_KEY is not configured.");
  }

  const form = new FormData();
  const blob = new Blob([Buffer.from(params.audioBytes)], {
    type: params.mimeType || "audio/wav",
  });
  form.append("audio_file", blob, params.filename || "recording.wav");
  form.append("model", "prisma-v3.0");
  form.append("language_code", params.languageCode || "indic-auto");

  const startedAt = Date.now();
  const response = await fetch(`${env.GNANI_BASE_URL}/stt/v3`, {
    method: "POST",
    headers: {
      "X-API-Key-ID": env.GNANI_API_KEY,
    },
    body: form,
  });

  const latencyMs = Date.now() - startedAt;
  const textBody = await response.text();

  if (!response.ok) {
    throw new Error(`Gnani STT failed (${response.status}): ${textBody.slice(0, 200)}`);
  }

  const json = JSON.parse(textBody) as Record<string, unknown>;
  const transcript =
    (typeof json.transcript === "string" && json.transcript) ||
    (typeof json.text === "string" && json.text) ||
    "";
  const detectedLanguageCode =
    (typeof json.detected_language_code === "string" && json.detected_language_code) ||
    (typeof json.language_code === "string" && json.language_code) ||
    null;

  return {
    transcript,
    detectedLanguageCode,
    raw: json,
    latencyMs,
  };
}

export async function synthesizeWithGnani(params: {
  text: string;
  language?: string;
  voice?: string;
}): Promise<GnaniTtsResult> {
  const env = getServerEnv();
  if (!env.GNANI_API_KEY) {
    throw new Error("GNANI_API_KEY is not configured.");
  }

  const startedAt = Date.now();
  const response = await fetch(`${env.GNANI_BASE_URL}/api/v1/tts/inference`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key-ID": env.GNANI_API_KEY,
    },
    body: JSON.stringify({
      text: params.text.slice(0, 600),
      voice: params.voice || "Shivani",
      model: "timbre-v3.0",
      language: params.language || "hi-IN",
      audio_config: {
        sample_rate: 24000,
        encoding: "linear_pcm",
        container: "wav",
      },
    }),
  });

  const latencyMs = Date.now() - startedAt;

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gnani TTS failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const contentType = response.headers.get("content-type") || "audio/wav";
  const arrayBuffer = await response.arrayBuffer();
  const audioBase64 = Buffer.from(arrayBuffer).toString("base64");

  return {
    audioBase64,
    contentType,
    latencyMs,
  };
}
