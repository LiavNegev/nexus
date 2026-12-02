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
}

export const OWN_INSTANCE: InstanceView = { instanceId: null, access: "owner", ownerName: null };

export const canEdit = (view: InstanceView) => view.access !== "view";
export const isOwner = (view: InstanceView) => view.access === "owner";

/** Adds `instance=<id>` to an API path (before any #fragment is not needed here). */
export function withInstance(path: string, instanceId: string | null): string {
  if (!instanceId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}instance=${encodeURIComponent(instanceId)}`;
}
