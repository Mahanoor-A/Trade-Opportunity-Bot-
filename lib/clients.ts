import { randomUUID } from "node:crypto";
import { catalog, findProduct } from "@/lib/catalog";
import { ApiServiceError } from "@/lib/api-errors";
import { ApiInputError } from "@/lib/validation";
import { getRecord, insertRecord, listRecords, updateRecord, type StoredRecord } from "@/lib/record-store";
import {
  HEDGE_APPROACHES,
  RISK_BUCKETS,
  TENOR_BUCKETS,
  type ClientExposure,
  type ClientProfile,
  type ClientProfileInput,
  type CreditLimit,
  type ExposureMonth,
  type HedgeApproachKey,
  type HedgingPolicy,
  type RiskBucket,
  type TenorBucketKey,
} from "@/lib/opportunity-types";
import { addMonthsYm, isMonth, scheduleTotals } from "@/lib/schedule";

const MAX_SCHEDULE_MONTHS = 36;
/** Over-hedging is allowed; this is only a sanity ceiling. */
const MAX_COVER_CEILING = 200;

export const REGIONS = Array.from(new Set(catalog.flatMap((product) => product.regions))).sort();

function text(value: unknown, label: string, max: number, required = false): string {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new ApiInputError(`${label} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new ApiInputError(`${label} is required`);
  if (trimmed.length > max) throw new ApiInputError(`${label} must not exceed ${max} characters`);
  return trimmed;
}

function positiveDecimal(value: unknown, label: string, allowNull: boolean): string | null {
  if (value === undefined || value === null || value === "") {
    if (allowNull) return null;
    throw new ApiInputError(`${label} is required`);
  }
  const parsed = Number(String(value).replaceAll(",", "").trim());
  if (!Number.isFinite(parsed) || parsed < 0) throw new ApiInputError(`${label} must be a positive number`);
  return String(parsed);
}

function percent(value: unknown, label: string, max = 100): number | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) {
    throw new ApiInputError(`${label} must be between 0 and ${max}`);
  }
  return parsed;
}

function months(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
    throw new ApiInputError(`${label} must be a whole number of months between 1 and 120`);
  }
  return parsed;
}

function parseExposure(value: unknown, index: number): ClientExposure {
  if (!value || typeof value !== "object") throw new ApiInputError(`Exposure ${index + 1} is invalid`);
  const raw = value as Record<string, unknown>;
  const label = `Exposure ${index + 1}`;
  const pair = text(raw.currency_pair, `${label} currency pair`, 7, true).toUpperCase().replace("/", "");
  if (!/^[A-Z]{6}$/.test(pair)) throw new ApiInputError(`${label} currency pair must look like AUDUSD`);
  const buy = text(raw.buy_currency, `${label} buy currency`, 3, true).toUpperCase();
  if (buy !== pair.slice(0, 3) && buy !== pair.slice(3)) {
    throw new ApiInputError(`${label} buy currency must be one of ${pair.slice(0, 3)} or ${pair.slice(3)}`);
  }
  const amountCurrency = text(raw.amount_currency, `${label} amount currency`, 3, true).toUpperCase();
  if (amountCurrency !== pair.slice(0, 3) && amountCurrency !== pair.slice(3)) {
    throw new ApiInputError(`${label} amount currency must be one of ${pair.slice(0, 3)} or ${pair.slice(3)}`);
  }
  const schedule = parseSchedule(raw.schedule, label);
  const id = typeof raw.id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(raw.id) ? raw.id : randomUUID();
  return withTotals({
    id,
    label: text(raw.label, `${label} description`, 120) || `${buy} ${buy === pair.slice(0, 3) ? "buy" : "payable"}`,
    currency_pair: pair,
    buy_currency: buy,
    amount_currency: amountCurrency,
    budget_rate: positiveDecimal(raw.budget_rate, `${label} budget rate`, true),
    schedule,
  });
}

function parseSchedule(value: unknown, label: string): ExposureMonth[] {
  const rows = Array.isArray(value) ? value : [];
  if (rows.length === 0) throw new ApiInputError(`${label} needs a monthly requirement schedule`);
  if (rows.length > MAX_SCHEDULE_MONTHS) throw new ApiInputError(`${label} supports up to ${MAX_SCHEDULE_MONTHS} months`);
  const seen = new Set<string>();
  const schedule = rows.map((row, index) => {
    const item = (row ?? {}) as Record<string, unknown>;
    const month = typeof item.month === "string" ? item.month.trim() : "";
    if (!isMonth(month)) throw new ApiInputError(`${label} schedule row ${index + 1} needs a month (YYYY-MM)`);
    if (seen.has(month)) throw new ApiInputError(`${label} schedule has ${month} twice`);
    seen.add(month);
    const required = item.required === "" || item.required === undefined || item.required === null ? "0" : item.required;
    return {
      month,
      required: positiveDecimal(required, `${label} ${month} required`, false) as string,
      covered: positiveDecimal(item.covered, `${label} ${month} current cover`, true),
      avg_rate: positiveDecimal(item.avg_rate, `${label} ${month} average hedge rate`, true),
    };
  });
  schedule.sort((a, b) => a.month.localeCompare(b.month));
  if (!schedule.some((row) => Number(row.required) > 0)) {
    throw new ApiInputError(`${label} needs at least one month with a required amount`);
  }
  return schedule;
}

type ExposureCore = Omit<ClientExposure, "amount" | "hedged_amount" | "hedged_rate" | "horizon_months">;

/** Totals derived from the schedule, so every calculation reads the same numbers. */
function withTotals(exposure: ExposureCore): ClientExposure {
  const totals = scheduleTotals(exposure.schedule);
  const first = exposure.schedule[0]?.month;
  const last = exposure.schedule[exposure.schedule.length - 1]?.month;
  const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  return {
    ...exposure,
    amount: String(totals.required),
    hedged_amount: String(totals.covered),
    hedged_rate: totals.avgRate !== null ? String(Number(totals.avgRate.toFixed(6))) : null,
    horizon_months: first && last ? index(last) - index(first) + 1 : null,
  };
}

function parsePolicy(policy: Record<string, unknown>): HedgingPolicy {
  const tenorRaw = (policy.min_cover_by_tenor ?? {}) as Record<string, unknown>;
  const minByTenor = Object.fromEntries(
    TENOR_BUCKETS.map((bucket) => [bucket.key, percent(tenorRaw[bucket.key], `Minimum cover ${bucket.label}`)]),
  ) as Record<TenorBucketKey, number | null>;
  const maxCover = percent(policy.max_cover_pct, "Maximum hedge cover", MAX_COVER_CEILING);
  for (const bucket of TENOR_BUCKETS) {
    const min = minByTenor[bucket.key];
    if (min !== null && maxCover !== null && min > maxCover) {
      throw new ApiInputError(`Minimum cover for ${bucket.label} cannot exceed the maximum cover`);
    }
  }
  const approachRaw = (policy.hedge_approach ?? {}) as Record<string, unknown>;
  const approach = Object.fromEntries(
    HEDGE_APPROACHES.map((item) => [item.key, percent(approachRaw[item.key], `Hedge approach ${item.label}`)]),
  ) as Record<HedgeApproachKey, number | null>;
  const selected = Object.values(approach).filter((share): share is number => share !== null);
  if (selected.length > 0 && Math.abs(selected.reduce((sum, share) => sum + share, 0) - 100) > 0.001) {
    throw new ApiInputError("Hedge approach percentages must total 100%");
  }
  return {
    min_cover_by_tenor: minByTenor,
    min_cover_pct: null,
    max_cover_pct: maxCover,
    max_tenor_months: months(policy.max_tenor_months, "Maximum hedge tenor"),
    hedge_approach: approach,
    notes: text(policy.notes, "Hedging policy notes", 2_000),
  };
}

function parseCreditLimit(value: Record<string, unknown>): CreditLimit {
  const currency = text(value.currency, "Credit line currency", 3).toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) throw new ApiInputError("Credit line currency must be a 3-letter code");
  return {
    credit_line: positiveDecimal(value.credit_line, "Credit line", true),
    currency: currency || null,
    tenor_months: months(value.tenor_months, "Credit tenor"),
  };
}

const emptyTenors = (): Record<TenorBucketKey, number | null> =>
  Object.fromEntries(TENOR_BUCKETS.map((bucket) => [bucket.key, null])) as Record<TenorBucketKey, number | null>;
const emptyApproach = (): Record<HedgeApproachKey, number | null> =>
  Object.fromEntries(HEDGE_APPROACHES.map((item) => [item.key, null])) as Record<HedgeApproachKey, number | null>;

type LegacyExposure = Partial<ClientExposure>;

/**
 * Profiles saved before the monthly schedule / tenor minimums existed are
 * converted on read: the old single minimum applies to every time bucket, and
 * the old total and hedged amounts are spread evenly across the horizon months.
 */
function normalizeProfile(payload: ClientProfileInput, createdAt: string): ClientProfileInput {
  const policy = (payload.hedging_policy ?? {}) as Partial<HedgingPolicy>;
  const legacyMin = policy.min_cover_pct ?? null;
  const minByTenor = policy.min_cover_by_tenor ?? Object.fromEntries(TENOR_BUCKETS.map((bucket) => [bucket.key, legacyMin]));
  const startMonth = createdAt.slice(0, 7);
  return {
    ...payload,
    hedging_policy: {
      min_cover_by_tenor: { ...emptyTenors(), ...minByTenor } as Record<TenorBucketKey, number | null>,
      min_cover_pct: null,
      max_cover_pct: policy.max_cover_pct ?? null,
      max_tenor_months: policy.max_tenor_months ?? null,
      hedge_approach: { ...emptyApproach(), ...(policy.hedge_approach ?? {}) },
      notes: policy.notes ?? "",
    },
    credit_limit: payload.credit_limit ?? { credit_line: null, currency: null, tenor_months: null },
    exposures: (payload.exposures ?? []).map((raw) => {
      const exposure = raw as LegacyExposure;
      if (Array.isArray(exposure.schedule) && exposure.schedule.length > 0) return exposure as ClientExposure;
      const count = Math.max(1, Math.min(MAX_SCHEDULE_MONTHS, exposure.horizon_months ?? 12));
      const perMonth = Number(exposure.amount ?? 0) / count;
      const coveredPerMonth = Number(exposure.hedged_amount ?? 0) / count;
      return withTotals({
        id: exposure.id ?? randomUUID(),
        label: exposure.label ?? "",
        currency_pair: exposure.currency_pair ?? "",
        buy_currency: exposure.buy_currency ?? "",
        amount_currency: exposure.amount_currency ?? "",
        budget_rate: exposure.budget_rate ?? null,
        schedule: Array.from({ length: count }, (_, index) => ({
          month: addMonthsYm(startMonth, index),
          required: String(Math.round(perMonth)),
          covered: String(Math.round(coveredPerMonth)),
          avg_rate: coveredPerMonth > 0 ? exposure.hedged_rate ?? null : null,
        })),
      });
    }),
  };
}

export function parseClientInput(value: Record<string, unknown>): ClientProfileInput {
  const contact = (value.contact ?? {}) as Record<string, unknown>;
  const policy = (value.hedging_policy ?? {}) as Record<string, unknown>;
  const kind = value.kind === "prospect" ? "prospect" : "client";
  const status = value.status === "archived" ? "archived" : "active";
  const risk = (value.risk_profile ?? "balanced") as RiskBucket;
  if (!RISK_BUCKETS.includes(risk)) throw new ApiInputError("Risk profile must be conservative, balanced or dynamic");
  const region = text(value.region, "Region", 60);
  if (region && !REGIONS.includes(region)) throw new ApiInputError(`Region must be one of ${REGIONS.join(", ")}`);
  const email = text(contact.email, "Contact email", 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiInputError("Contact email is invalid");

  const productsRaw = Array.isArray(value.permitted_products) ? value.permitted_products : [];
  const permitted = productsRaw.map((name) => {
    const product = findProduct(typeof name === "string" ? name : null);
    if (!product) throw new ApiInputError(`Unknown product: ${String(name)}`);
    return product.name;
  });

  const exposuresRaw = Array.isArray(value.exposures) ? value.exposures : [];
  if (exposuresRaw.length > 20) throw new ApiInputError("A client supports up to 20 exposures");

  return {
    name: text(value.name, "Client name", 160, true),
    kind,
    status,
    contact: {
      name: text(contact.name, "Contact name", 160),
      email,
      phone: text(contact.phone, "Contact phone", 40),
    },
    industry: text(value.industry, "Industry", 120),
    region,
    risk_profile: risk,
    leverage_permitted: value.leverage_permitted === true,
    permitted_products: Array.from(new Set(permitted)),
    hedging_policy: parsePolicy(policy),
    credit_limit: parseCreditLimit((value.credit_limit ?? {}) as Record<string, unknown>),
    exposures: exposuresRaw.map(parseExposure),
    notes: text(value.notes, "Notes", 4_000),
  };
}

function toClient(record: StoredRecord<ClientProfileInput>): ClientProfile {
  return {
    ...normalizeProfile(record.payload, record.created_at),
    id: record.id,
    advisor_id: record.advisor_id,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

export async function listClients(advisorId: string): Promise<ClientProfile[]> {
  const records = await listRecords<ClientProfileInput>("clients", advisorId, 2_000);
  return records.map(toClient).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getClientRecord(advisorId: string, id: string): Promise<StoredRecord<ClientProfileInput>> {
  const record = await getRecord<ClientProfileInput>("clients", advisorId, id);
  if (!record) throw new ApiServiceError(404, "Client not found");
  return record;
}

export async function getClient(advisorId: string, id: string): Promise<ClientProfile> {
  return toClient(await getClientRecord(advisorId, id));
}

export async function createClient(advisorId: string, input: ClientProfileInput): Promise<ClientProfile> {
  return toClient(await insertRecord("clients", advisorId, input));
}

export async function updateClient(
  advisorId: string,
  id: string,
  input: ClientProfileInput,
  expectedUpdatedAt: string | null,
): Promise<ClientProfile> {
  const current = await getClientRecord(advisorId, id);
  if (expectedUpdatedAt && expectedUpdatedAt !== current.updated_at) {
    throw new ApiServiceError(409, "This client changed since you opened it; reload and retry");
  }
  return toClient(await updateRecord("clients", current, input, "edited"));
}
