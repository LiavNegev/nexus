"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
  createdAt: string;
  twoFactorEnabled: boolean;
}

/** Actions on another user that need the admin's password. */
type Pending = { user: UserRow; mode: "delete" | "resetTwoFactor" };

export function UsersTab({ currentUserId }: { currentUserId: string }) {
  const t = useTranslations("admin.users");
  const tRole = useTranslations("me.role");
  const format = useFormatter();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/admin/users", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      setUsers(((await response.json()) as { users: UserRow[] }).users);
    } catch {
      setError("failed");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const setRole = async (user: UserRow, role: string) => {
    setError(null);
    const response = await fetch(`/api/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (!response.ok) setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "failed");
    await load();
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.failed")}
        </p>
      )}
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-start text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t("name")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("email")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("role")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("twoFactor")}</th>
              <th className="px-4 py-2.5 text-start font-medium">{t("created")}</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(users ?? []).map((user) => (
              <tr key={user.id}>
                <td className="px-4 py-2.5 font-medium">
                  {user.name}
                  {user.id === currentUserId && <span className="ms-2 text-xs font-normal text-muted">{t("you")}</span>}
                </td>
                <td className="px-4 py-2.5" dir="ltr">
                  {user.email}
                </td>
                <td className="px-4 py-2.5">
                  <select
                    value={user.role}
                    onChange={(event) => void setRole(user, event.target.value)}
                    aria-label={`${t("role")}: ${user.name}`}
                    className="h-9 rounded-lg border border-border bg-surface px-2 text-sm"
                  >
                    <option value="admin">{tRole("admin")}</option>
                    <option value="member">{tRole("member")}</option>
                  </select>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">{user.twoFactorEnabled ? t("twoFactorOn") : <span className="text-muted">{t("twoFactorOff")}</span>}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-muted">{format.dateTime(new Date(user.createdAt), { dateStyle: "medium" })}</td>
                <td className="px-4 py-2.5 whitespace-nowrap text-end">
                  {user.id !== currentUserId && user.twoFactorEnabled && (
                    <Button variant="ghost" className="h-9" onClick={() => setPending({ user, mode: "resetTwoFactor" })}>
                      {t("resetTwoFactor")}
                    </Button>
                  )}
                  {user.id !== currentUserId && (
                    <Button variant="ghost" className="h-9 text-danger" onClick={() => setPending({ user, mode: "delete" })}>
                      {t("delete")}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users === null && !error && <p className="px-4 py-3 text-muted">{t("loading")}</p>}
      </Card>
      {pending && (
        <PasswordDialog
          pending={pending}
          onClose={() => setPending(null)}
          onDone={() => {
            setPending(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function PasswordDialog({ pending: { user, mode }, onClose, onDone }: { pending: Pending; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("admin.users");
  const opened = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setBusy(true);
    setError(null);
    try {
      const path = `/api/v1/admin/users/${encodeURIComponent(user.id)}${mode === "resetTwoFactor" ? "/two-factor" : ""}`;
      const response = await fetch(path, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (response.ok) return onDone();
      setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "failed");
    } catch {
      setError("failed");
    }
    setBusy(false);
  };

  return (
    <dialog
      ref={attach}
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[min(92vw,26rem)] rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-2 text-lg font-semibold">{t(mode === "delete" ? "deleteTitle" : "resetTitle", { name: user.name })}</h2>
      <p className="mb-4 text-sm text-muted">{t(mode === "delete" ? "deleteIntro" : "resetIntro")}</p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="current-password" dir="ltr" required maxLength={256} />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.failed")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" className="bg-danger text-danger-fg" disabled={busy}>
            {t(mode === "delete" ? "confirmDelete" : "confirmReset")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
