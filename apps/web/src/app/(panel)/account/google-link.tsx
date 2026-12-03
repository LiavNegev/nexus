"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function GoogleLink({ accountId, hasPassword }: { accountId: string | null; hasPassword: boolean }) {
  const t = useTranslations("auth.google");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function unlink() {
    if (!window.confirm(t("unlinkConfirm"))) return;
    setBusy(true);
    setFailed(false);
    const { error } = await authClient.unlinkAccount({ accountId: accountId ?? "" });
    setBusy(false);
    if (error) setFailed(true);
    else router.refresh();
  }

  if (!accountId) return <p className="text-sm text-muted">{t("notLinked")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <p>{t("linked")}</p>
      {!hasPassword && <p className="text-sm text-muted">{t("needsPassword")}</p>}
      {failed && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t("unlinkFailed")}
        </p>
      )}
      <div>
        <Button type="button" variant="outline" disabled={busy || !hasPassword} onClick={unlink}>
          {busy ? t("unlinking") : t("unlink")}
        </Button>
      </div>
    </div>
  );
}
