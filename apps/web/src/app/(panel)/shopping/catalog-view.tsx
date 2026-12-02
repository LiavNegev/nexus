"use client";

import { MIN_PURCHASES_TO_LEARN } from "@panel/core/shopping";
import { guessItemEmoji } from "@panel/core/shopping-emoji";
import type { ShoppingItemView } from "@panel/core/shopping-store";
import { Pencil, Plus } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Emoji, EmojiPicker } from "@/components/emoji";
import { Button, Card, Input } from "@/components/ui";
import type { MutationError, Shopping } from "./use-shopping";
import { relativeTime } from "@/lib/format";

/** Everything you have ever put on the list, with its reminder cycle. */
export function CatalogView({ shopping }: { shopping: Shopping }) {
  const t = useTranslations("shopping");
  const format = useFormatter();
  const now = useNow();
  const { data, setItemState, readOnly } = shopping;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ShoppingItemView | null>(null);

  const categoryNames = new Map(data.categories.map((c) => [c.id, c.name]));
  const needle = query.trim().toLowerCase();
  const items = needle ? data.items.filter((item) => item.name.toLowerCase().includes(needle)) : data.items;

  const cycleText = (item: ShoppingItemView) => {
    if (item.fixedCycleDays !== null) return t("cycleFixed", { days: item.fixedCycleDays });
    if (item.learnedCycleDays !== null) return t("cycleLearned", { days: item.learnedCycleDays });
    return item.purchaseCount > 0 ? t("cycleLearning", { count: Math.min(item.purchaseCount, MIN_PURCHASES_TO_LEARN) }) : t("cycleNone");
  };

  return (
    <div className="flex flex-col gap-4">
      <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search")} aria-label={t("search")} />

      {items.length === 0 ? (
        <Card className="text-muted">{t(data.items.length === 0 ? "emptyCatalog" : "noMatches")}</Card>
      ) : (
        <Card className="divide-y divide-border p-0">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-2 px-4 py-2.5">
              <Emoji value={item.displayEmoji} className="text-xl" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{item.name}</span>
                  <span className="text-xs text-muted">{(item.categoryId && categoryNames.get(item.categoryId)) || t("noSection")}</span>
                </div>
                <div className="text-xs text-muted" suppressHydrationWarning>
                  {cycleText(item)}
                  {" · "}
                  {item.lastPurchasedAt ? t("lastBought", { time: relativeTime(format, new Date(item.lastPurchasedAt), now) }) : t("neverBought")}
                  {item.dueAt && item.state === "off" && ` · ${t("dueAt", { time: relativeTime(format, new Date(item.dueAt), now) })}`}
                </div>
              </div>
              {item.state === "off" ? (readOnly ? null : (
                <Button
                  variant="outline"
                  className="size-9 shrink-0 px-0"
                  title={t("addToList")}
                  aria-label={`${t("addToList")}: ${item.name}`}
                  onClick={() => setItemState(item.id, "needed")}
                >
                  <Plus aria-hidden className="size-4" />
                </Button>
              )) : (
                <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">{t("onList")}</span>
              )}
              {!readOnly && (
              <Button
                variant="ghost"
                className="size-9 shrink-0 px-0"
                title={t("edit")}
                aria-label={`${t("edit")}: ${item.name}`}
                onClick={() => setEditing(item)}
              >
                <Pencil aria-hidden className="size-4" />
              </Button>
              )}
            </div>
          ))}
        </Card>
      )}

      {editing && <ItemDialog key={editing.id} item={editing} shopping={shopping} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ItemDialog({ item, shopping, onClose }: { item: ShoppingItemView; shopping: Shopping; onClose: () => void }) {
  const t = useTranslations("shopping");
  const [error, setError] = useState<MutationError | null>(null);
  const [busy, setBusy] = useState(false);
  const [emoji, setEmoji] = useState(item.emoji);
  const [name, setName] = useState(item.name);
  const opened = useRef(false);

  // The dialog element is opened as a modal the moment it is attached.
  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };

  const finish = async (run: Promise<MutationError | null>) => {
    setBusy(true);
    const result = await run;
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cycle = String(form.get("cycleDays") ?? "").trim();
    void finish(
      shopping.mutate("PATCH", `/items/${item.id}`, {
        name: String(form.get("name")),
        emoji,
        categoryId: String(form.get("categoryId")) || null,
        cycleDays: cycle ? Number(cycle) : null,
      }),
    );
  };

  const remove = () => {
    if (window.confirm(t("deleteConfirm", { name: item.name }))) void finish(shopping.mutate("DELETE", `/items/${item.id}`));
  };

  return (
    <dialog
      ref={attach}
      // React lets "close" bubble: closing the emoji picker inside must not close this dialog.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[min(92vw,26rem)] rounded-xl border border-border bg-surface p-5 text-text backdrop:bg-black/50"
    >
      <h2 className="mb-4 text-lg font-semibold">{t("editTitle")}</h2>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <span aria-hidden>{t("emoji")}</span>
            <EmojiPicker
              value={emoji}
              automatic={guessItemEmoji(name)}
              label={t("itemEmoji", { name: name.trim() || item.name })}
              onChange={setEmoji}
              className="size-10 border border-border"
            />
          </div>
          <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
            {t("name")}
            <Input name="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("section")}
          <select name="categoryId" defaultValue={item.categoryId ?? ""} className="h-10 rounded-lg border border-border bg-surface px-2 text-sm">
            <option value="">{t("noSection")}</option>
            {shopping.data.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.displayEmoji} {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("cycleLabel")}
          <Input
            name="cycleDays"
            type="number"
            min={1}
            max={730}
            inputMode="numeric"
            defaultValue={item.fixedCycleDays ?? ""}
            placeholder={item.learnedCycleDays !== null ? String(item.learnedCycleDays) : undefined}
          />
          <span className="text-xs font-normal text-muted">{t("cycleHelp")}</span>
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(error === "name_taken" ? "nameTaken" : "error")}
          </p>
        )}
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" className="text-danger" disabled={busy} onClick={remove}>
            {t("delete")}
          </Button>
          <div className="flex-1" />
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {t("save")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
