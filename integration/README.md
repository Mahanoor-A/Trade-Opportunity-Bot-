# Integrating the AI Trade Opportunity bot into the Foundry portal

## 1. Credentials you will receive

- **Bot URL**: the deployed bot, e.g. `https://trade-opportunity-bot.onrender.com`
- **API token**: a secret starting with `fxbot_`. Store it in the portal's environment (e.g. `FOUNDRY_AI_BOT_TOKEN`). Never commit it.

Every call to the bot's API (`/api/v1/...`) must carry the token:

```
Authorization: Bearer <API token>
```

(`X-API-Key: <API token>` is also accepted.) Requests without a valid token get `401 Unauthorized`.

The bot's own pages (opened directly, or inside the popup) never need the token: the browser marks those requests as coming from the bot's own site. The token is for calls from outside, such as the portal's server.

## 2. Add the button (opens the whole bot in a popup)

### Option A: plain HTML / any page (use this for the Trade Builder, `builder/index.html`)

Put the placeholder where the button should appear, e.g. in the Deal inputs panel header
next to `<h2 class="panel-title">Deal inputs</h2>`, and load the script from the bot:

```html
<div data-foundry-ai-button></div>
<script src="https://<bot-url>/embed.js" data-token="<API token>" defer></script>
```

- The button is `type="button"`, so it never submits the surrounding deal form.
- Optional attributes on the placeholder: `data-label="AI Generate Trade"`, `data-start-page="/deal-builder"`.
- JavaScript API: `FoundryAiBot.open("/clients")`, `FoundryAiBot.close()` and `FoundryAiBot.mount(element)`.
  Placeholders added later (e.g. by a framework) are picked up automatically.

### Option B: React (the portal's Next.js dashboard)


Copy `ai-generate-trade-button.tsx` into the portal (React 18/19, no other dependencies):

```tsx
import { AiGenerateTradeButton } from "@/components/ai-generate-trade-button";

<AiGenerateTradeButton
  botUrl={process.env.NEXT_PUBLIC_FOUNDRY_AI_BOT_URL}
  token={process.env.NEXT_PUBLIC_FOUNDRY_AI_BOT_TOKEN}
/>
```

The token is passed to the popup in the URL fragment (`#token=…`). Browsers never send the fragment to servers or write it to logs. The bot keeps the token for that tab only.

Optional props:
- `startPage`: `"/dashboard"` (default), `"/clients"` or `"/deal-builder"`
- `label`, `className`, `style`

## 3. Calling the API directly (server to server)

```bash
curl -H "Authorization: Bearer $FOUNDRY_AI_BOT_TOKEN" https://<bot-url>/api/v1/clients
```

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET/POST | `/api/v1/clients` | List / create client profiles |
| GET/PUT | `/api/v1/clients/{id}` | Read / replace a profile (send `updated_at`) |
| POST | `/api/v1/clients/{id}/deal-suggestions` | AI Generate: 3 buckets, ranked products, pre-filled deal |
| POST | `/api/v1/deal-suggestions/{id}/accept` | Save the chosen deal (credit limits enforced) |
| GET/POST | `/api/v1/opportunities?tz=` | Today's opportunities / refresh |
| GET/PUT | `/api/v1/opportunity-settings` | Daily count, run hour, timezone |
| GET | `/api/v1/catalog` | Products and regions |

## 4. Security notes

- **Shared token.** One token covers the whole bot. It is visible to logged-in portal users in their browser, because the popup needs it. For stronger isolation later, mint short-lived per-user tokens from the portal server.
- **Rotation.** The bot accepts several tokens: `BOT_API_TOKENS=new,old`. Deploy the new one, switch the portal, then remove the old one.
- **Scheduler.** The 8am job (`/api/v1/opportunities/run-due`) uses its own `CRON_SECRET`, not this token.
