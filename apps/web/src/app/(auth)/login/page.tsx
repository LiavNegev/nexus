import { safeNextPath } from "@panel/core/security";
import { redirect } from "next/navigation";
import { countUsers } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const raw = (await searchParams).next;
  // Only same-origin relative paths: an attacker-supplied ?next= must never leave the panel.
  const next = safeNextPath(typeof raw === "string" ? raw : null);
  if (await getCurrentUser()) redirect(next ?? "/");
  if ((await countUsers()) === 0) redirect("/setup");
  return <LoginForm next={next ?? "/"} />;
}
