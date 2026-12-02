"use client";

import type { LayoutBlock } from "@panel/core/spaces/grid";
import { isBlockType, moduleForBlock, type BlockType } from "@panel/core/spaces/grid";
import type { WidgetData } from "@panel/core/spaces/widgets";
import { Component, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { getModule } from "@panel/core/modules";
import { CalendarWidget } from "./calendar-widget";
import { FinanceWidget } from "./finance-widget";
import { HeadingWidget } from "./heading-widget";
import { NutritionWidget } from "./nutrition-widget";
import { PrinterWidget } from "./printer-widget";
import { ServerWidget } from "./server-widget";
import { EntityWidget, RoomWidget } from "./smart-home-widgets";
import { ShoppingWidget } from "./shopping-widget";
import type { WidgetProps } from "./types";
import { WidgetFrame, WidgetPlaceholder } from "./widget-frame";

/** "shopping.list" → "shoppingList": next-intl treats dots in keys as nesting. */
export const typeKey = (type: string) => type.replace(/\.(.)/g, (_m, c: string) => c.toUpperCase());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const COMPONENTS: Partial<Record<BlockType, (props: WidgetProps<any>) => ReactNode>> = {
  "shopping.list": ShoppingWidget,
  "calendar.agenda": CalendarWidget,
  "smartHome.room": RoomWidget,
  "smartHome.entity": EntityWidget,
  "printer.status": PrinterWidget,
  "nutrition.today": NutritionWidget,
  "finance.summary": FinanceWidget,
  "server.stats": ServerWidget,
};

/** Catches a widget that chokes on unexpected data, so one block never takes the page down. */
class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function widgetTitle(t: ReturnType<typeof useTranslations>, block: LayoutBlock): string {
  return block.title || (isBlockType(block.type) ? t(`types.${typeKey(block.type)}`) : t("unsupported"));
}

/** The module page a widget links to, for the block's own instance. */
export function widgetHref(block: LayoutBlock): string | undefined {
  const moduleId = moduleForBlock(block.type);
  if (block.type === "server.stats") return "/server";
  const info = moduleId ? getModule(moduleId) : undefined;
  if (!info || !block.source) return undefined;
  return `${info.href}?instance=${encodeURIComponent(block.source.instanceId)}`;
}

/** Renders one block from its data. Unknown type, error or missing data → a neutral card. */
export function Widget({ block, result, reload }: { block: LayoutBlock; result: WidgetData | undefined; reload: () => void }) {
  const t = useTranslations("widgets");
  const title = widgetTitle(t, block);
  const placeholder = (kind: "noAccess" | "unavailable" | "unsupported" | "loading") => <WidgetPlaceholder title={title} kind={kind} />;

  if (block.type === "heading") {
    const text = typeof block.config?.text === "string" ? block.config.text : "";
    return <HeadingWidget text={text} />;
  }
  if (!isBlockType(block.type) || !COMPONENTS[block.type]) {
    if (block.type === "tasks.list" && result?.error !== "not_found") {
      return (
        <WidgetFrame title={title}>
          <p className="text-muted">{t("tasks.soon")}</p>
        </WidgetFrame>
      );
    }
    return result?.error === "not_found" ? placeholder("noAccess") : placeholder("unsupported");
  }
  if (!result) return placeholder("loading");
  if (result.error === "not_found") return placeholder("noAccess");
  if (result.error === "unsupported") return placeholder("unsupported");
  if (result.error || result.data === undefined) return placeholder("unavailable");

  const Component = COMPONENTS[block.type]!;
  return (
    <Boundary fallback={placeholder("unavailable")}>
      <Component block={block} title={title} href={widgetHref(block)} data={result.data} permission={result.permission} reload={reload} />
    </Boundary>
  );
}
