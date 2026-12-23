import { googleLoginStatus } from "@panel/core/google-login";
import { mailConfigured } from "@panel/core/mailer";
import { getRegistrationMode } from "@panel/core/registration";
import { getDb, schema } from "@panel/db";
import { eq, isNotNull } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { EmailForm, PasswordForm, ProfileForm } from "./account-forms";
import { DisplaySection } from "./display-section";
import { GoogleLink } from "./google-link";
import { RegistrationSection } from "./registration-section";
import { TwoFactorSettings } from "./two-factor-settings";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations())("nav.settings") };
}

type Search = { email?: string | string[] };

/** Everything a person can change about their own account, plus (admins only) who may register. */
async function SettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const t = await getTranslations("settings");
  const tGoogle = await getTranslations("auth.google");
  const tTwo = await getTranslations("account.twoFactor");
  const { email: emailResult } = await searchParams;
  const db = getDb();
  const [me] = await db.select({ twoFactorEnabled: schema.user.twoFactorEnabled }).from(schema.user).where(eq(schema.user.id, user.id)).limit(1);
  const accounts = await db
    .select({ id: schema.account.id, providerId: schema.account.providerId, hasPassword: isNotNull(schema.account.password) })
    .from(schema.account)
    .where(eq(schema.account.userId, user.id));
  const googleAccount = accounts.find((a) => a.providerId === "google");
  const hasPassword = accounts.some((a) => a.providerId === "credential" && a.hasPassword);
  const isAdmin = user.role === "admin";
  const registrationMode = isAdmin ? await getRegistrationMode(db) : null;

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <h1 className="type-page-title">{t("title")}</h1>

      <section aria-labelledby="settings-account" className="flex flex-col gap-4">
        <h2 id="settings-account" className="text-lg font-semibold">
          {t("sections.account")}
        </h2>
        {emailResult === "changed" && (
          <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
            {t("email.changedBanner")}
          </p>
        )}
        {emailResult === "invalid" && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("email.invalidBanner")}
          </p>
        )}
        <Card>
          <ProfileForm name={user.name} username={user.username} />
        </Card>
        <Card>
          {hasPassword ? <EmailForm email={user.email} /> : <p className="text-sm text-muted">{t("noPassword")}</p>}
          {!mailConfigured() && hasPassword && <p className="mt-3 text-xs text-muted">{t("email.noSmtp")}</p>}
        </Card>
        {hasPassword && (
          <Card>
            <PasswordForm />
          </Card>
        )}
        <Card>
          <h3 className="mb-3 font-semibold">{tTwo("title")}</h3>
          <TwoFactorSettings enabled={me?.twoFactorEnabled ?? false} hasPassword={hasPassword} />
        </Card>
        <Card>
          <h3 className="mb-3 font-semibold">{tGoogle("accountTitle")}</h3>
          {googleLoginStatus().enabled || googleAccount ? <GoogleLink accountId={googleAccount?.id ?? null} hasPassword={hasPassword} /> : <p className="text-muted">{tGoogle("unavailable")}</p>}
        </Card>
      </section>

      <section aria-labelledby="settings-display" className="flex flex-col gap-4">
        <h2 id="settings-display" className="text-lg font-semibold">
          {t("sections.display")}
        </h2>
        <Card>
          <DisplaySection theme={user.theme} prefs={{ timeFormat: user.timeFormat, dateFormat: user.dateFormat, weekStart: user.weekStart }} />
        </Card>
      </section>

      {registrationMode && (
        <section aria-labelledby="settings-registration" className="flex flex-col gap-4">
          <h2 id="settings-registration" className="text-lg font-semibold">
            {t("sections.registration")}
          </h2>
          <RegistrationSection initialMode={registrationMode} />
        </section>
      )}
    </div>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(SettingsPage, <Skeleton />);
