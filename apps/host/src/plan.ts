import type { Config } from "./config.ts";
import { compose, composeFilesExist, composeRef, inspectImages, isUp, listContainers, nameOf, type ComposeRef, type Container, type Image } from "./docker.ts";
import { dependentsOf, freeBytes, planMounts, type BackupMount } from "./mounts.ts";
import { databaseInfo, imageVersion, parseImageRef, sameDatabaseMajor } from "./parse.ts";
import type { BlockReason, ContainerUpdate, ContainerUpdatePlan, UpdateStatus, Warning } from "./types.ts";

/** What the last check learned about an image name, kept on disk. */
export interface CachedImage {
  digest: string | null;
  version: string | null;
  /** Variables and labels of the new image that tell its database version. */
  env: string[];
  labels: Record<string, string>;
  error: string | null;
}
export type ImageCache = Record<string, CachedImage>;

export function blockReason(c: Container, image: Image | undefined, all: readonly Container[], cached: CachedImage | undefined, panelProject: string): BlockReason | null {
  const project = c.Config.Labels?.["com.docker.compose.project"];
  if (project === panelProject) return "own_stack";
  if (project?.startsWith(`${panelProject}-app-`)) return "store_app";
  const ref = composeRef(c.Config.Labels);
  if (!ref) return "not_compose";
  // Compose puts these labels on containers, never on images. An image that brings its own could name a
  // Compose file inside its data folder, which root would then run.
  if (["project.config_files", "project.working_dir", "project.environment_file"].some((key) => image?.Config?.Labels?.[`com.docker.compose.${key}`] !== undefined)) return "not_compose";
  // Several copies of one service cannot be updated one by one.
  const copies = all.filter((o) => o.Config.Labels?.["com.docker.compose.project"] === ref.project && o.Config.Labels["com.docker.compose.service"] === ref.service && composeRef(o.Config.Labels));
  if (copies.length > 1) return "not_compose";
  // A container on this one's network that Compose does not know could not be put back on it.
  if (dependentsOf(c, all).some((d) => !composeRef(d.Config.Labels))) return "not_compose";
  if (!composeFilesExist(ref)) return "compose_missing";
  if (c.Config.Image.includes("@")) return "pinned_digest";
  if (!image?.RepoDigests?.length || !parseImageRef(c.Config.Image)) return "local_image";
  if (cached?.digest && !isCurrent(image, cached.digest) && !sameDatabaseMajor(facts(c, image), { ref: c.Config.Image, env: cached.env, labels: cached.labels })) return "database_major";
  return null;
}

const isCurrent = (image: Image, digest: string) => (image.RepoDigests ?? []).some((entry) => entry.endsWith(`@${digest}`));
const facts = (c: Container, image: Image) => ({ ref: c.Config.Image, env: image.Config?.Env, labels: image.Config?.Labels });

export function describe(c: Container, image: Image | undefined, all: readonly Container[], cache: ImageCache, panelProject: string): ContainerUpdate {
  const cached = cache[c.Config.Image];
  const blocked = blockReason(c, image, all, cached, panelProject);
  let status: UpdateStatus = "unknown";
  if (image?.RepoDigests?.length && cached?.digest) status = isCurrent(image, cached.digest) ? "current" : "available";
  const current = imageVersion(image?.Config?.Labels, image?.RepoDigests?.[0] ?? c.Image);
  return {
    name: nameOf(c),
    project: c.Config.Labels?.["com.docker.compose.project"] ?? null,
    image: c.Config.Image,
    status,
    currentVersion: current,
    newVersion: status === "available" ? cached!.version : null,
    blocked,
    warnings: dependentsOf(c, all).length > 0 ? ["restarts_dependents"] : [],
  };
}

export async function describeAll(config: Config, cache: ImageCache): Promise<ContainerUpdate[]> {
  const all = await listContainers(config);
  const images = new Map((await inspectImages(all.map((c) => c.Image))).map((i) => [i.Id, i]));
  return all.map((c) => describe(c, images.get(c.Image), all, cache, config.panelProject));
}

/** Everything an update needs to know; `plan` is the part shown to the person. */
export interface FullPlan {
  plan: ContainerUpdatePlan;
  own: Container;
  image: Image | undefined;
  /** null when blocked. */
  compose: ComposeRef | null;
  /** Image name in the Compose file now (it may have been edited since). */
  ref: string;
  mounts: BackupMount[];
  dependents: Container[];
}

export async function planContainer(config: Config, cache: ImageCache, name: string): Promise<FullPlan | null> {
  const all = await listContainers(config);
  const own = all.find((c) => nameOf(c) === name);
  if (!own) return null;
  const image = (await inspectImages([own.Image]))[0];
  const container = describe(own, image, all, cache, config.panelProject);
  const mounts = await planMounts(own, all, config.backupLimitBytes);
  const dependents = dependentsOf(own, all);
  const composed = container.blocked === null || container.blocked === "database_major" ? composeRef(own.Config.Labels) : null;

  const warnings = new Set<Warning>(container.warnings);
  if (mounts.some((m) => m.reason === "too_large" || m.reason === "shared")) warnings.add("backup_incomplete");
  let ref = own.Config.Image;
  if (composed) {
    const service = await composeService(composed);
    if (!service || service.hash !== own.Config.Labels?.["com.docker.compose.config-hash"]) warnings.add("compose_changed");
    if (service && service.image !== ref) {
      ref = service.image;
      // The file now names another image. Ones that cannot be pulled are not for this button.
      if (container.blocked === null && !parseImageRef(ref)) container.blocked = ref.includes("@") ? "pinned_digest" : "local_image";
    }
  }
  container.warnings = [...warnings];
  return {
    plan: {
      container,
      mounts: mounts.map(({ source, destination, bytes, backedUp, reason }) => ({ source, destination, bytes, backedUp, reason })),
      backupBytes: mounts.reduce((sum, m) => sum + (m.backedUp ? (m.bytes ?? 0) : 0), 0),
      freeBytes: freeBytes(config.backupDir),
      healthCheck: Boolean(own.State.Health),
      databaseDump: canDump(own, image),
    },
    own, image, compose: composed, ref, mounts, dependents,
  };
}

/** A logical dump needs the database to be running. */
export const canDump = (own: Container, image: Image | undefined) =>
  isUp(own) && databaseInfo({ ref: own.Config.Image, env: image?.Config?.Env ?? own.Config.Env, labels: image?.Config?.Labels })?.engine === "postgres";

/** Image name and config hash of a service as the Compose files say now; null when they do not parse. */
export async function composeService(ref: ComposeRef): Promise<{ image: string; hash: string } | null> {
  const [hash, config] = await Promise.all([compose(ref, ["config", "--hash", ref.service]), compose(ref, ["config", "--format", "json", "--", ref.service])]);
  if (hash.code !== 0 || config.code !== 0) return null;
  // Holds passwords from .env: only the image name leaves this function.
  const image = (JSON.parse(config.stdout) as { services?: Record<string, { image?: string }> }).services?.[ref.service]?.image;
  const value = hash.stdout.split("\n").map((l) => l.trim().split(/\s+/)).find((l) => l[0] === ref.service)?.[1];
  return image && value ? { image, hash: value } : null;
}
