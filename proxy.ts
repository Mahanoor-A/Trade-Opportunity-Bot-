import { NextResponse, type NextRequest } from "next/server";

/**
 * API token protection for the bot.
 *
 * Every /api/v1 request must carry one of the tokens listed in BOT_API_TOKENS
 * (comma-separated, so a token can be rotated without downtime):
 *   Authorization: Bearer <token>      (or  X-API-Key: <token>)
 *
 * The scheduler endpoint keeps its own CRON_SECRET and is not checked here.
 * If BOT_API_TOKENS is not set, the API stays open (local development only).
 */

function configuredTokens(): string[] {
  return (process.env.BOT_API_TOKENS ?? "")
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length >= 24);
}

/** Constant-time string comparison. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

function presentedToken(request: NextRequest): string {
  const header = request.headers.get("authorization") ?? "";
  if (/^Bearer\s+/i.test(header)) return header.replace(/^Bearer\s+/i, "").trim();
  return request.headers.get("x-api-key")?.trim() ?? "";
}

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/api/v1/opportunities/run-due") return NextResponse.next();
  const tokens = configuredTokens();
  if (tokens.length === 0) return NextResponse.next();
  const token = presentedToken(request);
  if (token && tokens.some((valid) => safeEqual(valid, token))) return NextResponse.next();
  return NextResponse.json(
    { error: "unauthorized", detail: "A valid API token is required (Authorization: Bearer <token>)" },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="foundry-ai-bot"' } },
  );
}

export const config = {
  matcher: "/api/v1/:path*",
};
