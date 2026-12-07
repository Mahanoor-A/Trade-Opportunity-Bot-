/*!
 * Foundry FX — AI Generate Trade embed (plain JavaScript, no dependencies).
 *
 * Adds the "AI Generate Trade" button to any page (e.g. the Trade Builder's
 * builder/index.html) and opens the whole AI Trade Opportunity bot in a popup.
 *
 *   <div data-foundry-ai-button></div>
 *   <script src="https://<bot>.onrender.com/embed.js" data-token="fxbot_..." defer></script>
 *
 * Options on the placeholder element:
 *   data-label="AI Generate Trade"      button text
 *   data-start-page="/dashboard"        or "/clients" / "/deal-builder"
 *
 * JavaScript API (for pages that render later, e.g. React):
 *   window.FoundryAiBot.mount(element)  turn an element into the button
 *   window.FoundryAiBot.open("/deal-builder")
 *   window.FoundryAiBot.close()
 */
(function () {
  "use strict";
  if (typeof window === "undefined" || window.FoundryAiBot) return;

  var script = document.currentScript;
  var scriptUrl = script && script.src ? new URL(script.src, window.location.href) : null;
  var BOT_ORIGIN = (script && script.getAttribute("data-bot-url")) || (scriptUrl ? scriptUrl.origin : "");
  var TOKEN = (script && script.getAttribute("data-token")) || "";
  var START_PAGES = ["/dashboard", "/clients", "/deal-builder"];
  var MOUNTED = "data-foundry-ai-mounted";

  var overlay = null;
  var frame = null;
  var lastTrigger = null;
  var previousOverflow = "";

  function botOriginOnly() {
    try { return new URL(BOT_ORIGIN).origin; } catch (e) { return ""; }
  }

  function pillStyle(button) {
    var s = button.style;
    s.display = "inline-flex";
    s.alignItems = "center";
    s.justifyContent = "center";
    s.gap = "8px";
    s.minHeight = "40px";
    s.padding = "9px 26px";
    s.border = "1px solid #c2cde0";
    s.borderRadius = "999px";
    s.background = "#cdd7e6";
    s.color = "#1a235a";
    s.font = '700 15px/1.1 "Inter", ui-sans-serif, system-ui, "Segoe UI", sans-serif';
    s.letterSpacing = "-0.005em";
    s.cursor = "pointer";
    s.boxShadow = "0 1px 2px rgba(11, 17, 44, .06)";
    s.transition = "background .15s, box-shadow .15s";
    button.addEventListener("mouseenter", function () {
      s.background = "#bccadf";
      s.boxShadow = "0 4px 14px rgba(11, 17, 44, .12)";
    });
    button.addEventListener("mouseleave", function () {
      s.background = "#cdd7e6";
      s.boxShadow = "0 1px 2px rgba(11, 17, 44, .06)";
    });
    button.addEventListener("focus", function () { s.outline = "2px solid #111844"; s.outlineOffset = "2px"; });
    button.addEventListener("blur", function () { s.outline = "none"; });
  }

  function onKey(event) {
    if (event.key === "Escape") close();
  }

  function onMessage(event) {
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.origin !== botOriginOnly()) return;
    var data = event.data;
    if (data && data.source === "foundry-ai" && data.type === "close") close();
  }

  function open(startPage) {
    if (overlay) return;
    if (!BOT_ORIGIN) {
      console.error("[FoundryAiBot] Bot URL unknown: load embed.js from the bot, or set data-bot-url.");
      return;
    }
    var page = START_PAGES.indexOf(startPage) >= 0 ? startPage : "/dashboard";
    lastTrigger = document.activeElement;

    overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "AI Generate Trade");
    var o = overlay.style;
    o.position = "fixed";
    o.inset = "0";
    o.zIndex = "2147483000";
    o.display = "grid";
    o.placeItems = "center";
    o.padding = "16px";
    o.background = "rgba(7, 11, 36, .55)";
    o.backdropFilter = "blur(2px)";
    overlay.addEventListener("mousedown", function (event) {
      if (event.target === overlay) close();
    });

    var panel = document.createElement("div");
    var p = panel.style;
    p.position = "relative";
    p.width = "min(1280px, 100%)";
    p.height = "min(900px, calc(100vh - 32px))";
    p.borderRadius = "16px";
    p.overflow = "hidden";
    p.background = "#f6f7fa";
    p.boxShadow = "0 24px 70px rgba(7, 11, 36, .4)";

    var loading = document.createElement("div");
    loading.textContent = "Opening AI Generate Trade…";
    var l = loading.style;
    l.position = "absolute";
    l.inset = "0";
    l.display = "grid";
    l.placeItems = "center";
    l.color = "#5d6480";
    l.font = '500 14px "Inter", system-ui, sans-serif';

    frame = document.createElement("iframe");
    frame.title = "AI Generate Trade";
    // The token travels in the URL fragment, which browsers never send to servers.
    frame.src = BOT_ORIGIN.replace(/\/+$/, "") + page + (TOKEN ? "#token=" + encodeURIComponent(TOKEN) : "");
    var f = frame.style;
    f.position = "relative";
    f.width = "100%";
    f.height = "100%";
    f.border = "0";
    f.opacity = "0";
    f.transition = "opacity .2s";
    frame.addEventListener("load", function () {
      if (frame) frame.style.opacity = "1";
      loading.remove();
    });

    panel.appendChild(loading);
    panel.appendChild(frame);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    window.addEventListener("message", onMessage);
    frame.focus();
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    frame = null;
    document.body.style.overflow = previousOverflow;
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("message", onMessage);
    if (lastTrigger && typeof lastTrigger.focus === "function") lastTrigger.focus();
  }

  function mount(element) {
    if (!element || element.hasAttribute(MOUNTED)) return;
    element.setAttribute(MOUNTED, "true");
    var button = document.createElement("button");
    button.type = "button"; // never submits a surrounding form (e.g. the Trade Builder's deal form)
    button.textContent = element.getAttribute("data-label") || "AI Generate Trade";
    button.setAttribute("aria-haspopup", "dialog");
    pillStyle(button);
    var startPage = element.getAttribute("data-start-page") || "/dashboard";
    button.addEventListener("click", function (event) {
      event.preventDefault();
      open(startPage);
    });
    element.appendChild(button);
  }

  function mountAll(root) {
    var nodes = (root || document).querySelectorAll("[data-foundry-ai-button]");
    for (var i = 0; i < nodes.length; i++) mount(nodes[i]);
  }

  window.FoundryAiBot = { mount: mount, mountAll: mountAll, open: open, close: close };

  function start() {
    mountAll(document);
    // Placeholders added later (e.g. by a framework) are picked up automatically.
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(function () { mountAll(document); }).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
