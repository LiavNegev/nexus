import { listSpaces } from "@panel/core/spaces/store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { SpacesList } from "./spaces-list";

export const metadata: Metadata = { title: "Spaces" };

export default async function SpacesPage() {
  const user = await requireUser();
  return <SpacesList initial={await listSpaces(getDb(), user.id)} />;
}
