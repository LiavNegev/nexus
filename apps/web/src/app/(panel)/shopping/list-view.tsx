"use client";

import type { ShoppingItemView } from "@panel/core/shopping-store";
import { Check, Plus, X } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { Emoji } from "@/components/emoji";
import { Button, Card, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MutationError, Shopping } from "./use-shopping";
import { relativeTime } from "@/lib/format";

export function ListView({ shopping, storeMode }: { shopping: Shopping; storeMode: boolean }) {
  const t = useTranslations("shopping");
  const { data, setItemState, mutate } = shopping;
  const [error, setError] = useState<MutationError | null>(null);
  const [finishing, setFinishing] = useState(false);

  const onList = data.items.filter((item) => item.state !== "off");
  const inCart = onList.filter((item) => item.state === "in_cart").length;
  const due = data.items.filter((item) => item.isDue);

  // Sections in walking order, then items that have no section.
  const groups = [
    ...data.categories.map((c) => ({ id: c.id as string | null, name: c.name, emoji: c.displayEmoji as string | null })),
    { id: null, name: t("noSection"), emoji: null },
  ]
    .map((group) => ({
      ...group,
      // Items still to pick up first; what is already in the cart sinks to the bottom.
      items: onList
        .filter((item) => item.categoryId === group.id)
        .sort((a, b) => Number(a.state === "in_cart") - Number(b.state === "in_cart") || a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.items.length > 0);

  const finish = async () => {
    setFinishing(true);
    setError(await mutate("POST", "/finish"));
    setFinishing(false);
  };

  return (
    <div className={cn("flex flex-col gap-5", inCart > 0 && "pb-20")}>
      {!storeMode && !shopping.readOnly && <AddForm shopping={shopping} onError={setError} />}

      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {t(error === "name_taken" ? "nameTaken" : "error")}
        </p>
      )}

      {!storeMode && !shopping.readOnly && due.length > 0 && <Suggestions items={due} shopping={shopping} onError={setError} />}

      {groups.length === 0 ? (
        <Card className="text-muted">{t(storeMode ? "emptyStore" : "emptyList")}</Card>
      ) : (
        groups.map((group) => (
          <section key={group.id ?? "none"}>
            <h2 className={cn("mb-2 flex items-center gap-1.5 px-1 font-semibold text-muted", storeMode ? "text-base" : "text-sm")}>
              {group.emoji && <Emoji value={group.emoji} className={storeMode ? "text-xl" : "text-base"} />}
              {group.name}
            </h2>
            <Card className="divide-y divide-border p-0">
              {group.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  large={storeMode}
                  readOnly={shopping.readOnly}
                  onToggle={() => setItemState(item.id, item.state === "in_cart" ? "needed" : "in_cart")}
                  onRemove={storeMode || shopping.readOnly ? undefined : () => setItemState(item.id, "off")}
                />
              ))}
            </Card>
          </section>
        ))
      )}

      {inCart > 0 && !shopping.readOnly && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 px-4 desk:bottom-6 desk:start-60">
          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-lg">
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-medium">{t("remaining", { needed: onList.length - inCart, inCart })}</div>
              <div className="truncate text-xs text-muted">{t("finishHint")}</div>
            </div>
            <Button onClick={finish} disabled={finishing || shopping.pendingCount > 0}>
              <Check aria-hidden className="size-4" />
              {t("finish", { count: inCart })}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ItemRow({
  item,
  large,
  readOnly,
  onToggle,
  onRemove,
}: {
  item: ShoppingItemView;
  large: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslations("shopping");
  const checked = item.state === "in_cart";
  return (
    <div className="flex items-center">
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={onToggle}
        disabled={readOnly}
        className={cn("flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 text-start disabled:cursor-default", large ? "py-4" : "py-3")}
      >
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-full border-2 transition",
            large ? "size-7" : "size-6",
            checked ? "border-accent bg-accent text-accent-fg" : "border-muted",
          )}
        >
          {checked && <Check aria-hidden className="size-4" strokeWidth={3} />}
        </span>
        <Emoji value={item.displayEmoji} className={cn(large ? "text-2xl" : "text-xl", checked && "opacity-50 grayscale")} />
        <span className={cn("min-w-0 flex-1 truncate font-medium", large && "text-lg", checked && "text-muted line-through")}>{item.name}</span>
        {item.quantity && (
          <span className={cn("shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-sm", checked && "text-muted")} dir="auto">
            {item.quantity}
          </span>
        )}
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title={t("remove")}
          aria-label={`${t("remove")}: ${item.name}`}
          className="me-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-text"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

function AddForm({ shopping, onError }: { shopping: Shopping; onError: (error: MutationError | null) => void }) {
  const t = useTranslations("shopping");
  const { data, mutate } = shopping;
  const listId = useId();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);

  // A name already in the catalog keeps its section; the picker is only for new items.
  const known = data.items.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const error = await mutate("POST", "/items", {
      name,
      quantity: quantity || null,
      ...(known ? {} : { categoryId: categoryId || null }),
    });
    onError(error);
    if (!error) {
      setName("");
      setQuantity("");
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder={t("addPlaceholder")}
        aria-label={t("addPlaceholder")}
        list={listId}
        maxLength={80}
        autoComplete="off"
        className="min-w-40 flex-1"
      />
      <datalist id={listId}>
        {data.items
          .filter((item) => item.state === "off")
          .map((item) => (
            <option key={item.id} value={item.name} />
          ))}
      </datalist>
      <Input
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        placeholder={t("quantityPlaceholder")}
        aria-label={t("quantityPlaceholder")}
        maxLength={40}
        className="w-20"
      />
      <select
        value={known ? (known.categoryId ?? "") : categoryId}
        onChange={(event) => setCategoryId(event.target.value)}
        disabled={known !== undefined}
        aria-label={t("section")}
        className="h-10 max-w-44 rounded-lg border border-border bg-surface px-2 text-sm disabled:opacity-60"
      >
        <option value="">{t("noSection")}</option>
        {data.categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.displayEmoji} {category.name}
          </option>
        ))}
      </select>
      <Button type="submit" disabled={busy || !name.trim()}>
        <Plus aria-hidden className="size-4" />
        {t("add")}
      </Button>
    </form>
  );
}

function Suggestions({
  items,
  shopping,
  onError,
}: {
  items: ShoppingItemView[];
  shopping: Shopping;
  onError: (error: MutationError | null) => void;
}) {
  const t = useTranslations("shopping");
  const format = useFormatter();
  const now = useNow();
  return (
    <Card className="border-accent/40 p-0">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-semibold">{t("suggestions")}</h2>
        <p className="text-sm text-muted">{t("suggestionsHint")}</p>
      </div>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
            <Emoji value={item.displayEmoji} className="text-xl" />
            <div className="min-w-32 flex-1">
              <div className="font-medium">{item.name}</div>
              {item.lastPurchasedAt && (
                <div className="text-xs text-muted" suppressHydrationWarning>
                  {t("lastBought", { time: relativeTime(format, new Date(item.lastPurchasedAt), now) })}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-9" onClick={async () => onError(await shopping.mutate("POST", `/items/${item.id}/snooze`))}>
                {t("stillHave")}
              </Button>
              <Button className="h-9" onClick={() => shopping.setItemState(item.id, "needed")}>
                <Plus aria-hidden className="size-4" />
                {t("addToList")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
