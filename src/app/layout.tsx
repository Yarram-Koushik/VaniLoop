import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://vani-loop.vercel.app"),
  title: "VaniLoop — Vernacular Voice Resolution & Audit Console",
  description:
    "Multilingual Indian voice support operations with Gnani Speech, Prune Vault & Shield receipts, and Adaption self-improving policy loops.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "VaniLoop — Vernacular Voice Resolution & Audit Console",
    description:
      "Self-improving, cryptographically audited vernacular voice ops powered by Gnani, Prune, and Adaption.",
    url: "https://vani-loop.vercel.app/",
    siteName: "VaniLoop",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "VaniLoop — Vernacular Voice Resolution & Audit Console",
    description:
      "Self-improving, cryptographically audited vernacular voice ops powered by Gnani, Prune, and Adaption.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F7F7F5] text-zinc-900 font-sans selection:bg-emerald-100 selection:text-emerald-900">
        {children}
      </body>
    </html>
  );
}
