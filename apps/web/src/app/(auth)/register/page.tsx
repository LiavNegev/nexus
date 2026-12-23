import { getRegistrationMode } from "@panel/core/registration";
import { getDb } from "@panel/db";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { countUsers } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { RegisterForm } from "./register-form";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../skeleton";

/** Public page, shown only while the admin has registration open; otherwise a plain "closed" notice. */
async function RegisterPage() {
  if (await getCurrentUser()) redirect("/");
  if ((await countUsers()) === 0) redirect("/setup");
  const t = await getTranslations("auth.register");
  if ((await getRegistrationMode(getDb())) !== "open") {
    return (
      <Card>
        <h1 className="text-lg font-semibold">{t("closedTitle")}</h1>
        <p className="mt-2 text-sm text-muted">{t("closedBody")}</p>
        <Link href="/login" className="mt-4 inline-block text-sm font-medium text-text underline underline-offset-4">
          {t("toLogin")}
        </Link>
      </Card>
    );
  }
  return <RegisterForm />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(RegisterPage, <Skeleton />);
