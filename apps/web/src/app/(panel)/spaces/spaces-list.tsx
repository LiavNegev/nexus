"use client";

import type { SpaceSummary } from "@panel/core/spaces/store";
import { ArrowDown, ArrowUp, LayoutGrid, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card, Input } from "@/components/ui";
import * as api from "@/lib/spaces-api";

export function SpacesList({ initial }: { initial: SpaceSummary[] }) {
  const t = useTranslations("spaces");
  const te = useTranslations("spaces.editor.errors");
  const [spaces, setSpaces] = useState(initial);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const fail = (code: string) => setError(te.has(code) ? code : "failed");
  const refresh = async () => {
    const reply = await api.listSpaces();
    if (reply.ok) setSpaces(reply.data.spaces);
  };

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const reply = await api.createSpace(name.trim());
    setBusy(false);
    if (!reply.ok) return fail(reply.error);
    setName("");
    await refresh();
  }

  // Rename and reorder go through the normal save. The layout is re-read first so the
  // optimistic-locking version is current; an unchanged layout does not create a version.
  async function update(id: string, patch: { name?: string; sortOrder?: number }) {
    setError(null);
    const current = await api.getSpace(id);
    if (!current.ok) return fail(current.error);
    const reply = await api.saveSpace(id, { baseVersion: current.data.currentVersion, layout: current.data.layout, ...patch });
    if (!reply.ok) return fail(reply.error);
  }

  async function rename(id: string, newName: string) {
    if (!newName.trim()) return;
    await update(id, { name: newName.trim() });
    setRenaming(null);
    await refresh();
  }

  async function move(index: number, delta: -1 | 1) {
    const other = spaces[index + delta];
    const mine = spaces[index];
    if (!other || !mine) return;
    // Swap the two neighbours' order values. If the stored values are not all distinct
    // (never from this UI, but possible), renumber everything by position first.
    const orders = new Map(spaces.map((s) => [s.id, s.sortOrder]));
    if (new Set(orders.values()).size !== spaces.length) spaces.forEach((s, i) => orders.set(s.id, i));
    const mineOrder = orders.get(mine.id)!;
    orders.set(mine.id, orders.get(other.id)!);
    orders.set(other.id, mineOrder);
    setSpaces((list) => {
      const copy = [...list];
      copy[index] = other;
      copy[index + delta] = mine;
      return copy;
    });
    const changed = spaces.filter((s) => orders.get(s.id) !== s.sortOrder);
    await Promise.all(changed.map((s) => update(s.id, { sortOrder: orders.get(s.id)! })));
    await refresh();
  }

  async function remove(id: string) {
    setError(null);
    const reply = await api.deleteSpace(id);
    if (!reply.ok && reply.status !== 404) return fail(reply.error);
    setDeleting(null);
    await refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-muted">{t("intro")}</p>
      </div>

      <Card>
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
            {t("create.nameLabel")}
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t("create.namePlaceholder")} />
          </label>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? t("create.creating") : t("create.submit")}
          </Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{te(error)}</p>}
      </Card>

      {spaces.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {spaces.map((space, index) => (
            <li key={space.id}>
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <span className="rounded-lg bg-surface-2 p-2.5 text-muted"><LayoutGrid aria-hidden className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  {renaming?.id === space.id ? (
                    <form onSubmit={(e) => { e.preventDefault(); void rename(space.id, renaming.name); }} className="flex flex-wrap gap-2">
                      <Input autoFocus value={renaming.name} maxLength={80} onChange={(e) => setRenaming({ id: space.id, name: e.target.value })} aria-label={t("rename")} className="max-w-xs" />
                      <Button type="submit">{t("renameSave")}</Button>
                      <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>{t("cancel")}</Button>
                    </form>
                  ) : (
                    <>
                      <Link href={`/spaces/${space.id}`} className="block truncate font-semibold underline-offset-4 hover:underline">{space.name}</Link>
                      <p className="text-xs text-muted">{t("version", { version: space.currentVersion })}</p>
                    </>
                  )}
                </div>
                {deleting === space.id ? (
                  <div role="alertdialog" className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                    <span>{t("deleteConfirm", { name: space.name })}</span>
                    <Button className="h-8" onClick={() => void remove(space.id)}>{t("deleteYes")}</Button>
                    <Button variant="ghost" className="h-8" onClick={() => setDeleting(null)}>{t("cancel")}</Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" className="size-9 px-0" disabled={index === 0} onClick={() => void move(index, -1)} aria-label={t("moveUp")} title={t("moveUp")}><ArrowUp aria-hidden className="size-4" /></Button>
                    <Button variant="ghost" className="size-9 px-0" disabled={index === spaces.length - 1} onClick={() => void move(index, 1)} aria-label={t("moveDown")} title={t("moveDown")}><ArrowDown aria-hidden className="size-4" /></Button>
                    <Button variant="ghost" className="size-9 px-0" onClick={() => setRenaming({ id: space.id, name: space.name })} aria-label={t("rename")} title={t("rename")}><Pencil aria-hidden className="size-4" /></Button>
                    <Link href={`/spaces/${space.id}/edit`}><Button variant="outline">{t("edit")}</Button></Link>
                    <Button variant="ghost" className="size-9 px-0 text-danger" onClick={() => setDeleting(space.id)} aria-label={t("delete")} title={t("delete")}><Trash2 aria-hidden className="size-4" /></Button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
