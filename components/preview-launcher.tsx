"use client";

import { useEffect, useState } from "react";
import { captureApiToken } from "@/components/portal-shell";
import { AiGenerateTradeButton } from "@/integration/ai-generate-trade-button";

/** Preview page button: reuses the token from this page's #token=… so the popup can call the API. */
export function PreviewLauncher() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(captureApiToken()), []);
  return <AiGenerateTradeButton token={token} />;
}
