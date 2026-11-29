"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PortalShell, api } from "@/components/portal-shell";
import {
  BUCKET_CLASSIFICATION,
  HEDGE_APPROACHES,
  RISK_BUCKETS,
  TENOR_BUCKETS,
  type ClientProfile,
  type HedgeApproachKey,
  type RiskBucket,
  type TenorBucketKey,
} from "@/lib/opportunity-types";
import { addMonthsYm, monthGap, monthLabel, scheduleTotals } from "@/lib/schedule";

/** Common market-convention pairs for the exposure dropdown. */
const CURRENCY_PAIRS = [
  "AUDUSD", "AUDNZD", "AUDJPY", "AUDCAD", "AUDSGD", "AUDCNH", "AUDHKD", "AUDCHF", "EURAUD", "GBPAUD",
  "NZDUSD", "NZDJPY", "EURNZD", "GBPNZD", "EURUSD", "GBPUSD", "USDJPY", "USDCAD", "USDSGD", "USDCHF",
  "USDCNH", "USDHKD", "EURGBP", "EURJPY", "GBPJPY", "EURCAD", "GBPCAD", "CADJPY", "EURSGD", "GBPSGD", "SGDJPY",
];

/** Permitted-product buckets in order of complexity: Protect > Participate > Enhanced. */
const PRODUCT_BUCKET_ORDER: { classification: string; bucket: RiskBucket }[] = [
  { classification: BUCKET_CLASSIFICATION.conservative, bucket: "conservative" },
  { classification: BUCKET_CLASSIFICATION.balanced, bucket: "balanced" },
  { classification: BUCKET_CLASSIFICATION.dynamic, bucket: "dynamic" },
];

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

type CatalogProduct = { name: string; classification: string; leveraged: boolean; regions: string[] };
type CatalogResponse = { products: CatalogProduct[]; regions: string[] };

type ScheduleRow = { month: string; required: string; covered: string; avg_rate: string };

type ExposureForm = {
  id: string;
  label: string;
  currency_pair: string;
  buy_currency: string;
  amount_currency: string;
  budget_rate: string;
  schedule: ScheduleRow[];
};

type PolicyForm = {
  min_cover_by_tenor: Record<TenorBucketKey, string>;
  max_cover_pct: string;
  max_tenor_months: string;
  hedge_approach: Record<HedgeApproachKey, { on: boolean; pct: string }>;
  notes: string;
};

type CreditForm = { credit_line: string; currency: string; tenor_months: string };

type ClientForm = {
  name: string;
  kind: "client" | "prospect";
  status: "active" | "archived";
  contact: { name: string; email: string; phone: string };
  industry: string;
  region: string;
  risk_profile: RiskBucket;
  leverage_permitted: boolean;
  permitted_products: string[];
  hedging_policy: PolicyForm;
  credit_limit: CreditForm;
  exposures: ExposureForm[];
  notes: string;
};

const s = (value: string | number | null | undefined) => (value === null || value === undefined ? "" : String(value));

function emptySchedule(start = currentMonth(), count = 12): ScheduleRow[] {
  return Array.from({ length: count }, (_, index) => ({ month: addMonthsYm(start, index), required: "", covered: "", avg_rate: "" }));
}

function emptyExposure(): ExposureForm {
  return {
    id: crypto.randomUUID(),
    label: "",
    currency_pair: "",
    buy_currency: "",
    amount_currency: "",
    budget_rate: "",
    schedule: emptySchedule(),
  };
}

function emptyPolicy(): PolicyForm {
  return {
    min_cover_by_tenor: Object.fromEntries(TENOR_BUCKETS.map((bucket) => [bucket.key, ""])) as Record<TenorBucketKey, string>,
    max_cover_pct: "",
    max_tenor_months: "",
    hedge_approach: Object.fromEntries(HEDGE_APPROACHES.map((item) => [item.key, { on: false, pct: "" }])) as PolicyForm["hedge_approach"],
    notes: "",
  };
}

function emptyForm(): ClientForm {
  return {
    name: "",
    kind: "client",
    status: "active",
    contact: { name: "", email: "", phone: "" },
    industry: "",
    region: "",
    risk_profile: "balanced",
    leverage_permitted: false,
    permitted_products: [],
    hedging_policy: emptyPolicy(),
    credit_limit: { credit_line: "", currency: "", tenor_months: "" },
    exposures: [],
    notes: "",
  };
}

function toForm(client: ClientProfile): ClientForm {
  return {
    name: client.name,
    kind: client.kind,
    status: client.status,
    contact: { ...client.contact },
    industry: client.industry,
    region: client.region,
    risk_profile: client.risk_profile,
    leverage_permitted: client.leverage_permitted,
    permitted_products: [...client.permitted_products],
    hedging_policy: {
      min_cover_by_tenor: Object.fromEntries(
        TENOR_BUCKETS.map((bucket) => [bucket.key, s(client.hedging_policy.min_cover_by_tenor?.[bucket.key])]),
      ) as Record<TenorBucketKey, string>,
      max_cover_pct: s(client.hedging_policy.max_cover_pct),
      max_tenor_months: s(client.hedging_policy.max_tenor_months),
      hedge_approach: Object.fromEntries(
        HEDGE_APPROACHES.map((item) => {
          const share = client.hedging_policy.hedge_approach?.[item.key] ?? null;
          return [item.key, { on: share !== null, pct: s(share) }];
        }),
      ) as PolicyForm["hedge_approach"],
      notes: client.hedging_policy.notes,
    },
    credit_limit: {
      credit_line: s(client.credit_limit?.credit_line),
      currency: s(client.credit_limit?.currency),
      tenor_months: s(client.credit_limit?.tenor_months),
    },
    exposures: client.exposures.map((exposure) => ({
      id: exposure.id,
      label: exposure.label,
      currency_pair: exposure.currency_pair,
      buy_currency: exposure.buy_currency,
      amount_currency: exposure.amount_currency,
      budget_rate: s(exposure.budget_rate),
      schedule: exposure.schedule.map((row) => ({ month: row.month, required: s(row.required), covered: s(row.covered), avg_rate: s(row.avg_rate) })),
    })),
    notes: client.notes,
  };
}

function Field({ label, children, className = "", hint }: { label: string; children: React.ReactNode; className?: string; hint?: string }) {
  return (
    <label className={`field ${className}`}>
      {label}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** Bucket header checkbox: selects or clears every product in that bucket. */
function BucketCheckbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate: boolean; onChange: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="bucket-check">
      <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-label={`Select all ${label} products`} />
      {label}
    </label>
  );
}

function buildBody(form: ClientForm) {
  const nullIfEmpty = (value: string) => (value.trim() === "" ? null : value.trim());
  return {
    ...form,
    hedging_policy: {
      min_cover_by_tenor: Object.fromEntries(TENOR_BUCKETS.map((bucket) => [bucket.key, nullIfEmpty(form.hedging_policy.min_cover_by_tenor[bucket.key])])),
      max_cover_pct: nullIfEmpty(form.hedging_policy.max_cover_pct),
      max_tenor_months: nullIfEmpty(form.hedging_policy.max_tenor_months),
      hedge_approach: Object.fromEntries(
        HEDGE_APPROACHES.map((item) => {
          const entry = form.hedging_policy.hedge_approach[item.key];
          return [item.key, entry.on ? (entry.pct.trim() === "" ? "0" : entry.pct.trim()) : null];
        }),
      ),
      notes: form.hedging_policy.notes,
    },
    credit_limit: {
      credit_line: nullIfEmpty(form.credit_limit.credit_line),
      currency: nullIfEmpty(form.credit_limit.currency),
      tenor_months: nullIfEmpty(form.credit_limit.tenor_months),
    },
    exposures: form.exposures.map((exposure) => ({
      ...exposure,
      schedule: exposure.schedule.map((row) => ({
        month: row.month,
        required: row.required.trim() === "" ? "0" : row.required,
        covered: nullIfEmpty(row.covered),
        avg_rate: nullIfEmpty(row.avg_rate),
      })),
    })),
  };
}

export function ClientsApp() {
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [catalog, setCatalog] = useState<CatalogResponse>({ products: [], regions: [] });
  const [selected, setSelected] = useState<ClientProfile | null>(null);
  const [form, setForm] = useState<ClientForm | null>(null);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([api<ClientProfile[]>("/api/v1/clients"), api<CatalogResponse>("/api/v1/catalog")])
      .then(([list, cat]) => {
        if (!active) return;
        setClients(list);
        setCatalog(cat);
        const wanted = new URLSearchParams(window.location.search).get("id");
        const initial = list.find((client) => client.id === wanted) ?? null;
        if (initial) {
          setSelected(initial);
          setForm(toForm(initial));
        }
      })
      .catch((reason: unknown) => active && setError(reason instanceof Error ? reason.message : "Could not load clients"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(
    () =>
      clients.filter(
        (client) =>
          (showArchived || client.status === "active") &&
          `${client.name} ${client.industry} ${client.contact.name}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [clients, search, showArchived],
  );

  const productGroups = useMemo(() => {
    const groups = new Map<string, CatalogProduct[]>();
    for (const product of catalog.products) {
      if (product.classification === "n/a") continue;
      if (product.leveraged && !form?.leverage_permitted) continue;
      if (form?.region && !product.regions.includes(form.region)) continue;
      groups.set(product.classification, [...(groups.get(product.classification) ?? []), product]);
    }
    const ordered = PRODUCT_BUCKET_ORDER.map(({ classification }) => classification);
    return Array.from(groups.entries()).sort(
      ([a], [b]) => (ordered.indexOf(a) === -1 ? 99 : ordered.indexOf(a)) - (ordered.indexOf(b) === -1 ? 99 : ordered.indexOf(b)),
    );
  }, [catalog.products, form?.leverage_permitted, form?.region]);

  function open(client: ClientProfile | null) {
    setSelected(client);
    setForm(client ? toForm(client) : emptyForm());
    setError("");
    setNotice("");
    window.history.replaceState(null, "", client ? `/clients?id=${client.id}` : "/clients");
  }

  function update<K extends keyof ClientForm>(key: K, value: ClientForm[K]) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  }

  function updateExposure(index: number, patch: Partial<ExposureForm>) {
    setForm((current) => {
      if (!current) return current;
      const exposures = current.exposures.slice();
      exposures[index] = { ...exposures[index], ...patch };
      return { ...current, exposures };
    });
  }

  function updateScheduleRow(index: number, rowIndex: number, patch: Partial<ScheduleRow>) {
    setForm((current) => {
      if (!current) return current;
      const exposures = current.exposures.slice();
      const schedule = exposures[index].schedule.slice();
      schedule[rowIndex] = { ...schedule[rowIndex], ...patch };
      exposures[index] = { ...exposures[index], schedule };
      return { ...current, exposures };
    });
  }

  /** Changing the first month shifts the whole schedule, keeping the amounts. */
  function shiftSchedule(index: number, start: string) {
    if (!start) return;
    setForm((current) => {
      if (!current) return current;
      const exposures = current.exposures.slice();
      exposures[index] = {
        ...exposures[index],
        schedule: exposures[index].schedule.map((row, rowIndex) => ({ ...row, month: addMonthsYm(start, rowIndex) })),
      };
      return { ...current, exposures };
    });
  }

  function choosePair(index: number, pair: string) {
    const exposure = form?.exposures[index];
    if (!exposure) return;
    const currencies = pair ? [pair.slice(0, 3), pair.slice(3)] : [];
    updateExposure(index, {
      currency_pair: pair,
      buy_currency: currencies.includes(exposure.buy_currency) ? exposure.buy_currency : "",
      amount_currency: currencies.includes(exposure.amount_currency) ? exposure.amount_currency : "",
    });
  }

  function toggleProduct(name: string) {
    if (!form) return;
    const set = new Set(form.permitted_products);
    if (set.has(name)) set.delete(name);
    else set.add(name);
    update("permitted_products", Array.from(set));
  }

  function toggleBucket(products: CatalogProduct[]) {
    if (!form) return;
    const set = new Set(form.permitted_products);
    const allOn = products.every((product) => set.has(product.name));
    for (const product of products) {
      if (allOn) set.delete(product.name);
      else set.add(product.name);
    }
    update("permitted_products", Array.from(set));
  }

  function updatePolicy(patch: Partial<PolicyForm>) {
    if (!form) return;
    update("hedging_policy", { ...form.hedging_policy, ...patch });
  }

  async function save(statusOverride?: "active" | "archived") {
    if (!form) return;
    setSaving(true);
    setError("");
    setNotice("");
    const body = {
      ...buildBody(form),
      status: statusOverride ?? form.status,
      // Products hidden by the current leverage/region choice are dropped from the permitted list.
      permitted_products: form.permitted_products.filter((name) =>
        productGroups.some(([, list]) => list.some((product) => product.name === name)),
      ),
      ...(selected ? { updated_at: selected.updated_at } : {}),
    };
    try {
      const saved = selected
        ? await api<ClientProfile>(`/api/v1/clients/${selected.id}`, { method: "PUT", body: JSON.stringify(body) })
        : await api<ClientProfile>("/api/v1/clients", { method: "POST", body: JSON.stringify(body) });
      setClients((list) => [...list.filter((client) => client.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setSelected(saved);
      setForm(toForm(saved));
      window.history.replaceState(null, "", `/clients?id=${saved.id}`);
      setNotice(statusOverride === "archived" ? "Client archived." : statusOverride === "active" ? "Client restored." : "Client profile saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the client");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PortalShell title="Clients" kicker="CLIENT PROFILES / FOUNDATION FOR AI OPPORTUNITIES">
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      <div className="clients-layout">
        <aside className="client-rail" aria-label="Client list">
          <button className="button button-primary" onClick={() => open(null)}>+ New client or prospect</button>
          <input placeholder="Search clients" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search clients" />
          <label className="check small"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Show archived</label>
          {loading && <p className="muted small">Loading…</p>}
          {!loading && visible.length === 0 && <p className="muted small">No clients yet. Add one to start generating opportunities.</p>}
          {visible.map((client) => (
            <button key={client.id} className={`client-item${selected?.id === client.id ? " active" : ""}`} onClick={() => open(client)}>
              <strong>{client.name}</strong>
              <small>
                {client.kind === "prospect" ? "Prospect" : "Client"} · {client.exposures.length} exposure{client.exposures.length === 1 ? "" : "s"}
                {client.status === "archived" && <span className="archived"> · archived</span>}
              </small>
            </button>
          ))}
        </aside>

        {form ? (
          <section className="panel">
            <div className="panel-head">
              <div>
                <p className="section-kicker">{selected ? "EDIT PROFILE" : "NEW PROFILE"}</p>
                <h2>{form.name || "Untitled client"}</h2>
                {selected && <p className="panel-sub">Last updated {new Date(selected.updated_at).toLocaleString()}. Every change is kept in the audit log.</p>}
              </div>
              {selected && selected.exposures.length > 0 && (
                <Link className="button button-outline" href={`/deal-builder?client=${selected.id}&generate=1`}>AI Generate deal</Link>
              )}
            </div>

            <div className="form-section">
              <h3>DETAILS</h3>
              <div className="field-grid">
                <Field label="NAME *" className="span-2"><input value={form.name} onChange={(event) => update("name", event.target.value)} maxLength={160} /></Field>
                <Field label="TYPE">
                  <select value={form.kind} onChange={(event) => update("kind", event.target.value as ClientForm["kind"])}>
                    <option value="client">Client</option>
                    <option value="prospect">Prospect</option>
                  </select>
                </Field>
                <Field label="CONTACT NAME"><input value={form.contact.name} onChange={(event) => update("contact", { ...form.contact, name: event.target.value })} /></Field>
                <Field label="CONTACT EMAIL"><input type="email" value={form.contact.email} onChange={(event) => update("contact", { ...form.contact, email: event.target.value })} /></Field>
                <Field label="CONTACT PHONE"><input value={form.contact.phone} onChange={(event) => update("contact", { ...form.contact, phone: event.target.value })} /></Field>
                <Field label="INDUSTRY"><input value={form.industry} onChange={(event) => update("industry", event.target.value)} placeholder="e.g. Importer, wine exporter" /></Field>
                <Field label="REGION" hint="Limits products to those available in the region">
                  <select value={form.region} onChange={(event) => update("region", event.target.value)}>
                    <option value="">Any</option>
                    {catalog.regions.map((region) => <option key={region}>{region}</option>)}
                  </select>
                </Field>
              </div>
            </div>

            <div className="form-section">
              <h3>RISK PROFILE AND SUITABLE PRODUCTS</h3>
              <div className="field-grid">
                <Field label="RISK PROFILE" hint="Starting bucket for AI Generate">
                  <span className="segmented" role="group">
                    {RISK_BUCKETS.map((bucket) => (
                      <button type="button" key={bucket} className={form.risk_profile === bucket ? "on" : ""} onClick={() => update("risk_profile", bucket)}>{bucket}</button>
                    ))}
                  </span>
                </Field>
                <Field label="LEVERAGE">
                  <span className="check"><input type="checkbox" checked={form.leverage_permitted} onChange={(event) => update("leverage_permitted", event.target.checked)} /> Leveraged (LEV) products permitted</span>
                </Field>
              </div>
              <p className="panel-sub small">
                Permitted products: tick a whole bucket to select every product in it, or tick individual products. Leave all unticked to allow every product that fits the region and leverage settings.
                {form.permitted_products.length > 0 && <> <b>{form.permitted_products.length} selected.</b> <button type="button" className="text-button" onClick={() => update("permitted_products", [])}>Clear</button></>}
              </p>
              <div className="product-groups">
                {productGroups.map(([classification, products]) => (
                  <div key={classification}>
                    <BucketCheckbox
                      label={classification.toUpperCase()}
                      checked={products.length > 0 && products.every((product) => form.permitted_products.includes(product.name))}
                      indeterminate={
                        products.some((product) => form.permitted_products.includes(product.name)) &&
                        !products.every((product) => form.permitted_products.includes(product.name))
                      }
                      onChange={() => toggleBucket(products)}
                    />
                    {products.map((product) => (
                      <label key={product.name}>
                        <input type="checkbox" checked={form.permitted_products.includes(product.name)} onChange={() => toggleProduct(product.name)} />
                        {product.name}
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="form-section">
              <h3>HEDGING POLICY</h3>
              <p className="panel-sub small">Minimum cover by time period, measured from the current month.</p>
              <div className="tenor-grid">
                {TENOR_BUCKETS.map((bucket) => (
                  <Field key={bucket.key} label={`MIN COVER ${bucket.label.toUpperCase()} %`}>
                    <input
                      inputMode="decimal"
                      value={form.hedging_policy.min_cover_by_tenor[bucket.key]}
                      onChange={(event) => updatePolicy({ min_cover_by_tenor: { ...form.hedging_policy.min_cover_by_tenor, [bucket.key]: event.target.value } })}
                      placeholder={{ "0-3": "e.g. 80", "3-6": "e.g. 50", "6-9": "e.g. 30", "9-12": "e.g. 10", "12+": "e.g. 5" }[bucket.key]}
                    />
                  </Field>
                ))}
              </div>
              <div className="field-grid" style={{ marginTop: 12 }}>
                <Field label="MAXIMUM COVER %" hint="Can exceed 100% where the client allows some over-hedging">
                  <input inputMode="decimal" value={form.hedging_policy.max_cover_pct} onChange={(event) => updatePolicy({ max_cover_pct: event.target.value })} placeholder="e.g. 110" />
                </Field>
                <Field label="MAXIMUM TENOR (MONTHS)"><input inputMode="numeric" value={form.hedging_policy.max_tenor_months} onChange={(event) => updatePolicy({ max_tenor_months: event.target.value })} placeholder="e.g. 12" /></Field>
              </div>
              <div className="approach-block">
                <span className="field-label">HEDGE APPROACH</span>
                <div className="approach-grid">
                  {HEDGE_APPROACHES.map((item) => {
                    const entry = form.hedging_policy.hedge_approach[item.key];
                    return (
                      <div key={item.key} className={`approach-item${entry.on ? " on" : ""}`}>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={entry.on}
                            onChange={(event) => updatePolicy({ hedge_approach: { ...form.hedging_policy.hedge_approach, [item.key]: { on: event.target.checked, pct: event.target.checked ? entry.pct : "" } } })}
                          />
                          {item.label}
                        </label>
                        <span className="pct-input">
                          <input
                            inputMode="decimal"
                            value={entry.pct}
                            disabled={!entry.on}
                            aria-label={`${item.label} share %`}
                            onChange={(event) => updatePolicy({ hedge_approach: { ...form.hedging_policy.hedge_approach, [item.key]: { on: true, pct: event.target.value } } })}
                            placeholder="%"
                          />
                          %
                        </span>
                      </div>
                    );
                  })}
                </div>
                {(() => {
                  const selected = HEDGE_APPROACHES.filter((item) => form.hedging_policy.hedge_approach[item.key].on);
                  if (selected.length === 0) return <p className="hint">Tick the approaches the client uses and give each a share; shares total 100%.</p>;
                  const total = selected.reduce((sum, item) => sum + (Number(form.hedging_policy.hedge_approach[item.key].pct) || 0), 0);
                  return <p className={`hint${Math.abs(total - 100) > 0.001 ? " danger-text" : ""}`}>Total {total}%{Math.abs(total - 100) > 0.001 ? " (must be 100%)" : ""}</p>;
                })()}
              </div>
              <div className="field-grid" style={{ marginTop: 12 }}>
                <Field label="POLICY NOTES" className="span-3"><textarea value={form.hedging_policy.notes} onChange={(event) => updatePolicy({ notes: event.target.value })} placeholder="Board-approved policy details, layering rules, restrictions…" /></Field>
              </div>
            </div>

            <div className="form-section">
              <h3>FX CREDIT LIMITS</h3>
              <p className="panel-sub small">Issued by the org to the client. Deals cannot exceed the credit line or the credit tenor.</p>
              <div className="field-grid">
                <Field label="CREDIT LINE"><input inputMode="decimal" value={form.credit_limit.credit_line} onChange={(event) => update("credit_limit", { ...form.credit_limit, credit_line: event.target.value })} placeholder="e.g. 50000000" /></Field>
                <Field label="CREDIT LINE CURRENCY"><input value={form.credit_limit.currency} onChange={(event) => update("credit_limit", { ...form.credit_limit, currency: event.target.value.toUpperCase().slice(0, 3) })} placeholder="e.g. USD" /></Field>
                <Field label="CREDIT TENOR (MONTHS)"><input inputMode="numeric" value={form.credit_limit.tenor_months} onChange={(event) => update("credit_limit", { ...form.credit_limit, tenor_months: event.target.value })} placeholder="e.g. 18" /></Field>
              </div>
            </div>

            <div className="form-section">
              <h3>FX EXPOSURES AND BUDGET RATES</h3>
              {form.exposures.length === 0 && <p className="panel-sub small">Opportunities are generated per exposure. Add at least one.</p>}
              {form.exposures.map((exposure, index) => {
                const pair = exposure.currency_pair;
                const base = pair.slice(0, 3);
                const quote = pair.slice(3);
                const currencies = pair.length === 6 ? [base, quote] : [];
                const pairOptions = CURRENCY_PAIRS.includes(pair) || !pair ? CURRENCY_PAIRS : [pair, ...CURRENCY_PAIRS];
                const totals = scheduleTotals(exposure.schedule.map((row) => ({ ...row, covered: row.covered || null, avg_rate: row.avg_rate || null })));
                const ccy = exposure.amount_currency || "";
                return (
                  <div key={exposure.id} className="exposure-card">
                    <div className="exposure-head">
                      <span>Exposure {index + 1}{pair && exposure.buy_currency ? ` · ${pair}, Buy ${exposure.buy_currency}` : ""}</span>
                      <button type="button" className="text-button danger-text" onClick={() => update("exposures", form.exposures.filter((_, i) => i !== index))}>Remove</button>
                    </div>
                    <div className="field-grid">
                      <Field label="CURRENCY PAIR *">
                        <select value={pair} onChange={(event) => choosePair(index, event.target.value)}>
                          <option value="">Select pair</option>
                          {pairOptions.map((option) => <option key={option} value={option}>{option.slice(0, 3)}/{option.slice(3)}</option>)}
                        </select>
                      </Field>
                      <Field label="SIDE *" hint="What the client needs to do">
                        <select value={exposure.buy_currency} onChange={(event) => updateExposure(index, { buy_currency: event.target.value, amount_currency: exposure.amount_currency || event.target.value })} disabled={!currencies.length}>
                          <option value="">Select</option>
                          {currencies.length > 0 && <option value={quote}>Buy {quote} / Sell {base}</option>}
                          {currencies.length > 0 && <option value={base}>Buy {base} / Sell {quote}</option>}
                        </select>
                      </Field>
                      <Field label="AMOUNT CURRENCY *" hint="Currency of the monthly amounts">
                        <select value={exposure.amount_currency} onChange={(event) => updateExposure(index, { amount_currency: event.target.value })} disabled={!currencies.length}>
                          <option value="">Select</option>
                          {currencies.map((currency) => <option key={currency}>{currency}</option>)}
                        </select>
                      </Field>
                      <Field label="DESCRIPTION" className="span-2"><input value={exposure.label} onChange={(event) => updateExposure(index, { label: event.target.value })} placeholder="e.g. USD supplier payments" /></Field>
                      <Field label="BUDGET RATE"><input inputMode="decimal" value={exposure.budget_rate} onChange={(event) => updateExposure(index, { budget_rate: event.target.value })} placeholder="0.6400" /></Field>
                    </div>

                    <div className="schedule-head">
                      <span className="field-label">MONTHLY REQUIREMENT SCHEDULE{ccy ? ` (${ccy})` : ""}</span>
                      <label className="mini-field">
                        FIRST MONTH
                        <input type="month" value={exposure.schedule[0]?.month ?? currentMonth()} onChange={(event) => shiftSchedule(index, event.target.value)} />
                      </label>
                    </div>
                    <div className="schedule-wrap">
                      <table className="schedule-table">
                        <thead>
                          <tr><th scope="col">Month</th><th scope="col">Required</th><th scope="col">Current cover</th><th scope="col">Avg hedge rate</th><th scope="col">Gap</th></tr>
                        </thead>
                        <tbody>
                          {exposure.schedule.map((row, rowIndex) => (
                            <tr key={row.month}>
                              <th scope="row">{monthLabel(row.month)}</th>
                              <td><input inputMode="decimal" aria-label={`${monthLabel(row.month)} required`} value={row.required} onChange={(event) => updateScheduleRow(index, rowIndex, { required: event.target.value })} placeholder="0" /></td>
                              <td><input inputMode="decimal" aria-label={`${monthLabel(row.month)} current cover`} value={row.covered} onChange={(event) => updateScheduleRow(index, rowIndex, { covered: event.target.value })} placeholder="0" /></td>
                              <td><input inputMode="decimal" aria-label={`${monthLabel(row.month)} average hedge rate`} value={row.avg_rate} onChange={(event) => updateScheduleRow(index, rowIndex, { avg_rate: event.target.value })} placeholder="-" /></td>
                              <td className="gap-cell">{formatNumber(monthGap({ ...row, covered: row.covered || null, avg_rate: row.avg_rate || null }))}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <th scope="row">Total</th>
                            <td>{formatNumber(totals.required)}</td>
                            <td>{formatNumber(totals.covered)}</td>
                            <td>{totals.avgRate !== null ? totals.avgRate.toFixed(4) : "-"}</td>
                            <td className="gap-cell">{formatNumber(totals.gap)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    <div className="schedule-actions">
                      <button
                        type="button"
                        className="text-button"
                        disabled={exposure.schedule.length >= 36}
                        onClick={() => {
                          const last = exposure.schedule[exposure.schedule.length - 1]?.month ?? addMonthsYm(currentMonth(), -1);
                          updateExposure(index, { schedule: [...exposure.schedule, { month: addMonthsYm(last, 1), required: "", covered: "", avg_rate: "" }] });
                        }}
                      >
                        + Add month
                      </button>
                      <button type="button" className="text-button danger-text" disabled={exposure.schedule.length <= 1} onClick={() => updateExposure(index, { schedule: exposure.schedule.slice(0, -1) })}>
                        Remove last month
                      </button>
                      <span className="hint">Current cover is entered manually for now; later it can be fed from booked deals or the org&apos;s position data.</span>
                    </div>
                  </div>
                );
              })}
              <button type="button" className="button button-outline" onClick={() => update("exposures", [...form.exposures, emptyExposure()])}>+ Add exposure</button>
            </div>

            <div className="form-section">
              <h3>NOTES</h3>
              <Field label="ADVISOR NOTES" className="span-3"><textarea value={form.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Relationship context, preferences, past conversations…" /></Field>
            </div>

            <div className="form-actions">
              <span>
                {selected && (
                  <button type="button" className="text-button danger-text" disabled={saving} onClick={() => void save(form.status === "archived" ? "active" : "archived")}>
                    {form.status === "archived" ? "Restore client" : "Archive client"}
                  </button>
                )}
              </span>
              <span className="opp-actions">
                <button type="button" className="button button-outline" disabled={saving} onClick={() => (selected ? setForm(toForm(selected)) : setForm(null))}>Discard changes</button>
                <button type="button" className="button button-primary" disabled={saving || !form.name.trim()} onClick={() => void save()}>{saving ? "Saving…" : "Save profile"}</button>
              </span>
            </div>
          </section>
        ) : (
          <section className="panel opp-empty">
            Select a client to view or amend their profile, or create a new client or prospect. Budget rates, hedging policy and suitable
            products captured here drive the daily AI Trade Opportunities.
          </section>
        )}
      </div>
    </PortalShell>
  );
}
