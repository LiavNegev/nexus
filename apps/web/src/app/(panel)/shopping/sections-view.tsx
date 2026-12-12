"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { guessCategoryEmoji } from "@panel/core/shopping-emoji";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { EmojiPicker } from "@/components/emoji";
import { Button, Card, Input } from "@/components/ui";
import type { MutationError, Shopping } from "./use-shopping";

/** Store sections in the order you walk them. */
export function SectionsView({ shopping }: { shopping: Shopping }) {
  const t = useTranslations("shopping");
  const { data, mutate } = shopping;
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<MutationError | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (request: Promise<MutationError | null>) => {
    setBusy(true);
    setError(await request);
    setBusy(false);
  };

  const move = (index: number, delta: -1 | 1) => {
    const order = data.categories.map((category) => category.id);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    void run(mutate("PUT", "/categories", { order }));
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    void run(mutate("POST", "/categories", { name: newName })).then(() => setNewName(""));
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t("sectionsHint")}</p>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {t("error")}
        </p>
      )}
      <Card className="divide-y divide-border p-0">
        {data.categories.map((category, index) => (
          <div key={category.id} className="flex items-center gap-1 px-3 py-2">
            <EmojiPicker
              value={category.emoji}
              automatic={guessCategoryEmoji(category.name)}
              label={t("sectionEmoji", { name: category.name })}
              disabled={busy}
              onChange={(emoji) => void run(mutate("PATCH", `/categories/${category.id}`, { emoji }))}
            />
            <Input
              key={category.name}
              defaultValue={category.name}
              maxLength={40}
              aria-label={t("name")}
              className="flex-1 border-transparent bg-transparent hover:border-border focus:border-border"
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name && name !== category.name) void run(mutate("PATCH", `/categories/${category.id}`, { name }));
                else event.target.value = category.name;
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <Button variant="ghost" className="size-9 px-0" disabled={busy || index === 0} title={t("moveUp")} aria-label={`${t("moveUp")}: ${category.name}`} onClick={() => move(index, -1)}>
              <ArrowUp aria-hidden className="size-4" />
            </Button>
            <Button
              variant="ghost"
              className="size-9 px-0"
              disabled={busy || index === data.categories.length - 1}
              title={t("moveDown")}
              aria-label={`${t("moveDown")}: ${category.name}`}
              onClick={() => move(index, 1)}
            >
              <ArrowDown aria-hidden className="size-4" />
            </Button>
            <Button
              variant="ghost"
              className="size-9 px-0 text-muted hover:text-danger"
              disabled={busy}
              title={t("delete")}
              aria-label={`${t("delete")}: ${category.name}`}
              onClick={() => {
                if (window.confirm(t("deleteSectionConfirm", { name: category.name }))) void run(mutate("DELETE", `/categories/${category.id}`));
              }}
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
          </div>
        ))}
      </Card>
      <form method="post" onSubmit={add} className="flex gap-2">
        <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder={t("newSection")} aria-label={t("newSection")} maxLength={40} className="flex-1" />
        <Button type="submit" disabled={busy || !newName.trim()}>
          <Plus aria-hidden className="size-4" />
          {t("add")}
        </Button>
      </form>
    </div>
  );
}
