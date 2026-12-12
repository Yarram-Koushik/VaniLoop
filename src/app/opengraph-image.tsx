import { ImageResponse } from "next/og";

export const alt = "VaniLoop — Vernacular Voice Resolution & Audit Console";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          background: "#F7F7F5",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          fontFamily: "sans-serif",
          color: "#09090B",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              background: "#18181B",
              color: "#FFFFFF",
              padding: "12px 18px",
              borderRadius: "10px",
              fontSize: "24px",
              fontWeight: 700,
            }}
          >
            VL
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700 }}>VaniLoop</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: "56px", fontWeight: 700, lineHeight: 1.1 }}>
            Self-Improving, Security-Hardened Vernacular Voice Ops
          </div>
          <div style={{ fontSize: "26px", color: "#52525B" }}>
            Gnani Indic Speech · Prune Vault &amp; Shield Receipts · Adaption Self-Improving Stacks
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "24px",
            fontSize: "20px",
            color: "#047857",
            fontWeight: 600,
          }}
        >
          <span>60% → 100% Policy Accuracy</span>
          <span>·</span>
          <span>Ed25519 Signed Receipts</span>
          <span>·</span>
          <span>ArgosX Verified</span>
        </div>
      </div>
    ),
    size,
  );
}
