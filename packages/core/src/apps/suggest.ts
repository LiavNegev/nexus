import type { AppIcon } from "../app-icons";
import type { AppDefinition, Localized } from "./types";

// What the store shows next to each app: already installed by the panel, already
// running some other way (installed by hand), or available, plus a recommendation
// when something on the server makes it a good fit. Nothing leaves the server.

export type AppState = "installed" | "running-elsewhere" | "available";

export interface AppStoreEntry {
  appId: string;
  state: AppState;
  /** Why it is recommended, when it is. */
  suggestion: Localized | null;
}

export interface ContainerFacts {
  name: string;
  project: string | null;
  icon: AppIcon;
}

export function storeEntries(
  catalog: readonly AppDefinition[],
  containers: readonly ContainerFacts[],
  installedIds: ReadonlySet<string>,
  /** Prefix of the projects the store creates, e.g. "home-panel-app-". */
  storeProjectPrefix: string,
): AppStoreEntry[] {
  const runningSlugs = new Set(containers.flatMap((c) => (c.icon.kind === "icon" ? [c.icon.slug as string] : [])));
  const elsewhere = new Set(
    containers.filter((c) => !c.project?.startsWith(storeProjectPrefix)).flatMap((c) => (c.icon.kind === "icon" ? [c.icon.slug as string] : [])),
  );

  return catalog.map((app) => {
    const state: AppState = installedIds.has(app.id) ? "installed" : elsewhere.has(app.icon) ? "running-elsewhere" : "available";
    const rule = app.suggestWhen;
    const fits =
      rule !== undefined &&
      (rule.running === undefined || rule.running.every((slug) => runningSlugs.has(slug))) &&
      (rule.minContainers === undefined || containers.length >= rule.minContainers);
    return { appId: app.id, state, suggestion: state === "available" && fits ? rule.reason : null };
  });
}
