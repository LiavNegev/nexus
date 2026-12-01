import "server-only";
import type { AppIconSlug } from "@panel/core/app-icons";
import { CATALOG } from "@panel/core/apps/catalog";
import { activeJobs, lastJob, listInstalls, type InstallView, type JobView } from "@panel/core/apps/store";
import { storeEntries, type AppState } from "@panel/core/apps/suggest";
import type { AppCategory, FieldDef, Localized } from "@panel/core/apps/types";
import { listContainers } from "@panel/core/docker";
import { containersWithUpdates } from "@panel/core/image-updates-store";
import { getDb } from "@panel/db";
import { NextResponse } from "next/server";
import type { FreshAuthResult } from "./fresh-auth";

/** One app as the store screens show it. No functions, no secrets. */
export interface StoreApp {
  id: string;
  name: string;
  tagline: Localized;
  description: Localized;
  notes: Localized | null;
  category: AppCategory;
  icon: AppIconSlug;
  homepage: string;
  featured: boolean;
  memoryMb: number;
  defaultWebPort: number;
  /** The app needs exactly its default port; the install form offers no choice. */
  webPortFixed: boolean;
  fields: FieldDef[];
  state: AppState;
  suggestion: Localized | null;
  install: InstallView | null;
  /** The running or queued job, or the last one. */
  job: JobView | null;
  /** A newer image waits for one of its containers: "update" pulls it. */
  updateAvailable: boolean;
}

export interface StoreOverview {
  apps: StoreApp[];
  /** False when the Docker API could not be read: recommendations are then missing. */
  dockerOk: boolean;
}

const projectPrefix = () => `${process.env.PANEL_COMPOSE_PROJECT ?? "home-panel"}-app-`;

export async function getStoreOverview(): Promise<StoreOverview> {
  const db = getDb();
  const [installs, active, containers] = await Promise.all([
    listInstalls(db),
    activeJobs(db),
    listContainers().then(
      (list) => ({ ok: true as const, list }),
      () => ({ ok: false as const, list: [] }),
    ),
  ]);
  const installed = new Map(installs.map((install) => [install.appId, install]));
  const entries = new Map(storeEntries(CATALOG, containers.list, new Set(installed.keys()), projectPrefix()).map((entry) => [entry.appId, entry]));
  const jobs = new Map(active.map((job) => [job.appId, job]));
  const updates = await containersWithUpdates(db, containers.list).catch(() => new Set<string>());
  const appsWithUpdates = new Set(containers.list.filter((c) => c.storeApp && updates.has(c.name)).map((c) => c.storeApp!));
  // The last job of an installed app shows why it failed, if it did.
  for (const install of installs) {
    if (!jobs.has(install.appId)) {
      const job = await lastJob(db, install.appId);
      if (job) jobs.set(install.appId, job);
    }
  }

  return {
    dockerOk: containers.ok,
    apps: CATALOG.map((app) => ({
      id: app.id,
      name: app.name,
      tagline: app.tagline,
      description: app.description,
      notes: app.notes ?? null,
      category: app.category,
      icon: app.icon,
      homepage: app.homepage,
      featured: app.featured ?? false,
      memoryMb: app.memoryMb,
      defaultWebPort: app.ports.find((port) => port.name === "web")!.default,
      webPortFixed: app.ports.find((port) => port.name === "web")!.fixed === true,
      fields: app.fields ?? [],
      state: entries.get(app.id)!.state,
      suggestion: entries.get(app.id)!.suggestion,
      install: installed.get(app.id) ?? null,
      job: jobs.get(app.id) ?? null,
      updateAvailable: installed.has(app.id) && appsWithUpdates.has(app.id),
    })),
  };
}

export const appsError = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** The answer for a failed password check. */
export function freshAuthError(result: Exclude<FreshAuthResult, "ok">): Response {
  return result === "locked" ? appsError("too_many_attempts", 429) : appsError("wrong_password", 403);
}
