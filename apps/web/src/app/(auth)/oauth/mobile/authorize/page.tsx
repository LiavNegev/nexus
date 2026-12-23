import { parseAuthorizeParams } from "@panel/core/mobile-auth";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { getCurrentUser } from "@/lib/session";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../../../skeleton";

/**
 * Consent screen of the Android sign-in (ADR-008). The app opens this page in the system
 * browser; nothing here ever redirects to a destination taken from the query. Invalid
 * parameters show an error, and the only redirect target is the fixed `nexus://auth`, used by
 * the decision route after the user pressed Allow or Deny.
 */
async function MobileAuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("mobileAuth");
  const params = parseAuthorizeParams(await searchParams);
  if (!params) {
    return (
      <Card>
        <h1 className="mb-2 text-lg font-semibold">{t("invalidTitle")}</h1>
        <p role="alert" className="text-sm text-muted">
          {t("invalid")}
        </p>
      </Card>
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    const here = `/oauth/mobile/authorize?${new URLSearchParams(params as unknown as Record<string, string>).toString()}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  return (
    <Card>
      <h1 className="mb-2 text-lg font-semibold">{t("title")}</h1>
      <p className="text-sm">{t("question")}</p>
      <p className="mt-2 text-sm text-muted">{t("signedInAs", { name: user.name, email: user.email })}</p>
      <p className="mt-2 text-xs text-muted">{t("note")}</p>
      <form method="post" action="/oauth/mobile/decision" className="mt-5 flex gap-3">
        {Object.entries(params).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Button type="submit" name="decision" value="allow" className="flex-1">
          {t("allow")}
        </Button>
        <Button type="submit" name="decision" value="deny" variant="outline" className="flex-1">
          {t("deny")}
        </Button>
      </form>
    </Card>
  );
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(MobileAuthorizePage, <Skeleton />);
