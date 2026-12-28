import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "@panel/db";
import { resolveAccess, type InstanceAccess, type Need, type InstanceModule } from "@panel/core/authz";
import { getAuth } from "./auth";

export type UserRole = "admin" | "member";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  locale: "he" | "en" | null;
  theme: "system" | "light" | "dark";
  username: string | null;
  timeFormat: "24h" | "12h";
  dateFormat: "dmy" | "mdy" | "ymd";
  weekStart: "sunday" | "monday";
  createdAt: string;
}

/** Current user, or null. Deduplicated within one request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const u = session.user as typeof session.user & { role?: string; locale?: string | null; theme?: string; username?: string | null; timeFormat?: string; dateFormat?: string; weekStart?: string };
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role === "admin" ? "admin" : "member",
    locale: u.locale === "he" || u.locale === "en" ? u.locale : null,
    theme: u.theme === "light" || u.theme === "dark" ? u.theme : "system",
    username: u.username ?? null,
    timeFormat: u.timeFormat === "12h" ? "12h" : "24h",
    dateFormat: u.dateFormat === "mdy" || u.dateFormat === "ymd" ? u.dateFormat : "dmy",
    weekStart: u.weekStart === "monday" ? "monday" : "sunday",
    createdAt: new Date(u.createdAt).toISOString(),
  };
});

/** The session behind this request (cookie or bearer), for what must end with it. */
export async function getSessionId(): Promise<string | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  return session?.session.id ?? null;
}

/** For pages and layouts: redirects to the login page when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For API routes: runs the handler with the user, or answers 401. */
export async function withUser(handler: (user: SessionUser) => Promise<Response>): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return handler(user);
}

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });

/** For pages of system modules (server, apps, admin): members get a 404 page. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") {
    const { notFound: notFoundPage } = await import("next/navigation");
    notFoundPage();
  }
  return user;
}

/**
 * For API routes of system modules (server, apps, admin). Non-admins get 404, the same
 * answer as a route that does not exist, so members learn nothing about these endpoints.
 */
export async function withAdmin(handler: (user: SessionUser) => Promise<Response>): Promise<Response> {
  return withUser(async (user) => (user.role === "admin" ? handler(user) : notFound()));
}

/**
 * For every /server route (ADR-028). Members get an explicit 403 here instead of withAdmin's 404:
 * the owner asked for a refusal that is visible as one.
 */
export async function withServerAdmin(handler: (user: SessionUser) => Promise<Response>): Promise<Response> {
  return withUser(async (user) => (user.role === "admin" ? handler(user) : NextResponse.json({ error: "forbidden" }, { status: 403 })));
}

export interface ModuleContext {
  user: SessionUser;
  /** `access.ownerId` is whose data to read/write; `access.access` is owner/edit/view. */
  access: InstanceAccess;
}

/**
 * For API routes of shareable modules. Reads `?instance=<uuid>` from the request URL
 * (omitted = the caller's own instance) and checks `need` through packages/core/src/authz.ts.
 * Pass `ctx.access.ownerId` — never `ctx.user.id` — to the module's store functions.
 *
 * Use "view" for reads, "edit" for data changes, "owner" for credentials, connecting or
 * disconnecting accounts, and sharing. No access → 404.
 */
export async function withModule(
  request: Request,
  module: InstanceModule,
  need: Need,
  handler: (ctx: ModuleContext) => Promise<Response>,
): Promise<Response> {
  return withUser(async (user) => {
    const instanceId = new URL(request.url).searchParams.get("instance");
    const access = await resolveAccess(getDb(), user.id, module, instanceId, need);
    if (!access) return notFound();
    return handler({ user, access });
  });
}
