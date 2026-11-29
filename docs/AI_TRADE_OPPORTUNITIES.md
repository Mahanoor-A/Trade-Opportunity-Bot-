# AI Trade Opportunity Generator: Iteration 1

This iteration follows the agreed approach. The "why" boxes are calculated from
the client profile and live rates, so they are factual. The advisor chooses the
product bucket (conservative, balanced or dynamic). The AI only pre-fills the
deal for the advisor to adjust. This is all new code; the Rationale Studio (`/`)
is unchanged.

## Screens

| Path | Purpose |
| --- | --- |
| `/clients` | Full client and prospect profiles: contact, industry, region, risk profile, leverage, permitted products, hedging policy (min/max cover, max tenor), and FX exposures with budget rates, hedged amounts, horizon and next settlement date. Clients can be amended or archived. |
| `/dashboard` | AI Trade Opportunities at the top: client name plus up to 3 "why" boxes (hover for the numbers), and an **AI Generate** button. Users set how many opportunities to generate per day, the run hour (8am by default) and their timezone. |
| `/deal-builder` | Pick a client, then **AI Generate**. The popup shows Conservative / Balanced / Dynamic with the AI's pick highlighted. The user can override it. The deal is then pre-filled to adjust, and **Build sales rationale** creates a Rationale Studio draft. |

## Why boxes (deterministic, `lib/opportunity-engine.ts`)

- **Budget rate**: spot above or below the exposure's budget rate, taking into account which currency the client buys.
- **Hedge policy**: current cover vs the policy minimum or maximum, including the amount needed to reach policy.
- **52-week range**: spot in the top or bottom 20% of its 52-week range (Twelve Data).
- **Settlement due**: next settlement within 45 days and not fully covered.
- **Average hedge rate higher** (hedge portfolio tactic): spot is better than the average rate of existing hedges, so topping up would improve the blended rate. Needs "avg rate of existing hedges" on the exposure.
- **Product opp** (e.g. "Protect product opp", "Dynamic product opp"): the suggested starting bucket and why.

Spot comes from Twelve Data. If that fails, it falls back to the `spot` column of
the Supabase vol surface. As in the mock-up, each client row shows up to 3 boxes:
the two strongest factual reasons plus the product-opp box. Clients are ranked by
the total score of their top 3 factual reasons. The panel can be collapsed, and
the settings icon holds the per-day count, run hour and timezone.

In the deal builder, clients flagged on today's dashboard are listed first and
marked ★. Notional and maturity always describe the same cash flow. If the
next settlement amount and date are both on the profile, those are used.
Otherwise it uses the gap to the hedging policy and today plus the horizon,
capped at the policy's maximum tenor. The client's budget rate is carried as a
reference rate only. The popup's AI pick follows the dashboard's product-opp
bucket unless the AI explains why it differs. A manual refresh never replaces
the day's 8am list; it appears under its own tab. The learning history
records the bucket, product, notional, dates, strike and product inputs the
advisor actually used.

## Deal pre-fill

- Candidate products are drawn from the catalog by bucket: Conservative = Protect, Balanced = Participation, Dynamic = Enhanced. They are filtered by the client's region, leverage permission and permitted product list.
- The AI chooses one product per bucket and nominates a lead bucket. Its choices are validated against the candidates.
- The numbers are calculated, not generated:
  - notional = the gap to the policy cover target
  - maturity = the next settlement date, or the horizon capped at the maximum tenor
  - strike = the budget rate
  - pricing inputs are left blank.
- Learning: the advisor's final bucket, product and variables (including whether they overrode the AI) are saved. They are fed back as history in later suggestions.
- Privacy: the client name and contact details are **not** sent to OpenAI.

## Setup

1. Apply `neon/migrations/20261112000000_ai_trade_opportunities.sql` to the Neon database. Without `DATABASE_URL`, data is stored in `.local-data/opportunities.json`.
2. 8am per-user scheduling: set `CRON_SECRET` and call
   `POST /api/v1/opportunities/run-due` with `Authorization: Bearer $CRON_SECRET`
   every 15 minutes (e.g. a Render Cron Job). It generates a run for each user
   whose local run hour has passed today. If no scheduler is configured, the
   dashboard generates the day's run the first time it is opened after the run hour.
3. Optional: `DEFAULT_TIMEZONE` (IANA name) is used before a user saves their own timezone.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET/POST | `/api/v1/clients` | List / create client profiles |
| GET/PUT | `/api/v1/clients/{id}` | Read / replace a profile (send `updated_at` to prevent overwrites) |
| POST | `/api/v1/clients/{id}/deal-suggestions` | AI Generate: `{ "exposure_id"? }` returns the 3 bucket options and the AI pick |
| POST | `/api/v1/deal-suggestions/{id}/accept` | `{ bucket, product, parameters, create_rationale? }` records the choice and optionally creates a Rationale Studio draft |
| GET/POST | `/api/v1/opportunities?tz=` | Today's run (generated if due) / regenerate now |
| GET/PUT | `/api/v1/opportunity-settings` | `{ timezone, daily_count, generation_hour }` |
| POST | `/api/v1/opportunities/run-due` | Scheduler hook (requires `CRON_SECRET`) |
| GET | `/api/v1/catalog` | Products with input schema, and regions |

Every insert and update is written to `ai_opportunity_audit`.

## Not in this iteration

- Data governance (capture, storage, use, access control, client data ownership and custodian model). To be agreed with Lucas and Hannah.
- Authentication and per-user identity. Everything still uses the shared workspace advisor ID, like the rest of the app.
- Pricing (QuantLib) to fill rate inputs.
- Integration into the Foundry portal's real Dashboard, Trade Builder and Clients tab. These endpoints are designed to be called from there.

## Review changes (Lucas's sheet, iteration 1 sign-off)

**Clients**
- Permitted products are listed in order of complexity: Protect, then Participation, then Enhanced. Ticking a bucket header selects every product in that bucket; individual products can still be ticked.
- Minimum cover is set per time bucket (0–3, 3–6, 6–9, 9–12 and 12+ months, measured from the current month). Maximum cover may exceed 100% (up to 200%) to allow over-hedging.
- Hedge approach: Spot, Back to back, Layered and Dynamic hedging can each be ticked with a share; the selected shares must total 100%.
- FX credit limits: credit line (amount and currency) and credit tenor in months. Deal notional is capped at the line's headroom (the line less the upcoming cover already held), and legs stop at the tenor. Saving a deal over either limit is refused.
- Each exposure is a monthly requirement schedule: pair dropdown, side (Buy X / Sell Y), then per month the required amount, current cover and average hedge rate. The gap and the totals (total required, total covered, weighted average rate, total gap) are calculated. Current cover is entered manually for now. The next settlement date and amount fields were removed.
- Profiles saved before this change are converted when opened: the old single minimum applies to every time bucket, and the old totals are spread evenly over the horizon months.

**Dashboard flags added**
- **Hedge gap in Qn YY**: the calendar quarter with the largest shortfall against the policy minimums (or against full cover if none are set).
- **Enhanced product could achieve budget**: spot is worse than budget but within 2%, and the client permits enhanced products. The suggested bucket becomes Dynamic.
- **Book FX gains vs budget**: spot is more than 2% better than budget.
- Policy top-up is now checked against each time bucket's minimum.

**Deal builder**
- Each bucket card has a **Next product** button. It cycles through the AI's ranked picks for that bucket (up to 4), then every other product permitted for the client.
- The pre-fill comes from the schedule: product, pair, side, notional, start date, maturity, frequency (Monthly) and number of legs. There is one leg per month that still needs cover, within the policy max tenor and the credit tenor. Rates are left blank.
- **Save deal** records the choice (the learning history) after checking credit limits. The Rationale Studio is no longer part of the flow: `/` opens the Dashboard, and the studio code and API are kept, unchanged.
