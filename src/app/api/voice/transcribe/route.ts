import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, safeErrorMessage } from "@/lib/security";
import { transcribeWithGnani } from "@/lib/clients/gnani";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, "voice-transcribe", 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("audio");
    const languageCode = String(formData.get("languageCode") || "indic-auto");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing audio file field." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio file must be between 1 byte and 5 MB." },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await transcribeWithGnani({
      audioBytes: bytes,
      filename: file.name || "recording.webm",
      mimeType: file.type || "audio/webm",
      languageCode,
    });

    return NextResponse.json({
      ok: true,
      transcript: result.transcript,
      detectedLanguageCode: result.detectedLanguageCode,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err) },
      { status: 502 },
    );
  }
}
