import "server-only";
import { resolveAccess, type InstanceAccess, type InstanceModule } from "@panel/core/authz";
import { getUser } from "@panel/core/users";
import { getDb } from "@panel/db";
import { notFound } from "next/navigation";
import type { InstanceView } from "./instance";
import { requireUser, type SessionUser } from "./session";

export interface ModulePageContext {
  user: SessionUser;
  access: InstanceAccess;
  view: InstanceView;
}

/**
 * For pages of shareable modules that read data on the server: same rule as withModule()
 * for API routes. Reads `?instance=`; no access = the 404 page.
 */
export async function requireModulePage(module: InstanceModule, instance: string | undefined): Promise<ModulePageContext> {
  const user = await requireUser();
  const db = getDb();
  const access = await resolveAccess(db, user.id, module, instance, "view");
  if (!access) notFound();
  const owner = access.access === "owner" ? null : await getUser(db, access.ownerId);
  const view: InstanceView = {
    instanceId: instance ? access.instanceId : null,
    access: access.access,
    ownerName: owner?.name ?? null,
    editableItems: access.base === "owner" || access.base === "edit" ? null : Object.entries(access.items).filter(([, p]) => p === "edit").map(([key]) => key),
  };
  return { user, access, view };
}
