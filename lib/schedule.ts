import type { ExposureMonth } from "@/lib/opportunity-types";

/** Pure helpers for monthly exposure schedules. Safe to use in browser and server code. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** "2026-11" + 3 -> "2027-02" */
export function addMonthsYm(month: string, count: number): string {
  const [year, mon] = month.split("-").map(Number);
  const index = year * 12 + (mon - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Whole months from the month of `todayIso` (YYYY-MM-DD) to `month` (YYYY-MM). Negative = past. */
export function monthOffset(todayIso: string, month: string): number {
  const [ty, tm] = todayIso.slice(0, 7).split("-").map(Number);
  const [y, m] = month.split("-").map(Number);
  return (y * 12 + m) - (ty * 12 + tm);
}

/** "2026-11" -> "Nov 26" */
export function monthLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return `${MONTHS[mon - 1]} ${String(year).slice(2)}`;
}

/** Calendar quarter label: "2027-02" -> "Q1 27" */
export function quarterLabel(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return `Q${Math.floor((mon - 1) / 3) + 1} ${String(year).slice(2)}`;
}

/** Last calendar day of a month as YYYY-MM-DD. */
export function monthEnd(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

function num(value: string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function monthGap(row: ExposureMonth): number {
  return Math.max(0, num(row.required) - num(row.covered));
}

/** Totals for a schedule: required, covered, gap and cover-weighted average hedge rate. */
export function scheduleTotals(schedule: ExposureMonth[]): { required: number; covered: number; gap: number; avgRate: number | null } {
  let required = 0;
  let covered = 0;
  let gap = 0;
  let weighted = 0;
  let weight = 0;
  for (const row of schedule) {
    required += num(row.required);
    covered += num(row.covered);
    gap += monthGap(row);
    const rate = num(row.avg_rate);
    if (rate > 0 && num(row.covered) > 0) {
      weighted += rate * num(row.covered);
      weight += num(row.covered);
    }
  }
  return { required, covered, gap, avgRate: weight > 0 ? weighted / weight : null };
}
