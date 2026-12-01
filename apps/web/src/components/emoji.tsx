"use client";

import { EMOJI_CHOICES, isSingleEmoji } from "@panel/core/shopping-emoji";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Button, Input } from "./ui";

/**
 * One emoji in a fixed-width box of its own, so bidi never reorders it next to
 * Hebrew text and rows stay aligned. Decorative: screen readers skip it.
 */
export function Emoji({ value, className }: { value: string | null; className?: string }) {
  return (
    <span aria-hidden className={cn("emoji inline-flex w-[1.4em] shrink-0 items-center justify-center leading-none", className)}>
      {value}
    </span>
  );
}

/**
 * A button that shows the current emoji and opens a picker. `value` is the
 * user's own choice (null = automatic); `automatic` is what null looks like.
 */
export function EmojiPicker({
  value,
  automatic,
  onChange,
  label,
  disabled,
  className,
}: {
  value: string | null;
  automatic: string | null;
  onChange: (value: string | null) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("emoji");
  const dialog = useRef<HTMLDialogElement>(null);
  const [pasted, setPasted] = useState("");
  const shown = value ?? automatic;

  const choose = (next: string | null) => {
    dialog.current?.close();
    setPasted("");
    if (next !== value) onChange(next);
  };

  const pastedOk = isSingleEmoji(pasted.trim());

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cn("size-9 shrink-0 px-0 text-xl", className)}
        title={label}
        aria-label={label}
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        <Emoji value={shown ?? "➕"} className={cn(!shown && "text-sm opacity-60")} />
      </Button>
      <dialog
        ref={dialog}
        className="m-auto w-[min(92vw,24rem)] rounded-xl border border-border bg-surface p-0 text-text backdrop:bg-black/50"
        onClick={(event) => {
          // Only the backdrop is the dialog itself: all content sits in the padded box below.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="p-4">
          <h2 className="mb-3 font-semibold">{label}</h2>
          <button
            type="button"
            onClick={() => choose(null)}
            className={cn(
              "mb-3 flex w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition hover:bg-surface-2",
              value === null ? "border-accent bg-accent-soft" : "border-border",
            )}
          >
            <Emoji value={automatic ?? "–"} className="text-xl" />
            <span className="font-medium">{t("automatic")}</span>
            <span className="text-xs text-muted">{t("automaticHint")}</span>
          </button>
          <div className="grid grid-cols-8 gap-1" role="group" aria-label={label}>
            {EMOJI_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => choose(choice)}
                aria-pressed={value === choice}
                className={cn(
                  "emoji flex aspect-square cursor-pointer items-center justify-center rounded-lg text-xl transition hover:bg-surface-2",
                  value === choice && "bg-accent-soft ring-2 ring-accent",
                )}
              >
                {choice}
              </button>
            ))}
          </div>
          {/* Not a <form>: the picker may sit inside another form (the item editor). */}
          <div className="mt-3 flex gap-2">
            <Input
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (pastedOk) choose(pasted.trim());
              }}
              placeholder={t("paste")}
              aria-label={t("paste")}
              maxLength={16}
              className="flex-1"
            />
            <Button type="button" variant="outline" disabled={!pastedOk} onClick={() => choose(pasted.trim())}>
              {t("use")}
            </Button>
          </div>
          <div className="mt-3 flex justify-end">
            <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
              {t("close")}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
