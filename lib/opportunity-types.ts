import type { TradeParameters } from "@/lib/types";

/** Product buckets offered in the AI Generate popup (mirrors the website's wording). */
export type RiskBucket = "conservative" | "balanced" | "dynamic";

export const RISK_BUCKETS: RiskBucket[] = ["conservative", "balanced", "dynamic"];

/** Catalog classification that each bucket draws its candidate products from. */
export const BUCKET_CLASSIFICATION: Record<RiskBucket, string> = {
  conservative: "Protect",
  balanced: "Participation",
  dynamic: "Enhanced",
};

/** One month of an exposure's requirement schedule (amounts in the exposure's amount currency). */
export type ExposureMonth = {
  /** YYYY-MM */
  month: string;
  required: string;
  /** Current cover for the month. Entered manually for now; later fed by booked deals. */
  covered: string | null;
  /** Average rate of the existing cover for the month. */
  avg_rate: string | null;
};

export type ClientExposure = {
  id: string;
  label: string;
  /** Six-letter pair, e.g. AUDUSD. */
  currency_pair: string;
  /** The currency the client needs to buy (one of the two in the pair). */
  buy_currency: string;
  amount_currency: string;
  budget_rate: string | null;
  /** Monthly requirement schedule: required, current cover and average hedge rate per month. */
  schedule: ExposureMonth[];
  /** Totals derived from the schedule (kept so every calculation reads them the same way). */
  amount: string;
  hedged_amount: string | null;
  hedged_rate: string | null;
  horizon_months: number | null;
};

/** Minimum-cover time buckets, measured in months from the current month. */
export const TENOR_BUCKETS = [
  { key: "0-3", label: "0–3 months", from: 0, to: 3 },
  { key: "3-6", label: "3–6 months", from: 3, to: 6 },
  { key: "6-9", label: "6–9 months", from: 6, to: 9 },
  { key: "9-12", label: "9–12 months", from: 9, to: 12 },
  { key: "12+", label: "12 months +", from: 12, to: Number.POSITIVE_INFINITY },
] as const;
export type TenorBucketKey = (typeof TENOR_BUCKETS)[number]["key"];

export const HEDGE_APPROACHES = [
  { key: "spot", label: "Spot" },
  { key: "back_to_back", label: "Back to back hedging" },
  { key: "layered", label: "Layered hedging" },
  { key: "dynamic", label: "Dynamic hedging" },
] as const;
export type HedgeApproachKey = (typeof HEDGE_APPROACHES)[number]["key"];

export type HedgingPolicy = {
  /** Minimum cover % per time bucket, e.g. 0–3m 80%, 3–6m 50% … 12m+ 5%. */
  min_cover_by_tenor: Record<TenorBucketKey, number | null>;
  /** Older single minimum; only used for profiles saved before time buckets existed. */
  min_cover_pct: number | null;
  /** May exceed 100% where the client allows a degree of over-hedging. */
  max_cover_pct: number | null;
  max_tenor_months: number | null;
  /** Selected approaches with their share; selected shares total 100%. */
  hedge_approach: Record<HedgeApproachKey, number | null>;
  notes: string;
};

/** FX credit limits issued by the org to the corporate; deals cannot exceed them. */
export type CreditLimit = {
  credit_line: string | null;
  currency: string | null;
  tenor_months: number | null;
};

export type ClientProfileInput = {
  name: string;
  kind: "client" | "prospect";
  status: "active" | "archived";
  contact: { name: string; email: string; phone: string };
  industry: string;
  region: string;
  risk_profile: RiskBucket;
  leverage_permitted: boolean;
  /** Canonical catalog names; empty means every catalog product the other rules allow. */
  permitted_products: string[];
  hedging_policy: HedgingPolicy;
  credit_limit: CreditLimit;
  exposures: ClientExposure[];
  notes: string;
};

export type ClientProfile = ClientProfileInput & {
  id: string;
  advisor_id: string;
  created_at: string;
  updated_at: string;
};

export type ReasonKind =
  | "budget_rate"
  | "hedge_policy"
  | "market_range"
  | "settlement_due"
  | "quarter_gap"
  | "average_rate"
  | "product_opportunity";

/** A factual "why" box. Calculated deterministically, never written by the AI. */
export type OpportunityReason = {
  kind: ReasonKind;
  exposure_id: string;
  title: string;
  detail: string;
  tone: "opportunity" | "risk" | "policy" | "product";
  score: number;
};

export type MarketFact = {
  currency_pair: string;
  spot: number;
  source: "Twelve Data" | "Supabase vol surface";
  as_of: string;
  week52_low: number | null;
  week52_high: number | null;
};

export type Opportunity = {
  client_id: string;
  client_name: string;
  exposure_id: string;
  exposure_label: string;
  currency_pair: string;
  score: number;
  reasons: OpportunityReason[];
  suggested_bucket: RiskBucket;
};

export type OpportunityRun = {
  id: string;
  advisor_id: string;
  /** Local calendar date in the user's timezone (YYYY-MM-DD). */
  run_date: string;
  timezone: string;
  trigger: "scheduled" | "on_open" | "manual";
  generated_at: string;
  requested_count: number;
  items: Opportunity[];
  market: MarketFact[];
  warnings: string[];
};

export type OpportunitySettings = {
  timezone: string;
  daily_count: number;
  generation_hour: number;
};

/** Trade Builder fields pre-filled by the deal generator (rates are left blank). */
export type DealParameters = TradeParameters & {
  start_date: string | null;
  frequency: string | null;
  legs: number | null;
};

export type DealOption = {
  bucket: RiskBucket;
  product: string | null;
  rationale: string;
  /** Most relevant products for this bucket, best first (the refresh button cycles through these). */
  alternatives: { product: string; rationale: string }[];
  candidates: string[];
  parameters: DealParameters;
};

export type DealSuggestion = {
  id: string;
  advisor_id: string;
  client_id: string;
  exposure_id: string;
  recommended_bucket: RiskBucket;
  recommendation_reason: string;
  /** The bucket shown on the dashboard's product-opp box for this client. */
  dashboard_bucket: RiskBucket;
  /** Plain-English explanation of where the pre-filled notional and maturity came from. */
  prefill_basis: string;
  options: Record<RiskBucket, DealOption>;
  reasons: OpportunityReason[];
  market: MarketFact | null;
  notes: string[];
  /** Filled in when the user takes the deal forward: what they actually chose. */
  outcome: {
    chosen_bucket: RiskBucket;
    product: string;
    overrode_ai: boolean;
    parameters: DealParameters;
    pitch_id: string | null;
    decided_at: string;
  } | null;
  created_at: string;
  updated_at: string;
};
