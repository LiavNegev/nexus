import { resolveAccess } from "@panel/core/authz";
import { getConnection } from "@panel/core/home-assistant/store";
import { getDb } from "@panel/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { SmartHomeApp } from "./smart-home-app";

export const metadata: Metadata = { title: "Smart home" };

export default async function SmartHomePage({ searchParams }: { searchParams: Promise<{ instance?: string | string[] }> }) {
  const user = await requireUser();
  const raw = (await searchParams).instance;
  const instance = typeof raw === "string" && raw ? raw : null;
  // ?instance=<id> opens a home shared with this user; no access is a 404, like the API.
  const access = await resolveAccess(getDb(), user.id, "smartHome", instance, "view");
  if (!access) notFound();
  const connection = await getConnection(getDb(), access.ownerId);
  return <SmartHomeApp instance={instance} access={access.access} initialConnection={connection} />;
}
