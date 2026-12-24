"use client";

import { MEALS, type Nutrients } from "@panel/core/nutrition";
import type { SavedMealView } from "@panel/core/nutrition-meals";
import type { BaseFoodView, FoodView } from "@panel/core/nutrition-store";
import type { MealSlot } from "@panel/db/schema";
import { ArrowRight, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { basisText, MACROS, useNumber } from "./format";
import type { Loggable } from "./loggable";
import type { MutationError, Nutrition } from "./use-nutrition";

/** The nutrition dialogs: opens as a modal on mount; Escape or `close()` ends in onClose. */
export function Modal({ className, labelledBy, onClose, children }: { className?: string; labelledBy: string; onClose: () => void; children: ReactNode }) {
  const opened = useRef(false);
  const attach = (element: HTMLDialogElement | null) => {
    if (element && !opened.current) {
      opened.current = true;
      element.showModal();
    }
  };
  return (
    <dialog
      ref={attach}
      aria-labelledby={labelledBy}
      onClose={(event) => {
        // A dialog inside this one (the emoji picker) closing is not this one closing.
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn("m-auto card text-text backdrop:bg-black/50", className)}
    >
      {children}
    </dialog>
  );
}

/** Asks before deleting. Closes itself once the deletion went through. */
export function ConfirmDelete({ title, text, onConfirm, onClose }: { title: string; text: string; onConfirm: () => Promise<MutationError | null>; onClose: () => void }) {
  const t = useTranslations("nutrition");
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MutationError | null>(null);
  const run = async () => {
    setBusy(true);
    const result = await onConfirm();
    setBusy(false);
    if (result) setError(result);
    else onClose();
  };
  return (
    <Modal labelledBy={titleId} onClose={onClose} className="w-[min(92vw,24rem)] p-5">
      <h2 id={titleId} className="mb-2 text-lg font-semibold wrap-anywhere">
        {title}
      </h2>
      <p className="mb-4 text-sm text-muted">{text}</p>
      <ErrorText error={error} />
      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" variant="outline" autoFocus onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="button" variant="outline" className="text-danger" disabled={busy} onClick={() => void run()}>
          {t("delete")}
        </Button>
      </div>
    </Modal>
  );
}

export function ErrorText({ error }: { error: MutationError | null }) {
  const t = useTranslations("nutrition");
  return error ? (
    <p role="alert" className="text-sm text-danger">
      {t(`errors.${error}`)}
    </p>
  ) : null;
}

export function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex cursor-pointer items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-text">
      <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
      {label}
    </button>
  );
}

/** One choice of a few, as a row of pills that wraps when the names are long. */
export function PillChoice<V extends string>({ label, value, options, onChange, hideLabel = false }: { label: string; value: V; options: readonly { value: V; label: string }[]; onChange: (value: V) => void; hideLabel?: boolean }) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span id={labelId} className={cn(hideLabel && "sr-only")}>
        {label}
      </span>
      <div className="flex flex-wrap gap-1 rounded-3xl border border-border bg-surface p-0.5" role="radiogroup" aria-labelledby={labelId}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn("flex-auto cursor-pointer glow rounded-full px-1.5 py-1.5 text-xs font-medium transition", value === option.value ? "bg-surface-2 text-text ring-1 ring-border" : "text-muted hover:text-text")}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MealSelect({ value, onChange, label }: { value: MealSlot; onChange: (meal: MealSlot) => void; label?: string }) {
  const t = useTranslations("nutrition");
  return <PillChoice label={label ?? t("meal")} value={value} options={MEALS.map((meal) => ({ value: meal, label: t(`meals.${meal}`) }))} onChange={onChange} />;
}

export function Totals({ totals }: { totals: Nutrients | null }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  return (
    <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 px-2 py-3 text-center sm:gap-2">
      <div className="min-w-0">
        <div className="text-lg font-bold font-mono tabular-nums">{totals ? number(totals.calories) : "–"}</div>
        <div className="text-xs text-muted">{t("kcalUnit")}</div>
      </div>
      {MACROS.map((macro) => (
        <div key={macro.key} className="min-w-0">
          <div className={cn("text-lg font-bold font-mono tabular-nums", macro.text)}>{totals ? number(totals[macro.key]) : "–"}</div>
          <div className="text-xs text-muted">{t(`macros.${macro.key}`)}</div>
        </div>
      ))}
    </div>
  );
}

/** The four numbers of a food as typed; empty macros count as 0. */
export type NutrientText = Record<keyof Nutrients, string>;

export function nutrientsOf(values: NutrientText): Nutrients | null {
  const num = (value: string) => (value.trim() === "" ? 0 : Number(value));
  const per = { calories: num(values.calories), protein: num(values.protein), carbs: num(values.carbs), fat: num(values.fat) };
  return values.calories.trim() !== "" && Object.values(per).every((value) => Number.isFinite(value) && value >= 0) ? per : null;
}

export function NutrientFields({ values, onChange }: { values: NutrientText; onChange: (values: NutrientText) => void }) {
  const t = useTranslations("nutrition");
  return (
    <div className="grid grid-cols-2 gap-3">
      {(["calories", "protein", "carbs", "fat"] as const).map((key) => (
        <label key={key} className="flex flex-col gap-1.5 text-sm font-medium">
          {key === "calories" ? t("kcalUnit") : `${t(`macros.${key}`)} (${t("gramsShort")})`}
          <Input type="number" inputMode="decimal" min="0" step="any" required={key === "calories"} value={values[key]} onChange={(event) => onChange({ ...values, [key]: event.target.value })} dir="ltr" />
        </label>
      ))}
    </div>
  );
}

// --- Rows -------------------------------------------------------------------

export function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-full bg-surface-2 px-2 py-0.5 text-xs font-normal text-muted">{children}</span>;
}

/** A food or meal in a list. The name takes two lines at most; on a narrow screen the actions go below. */
export function ItemRow({ emoji, name, badges, detail, onOpen, openLabel, star, actions }: { emoji: string | null; name: string; badges?: ReactNode; detail: ReactNode; onOpen?: () => void; openLabel?: string; star?: ReactNode; actions?: ReactNode }) {
  const content = (
    <>
      <span className="emoji w-6 shrink-0 text-center text-xl" aria-hidden>
        {emoji ?? "🍽️"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium wrap-anywhere" title={name}>
          <bdi>{name}</bdi>
        </span>
        <span className="block text-xs text-muted">{detail}</span>
        {badges && <span className="mt-1 flex flex-wrap gap-1 empty:hidden">{badges}</span>}
      </span>
    </>
  );
  const shape = "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start";
  return (
    <div className="flex flex-wrap items-center gap-x-1">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-1">
        {onOpen ? (
          <button type="button" onClick={onOpen} aria-label={openLabel} className={cn(shape, "cursor-pointer hover:bg-surface-2")}>
            {content}
          </button>
        ) : (
          <div className={shape}>{content}</div>
        )}
        {star}
      </div>
      {actions && <div className="ms-auto flex shrink-0 items-center">{actions}</div>}
    </div>
  );
}

export function IconButton({ label, onClick, disabled, className, children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn("size-10 shrink-0 px-0 text-muted hover:text-text", className)}>
      {children}
    </Button>
  );
}

export function StarButton({ name, on, onToggle }: { name: string; on: boolean; onToggle: (on: boolean) => void }) {
  const t = useTranslations("nutrition");
  return (
    <button type="button" aria-pressed={on} aria-label={t("foods.star", { name })} onClick={() => onToggle(!on)} className="glow inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
      <Star aria-hidden className={cn("size-4", on && "fill-warning text-warning")} />
    </button>
  );
}

/** "120 kcal per 100 g · P 3 · C 20 · F 1", with the brand when there is one. */
export function FoodDetail({ food, brand }: { food: Pick<Loggable, "per" | "unit" | "unitKind" | "unitLabel">; brand?: string | null }) {
  const t = useTranslations("nutrition");
  const number = useNumber();
  return (
    <>
      {brand && (
        <span className="line-clamp-1 font-medium wrap-anywhere">
          <bdi>{brand}</bdi>
        </span>
      )}
      <span>
        {t("kcal", { value: Math.round(food.per.calories) })} {basisText(t, food)} · {t("macroLine", { protein: number(food.per.protein), carbs: number(food.per.carbs), fat: number(food.per.fat) })}
      </span>
    </>
  );
}

export function MealDetail({ meal }: { meal: SavedMealView }) {
  const t = useTranslations("nutrition");
  return <>{t("saved.summary", { count: meal.items.length, kcal: Math.round(meal.perPortion.calories) })}</>;
}

/** What to know about a shared food's data: a name we translated, values the source lacks. */
export function BaseBadges({ food, lang }: { food: BaseFoodView; lang: "he" | "en" }) {
  const t = useTranslations("nutrition");
  if (!food.autoTranslated[lang] && !food.incomplete) return null;
  return (
    <>
      {food.autoTranslated[lang] && <Badge>{t("autoTranslated")}</Badge>}
      {food.incomplete && <Badge>{t("incomplete")}</Badge>}
    </>
  );
}

/** Required wherever Open Food Facts values are shown. */
export function OffAttribution({ className }: { className?: string }) {
  const t = useTranslations("nutrition");
  const link = (href: string) =>
    function Link(chunks: ReactNode) {
      return (
        <a href={href} target="_blank" rel="noreferrer noopener" className="underline hover:text-text">
          {chunks}
        </a>
      );
    };
  return <p className={cn("text-xs text-muted", className)}>{t.rich("offAttribution", { off: link("https://world.openfoodfacts.org"), odbl: link("https://opendatacommons.org/licenses/odbl/1-0/") })}</p>;
}

/** Where a shared food's values come from. */
export function BaseSource({ food }: { food: BaseFoodView }) {
  const t = useTranslations("nutrition");
  return (
    <div className="flex flex-col gap-1 text-xs text-muted">
      {food.incomplete && <p>{t("incompleteNote")}</p>}
      <p>
        {food.source === "off" ? t("offSource") : t("baseSource")}{" "}
        <a href={food.sourceUrl} target="_blank" rel="noreferrer noopener" className="underline hover:text-text">
          {t("sourceLink")}
        </a>
      </p>
      {food.source === "off" && <OffAttribution />}
    </div>
  );
}

// --- Favorites --------------------------------------------------------------

/** Stars for own and shared foods; `error` is the last change that failed. */
export function useStars(nutrition: Nutrition) {
  const [error, setError] = useState<MutationError | null>(null);
  const run = async (request: Promise<MutationError | null>) => setError(await request);
  return {
    error,
    ownStar: (food: FoodView, name = food.name) =>
      nutrition.readOnly ? null : <StarButton name={name} on={food.favorite} onToggle={(favorite) => void run(nutrition.mutate("PATCH", `/foods/${food.id}`, { favorite }))} />,
    baseStar: (food: BaseFoodView, name: string) =>
      nutrition.readOnly ? null : <StarButton name={name} on={nutrition.data.favorites.some((item) => item.id === food.id)} onToggle={(on) => void run(nutrition.mutate(on ? "PUT" : "DELETE", `/favorites/${food.id}`))} />,
  };
}
