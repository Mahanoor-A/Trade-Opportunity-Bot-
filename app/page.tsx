import type { Metadata } from "next";
import Link from "next/link";
import { AiGenerateTradeButton } from "@/integration/ai-generate-trade-button";
import "@/app/opportunities.css";

export const metadata: Metadata = { title: "AI Generate Trade | Foundry FX" };

/**
 * Preview of how the bot appears in the Foundry portal: a single
 * "AI Generate Trade" button that opens the whole bot in a popup.
 * (The Rationale Studio is no longer part of the flow; its code is kept, unused.)
 */
export default function Home() {
  return (
    <div className="fx-launch">
      <aside className="fx-launch-side" aria-label="Portal sidebar (preview)">
        <span className="fx-brand" style={{ display: "flex", alignItems: "center", gap: 9, padding: "6px 8px" }}>
          <span className="fx-brand-mark" style={{ width: 30, height: 30, display: "grid", placeItems: "center", borderRadius: 8, background: "#111844", color: "#fff" }}>
            <svg viewBox="0 0 48 48" width="18" height="18" fill="none" aria-hidden="true">
              <polygon points="24,3.5 42.6,14.2 42.6,33.8 24,44.5 5.4,33.8 5.4,14.2" stroke="currentColor" strokeWidth={2.6} strokeLinejoin="round" />
              <path d="M24 24 L24 44.5 M24 24 L42.6 33.8 M24 24 L5.4 33.8" stroke="currentColor" strokeWidth={2.6} strokeLinejoin="round" />
            </svg>
          </span>
          <span style={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: 20, color: "#fff" }}>
            Foundry <span style={{ color: "#aebdd4" }}>FX</span>
          </span>
        </span>
      </aside>
      <main className="fx-launch-main">
        <div>
          <p className="fx-launch-kicker">Portal preview</p>
          <h1 className="fx-launch-title">Trade Builder</h1>
        </div>
        <section className="fx-launch-card" aria-labelledby="deal-inputs-title">
          <div className="fx-launch-card-head">
            <h2 id="deal-inputs-title">Deal Inputs</h2>
            <AiGenerateTradeButton />
          </div>
          <p>
            This is how the bot will sit in the Foundry portal. Click <b>AI Generate Trade</b> to open it: today&apos;s AI trade
            opportunities, client profiles and the AI deal generator (Conservative / Balanced / Dynamic) all run inside the popup.
          </p>
        </section>
        <div className="fx-launch-links">
          <span className="fx-launch-kicker" style={{ margin: 0 }}>Open full page:</span>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/clients">Clients</Link>
          <Link href="/deal-builder">Deal builder</Link>
        </div>
      </main>
    </div>
  );
}
