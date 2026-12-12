# VaniLoop — Self-Improving, Security-Hardened Vernacular Voice Ops

Built fresh for **HackOdisha 6.0** (Quick-Commerce & Delivery Resolution Ops).

- **Live App (Zero Login Required):** https://vani-loop.vercel.app/
- **Video Demo (YouTube):** https://youtu.be/UtVIlxHweoc
- **ArgosX Independent Security Report (100/100 VibeScore):** https://getargosx.com/scan?url=https%3A%2F%2Fvani-loop.vercel.app&from=%2Ftest#keep
- **Figma Design System & Screens:** https://www.figma.com/design/ubBSY4AdgraIbzukBjJwP0

> **Verified Results:** **100/100** ArgosX VibeScore (Security `100/100`, Accessibility `100/100`, Performance `100/100`) · **60% → 100%** policy accuracy lift on Adaption Self-Improving Stack · Real **Ed25519** signed Prune receipts & `403` prompt-injection Shield · Live **Gnani Prisma v3.0** STT & **Timbre v3.0** Indic TTS.

VaniLoop solves the three biggest blockers stopping Indian enterprises from deploying Voice AI in production:
1. **Multilingual & Code-Switched Speech:** Powered by **Gnani Prisma v3.0 (`indic-auto`)** STT & **Timbre v3.0** TTS, with automatic Indic spoken-numeral order normalization (e.g., Devanagari *"क्यू सी चार शून्य दो एक"* → `QC-4021`).
2. **Security, PII Protection & Cryptographic Auditability:** Powered by **Prune (`withprune.com`)** Vault, Shield, Optimize, and Ed25519 signed receipts (`prune_metadata`). Raw Gemini keys stay inside Prune's AES-256-GCM Vault; deterministic pre-shield redacts Indian phone numbers, Aadhaar, UPI IDs, and emails before model inference; Prune Shield blocks prompt-injection attacks (`403`) before tokens ever reach Gemini.
3. **Continuous Self-Improvement & Measurable Evals:** Powered by **Adaption Labs** Self-Improving Stacks (`self_improvement: true`, `agentic_memory: true`) and Adaptive Datasets (`/api/v1/datasets/invent`), with live side-by-side benchmarking against ungrounded baseline models and 1-click operator correction memory.

---

## Architecture

```text
Caller Voice / Text (Hinglish · Odia · Hindi · English)
   │
   ▼
[Gnani Prisma v3.0 STT] (indic-auto language detection)
   │
   ▼
[Deterministic Pre-Shield] (Redacts Indian Phone, Aadhaar, UPI, Email)
   │
   ▼
[Prune Gateway + Gemini Vault] (Shield 403 Rail · Semantic Cache · Ed25519 Receipt)
   │
   ▼
[Adaption Self-Improving Stack] (Grounded Order Ledger + Policy + Operator Memory)
   │
   ▼
[Gnani Timbre v3.0 TTS] (Natural regional voice playback) + [Neon Postgres Audit Store]
```

---

## Security Posture (ArgosX Hardened)

- Zero `NEXT_PUBLIC_` secret environment variables; all provider keys stay server-side or inside **Prune Vault**.
- Strict HTTP security headers (`Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`) configured in `next.config.ts`.
- Zod schema validation + regex-validated workspace isolation (`judge-sandbox` by default so signed-out judges can test immediately).
- Parameterized SQL queries via `@neondatabase/serverless` and per-IP sliding-window rate limiting on all API routes.

---

## Local Setup

1. Copy `.env.example` to `.env.local` and fill in your keys:
   - `PRUNE_API_KEY` (with your Google AI Studio Gemini key stored in Prune Connect → Vault)
   - `ADAPTION_API_KEY`
   - `GNANI_API_KEY`
   - `DATABASE_URL` (optional locally; recommended Neon Postgres URL for Vercel deployment)
2. Install & run:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:3000`.
