import { safeNextPath } from "@panel/core/security";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { TwoFactorForm } from "./two-factor-form";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../../skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.twoFactor"))("title") };
}

type Search = { next?: string | string[] };

/** Second step of sign-in, after a correct password or Google, when two-step sign-in is on (ADR-018). */
async function TwoFactorPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = (await searchParams).next;
  // Only same-origin relative paths, exactly like /login.
  const next = safeNextPath(typeof raw === "string" ? raw : null) ?? "/";
  if (await getCurrentUser()) redirect(next);
  return <TwoFactorForm next={next} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(TwoFactorPage, <Skeleton />);
