import { googleLoginStatus } from "@panel/core/google-login";
import { getDb, schema } from "@panel/db";
import { eq, isNotNull } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { GoogleLink } from "./google-link";

/** The signed-in user's own sign-in methods. Reached at /account (the shell has no link to it yet). */
export default async function AccountPage() {
  const user = await requireUser();
  const t = await getTranslations("auth.google");
  const accounts = await getDb()
    .select({ id: schema.account.id, providerId: schema.account.providerId, hasPassword: isNotNull(schema.account.password) })
    .from(schema.account)
    .where(eq(schema.account.userId, user.id));
  const googleAccount = accounts.find((a) => a.providerId === "google");
  const linked = googleAccount !== undefined;
  const hasPassword = accounts.some((a) => a.providerId === "credential" && a.hasPassword);

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <h1 className="text-2xl font-bold">{t("accountTitle")}</h1>
      <Card>
        {googleLoginStatus().enabled || linked ? <GoogleLink accountId={googleAccount?.id ?? null} hasPassword={hasPassword} /> : <p className="text-muted">{t("unavailable")}</p>}
      </Card>
    </div>
  );
}
