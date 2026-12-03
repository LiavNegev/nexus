import type { Database } from "@panel/db";
import { listInstances, resolveAccess, type ShareableModule } from "../authz";
import { getModule } from "../modules";
import { BRIEF_MODULES, isBriefModule } from "../spaces/grid";
import { calendarBrief } from "./calendar";
import { financeBrief } from "./finance";
import { nutritionBrief } from "./nutrition";
import { printerBrief } from "./printer";
import { serverBrief } from "./server";
import { shoppingBrief } from "./shopping";
import { tasksBrief } from "./tasks";
import { emptyBrief, type Brief, type BriefCaller, type BriefContext, type BriefModule, type BriefTile } from "./types";

export * from "./types";
export { BRIEF_MODULES, isBriefModule };

/**
 * Module briefs for the home page and for spaces (ADR-020). One builder per module on top of the
 * stores the pages already use, behind the same authorisation as widgets. A brief never throws
 * for an integration problem: that becomes status "error" with a reason, so one broken
 * integration cannot take down the page.
 */

/** Menu order (the side menu's groups, in order): the order tiles appear in. */
const MENU_ORDER = ["calendar", "tasks", "finance", "nutrition", "shopping", "server", "apps", "smartHome", "printer"] as const;

/** Modules that opt out of briefs and show a plain link tile. */
const LINK_ONLY = new Set(["smartHome", "apps"]);

type Builder = (db: Database, ctx: BriefContext, href: string) => Promise<Brief>;
const BUILDERS: Record<Exclude<BriefModule, "server">, Builder> = {
  calendar: calendarBrief,
  tasks: tasksBrief,
  shopping: shoppingBrief,
  finance: financeBrief,
  nutrition: nutritionBrief,
  printer: printerBrief,
};

const withInstance = (href: string, instanceId: string | null) => (instanceId ? `${href}?instance=${instanceId}` : href);

/**
 * One module's brief, or null when the caller has no access (or the module has no brief): the
 * route answers 404 and reveals nothing. `instanceId` null = the caller's own instance.
 */
export async function getBrief(db: Database, caller: BriefCaller, module: string, instanceId: string | null, now = new Date()): Promise<Brief | null> {
  if (!isBriefModule(module)) return null;
  const info = getModule(module);
  if (!info) return null;

  // The host is not an instance: admins only, and a stray ?instance= is ignored.
  if (module === "server") {
    if (caller.role !== "admin") return null;
    return guarded("server", info.href, null, () => serverBrief(db));
  }

  const access = await resolveAccess(db, caller.id, module as ShareableModule, instanceId, "view");
  if (!access) return null;
  // The caller's own instance is reported as null, like the tiles do.
  const shownId = access.ownerId === caller.id ? null : access.instanceId;
  return guarded(module, withInstance(info.href, shownId), shownId, () => BUILDERS[module]!(db, { ownerId: access.ownerId, now }, withInstance(info.href, shownId)));
}

async function guarded(module: BriefModule, href: string, instanceId: string | null, build: () => Promise<Brief>): Promise<Brief> {
  try {
    return { ...(await build()), instanceId, href };
  } catch (error) {
    console.warn(`brief ${module} failed:`, error instanceof Error ? error.message : error);
    return emptyBrief(module, href, { instanceId, status: "error", reason: "unavailable" });
  }
}

/** The home page tiles: own modules first, then instances shared with the caller; system modules for admins only. */
export async function listBriefTiles(db: Database, caller: BriefCaller): Promise<BriefTile[]> {
  const { own, shared } = await listInstances(db, caller.id);
  const rank = (module: string) => MENU_ORDER.indexOf(module as (typeof MENU_ORDER)[number]);
  const tile = (module: string, instanceId: string | null, title: string | null, sharedBy: BriefTile["sharedBy"]): BriefTile | null => {
    const info = getModule(module);
    if (!info) return null;
    return {
      module,
      kind: LINK_ONLY.has(module) || !isBriefModule(module) ? "link" : "brief",
      instanceId,
      href: withInstance(info.href, instanceId),
      title,
      sharedBy,
    };
  };

  const ownTiles = MENU_ORDER.flatMap((module) => {
    const info = getModule(module);
    if (!info) return [];
    if (info.kind === "system") return caller.role === "admin" ? [tile(module, null, null, null)] : [];
    const mine = own.find((i) => i.module === module);
    return mine ? [tile(module, null, mine.name, null)] : [];
  });
  const sharedTiles = [...shared]
    .sort((a, b) => rank(a.module) - rank(b.module))
    .map((i) => tile(i.module, i.id, i.name, { id: i.owner.id, name: i.owner.name }));
  return [...ownTiles, ...sharedTiles].filter((t): t is BriefTile => t !== null);
}
