"use client";

import type { InstanceSummary } from "@panel/core/authz";
import { canPlace, DEFAULT_SIZE, findFreeSpot, MAX_BLOCKS, reflow, type BlockGrid, type Layout, type LayoutBlock } from "@panel/core/spaces/grid";
import type { Space } from "@panel/core/spaces/store";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eye, Minus, Plus, Save, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { typeKey, widgetTitle } from "@/components/widgets/registry";
import { SpaceGrid } from "@/components/widgets/space-grid";
import { useWidgetData } from "@/components/widgets/use-widget-data";
import * as api from "@/lib/spaces-api";
import { AddWidget, type NewBlockChoice } from "./add-widget";
import { BlockSettings } from "./block-settings";
import { EditorGrid } from "./editor-grid";
import { VersionsPanel } from "./versions-panel";

const COLUMN_CHOICES = [4, 8, 12] as const;

const newId = (existing: LayoutBlock[]) => {
  for (;;) {
    const id = `b${crypto.randomUUID().slice(0, 8)}`;
    if (!existing.some((b) => b.id === id)) return id;
  }
};

/** Mistakes the schema would reject that the editor can see without the validator. */
const hasEmptyHeading = (layout: Layout) => layout.blocks.some((b) => b.type === "heading" && !String(b.config?.text ?? "").trim());

export function SpaceEditor({ initial, instances, isAdmin }: { initial: Space; instances: InstanceSummary[]; isAdmin: boolean }) {
  const t = useTranslations("spaces");
  const te = useTranslations("spaces.editor");
  const tw = useTranslations("widgets");
  const locale = useLocale();
  const [layout, setLayout] = useState<Layout>(initial.layout);
  const [baseVersion, setBaseVersion] = useState(initial.currentVersion);
  const [snapshot, setSnapshot] = useState(() => JSON.stringify(initial.layout));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);

  const dirty = JSON.stringify(layout) !== snapshot;
  const { data, reload } = useWidgetData(layout.blocks, { delayMs: 300 });
  const selected = layout.blocks.find((b) => b.id === selectedId) ?? null;
  const emptyHeading = hasEmptyHeading(layout);

  // Closing the tab with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const setBlocks = (blocks: LayoutBlock[]) => setLayout((l) => ({ ...l, blocks }));
  const patchBlock = (id: string, patch: Partial<LayoutBlock>) => setBlocks(layout.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  /** Only grids that fit and overlap nothing are applied: invalid states cannot be built. */
  function applyGrid(id: string, grid: BlockGrid) {
    if (canPlace(layout.blocks, id, grid, layout.columns)) patchBlock(id, { grid });
  }
  const nudge = (id: string, dx: number, dy: number, dw: number, dh: number) => {
    const block = layout.blocks.find((b) => b.id === id);
    if (!block) return;
    const g = block.grid;
    applyGrid(id, { x: g.x + dx, y: g.y + dy, w: g.w + dw, h: g.h + dh });
  };

  function onKey(id: string, event: React.KeyboardEvent) {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key as "ArrowLeft" | "ArrowRight"];
    const vertical = { ArrowUp: -1, ArrowDown: 1 }[event.key as "ArrowUp" | "ArrowDown"];
    if (step === undefined && vertical === undefined) {
      if (event.key === "Delete" || event.key === "Backspace") remove(id);
      return;
    }
    event.preventDefault();
    if (event.shiftKey) nudge(id, 0, 0, step ?? 0, vertical ?? 0);
    else nudge(id, step ?? 0, vertical ?? 0, 0, 0);
  }

  function add(choice: NewBlockChoice) {
    if (layout.blocks.length >= MAX_BLOCKS) return setMessage({ kind: "error", text: te("full") });
    const size = DEFAULT_SIZE[choice.type];
    const grid = findFreeSpot(layout.blocks, layout.columns, size.w, size.h);
    if (!grid) return setMessage({ kind: "error", text: te("noSpace") });
    const block: LayoutBlock = {
      id: newId(layout.blocks),
      type: choice.type,
      grid,
      ...(choice.instanceId ? { source: { instanceId: choice.instanceId } } : {}),
      ...(choice.config ? { config: choice.config } : {}),
    };
    setBlocks([...layout.blocks, block]);
    setSelectedId(block.id);
    setAdding(false);
    setMessage(null);
  }

  function remove(id: string) {
    setBlocks(layout.blocks.filter((b) => b.id !== id));
    setSelectedId(null);
  }

  function setColumns(columns: 4 | 8 | 12) {
    setLayout((l) => ({ ...l, columns, blocks: reflow(l.blocks, columns) }));
  }

  function changeSettings(id: string, patch: { title?: string | null; config?: Record<string, unknown> }) {
    setBlocks(
      layout.blocks.map((b) => {
        if (b.id !== id) return b;
        const next: LayoutBlock = { ...b };
        if (patch.title !== undefined) {
          if (patch.title) next.title = patch.title;
          else delete next.title;
        }
        if (patch.config) {
          if (Object.keys(patch.config).length === 0 && b.type !== "heading") delete next.config;
          else next.config = patch.config;
        }
        return next;
      }),
    );
  }

  const errorText = (code: string) => (te.has(`errors.${code}`) ? te(`errors.${code}`) : te("errors.failed"));

  async function save(body: Layout = layout) {
    setSaving(true);
    setMessage(null);
    const reply = await api.saveSpace(initial.id, { baseVersion, layout: body });
    setSaving(false);
    if (reply.ok) {
      setLayout(reply.data.layout);
      setBaseVersion(reply.data.currentVersion);
      setSnapshot(JSON.stringify(reply.data.layout));
      setMessage({ kind: "ok", text: te("saved", { version: reply.data.currentVersion }) });
      return;
    }
    if (reply.status === 409) setConflict(true);
    else setMessage({ kind: "error", text: errorText(reply.error) });
  }

  async function reloadLatest() {
    const reply = await api.getSpace(initial.id);
    if (!reply.ok) return setMessage({ kind: "error", text: errorText(reply.error) });
    setLayout(reply.data.layout);
    setBaseVersion(reply.data.currentVersion);
    setSnapshot(JSON.stringify(reply.data.layout));
    setSelectedId(null);
    setConflict(false);
    setMessage(null);
  }

  async function restore(version: number) {
    if (dirty && !window.confirm(te("leave"))) return;
    setSaving(true);
    const old = await api.getSpace(initial.id, version);
    setSaving(false);
    if (!old.ok) return setMessage({ kind: "error", text: errorText(old.error) });
    setSelectedId(null);
    await save(old.data.layout);
  }

  const block = selected;
  const iconButton = "size-9 px-0";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{te("title", { name: initial.name })}</h1>
          <p className="text-sm text-muted">{t("version", { version: baseVersion })} {dirty && <span className="text-warning">· {te("unsaved")}</span>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setPreview((p) => !p)}>
            <Eye aria-hidden className="size-4" />
            {preview ? te("backToGrid") : te("preview")}
          </Button>
          <Button variant="outline" disabled={!dirty || saving} onClick={() => { setLayout(JSON.parse(snapshot) as Layout); setSelectedId(null); }}>
            <Undo2 aria-hidden className="size-4" />
            {te("discard")}
          </Button>
          <Button disabled={!dirty || saving || emptyHeading} onClick={() => void save()}>
            <Save aria-hidden className="size-4" />
            {saving ? te("saving") : te("save")}
          </Button>
          <Link
            href={`/spaces/${initial.id}`}
            onClick={(e) => {
              if (dirty && !window.confirm(te("leave"))) e.preventDefault();
            }}
          >
            <Button variant="ghost">{te("view")}</Button>
          </Link>
        </div>
      </div>

      {conflict && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-warning bg-warning-soft p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold text-warning"><TriangleAlert aria-hidden className="size-4" />{te("conflict.title")}</p>
          <p>{te("conflict.body")}</p>
          <div><Button onClick={() => void reloadLatest()}>{te("conflict.reload")}</Button></div>
        </div>
      )}
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-sm text-danger" : "text-sm text-success"}>
          {message.text}
        </p>
      )}
      {emptyHeading && <p role="alert" className="text-sm text-danger">{te("errors.headingEmpty")}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          <Plus aria-hidden className="size-4" />
          {te("add")}
        </Button>
        <fieldset className="flex items-center gap-2 text-sm">
          <legend className="sr-only">{te("columns")}</legend>
          <span className="text-muted" aria-hidden>{te("columns")}</span>
          {COLUMN_CHOICES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={layout.columns === c}
              onClick={() => setColumns(c)}
              className={`h-9 min-w-9 cursor-pointer rounded-lg border px-2 text-sm font-medium ${layout.columns === c ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border hover:bg-surface-2"}`}
            >
              {new Intl.NumberFormat(locale).format(c)}
            </button>
          ))}
        </fieldset>
      </div>
      {adding && <AddWidget instances={instances} isAdmin={isAdmin} onAdd={add} onCancel={() => setAdding(false)} />}

      <div className="grid gap-4 desk:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-2">
          {preview ? (
            <>
              <p className="text-sm text-muted">{te("previewHint")}</p>
              {layout.blocks.length === 0 ? <p className="text-muted">{t("emptySpace")}</p> : <SpaceGrid layout={layout} data={data} reload={() => void reload()} />}
            </>
          ) : (
            <>
              <p className="text-sm text-muted">{te("gridHint")}</p>
              <EditorGrid layout={layout} selectedId={selectedId} data={data} onSelect={setSelectedId} onGrid={applyGrid} onKey={onKey} />
            </>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4" aria-label={te("selected")}>
            <h2 className="font-semibold">{block ? widgetTitle(tw, block) : te("selected")}</h2>
            {!block ? (
              <p className="text-sm text-muted">{te("none")}</p>
            ) : (
              <>
                <p className="text-xs text-muted">{tw(`types.${typeKey(block.type)}`)} · {te("position", { x: block.grid.x + 1, y: block.grid.y + 1, w: block.grid.w, h: block.grid.h })}</p>
                <div className="grid grid-cols-4 gap-1" role="group" aria-label={te("moveStart")}>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, -1, 0, 0, 0)} aria-label={te("moveStart")} title={te("moveStart")}><ArrowLeft aria-hidden className="size-4 rtl:rotate-180" /></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 1, 0, 0, 0)} aria-label={te("moveEnd")} title={te("moveEnd")}><ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, -1, 0, 0)} aria-label={te("moveUp")} title={te("moveUp")}><ArrowUp aria-hidden className="size-4" /></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, 1, 0, 0)} aria-label={te("moveDown")} title={te("moveDown")}><ArrowDown aria-hidden className="size-4" /></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, 0, 1, 0)} aria-label={te("wider")} title={te("wider")}><span aria-hidden className="text-xs">↔ <Plus className="inline size-3" /></span></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, 0, -1, 0)} aria-label={te("narrower")} title={te("narrower")}><span aria-hidden className="text-xs">↔ <Minus className="inline size-3" /></span></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, 0, 0, 1)} aria-label={te("taller")} title={te("taller")}><span aria-hidden className="text-xs">↕ <Plus className="inline size-3" /></span></Button>
                  <Button variant="outline" className={iconButton} onClick={() => nudge(block.id, 0, 0, 0, -1)} aria-label={te("shorter")} title={te("shorter")}><span aria-hidden className="text-xs">↕ <Minus className="inline size-3" /></span></Button>
                </div>
                <h3 className="text-sm font-semibold">{te("settings")}</h3>
                <BlockSettings block={block} onChange={(patch) => changeSettings(block.id, patch)} />
                <Button variant="outline" className="text-danger" onClick={() => remove(block.id)}>
                  <Trash2 aria-hidden className="size-4" />
                  {te("remove")}
                </Button>
              </>
            )}
          </section>
          <VersionsPanel spaceId={initial.id} currentVersion={baseVersion} busy={saving} onRestore={(v) => void restore(v)} />
        </aside>
      </div>
    </div>
  );
}
