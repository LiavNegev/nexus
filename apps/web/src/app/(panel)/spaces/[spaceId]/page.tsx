import { getSpace } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { SpaceView } from "./space-view";

export default async function SpacePage({ params }: { params: Promise<{ spaceId: string }> }) {
  const user = await requireUser();
  const space = await getSpace(getDb(), user.id, (await params).spaceId);
  if (!space) notFound();
  return <SpaceView space={space} />;
}
