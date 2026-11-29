"use client";

import { useEffect, useMemo, useState } from "react";
import { PortalShell, api, browserTimezone } from "@/components/portal-shell";
import { RISK_BUCKETS, type ClientProfile, type DealParameters, type DealSuggestion, type RiskBucket } from "@/lib/opportunity-types";

const FREQUENCIES = ["Single", "Weekly", "Monthly", "Quarterly"];

type CatalogProduct = {
  name: string;
  classification: string;
  requirements: { rates: string[]; target: boolean; barrier: boolean; lev: boolean };
};

const BUCKET_BLURB: Record<RiskBucket, string> = {
  conservative: "Protection first. Certainty of outcome.",
  balanced: "Protection with room to participate.",
  dynamic: "Enhanced outcomes with conditional terms.",
};

function label(name: string): string {
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function inputsFor(product: CatalogProduct | undefined, previous: Record<string, string | null>): Record<string, string | null> {
  if (!product) return {};
  const keys = [...product.requirements.rates, ...(product.requirements.target ? ["target"] : []), ...(product.requirements.lev ? ["lev"] : [])];
  return Object.fromEntries(keys.map((key) => [key, previous[key] ?? null]));
}

export function DealBuilder({ initialClient, initialExposure, autoGenerate }: { initialClient: string | null; initialExposure: string | null; autoGenerate: boolean }) {
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [flagged, setFlagged] = useState<string[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [clientId, setClientId] = useState(initialClient ?? "");
  const [exposureId, setExposureId] = useState(initialExposure ?? "");
  const [suggestion, setSuggestion] = useState<DealSuggestion | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupBucket, setPopupBucket] = useState<RiskBucket | null>(null);
  const [bucket, setBucket] = useState<RiskBucket | null>(null);
  const [product, setProduct] = useState("");
  const [parameters, setParameters] = useState<DealParameters | null>(null);
  /** Position of the product shown in each bucket card (the refresh button advances it). */
  const [cycle, setCycle] = useState<Partial<Record<RiskBucket, number>>>({});
  const [busy, setBusy] = useState<"" | "load" | "generate" | "accept">("load");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const client = clients.find((item) => item.id === clientId) ?? null;
  const productInfo = products.find((item) => item.name === product);

  async function generate(forClient = clientId, forExposure = exposureId) {
    if (!forClient) return;
    setPopupOpen(true);
    setSuggestion(null);
    setCycle({});
    setBusy("generate");
    setError("");
    try {
      const result = await api<DealSuggestion>(`/api/v1/clients/${forClient}/deal-suggestions`, {
        method: "POST",
        body: JSON.stringify({ exposure_id: forExposure || null }),
      });
      setSuggestion(result);
      setPopupBucket(result.recommended_bucket);
      setExposureId(result.exposure_id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not generate a deal");
      setPopupOpen(false);
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api<ClientProfile[]>("/api/v1/clients"),
      api<{ products: CatalogProduct[] }>("/api/v1/catalog"),
      api<{ run: { items: { client_id: string }[] } | null; is_today: boolean }>(`/api/v1/opportunities?tz=${encodeURIComponent(browserTimezone())}`).catch(() => null),
    ])
      .then(([list, catalog, today]) => {
        if (!active) return;
        const flaggedIds = today?.is_today && today.run ? today.run.items.map((item) => item.client_id) : [];
        setFlagged(flaggedIds);
        const rank = (id: string) => (flaggedIds.includes(id) ? flaggedIds.indexOf(id) : Number.MAX_SAFE_INTEGER);
        setClients(
          list
            .filter((item) => item.status === "active")
            .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name)),
        );
        setProducts(catalog.products);
        setBusy("");
        if (autoGenerate && initialClient && list.some((item) => item.id === initialClient)) void generate(initialClient, initialExposure ?? "");
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Could not load clients");
        setBusy("");
      });
    return () => {
      active = false;
    };
  }, []); // Runs once on mount; URL params are fixed for this page load.

  /** Products a bucket card can show: the AI's ranked picks first, then every other product permitted for the client. */
  function cycleList(choice: RiskBucket): { product: string; rationale: string }[] {
    if (!suggestion) return [];
    const option = suggestion.options[choice];
    const ranked = option.alternatives?.length ? option.alternatives : option.product ? [{ product: option.product, rationale: option.rationale }] : [];
    const rest = option.candidates
      .filter((name) => !ranked.some((item) => item.product === name))
      .map((name) => ({ product: name, rationale: "Also permitted for this client's profile and risk tolerance." }));
    return [...ranked, ...rest];
  }

  function shownFor(choice: RiskBucket): { product: string; rationale: string } | null {
    const list = cycleList(choice);
    if (list.length === 0) return null;
    return list[(cycle[choice] ?? 0) % list.length];
  }

  function applyBucket(choice: RiskBucket) {
    if (!suggestion) return;
    const shown = shownFor(choice);
    if (!shown) return;
    const option = suggestion.options[choice];
    setBucket(choice);
    setProduct(shown.product);
    setParameters({ ...option.parameters, product_inputs: inputsFor(products.find((item) => item.name === shown.product), {}) });
    setPopupOpen(false);
    setNotice(
      choice === suggestion.recommended_bucket && shown.product === option.product
        ? `AI pick applied: ${shown.product}. Review and adjust the variables below; rates are left for you to set.`
        : `${shown.product} (${choice}) applied as your choice over the AI pick. Review and adjust the variables below; rates are left for you to set.`,
    );
  }

  function changeProduct(name: string) {
    setProduct(name);
    if (parameters) setParameters({ ...parameters, product_inputs: inputsFor(products.find((item) => item.name === name), parameters.product_inputs) });
  }

  async function accept() {
    if (!suggestion || !bucket || !parameters) return;
    setBusy("accept");
    setError("");
    setNotice("");
    try {
      const result = await api<{ notes: string[] }>(`/api/v1/deal-suggestions/${suggestion.id}/accept`, {
        method: "POST",
        body: JSON.stringify({ bucket, product, parameters, create_rationale: false }),
      });
      setNotice(["Deal saved to this client's history.", ...result.notes].join(" "));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the deal");
    } finally {
      setBusy("");
    }
  }

  const productChoices = useMemo(() => {
    if (!suggestion || !bucket) return products.map((item) => item.name);
    const candidates = suggestion.options[bucket].candidates;
    return candidates.length ? candidates : products.map((item) => item.name);
  }, [bucket, products, suggestion]);

  const setParam = (key: "currency_pair" | "direction" | "notional" | "maturity" | "strike" | "ki_barrier", value: string) =>
    parameters && setParameters({ ...parameters, [key]: value.trim() === "" ? null : key === "currency_pair" ? value.toUpperCase() : value });

  return (
    <PortalShell title="Deal builder" kicker="TRADE BUILDER / AI GENERATE">
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="section-kicker">01 · CLIENT</p>
            <h2>Pick a client</h2>
            <p className="panel-sub">Ideally the one flagged on the dashboard. AI Generate reads their profile, policy and live rates, then pre-fills the deal for you to adjust.</p>
          </div>
        </div>
        <div className="builder-grid">
          <label className="field">
            CLIENT
            <select value={clientId} onChange={(event) => { setClientId(event.target.value); setExposureId(""); setSuggestion(null); setParameters(null); }}>
              <option value="">{busy === "load" ? "Loading…" : "Select a client"}</option>
              {flagged.length > 0 && (
                <optgroup label="Flagged on today's dashboard">
                  {clients.filter((item) => flagged.includes(item.id)).map((item) => (
                    <option key={item.id} value={item.id}>★ {flagged.indexOf(item.id) + 1} - {item.name}</option>
                  ))}
                </optgroup>
              )}
              <optgroup label={flagged.length ? "All other clients" : "Clients"}>
                {clients.filter((item) => !flagged.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </optgroup>
            </select>
            {clientId && flagged.includes(clientId) && <span className="flag-note">★ FLAGGED ON TODAY&apos;S DASHBOARD</span>}
          </label>
          <label className="field">
            EXPOSURE
            <select value={exposureId} onChange={(event) => setExposureId(event.target.value)} disabled={!client}>
              <option value="">Strongest opportunity (auto)</option>
              {client?.exposures.map((exposure) => <option key={exposure.id} value={exposure.id}>{exposure.label} · {exposure.currency_pair}</option>)}
            </select>
          </label>
          <div className="field">
            &nbsp;
            <button className="button button-primary" disabled={!client || !client.exposures.length || busy !== ""} onClick={() => void generate()}>
              ✦ AI Generate Trade
            </button>
          </div>
        </div>
        {client && client.exposures.length === 0 && <p className="panel-sub small">This client has no exposures yet. Add them on the Clients tab first.</p>}
      </section>

      {suggestion && parameters && bucket && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <p className="section-kicker">02 · DEAL INPUTS</p>
              <h2>{product}</h2>
              <p className="panel-sub">
                Bucket: <b style={{ textTransform: "capitalize" }}>{bucket}</b>{bucket === suggestion.recommended_bucket ? " (AI pick)" : " (your override)"}.{" "}
                {suggestion.prefill_basis} The client&apos;s budget rate is shown as a reference only; set the product rates after pricing.
              </p>
            </div>
            <button className="button button-outline" onClick={() => { setPopupBucket(bucket); setPopupOpen(true); }}>Change bucket</button>
          </div>
          <div className="builder-grid">
            <label className="field">
              PRODUCT
              <select value={product} onChange={(event) => changeProduct(event.target.value)}>
                {productChoices.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label className="field">CURRENCY PAIR<input value={parameters.currency_pair ?? ""} onChange={(event) => setParam("currency_pair", event.target.value)} /></label>
            <label className="field">DIRECTION<input value={parameters.direction ?? ""} onChange={(event) => setParam("direction", event.target.value)} /></label>
            <label className="field">NOTIONAL {parameters.notional_currency && <span className="hint">{parameters.notional_currency}</span>}<input inputMode="decimal" value={parameters.notional ?? ""} onChange={(event) => setParam("notional", event.target.value)} placeholder="Enter amount" /></label>
            <label className="field">START DATE<input type="date" value={parameters.start_date ?? ""} onChange={(event) => setParameters({ ...parameters, start_date: event.target.value || null })} /></label>
            <label className="field">MATURITY<input type="date" value={parameters.maturity ?? ""} onChange={(event) => setParam("maturity", event.target.value)} /></label>
            <label className="field">
              FREQUENCY
              <select value={parameters.frequency ?? ""} onChange={(event) => setParameters({ ...parameters, frequency: event.target.value || null })}>
                <option value="">Not set</option>
                {Array.from(new Set([...FREQUENCIES, ...(parameters.frequency ? [parameters.frequency] : [])])).map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="field">NUMBER OF LEGS<input inputMode="numeric" value={parameters.legs ?? ""} onChange={(event) => setParameters({ ...parameters, legs: event.target.value.trim() === "" ? null : Number(event.target.value) || null })} placeholder="e.g. 12" /></label>
            <label className="field">BUDGET RATE (REFERENCE)<input inputMode="decimal" value={parameters.strike ?? ""} onChange={(event) => setParam("strike", event.target.value)} /><span className="hint">Client budget, not a priced rate</span></label>
            {productInfo?.requirements.barrier && (
              <label className="field">KI BARRIER<input inputMode="decimal" value={parameters.ki_barrier ?? ""} onChange={(event) => setParam("ki_barrier", event.target.value)} placeholder="Set after pricing" /></label>
            )}
            {Object.keys(parameters.product_inputs).map((key) => (
              <label key={key} className="field">
                {label(key).toUpperCase()}
                <input
                  inputMode="decimal"
                  value={parameters.product_inputs[key] ?? ""}
                  onChange={(event) => setParameters({ ...parameters, product_inputs: { ...parameters.product_inputs, [key]: event.target.value || null } })}
                  placeholder="Set after pricing"
                />
              </label>
            ))}
          </div>
          <div className="form-actions">
            <span className="muted small">Your final choice is saved to this client&apos;s history, so future suggestions learn from it. Deals are checked against the client&apos;s FX credit limits.</span>
            <span className="opp-actions">
              <button className="button button-primary" disabled={busy !== "" || !product} onClick={() => void accept()}>
                {busy === "accept" ? "Saving…" : "Save deal"}
              </button>
            </span>
          </div>
        </section>
      )}

      {popupOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ai-popup-title" onClick={(event) => event.target === event.currentTarget && busy !== "generate" && setPopupOpen(false)}>
          <div className="modal">
            <p className="section-kicker">AI GENERATE · {client?.name}</p>
            <h2 id="ai-popup-title">Choose a product bucket</h2>
            <p className="panel-sub">The AI has highlighted the bucket it would lead with. You can pick a different one; the deal is pre-filled either way.</p>
            {busy === "generate" && <p className="spinner-line">Reading the profile, policy and live rates…</p>}
            {suggestion && (
              <>
                {suggestion.reasons.length > 0 && (
                  <div className="reason-chips" style={{ marginTop: 12 }}>
                    {suggestion.reasons.map((reason) => (
                      <span key={reason.kind} className={`reason-chip tone-${reason.tone}`} tabIndex={0}>
                        {reason.title}
                        <span className="tip" role="tooltip">{reason.detail}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="bucket-grid">
                  {RISK_BUCKETS.map((choice) => {
                    const option = suggestion.options[choice];
                    const list = cycleList(choice);
                    const shown = shownFor(choice);
                    const position = list.length ? ((cycle[choice] ?? 0) % list.length) + 1 : 0;
                    return (
                      <div
                        key={choice}
                        className={`bucket-card${choice === suggestion.recommended_bucket ? " recommended" : ""}${popupBucket === choice ? " selected" : ""}${!shown ? " is-disabled" : ""}`}
                      >
                        <button
                          type="button"
                          className="bucket-select"
                          disabled={!shown}
                          onClick={() => setPopupBucket(choice)}
                          onDoubleClick={() => applyBucket(choice)}
                          aria-pressed={popupBucket === choice}
                        >
                          <h3>{choice}</h3>
                          <span className="muted small">{BUCKET_BLURB[choice]}</span>
                          <span className="product">{shown?.product ?? "Not available"}</span>
                          <p>{shown?.rationale ?? option.rationale}</p>
                        </button>
                        {list.length > 1 && (
                          <div className="bucket-card-foot">
                            <span className="muted small">{position} of {list.length}</span>
                            <button
                              type="button"
                              className="cycle-button"
                              onClick={() => {
                                setCycle((current) => ({ ...current, [choice]: (current[choice] ?? 0) + 1 }));
                                setPopupBucket(choice);
                              }}
                              aria-label={`Show another ${choice} product`}
                            >
                              ↻ Next product
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="ai-reason">
                  {suggestion.dashboard_bucket && suggestion.dashboard_bucket !== suggestion.recommended_bucket ? (
                    <><b>The dashboard suggested {suggestion.dashboard_bucket}; the AI recommends {suggestion.recommended_bucket}.</b> {suggestion.recommendation_reason}</>
                  ) : (
                    <><b>Why the AI picked {suggestion.recommended_bucket}{suggestion.dashboard_bucket ? " (same as the dashboard)" : ""}:</b> {suggestion.recommendation_reason}</>
                  )}
                </div>
                {suggestion.notes.length > 0 && <ul className="note-list">{suggestion.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
                <div className="form-actions">
                  <button className="button button-outline" onClick={() => setPopupOpen(false)}>Cancel</button>
                  <button className="button button-primary" disabled={!popupBucket || !shownFor(popupBucket)} onClick={() => popupBucket && applyBucket(popupBucket)}>
                    Use {popupBucket ? shownFor(popupBucket)?.product ?? popupBucket : "selection"} and pre-fill deal
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </PortalShell>
  );
}
