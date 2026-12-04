/**
 * Which instance of a module a page shows, and what the viewer may do there.
 * Safe for client components (no server imports). The server decides; this only carries
 * the answer to the browser so hooks can add `?instance=` and hide controls.
 */
export interface InstanceView {
  /** The `?instance=` to send with API calls; null = the viewer's own instance. */
  instanceId: string | null;
  access: "owner" | "edit" | "view";
  /** Owner's display name when the instance is someone else's, else null. */
  ownerName: string | null;
  /**
   * Item keys (calendar / task list ids) the viewer may change; null = all of them. Matters only
   * for item-level shares, where one list can be editable and another view-only.
   */
  editableItems: string[] | null;
}

export const OWN_INSTANCE: InstanceView = { instanceId: null, access: "owner", ownerName: null, editableItems: null };

export const canEdit = (view: InstanceView) => view.access !== "view";
/** Whether the viewer may change this one item (a task list or calendar). */
export const canEditItem = (view: InstanceView, itemKey: string) => canEdit(view) && (view.editableItems === null || view.editableItems.includes(itemKey));
/** Whether the viewer may change everything in the instance (e.g. add a task list). */
export const canEditAll = (view: InstanceView) => canEdit(view) && view.editableItems === null;
export const isOwner = (view: InstanceView) => view.access === "owner";

/** Adds `instance=<id>` to an API path (before any #fragment is not needed here). */
export function withInstance(path: string, instanceId: string | null): string {
  if (!instanceId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}instance=${encodeURIComponent(instanceId)}`;
}
