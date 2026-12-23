import { checkInvite } from "@panel/core/invites";
import { getRegistrationMode } from "@panel/core/registration";
import { getDb } from "@panel/db";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui";
import { googleLoginView } from "@/lib/google-login-view";
import { InviteForm } from "./invite-form";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../../skeleton";

type Props = { params: Promise<{ token: string }> };

/** Public page: the invite link is the credential. Unknown, used and expired links look the same. */
async function InvitePage({ params }: Props) {
  const { token } = await params;
  const t = await getTranslations("invite");
  const invite = token.length >= 20 && token.length <= 200 ? await checkInvite(getDb(), token) : null;

  // "Closed" (Settings > Registration) stops invites from being used too.
  if (invite && (await getRegistrationMode(getDb())) === "closed") {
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
  if (!invite) {
    return (
      <Card>
        <h1 className="text-lg font-semibold">{t("invalidTitle")}</h1>
        <p className="mt-2 text-sm text-muted">{t("invalidBody")}</p>
        <Link href="/login" className="mt-4 inline-block text-sm font-medium text-text underline underline-offset-4">
          {t("toLogin")}
        </Link>
      </Card>
    );
  }
  const google = await googleLoginView(`/invite/${encodeURIComponent(token)}`);
  return <InviteForm token={token} email={invite.email} google={google} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(InvitePage, <Skeleton />);
