import { safeNextPath } from "@panel/core/security";
import { redirect } from "next/navigation";
import { getRegistrationMode } from "@panel/core/registration";
import { getDb } from "@panel/db";
import { countUsers } from "@/lib/auth";
import { googleLoginView } from "@/lib/google-login-view";
import { getCurrentUser } from "@/lib/session";
import { LoginForm } from "./login-form";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../skeleton";

type Search = { next?: string | string[]; error?: string | string[] };

/** Error codes the Google round trip can come back with, mapped to the messages in auth.google.errors. */
const GOOGLE_ERRORS: Record<string, string> = {
  NO_NEXUS_ACCOUNT: "no_account",
  REGISTRATION_CLOSED: "closed",
  GOOGLE_EMAIL_NOT_VERIFIED: "unverified",
  account_not_linked: "unverified",
};

async function LoginPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const raw = params.next;
  // Only same-origin relative paths: an attacker-supplied ?next= must never leave the panel.
  const next = safeNextPath(typeof raw === "string" ? raw : null);
  if (await getCurrentUser()) redirect(next ?? "/");
  if ((await countUsers()) === 0) redirect("/setup");
  const code = typeof params.error === "string" ? params.error.slice(0, 80) : null;
  const google = await googleLoginView(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return <LoginForm next={next ?? "/"} google={google} googleError={code ? (GOOGLE_ERRORS[code] ?? "failed") : null} canRegister={(await getRegistrationMode(getDb())) === "open"} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(LoginPage, <Skeleton />);
