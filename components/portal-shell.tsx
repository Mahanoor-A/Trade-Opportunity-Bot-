"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import "@/app/opportunities.css";

const links = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/clients", label: "Clients", icon: "clients" },
  { href: "/deal-builder", label: "Deal builder", icon: "builder" },
] as const;

const TOKEN_KEY = "foundry-ai-bot-token";

/**
 * The portal passes the API token in the URL fragment (#token=…), which is never
 * sent to servers or written to logs. It is kept for this tab only and removed
 * from the address bar straight away.
 */
export function captureApiToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const match = window.location.hash.match(/(?:^#|&)token=([^&]+)/);
    if (match) {
      window.sessionStorage.setItem(TOKEN_KEY, decodeURIComponent(match[1]));
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = captureApiToken();
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
  });
  if (response.status === 401) {
    throw new Error("Access denied: open the bot from the portal's AI Generate Trade button, or add #token=<API token> to the address.");
  }
  const result = (await response.json().catch(() => ({}))) as T & { detail?: string; error?: string };
  if (!response.ok) throw new Error(result.detail || result.error || `Request failed (${response.status})`);
  return result;
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Foundry hexagon logo mark (same geometry as the portal / marketing site HexMark). */
function HexMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} fill="none" aria-hidden="true">
      <polygon points="24,3.5 42.6,14.2 42.6,33.8 24,44.5 5.4,33.8 5.4,14.2" stroke="currentColor" strokeWidth={2.6} strokeLinejoin="round" />
      <path d="M24 24 L24 44.5 M24 24 L42.6 33.8 M24 24 L5.4 33.8" stroke="currentColor" strokeWidth={2.6} strokeLinejoin="round" />
    </svg>
  );
}

function NavIcon({ name }: { name: (typeof links)[number]["icon"] }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "dashboard") return <svg {...common}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>;
  if (name === "clients") return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  return <svg {...common}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" /></svg>;
}

/** Main navigation: sidebar on full pages, tabs inside the portal popup. */
export function PortalNav({ variant = "sidebar" }: { variant?: "sidebar" | "tabs" }) {
  const pathname = usePathname();
  if (variant === "tabs") {
    return (
      <nav className="fx-tabs" aria-label="Main">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`fx-tab${pathname === link.href ? " is-active" : ""}`}
            aria-current={pathname === link.href ? "page" : undefined}
          >
            <NavIcon name={link.icon} />
            <span>{link.label === "Dashboard" ? "Opportunities" : link.label}</span>
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav className="fx-nav" aria-label="Main">
      <div className="fx-nav-head">Workspace</div>
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={`fx-nav-item${pathname === link.href ? " is-active" : ""}`}
          aria-current={pathname === link.href ? "page" : undefined}
        >
          <NavIcon name={link.icon} />
          <span>{link.label}</span>
        </Link>
      ))}
    </nav>
  );
}

/** Inside the portal popup (an iframe opened by AiGenerateTradeButton) the bot uses a compact layout. */
function useEmbedded(): boolean | null {
  const [embedded, setEmbedded] = useState<boolean | null>(null);
  useEffect(() => {
    let inFrame = true;
    try {
      inFrame = window.self !== window.top;
    } catch {
      inFrame = true;
    }
    setEmbedded(inFrame);
  }, []);
  return embedded;
}

export function PortalShell({ title, kicker, children }: { title: string; kicker: string; children: React.ReactNode }) {
  const embedded = useEmbedded();
  if (embedded) {
    return (
      <div className="fx-app is-embedded">
        <header className="fx-embed-bar">
          <span className="fx-brand">
            <span className="fx-brand-mark"><HexMark /></span>
            <span className="fx-embed-title">
              <span className="fx-brand-name">Foundry <span className="fx">FX</span></span>
              <small>AI Generate Trade</small>
            </span>
          </span>
          <PortalNav variant="tabs" />
          <button
            type="button"
            className="fx-embed-close"
            aria-label="Close AI Generate Trade"
            onClick={() => window.parent.postMessage({ source: "foundry-ai", type: "close" }, "*")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg>
          </button>
        </header>
        <main className="fx-scroll opp-main">
          <div className="fx-embed-heading">
            <p className="fx-crumb">{kicker}</p>
            <h1>{title}</h1>
          </div>
          {children}
        </main>
      </div>
    );
  }
  return (
    <div className={`fx-app${embedded === null ? " is-pending" : ""}`}>
      <aside className="fx-sidebar">
        <Link className="fx-brand" href="/dashboard" aria-label="Foundry FX dashboard">
          <span className="fx-brand-mark"><HexMark /></span>
          <span className="fx-brand-name">Foundry <span className="fx">FX</span></span>
        </Link>
        <PortalNav variant="sidebar" />
        <div className="fx-side-foot">
          <span className="fx-side-dot" aria-hidden="true" />
          AI Trade Opportunities
          <small>Advisor tool · not for automated execution</small>
        </div>
      </aside>
      <div className="fx-main">
        <header className="fx-topbar">
          <div>
            <p className="fx-crumb">{kicker}</p>
            <h1>{title}</h1>
          </div>
        </header>
        <main className="fx-scroll opp-main">
          {children}
          <footer className="page-footer"><span>FOUNDRY FX · AI TRADE OPPORTUNITIES</span><span>ADVISOR TOOL <i>·</i> NOT FOR AUTOMATED EXECUTION</span></footer>
        </main>
      </div>
    </div>
  );
}
