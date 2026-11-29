import { redirect } from "next/navigation";

/**
 * The Rationale Studio is no longer part of the flow (per the review sheet),
 * so the app opens on the Dashboard. The studio component and its API remain in
 * the codebase, unchanged.
 */
export default function Home() {
  redirect("/dashboard");
}
