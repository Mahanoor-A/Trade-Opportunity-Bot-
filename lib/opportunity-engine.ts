import { catalog } from "@/lib/catalog";
import {
  BUCKET_CLASSIFICATION,
  RISK_BUCKETS,
  TENOR_BUCKETS,
  type ClientExposure,
  type ClientProfile,
  type ExposureMonth,
  type MarketFact,
  type Opportunity,
  type OpportunityReason,
  type RiskBucket,
  type TenorBucketKey,
} from "@/lib/opportunity-types";
import { monthGap, monthLabel, monthOffset, quarterLabel } from "@/lib/schedule";

/**
 * Deterministic "why" boxes. Every number shown comes from the client profile
 * or a sourced market observation, so the boxes are factual. The AI never
 * writes these; it only uses them later as context when pre-filling a deal.
 */

export const POLICY_TOP_UP_TITLE = "Hedge policy top-up required";
/** Spot within this % of budget (on the wrong side) means an enhanced structure could still reach budget. */
export const BUDGET_TOLERANCE_PCT = 2;

/** Box labels as shown in the dashboard mock-up. */
export const PRODUCT_OPP_TITLE: Record<RiskBucket, string> = {
  conservative: "Protect product opp",
  balanced: "Balanced product opp",
  dynamic: "Dynamic product opp",
};

export function formatRate(value: number): string {
  return value >= 20 ? value.toFixed(2) : value.toFixed(4);
}

export function formatAmount(value: number, currency: string): string {
  return `${currency} ${Math.round(value).toLocaleString("en-US")}`;
}

/** True when a higher pair rate is better for the client (they sell the base currency). */
export function higherIsBetter(exposure: ClientExposure): boolean {
  return exposure.buy_currency === exposure.currency_pair.slice(3);
}

export function sellCurrency(exposure: ClientExposure): string {
  return higherIsBetter(exposure) ? exposure.currency_pair.slice(0, 3) : exposure.currency_pair.slice(3);
}

/** Catalog products the client may use in a bucket (classification, region, leverage and permitted list). */
export function candidatesFor(client: ClientProfile, bucket: RiskBucket): string[] {
  const permitted = new Set(client.permitted_products);
  return catalog
    .filter((product) => product.classification === BUCKET_CLASSIFICATION[bucket])
    .filter((product) => client.leverage_permitted || !product.leveragedVariant)
    .filter((product) => !client.region || product.regions.includes(client.region))
    .filter((product) => permitted.size === 0 || permitted.has(product.name))
    .map((product) => product.name);
}

export function coverPct(exposure: ClientExposure): number | null {
  if (exposure.hedged_amount === null) return null;
  const amount = Number(exposure.amount);
  return amount > 0 ? (Number(exposure.hedged_amount) / amount) * 100 : null;
}

export function tenorBucketFor(offset: number): (typeof TENOR_BUCKETS)[number] {
  return TENOR_BUCKETS.find((bucket) => offset >= bucket.from && offset < bucket.to) ?? TENOR_BUCKETS[TENOR_BUCKETS.length - 1];
}

/** Policy minimum cover % for a month `offset` months ahead (its time bucket), or null if not set. */
export function minCoverFor(client: ClientProfile, offset: number): number | null {
  return client.hedging_policy.min_cover_by_tenor?.[tenorBucketFor(offset).key as TenorBucketKey] ?? null;
}

function hasTenorMinimums(client: ClientProfile): boolean {
  return TENOR_BUCKETS.some((bucket) => client.hedging_policy.min_cover_by_tenor?.[bucket.key] !== null && client.hedging_policy.min_cover_by_tenor?.[bucket.key] !== undefined);
}

/** Schedule months from the current month onward, with their offset. */
export function upcomingMonths(exposure: ClientExposure, today: string): { row: ExposureMonth; offset: number }[] {
  return exposure.schedule
    .map((row) => ({ row, offset: monthOffset(today, row.month) }))
    .filter((item) => item.offset >= 0);
}

/**
 * Cover still needed in one month: up to its time bucket's policy minimum, or
 * fully covered when the client has no minimums set.
 */
export function monthNeed(client: ClientProfile, row: ExposureMonth, offset: number): number {
  const required = Number(row.required);
  const covered = Number(row.covered ?? 0);
  const min = minCoverFor(client, offset);
  if (min !== null) return Math.max(0, (required * min) / 100 - covered);
  if (hasTenorMinimums(client)) return 0;
  return monthGap(row);
}

/** Amount still needed across upcoming months to reach policy minimums (or full cover if none are set). */
export function coverGap(exposure: ClientExposure, client: ClientProfile, today: string): number {
  let gap = 0;
  for (const { row, offset } of upcomingMonths(exposure, today)) gap += monthNeed(client, row, offset);
  return gap;
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function budgetReason(client: ClientProfile, exposure: ClientExposure, fact: MarketFact): OpportunityReason | null {
  if (exposure.budget_rate === null) return null;
  const budget = Number(exposure.budget_rate);
  if (!(budget > 0)) return null;
  const diffPct = ((fact.spot - budget) / budget) * 100;
  const favourable = higherIsBetter(exposure) ? diffPct > 0 : diffPct < 0;
  const position = fact.spot >= budget ? "above" : "below";
  const sign = diffPct >= 0 ? "+" : "";
  const distance = Math.abs(diffPct);
  const facts = `Spot ${formatRate(fact.spot)} (${fact.source}) vs budget ${formatRate(budget)} (${sign}${diffPct.toFixed(2)}%).`;
  const score = 30 + Math.min(25, distance * 8);

  if (favourable && distance > BUDGET_TOLERANCE_PCT) {
    return {
      kind: "budget_rate",
      exposure_id: exposure.id,
      title: "Book FX gains vs budget",
      detail: `${facts} The market is well ${position} budget, so covering now would book in FX gains against the budget rate.`,
      tone: "opportunity",
      score: score + 5,
    };
  }
  if (!favourable && distance <= BUDGET_TOLERANCE_PCT && candidatesFor(client, "dynamic").length > 0) {
    return {
      kind: "budget_rate",
      exposure_id: exposure.id,
      title: "Enhanced product could achieve budget",
      detail: `${facts} Spot is only ${distance.toFixed(2)}% from budget, within the ${BUDGET_TOLERANCE_PCT}% tolerance, so an enhanced structure permitted for this client could achieve the budget rate (subject to pricing).`,
      tone: "opportunity",
      score: score + 5,
    };
  }
  return {
    kind: "budget_rate",
    exposure_id: exposure.id,
    title: `${exposure.currency_pair} ${position} budget rate`,
    detail:
      `${facts} ` +
      (favourable
        ? "The market is better than budget, so there is a chance to secure cover at or better than budget."
        : "The market is worse than budget, so unhedged amounts are exposed to further adverse moves."),
    tone: favourable ? "opportunity" : "risk",
    score,
  };
}

function policyReason(exposure: ClientExposure, client: ClientProfile, today: string): OpportunityReason | null {
  const upcoming = upcomingMonths(exposure, today);
  if (upcoming.length === 0) return null;
  // Shortfall against each time bucket's minimum.
  const shortfalls: string[] = [];
  let worstPoints = 0;
  for (const bucket of TENOR_BUCKETS) {
    const min = client.hedging_policy.min_cover_by_tenor?.[bucket.key];
    if (min === null || min === undefined) continue;
    const rows = upcoming.filter((item) => item.offset >= bucket.from && item.offset < bucket.to);
    const required = rows.reduce((sum, item) => sum + Number(item.row.required), 0);
    if (!(required > 0)) continue;
    const covered = rows.reduce((sum, item) => sum + Number(item.row.covered ?? 0), 0);
    const pct = (covered / required) * 100;
    if (pct < min) {
      shortfalls.push(`${bucket.label}: ${pct.toFixed(0)}% covered vs ${min}% minimum`);
      worstPoints = Math.max(worstPoints, min - pct);
    }
  }
  if (shortfalls.length > 0) {
    const gap = coverGap(exposure, client, today);
    return {
      kind: "hedge_policy",
      exposure_id: exposure.id,
      title: POLICY_TOP_UP_TITLE,
      detail: `${shortfalls.join("; ")}. ${formatAmount(gap, exposure.amount_currency)} is needed to reach the policy minimums.`,
      tone: "policy",
      score: 40 + Math.min(30, worstPoints / 2),
    };
  }
  const max = client.hedging_policy.max_cover_pct;
  const required = upcoming.reduce((sum, item) => sum + Number(item.row.required), 0);
  const covered = upcoming.reduce((sum, item) => sum + Number(item.row.covered ?? 0), 0);
  if (max !== null && required > 0 && (covered / required) * 100 > max) {
    return {
      kind: "hedge_policy",
      exposure_id: exposure.id,
      title: "Above hedge policy maximum",
      detail: `Upcoming cover is ${((covered / required) * 100).toFixed(0)}% against a policy maximum of ${max}%. Review whether existing cover should be restructured.`,
      tone: "policy",
      score: 30,
    };
  }
  return null;
}

/** "Hedge gap in Q1 27": the calendar quarter with the largest shortfall. */
function quarterGapReason(exposure: ClientExposure, client: ClientProfile, today: string): OpportunityReason | null {
  const quarters = new Map<string, { need: number; required: number; covered: number }>();
  for (const { row, offset } of upcomingMonths(exposure, today)) {
    const key = quarterLabel(row.month);
    const entry = quarters.get(key) ?? { need: 0, required: 0, covered: 0 };
    entry.need += monthNeed(client, row, offset);
    entry.required += Number(row.required);
    entry.covered += Number(row.covered ?? 0);
    quarters.set(key, entry);
  }
  let worst: [string, { need: number; required: number; covered: number }] | null = null;
  for (const entry of quarters) if (entry[1].need > 0 && (!worst || entry[1].need > worst[1].need)) worst = entry;
  if (!worst) return null;
  const [quarter, totals] = worst;
  const pct = totals.required > 0 ? (totals.covered / totals.required) * 100 : 0;
  return {
    kind: "quarter_gap",
    exposure_id: exposure.id,
    title: `Hedge gap in ${quarter}`,
    detail:
      `${quarter}: ${formatAmount(totals.required, exposure.amount_currency)} required, ${formatAmount(totals.covered, exposure.amount_currency)} covered (${pct.toFixed(0)}%). ` +
      `${formatAmount(totals.need, exposure.amount_currency)} more is needed${hasTenorMinimums(client) ? " to meet the policy minimums" : " to be fully covered"}.`,
    tone: "policy",
    score: 36 + Math.min(20, totals.required > 0 ? (totals.need / totals.required) * 20 : 0),
  };
}

function rangeReason(exposure: ClientExposure, fact: MarketFact): OpportunityReason | null {
  const { week52_low: low, week52_high: high } = fact;
  if (low === null || high === null || high <= low) return null;
  const position = (fact.spot - low) / (high - low);
  if (position > 0.2 && position < 0.8) return null;
  const nearHigh = position >= 0.8;
  const favourable = nearHigh === higherIsBetter(exposure);
  const range = `52-week range ${formatRate(low)} to ${formatRate(high)}`;
  return {
    kind: "market_range",
    exposure_id: exposure.id,
    title: `Spot near 52-week ${nearHigh ? "high" : "low"}`,
    detail: favourable
      ? `Spot ${formatRate(fact.spot)} sits in the ${nearHigh ? "top" : "bottom"} ${Math.round((nearHigh ? 1 - position : position) * 100)}% of its ${range}. That is a historically favourable level for this exposure.`
      : `Spot ${formatRate(fact.spot)} sits in the ${nearHigh ? "top" : "bottom"} ${Math.round((nearHigh ? 1 - position : position) * 100)}% of its ${range}. That is a historically weak level for this exposure, so protection may be the conversation.`,
    tone: favourable ? "opportunity" : "risk",
    score: favourable ? 35 : 25,
  };
}

/** Hedge portfolio tactic: adding cover at today's better-than-existing rate improves the blended hedge rate. */
function averageRateReason(exposure: ClientExposure, client: ClientProfile, fact: MarketFact, today: string): OpportunityReason | null {
  if (exposure.hedged_rate === null || exposure.hedged_amount === null) return null;
  const hedged = Number(exposure.hedged_amount);
  const hedgedRate = Number(exposure.hedged_rate);
  if (!(hedged > 0) || !(hedgedRate > 0)) return null;
  const better = higherIsBetter(exposure) ? fact.spot > hedgedRate : fact.spot < hedgedRate;
  if (!better) return null;
  const topUp = coverGap(exposure, client, today);
  if (!(topUp > 0)) return null;
  const blended = (hedged * hedgedRate + topUp * fact.spot) / (hedged + topUp);
  const direction = higherIsBetter(exposure) ? "higher" : "lower";
  const improvement = Math.abs((fact.spot - hedgedRate) / hedgedRate) * 100;
  return {
    kind: "average_rate",
    exposure_id: exposure.id,
    title: `Average hedge rate ${direction}`,
    detail:
      `Existing cover of ${formatAmount(hedged, exposure.amount_currency)} averages ${formatRate(hedgedRate)}; spot is ${formatRate(fact.spot)}. ` +
      `Adding ${formatAmount(topUp, exposure.amount_currency)} at around spot would move the blended hedge rate ${direction} to about ${formatRate(blended)} (indicative, before pricing).`,
    tone: "opportunity",
    score: 30 + Math.min(20, improvement * 6),
  };
}

/** This month's or next month's requirement is not fully covered. */
function settlementReason(exposure: ClientExposure, today: string): OpportunityReason | null {
  const next = upcomingMonths(exposure, today).find((item) => item.offset <= 1 && monthGap(item.row) > 0);
  if (!next) return null;
  const { row, offset } = next;
  return {
    kind: "settlement_due",
    exposure_id: exposure.id,
    title: `${exposure.amount_currency} cover needed ${monthLabel(row.month)}`,
    detail: `${exposure.label}, ${monthLabel(row.month)}: ${formatAmount(Number(row.required), exposure.amount_currency)} required, ${formatAmount(Number(row.covered ?? 0), exposure.amount_currency)} covered. ${formatAmount(monthGap(row), exposure.amount_currency)} is uncovered${offset === 0 ? " this month" : " next month"}.`,
    tone: "risk",
    score: offset === 0 ? 50 : 40,
  };
}

export function reasonsForExposure(
  client: ClientProfile,
  exposure: ClientExposure,
  fact: MarketFact | undefined,
  today: string,
): OpportunityReason[] {
  const reasons = [
    fact ? budgetReason(client, exposure, fact) : null,
    policyReason(exposure, client, today),
    quarterGapReason(exposure, client, today),
    fact ? rangeReason(exposure, fact) : null,
    fact ? averageRateReason(exposure, client, fact, today) : null,
    settlementReason(exposure, today),
  ].filter((reason): reason is OpportunityReason => reason !== null);
  return reasons.sort((a, b) => b.score - a.score).slice(0, 3);
}

const ENHANCED_BUDGET_TITLE = "Enhanced product could achieve budget";

/**
 * Baseline bucket: the client's own risk profile, stepped one level more
 * conservative when the situation is urgent (this month's requirement is
 * uncovered, or a rate worse than budget while below the policy minimum).
 * When spot is within tolerance of budget and enhanced products are permitted,
 * the dynamic bucket is suggested instead.
 */
export function suggestBucketWithReason(client: ClientProfile, reasons: OpportunityReason[]): { bucket: RiskBucket; why: string } {
  const urgentSettlement = reasons.some((r) => r.kind === "settlement_due" && r.score >= 45);
  const adverseAndUnder =
    reasons.some((r) => r.kind === "budget_rate" && r.tone === "risk") &&
    reasons.some((r) => r.kind === "hedge_policy" && r.title === POLICY_TOP_UP_TITLE);
  const index = RISK_BUCKETS.indexOf(client.risk_profile);
  if (urgentSettlement || adverseAndUnder) {
    const bucket = RISK_BUCKETS[Math.max(0, index - 1)];
    return {
      bucket,
      why:
        bucket === client.risk_profile
          ? `This matches the client's ${client.risk_profile} risk profile.`
          : `The client's profile is ${client.risk_profile}, stepped down because the situation is urgent (${reasons.map((r) => r.title.toLowerCase()).join("; ")}).`,
    };
  }
  if (reasons.some((r) => r.title === ENHANCED_BUDGET_TITLE)) {
    return { bucket: "dynamic", why: `Spot is within ${BUDGET_TOLERANCE_PCT}% of budget, so an enhanced structure permitted for this client could achieve the budget rate.` };
  }
  return { bucket: client.risk_profile, why: `This matches the client's ${client.risk_profile} risk profile.` };
}

export function suggestBucket(client: ClientProfile, reasons: OpportunityReason[]): RiskBucket {
  return suggestBucketWithReason(client, reasons).bucket;
}

const BUCKET_WHY: Record<RiskBucket, string> = {
  conservative: "protection-first products (Protect classification) such as forwards, vanillas and collars",
  balanced: "products that protect while leaving room to participate (Participation classification)",
  dynamic: "enhanced structures with conditional terms (Enhanced classification)",
};

/** The "product opp" box from the mock-up: which product bucket fits, and why. */
export function productOpportunityBox(client: ClientProfile, exposureId: string, reasons: OpportunityReason[]): OpportunityReason {
  const { bucket, why } = suggestBucketWithReason(client, reasons);
  return {
    kind: "product_opportunity",
    exposure_id: exposureId,
    title: PRODUCT_OPP_TITLE[bucket],
    detail: `Suggested starting bucket: ${bucket}, meaning ${BUCKET_WHY[bucket]}. ${why} The AI Generate popup lets you choose a different bucket.`,
    tone: "product",
    score: 0,
  };
}

export function rankOpportunities(
  clients: ClientProfile[],
  facts: Map<string, MarketFact>,
  today: string,
  count: number,
): Opportunity[] {
  const opportunities: Opportunity[] = [];
  for (const client of clients) {
    if (client.status !== "active") continue;
    let best: Opportunity | null = null;
    for (const exposure of client.exposures) {
      const reasons = reasonsForExposure(client, exposure, facts.get(exposure.currency_pair), today);
      if (reasons.length === 0) continue;
      const score = reasons.reduce((sum, reason) => sum + reason.score, 0);
      if (!best || score > best.score) {
        best = {
          client_id: client.id,
          client_name: client.name,
          exposure_id: exposure.id,
          exposure_label: exposure.label,
          currency_pair: exposure.currency_pair,
          score: Math.round(score),
          // Up to 3 boxes: the two strongest factual reasons plus the product-opportunity box.
          reasons: [
            ...reasons.slice(0, 2).map((reason) => ({ ...reason, score: Math.round(reason.score) })),
            productOpportunityBox(client, exposure.id, reasons),
          ],
          suggested_bucket: suggestBucket(client, reasons),
        };
      }
    }
    if (best) opportunities.push(best);
  }
  return opportunities.sort((a, b) => b.score - a.score).slice(0, count);
}
