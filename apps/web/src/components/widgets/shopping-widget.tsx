"use client";

import type { ShoppingData } from "@panel/core/shopping-store";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { withInstance } from "@/lib/instance";
import { Emoji } from "@/components/emoji";
import type { WidgetProps } from "./types";
import { WidgetFrame } from "./widget-frame";

export function ShoppingWidget({ block, title, data, permission, reload, href }: WidgetProps<ShoppingData>) {
  const t = useTranslations("widgets.shopping");
  const tw = useTranslations("widgets");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const showChecked = block.config?.showChecked === true;
  const canEdit = permission !== "view";
  const items = data.items.filter((item) => item.state === "needed" || (showChecked && item.state === "in_cart"));
  const toBuy = data.items.filter((item) => item.state === "needed").length;

  async function toggle(id: string, state: "needed" | "in_cart") {
    setBusy(id);
    setFailed(false);
    try {
      const response = await fetch(withInstance(`/api/v1/shopping/items/${id}`, block.source?.instanceId ?? null), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: state === "needed" ? "in_cart" : "needed" }),
      });
      if (!response.ok) setFailed(true);
      else reload();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <WidgetFrame title={title} href={href}>
      {items.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <>
          <p className="mb-1 text-xs text-muted">{t("toBuy", { count: toBuy })}</p>
          <ul className="flex flex-col">
            {items.map((item) => {
              const checked = item.state === "in_cart";
              return (
                <li key={item.id} className="flex items-center gap-2 py-0.5">
                  <button
                    type="button"
                    disabled={!canEdit || busy === item.id}
                    onClick={() => void toggle(item.id, item.state as "needed" | "in_cart")}
                    aria-pressed={checked}
                    aria-label={t("check", { name: item.name })}
                    className={cn("flex size-5 shrink-0 items-center justify-center rounded border border-border", checked && "border-text bg-text text-bg", canEdit && "cursor-pointer")}
                  >
                    {checked && <Check aria-hidden className="size-3.5" />}
                  </button>
                  <Emoji value={item.displayEmoji} />
                  <span className={cn("min-w-0 flex-1 truncate", checked && "text-muted line-through")}>{item.name}</span>
                  {item.quantity && <span className="shrink-0 text-xs text-muted">{item.quantity}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {failed && <p className="mt-1 text-xs text-danger">{tw("failed")}</p>}
    </WidgetFrame>
  );
}
