import { listInstances } from "@panel/core/authz";
import { getSpace } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { SpaceEditor } from "./space-editor";

export default async function EditSpacePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const user = await requireUser();
  const db = getDb();
  const space = await getSpace(db, user.id, (await params).spaceId);
  if (!space) notFound();
  // The same lists GET /instances returns: the user's own instances plus the ones shared with them.
  const instances = await listInstances(db, user.id);
  return <SpaceEditor initial={space} instances={[...instances.own, ...instances.shared]} isAdmin={user.role === "admin"} />;
}
