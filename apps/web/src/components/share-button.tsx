"use client";

import type { ShareableModule } from "@panel/core/authz";
import { Share2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui";

interface UserRef {
  id: string;
  name: string;
  email: string;
}
interface Share {
  id: string;
  itemKey: string | null;
  itemName: string | null;
  grantee: UserRef;
  permission: "view" | "edit";
}
interface Item {
  key: string;
  name: string;
}

/** Modules whose parts (calendars, task lists) can be shared one by one; the others are shared whole. */
const ITEM_MODULES = new Set(["calendar", "tasks"]);

/**
 * "Share" button for a module page header (owner only: the caller decides to render it).
 * Opens a dialog with the people who have access, and lets the owner add, change or remove.
 */
export function ShareButton({ module }: { module: ShareableModule }) {
  const t = useTranslations("sharing");
  const dialog = useRef<HTMLDialogElement>(null);
  const [instanceId, setInstanceId] = useState<string | null>(null);
  const [shares, setShares] = useState<Share[]>([]);
  const [directory, setDirectory] = useState<UserRef[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pickUser, setPickUser] = useState("");
  const [pickPermission, setPickPermission] = useState<"view" | "edit">("view");
  const [items, setItems] = useState<Item[]>([]);
  const [pickItem, setPickItem] = useState("");

  const load = useCallback(async () => {
    setError(false);
    try {
      const instances = await (await fetch("/api/v1/instances", { cache: "no-store" })).json();
      const own = (instances.own as { id: string; module: string }[]).find((i) => i.module === module);
      if (!own) throw new Error("no instance");
      setInstanceId(own.id);
      const [sharesResponse, directoryResponse] = await Promise.all([
        fetch(`/api/v1/instances/${own.id}/shares`, { cache: "no-store" }),
        fetch("/api/v1/users/directory", { cache: "no-store" }),
      ]);
      if (!sharesResponse.ok || !directoryResponse.ok) throw new Error("load failed");
      if (ITEM_MODULES.has(module)) {
        const itemsResponse = await fetch(`/api/v1/instances/${own.id}/items`, { cache: "no-store" });
        if (!itemsResponse.ok) throw new Error("load failed");
        setItems(((await itemsResponse.json()) as { items: Item[] }).items);
      }
      setShares(((await sharesResponse.json()) as { shares: Share[] }).shares);
      setDirectory(((await directoryResponse.json()) as { users: UserRef[] }).users);
    } catch {
      setError(true);
    }
  }, [module]);

  const open = () => {
    dialog.current?.showModal();
    void load();
  };

  const call = async (path: string, method: string, body?: unknown) => {
    if (!instanceId) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/v1/instances/${instanceId}/shares${path}`, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw new Error("request failed");
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  // One share per person and item, so the person list is not narrowed: the same person can get several items.
  const candidates = directory;

  return (
    <>
      <Button variant="outline" onClick={open}>
        <Share2 aria-hidden className="size-4" />
        {t("share")}
      </Button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(92vw,30rem)] card p-5 text-text backdrop:bg-black/50"
      >
        <div className="mb-1 flex items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">{t("title")}</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={t("close")} className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2">
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <p className="mb-4 text-sm text-muted">{t("hint")}</p>

        {error && (
          <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("error")}
          </p>
        )}

        <ul className="mb-4 flex flex-col divide-y divide-border rounded-lg border border-border">
          {shares.length === 0 && <li className="px-3 py-3 text-sm text-muted">{t("noShares")}</li>}
          {shares.map((share) => (
            <li key={share.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{share.grantee.name}</div>
                {ITEM_MODULES.has(module) && (
                  <div className="truncate text-xs text-muted">{share.itemKey === null ? t("everything") : (share.itemName ?? t("itemGone"))}</div>
                )}
                <div className="truncate text-xs text-muted" dir="ltr">
                  {share.grantee.email}
                </div>
              </div>
              <select
                value={share.permission}
                disabled={busy}
                aria-label={`${t("permission")}: ${share.grantee.name}`}
                onChange={(event) => void call(`/${share.id}`, "PATCH", { permission: event.target.value })}
                className="h-9 rounded-lg border border-border bg-surface px-2 text-sm"
              >
                <option value="view">{t("view")}</option>
                <option value="edit">{t("edit")}</option>
              </select>
              <Button variant="ghost" className="h-9 text-danger" disabled={busy} onClick={() => void call(`/${share.id}`, "DELETE")}>
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>

        <form method="post"
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pickUser) return;
            void call("", "POST", { granteeId: pickUser, permission: pickPermission, itemKey: pickItem || null }).then(() => setPickUser(""));
          }}
        >
          <select
            value={pickUser}
            onChange={(event) => setPickUser(event.target.value)}
            aria-label={t("addPerson")}
            className="h-10 min-w-40 flex-1 rounded-lg border border-border bg-surface px-2 text-sm"
          >
            <option value="">{candidates.length === 0 ? t("noOneToAdd") : t("addPerson")}</option>
            {candidates.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.email})
              </option>
            ))}
          </select>
          {ITEM_MODULES.has(module) && (
            <select
              value={pickItem}
              onChange={(event) => setPickItem(event.target.value)}
              aria-label={t("item")}
              className="h-10 min-w-40 flex-1 rounded-lg border border-border bg-surface px-2 text-sm"
            >
              <option value="">{t("everything")}</option>
              {items.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={pickPermission}
            onChange={(event) => setPickPermission(event.target.value as "view" | "edit")}
            aria-label={t("permission")}
            className="h-10 rounded-lg border border-border bg-surface px-2 text-sm"
          >
            <option value="view">{t("view")}</option>
            <option value="edit">{t("edit")}</option>
          </select>
          <Button type="submit" disabled={busy || !pickUser}>
            {t("add")}
          </Button>
        </form>
      </dialog>
    </>
  );
}
