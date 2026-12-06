"use client";

/**
 * <AiGenerateTradeButton /> — the whole AI Trade Opportunity bot behind one button.
 *
 * Drop-in for the Foundry portal (React 18/19, no other dependencies). Clicking the
 * pill opens the bot (Opportunities, Clients and Deal builder) in a popup window
 * over the page. The bot runs from its own deployment, so all of its
 * functionality works unchanged inside the popup.
 *
 *   <AiGenerateTradeButton
 *     botUrl="https://trade-opportunity-bot.onrender.com"
 *     token={process.env.NEXT_PUBLIC_FOUNDRY_AI_BOT_TOKEN}
 *   />
 *
 * The API token is handed to the popup in the URL fragment (#token=…), which
 * browsers never send to servers, and the bot attaches it to its API calls.
 *
 * Optional: `startPage` ("/dashboard" | "/clients" | "/deal-builder"), `label`.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

type Props = {
  /** Base URL of the deployed bot. Leave empty when the button is served by the bot itself. */
  botUrl?: string;
  /** API token issued for the portal (required when the bot has BOT_API_TOKENS set). */
  token?: string | null;
  /** Page the popup opens on. */
  startPage?: "/dashboard" | "/clients" | "/deal-builder";
  label?: string;
  className?: string;
  style?: CSSProperties;
};

const pillStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  minHeight: 40,
  padding: "9px 26px",
  border: "1px solid #c2cde0",
  borderRadius: 999,
  background: "#cdd7e6",
  color: "#1a235a",
  font: '700 15px/1.1 "Inter", ui-sans-serif, system-ui, "Segoe UI", sans-serif',
  letterSpacing: "-0.005em",
  cursor: "pointer",
  boxShadow: "0 1px 2px rgba(11, 17, 44, .06)",
  transition: "background .15s, box-shadow .15s, transform .15s",
};

export function AiGenerateTradeButton({ botUrl = "", token, startPage = "/dashboard", label = "AI Generate Trade", className, style }: Props) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [hover, setHover] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const src = `${botUrl.replace(/\/+$/, "")}${startPage}${token ? `#token=${encodeURIComponent(token)}` : ""}`;

  const close = useCallback(() => {
    setOpen(false);
    setLoaded(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source === "foundry-ai" && data.type === "close") close();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        style={className ? style : { ...pillStyle, ...(hover ? { background: "#bccadf", boxShadow: "0 4px 14px rgba(11, 17, 44, .12)" } : null), ...style }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {label}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onMouseDown={(event) => event.target === event.currentTarget && close()}
          style={{ position: "fixed", inset: 0, zIndex: 2147483000, display: "grid", placeItems: "center", padding: 16, background: "rgba(7, 11, 36, .55)", backdropFilter: "blur(2px)" }}
        >
          <div
            style={{
              position: "relative",
              width: "min(1280px, 100%)",
              height: "min(900px, calc(100vh - 32px))",
              borderRadius: 16,
              overflow: "hidden",
              background: "#f6f7fa",
              boxShadow: "0 24px 70px rgba(7, 11, 36, .4)",
            }}
          >
            {!loaded && (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#5d6480", font: '500 14px "Inter", system-ui, sans-serif' }}>
                Opening AI Generate Trade…
              </div>
            )}
            <iframe
              ref={frameRef}
              src={src}
              title={label}
              onLoad={() => setLoaded(true)}
              style={{ position: "relative", width: "100%", height: "100%", border: 0, opacity: loaded ? 1 : 0, transition: "opacity .2s" }}
            />
          </div>
        </div>
      )}
    </>
  );
}

export default AiGenerateTradeButton;
