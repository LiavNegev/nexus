"use client";

import { Copy } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";

interface InviteRow {
  id: string;
  email: string | null;
  role: "admin" | "member";
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: { name: string; email: string } | null;
}

export function InvitesPanel() {
  const t = useTranslations("admin.invites");
  const tRole = useTranslations("me.role");
  const format = useFormatter();
  const [invites, setInvites] = useState<InviteRow[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  // The link exists only in this response; it is shown once and gone when the page changes.
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/admin/invites", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      setInvites(((await response.json()) as { invites: InviteRow[] }).invites);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    setBusy(true);
    setError(false);
    setCopied(false);
    try {
      const response = await fetch("/api/v1/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email || null, role: form.get("role"), expiresInDays: Number(form.get("days")) }),
      });
      if (!response.ok) throw new Error(String(response.status));
      setLink(((await response.json()) as { url: string }).url);
      await load();
    } catch {
      setError(true);
    }
    setBusy(false);
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // The link is selectable on screen as a fallback.
    }
  };

  const revoke = async (invite: InviteRow) => {
    if (!window.confirm(t("revokeConfirm"))) return;
    await fetch(`/api/v1/admin/invites/${invite.id}`, { method: "DELETE" });
    await load();
  };

  const status = (invite: InviteRow) => (invite.usedAt ? "used" : new Date(invite.expiresAt) < new Date() ? "expired" : "open");

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h2 className="mb-3 font-semibold">{t("createTitle")}</h2>
        <form method="post" onSubmit={create} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("email")}
            <Input name="email" type="email" dir="ltr" maxLength={200} placeholder={t("emailPlaceholder")} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("role")}
            <select name="role" defaultValue="member" className="h-10 rounded-lg border border-border bg-surface px-2 text-sm">
              <option value="member">{tRole("member")}</option>
              <option value="admin">{tRole("admin")}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("days")}
            <Input name="days" type="number" min={1} max={30} defaultValue={7} className="w-24" />
          </label>
          <Button type="submit" disabled={busy}>
            {t("create")}
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("error")}
          </p>
        )}
        {link && (
          <div className="mt-4 rounded-lg border border-accent/40 bg-accent-soft p-3 text-accent-soft-fg">
            <p className="text-sm font-medium">{t("linkTitle")}</p>
            <p className="mb-2 text-xs text-muted">{t("linkHint")}</p>
            <div className="flex gap-2">
              <Input readOnly value={link} dir="ltr" onFocus={(event) => event.target.select()} aria-label={t("linkTitle")} />
              <Button variant="outline" onClick={copy}>
                <Copy aria-hidden className="size-4" />
                {copied ? t("copied") : t("copy")}
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t("email")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("role")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("statusLabel")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("expires")}</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(invites ?? []).map((invite) => (
              <tr key={invite.id}>
                <td className="px-4 py-2.5" dir="ltr">
                  {invite.email ?? <span className="text-muted">{t("anyEmail")}</span>}
                </td>
                <td className="px-4 py-2.5">{tRole(invite.role)}</td>
                <td className="px-4 py-2.5">
                  {t(`status.${status(invite)}`)}
                  {invite.usedBy && <span className="ms-1 text-muted">({invite.usedBy.name})</span>}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap text-muted">{format.dateTime(new Date(invite.expiresAt), { dateStyle: "medium" })}</td>
                <td className="px-4 py-2.5 text-end">
                  <Button variant="ghost" className="h-9 text-danger" onClick={() => void revoke(invite)}>
                    {t("revoke")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {invites?.length === 0 && <p className="px-4 py-3 text-muted">{t("empty")}</p>}
      </Card>
    </div>
  );
}
