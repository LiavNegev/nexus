import { googleLoginStatus } from "@panel/core/google-login";
import { getDb, schema } from "@panel/db";
import { eq, isNotNull } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { GoogleLink } from "./google-link";
import { TwoFactorSettings } from "./two-factor-settings";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("nav.account") };
}

/** The signed-in user's own sign-in methods (toolbar: account icon). */
export default async function AccountPage() {
  const user = await requireUser();
  const t = await getTranslations("auth.google");
  const t2 = await getTranslations("account.twoFactor");
  const tNav = await getTranslations("nav");
  const [me] = await getDb().select({ twoFactorEnabled: schema.user.twoFactorEnabled }).from(schema.user).where(eq(schema.user.id, user.id)).limit(1);
  const accounts = await getDb()
    .select({ id: schema.account.id, providerId: schema.account.providerId, hasPassword: isNotNull(schema.account.password) })
    .from(schema.account)
    .where(eq(schema.account.userId, user.id));
  const googleAccount = accounts.find((a) => a.providerId === "google");
  const linked = googleAccount !== undefined;
  const hasPassword = accounts.some((a) => a.providerId === "credential" && a.hasPassword);

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <h1 className="text-2xl font-bold">{tNav("account")}</h1>
      <Card>
        <h2 className="mb-3 text-lg font-semibold">{t2("title")}</h2>
        <TwoFactorSettings enabled={me?.twoFactorEnabled ?? false} hasPassword={hasPassword} />
      </Card>
      <Card>
        <h2 className="mb-3 text-lg font-semibold">{t("accountTitle")}</h2>
        {googleLoginStatus().enabled || linked ? <GoogleLink accountId={googleAccount?.id ?? null} hasPassword={hasPassword} /> : <p className="text-muted">{t("unavailable")}</p>}
      </Card>
    </div>
  );
}
