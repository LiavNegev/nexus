"use client";

import type { Entity } from "@panel/core/home-assistant/mapping";
import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

type Run = (entityId: string, action: string, value?: number | string | null) => Promise<boolean>;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A range input that sends its value once, shortly after the user stops moving it. */
function Slider({ label, min, max, step = 1, value, disabled, onCommit, format }: { label: string; min: number; max: number; step?: number; value: number; disabled?: boolean; onCommit: (v: number) => Promise<unknown>; format: (v: number) => string }) {
  const [local, setLocal] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const shown = local ?? value;
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      <span className="flex justify-between">
        <span>{label}</span>
        <span dir="ltr">{format(shown)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        onChange={(e) => {
          const next = Number(e.target.value);
          setLocal(next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void onCommit(next).finally(() => setLocal(null)), 400);
        }}
        className="w-full accent-[var(--color-accent)]"
      />
    </label>
  );
}

function ActionButton({ action, label, entity, run, busy, variant = "outline" }: { action: string; label: string; entity: Entity; run: (action: string, value?: number | string | null) => void; busy: boolean; variant?: "outline" | "primary" }) {
  if (!entity.actions.includes(action)) return null;
  return (
    <Button variant={variant} className="h-8 px-3" disabled={busy} onClick={() => run(action)}>
      {label}
    </Button>
  );
}

export function EntityTile({ entity, run }: { entity: Entity; run: Run }) {
  const t = useTranslations("smartHome");
  const [busy, setBusy] = useState(false);
  const act = (action: string, value?: number | string | null) => {
    setBusy(true);
    void run(entity.entityId, action, value).finally(() => setBusy(false));
  };
  const commit = async (action: string, value: number) => run(entity.entityId, action, value);
  const can = (action: string) => entity.actions.includes(action);
  const on = entity.state === "on";
  const a = entity.attributes;
  const unit = typeof a.unit_of_measurement === "string" ? a.unit_of_measurement : "";
  const stateLabel = t.has(`state.${entity.state}`) ? t(`state.${entity.state}`) : entity.state;

  let controls: React.ReactNode = null;
  switch (entity.domain) {
    case "light":
    case "switch":
    case "fan":
    case "media_player": {
      const brightness = num(a.brightness);
      controls = (
        <>
          {can(on ? "turn_off" : "turn_on") && (
            <Button variant={on ? "primary" : "outline"} className="h-8 px-3" disabled={busy} onClick={() => act(on ? "turn_off" : "turn_on")} aria-pressed={on}>
              {on ? t("tile.on") : t("tile.off")}
            </Button>
          )}
          {entity.domain === "media_player" && <ActionButton action="media_play_pause" label={t("tile.playPause")} entity={entity} run={act} busy={busy} />}
          {entity.domain === "light" && can("set_brightness") && on && (
            <Slider label={t("tile.brightness")} min={1} max={255} value={brightness ?? 255} disabled={busy} onCommit={(v) => commit("set_brightness", v)} format={(v) => `${Math.round((v / 255) * 100)}%`} />
          )}
        </>
      );
      break;
    }
    case "cover": {
      const position = num(a.current_position);
      controls = (
        <>
          <div className="flex flex-wrap gap-2">
            <ActionButton action="open_cover" label={t("tile.open")} entity={entity} run={act} busy={busy} />
            <ActionButton action="stop_cover" label={t("tile.stop")} entity={entity} run={act} busy={busy} />
            <ActionButton action="close_cover" label={t("tile.close")} entity={entity} run={act} busy={busy} />
          </div>
          {can("set_cover_position") && <Slider label={t("tile.position")} min={0} max={100} value={position ?? 0} disabled={busy} onCommit={(v) => commit("set_cover_position", v)} format={(v) => `${v}%`} />}
        </>
      );
      break;
    }
    case "climate": {
      const target = num(a.temperature);
      const current = num(a.current_temperature);
      const modes = Array.isArray(a.hvac_modes) ? (a.hvac_modes as string[]) : [];
      const step = 0.5;
      controls = (
        <>
          {current !== null && <p className="text-sm text-muted">{t("tile.current", { value: `${current}°` })}</p>}
          {can("set_temperature") && target !== null && (
            <div className="flex items-center gap-2" role="group" aria-label={t("tile.target")}>
              <Button variant="outline" className="size-8 px-0" disabled={busy} aria-label={t("tile.decrease")} onClick={() => act("set_temperature", target - step)}>
                <Minus aria-hidden className="size-4" />
              </Button>
              <span dir="ltr" className="min-w-14 text-center text-lg font-semibold">{target}°</span>
              <Button variant="outline" className="size-8 px-0" disabled={busy} aria-label={t("tile.increase")} onClick={() => act("set_temperature", target + step)}>
                <Plus aria-hidden className="size-4" />
              </Button>
            </div>
          )}
          {can("set_hvac_mode") && modes.length > 0 && (
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t("tile.mode")}
              <select value={modes.includes(entity.state) ? entity.state : ""} disabled={busy} onChange={(e) => act("set_hvac_mode", e.target.value)} className="h-9 rounded-lg border border-border bg-surface px-2 text-sm text-text">
                {!modes.includes(entity.state) && <option value="" disabled>{stateLabel}</option>}
                {modes.map((m) => (
                  <option key={m} value={m}>{t.has(`state.${m}`) ? t(`state.${m}`) : m}</option>
                ))}
              </select>
            </label>
          )}
        </>
      );
      break;
    }
    case "scene":
    case "script":
      controls = <ActionButton action="activate" label={t("tile.activate")} entity={entity} run={act} busy={busy} variant="primary" />;
      break;
    case "button":
      controls = <ActionButton action="press" label={t("tile.press")} entity={entity} run={act} busy={busy} variant="primary" />;
      break;
    case "vacuum":
      controls = (
        <div className="flex flex-wrap gap-2">
          <ActionButton action="start" label={t("tile.start")} entity={entity} run={act} busy={busy} />
          <ActionButton action="return_to_base" label={t("tile.returnToBase")} entity={entity} run={act} busy={busy} />
        </div>
      );
      break;
    case "lock":
      controls = (
        <div className="flex flex-wrap gap-2">
          <ActionButton action="lock" label={t("tile.lock")} entity={entity} run={act} busy={busy} />
          <ActionButton action="unlock" label={t("tile.unlock")} entity={entity} run={act} busy={busy} />
        </div>
      );
      break;
  }

  const showsValueInHeader = entity.domain === "sensor" || entity.domain === "binary_sensor";
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border border-border bg-surface-2 p-3", entity.state === "unavailable" && "opacity-60")}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-words text-sm font-medium">{entity.name}</span>
        {(showsValueInHeader || !["scene", "script", "button"].includes(entity.domain)) && (
          <span className={cn("shrink-0 text-sm", on ? "font-semibold text-accent-ink" : "text-muted")} dir="auto">
            {entity.domain === "sensor" && !t.has(`state.${entity.state}`) ? `${entity.state}${unit ? ` ${unit}` : ""}` : stateLabel}
          </span>
        )}
      </div>
      {controls}
    </div>
  );
}
