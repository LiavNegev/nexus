import type { LayoutBlock } from "@panel/core/spaces/grid";

/** What every widget component receives (the registry resolves title, link and permission). */
export interface WidgetProps<T = unknown> {
  block: LayoutBlock;
  title: string;
  /** Link to the module's full page for the same instance. */
  href?: string;
  data: T;
  /** owner / edit / view; primary actions are only offered when it is not "view". */
  permission: "owner" | "edit" | "view" | undefined;
  /** Ask for fresh data after an action. */
  reload: () => void;
}
