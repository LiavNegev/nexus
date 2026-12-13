import { schema, type Database } from "@panel/db";
import { getImageRepoDigests, listContainers, type ContainerInfo } from "./docker";
import { compareDigests, fetchRemoteDigest, parseImageRef, type UpdateStatus } from "./image-updates";

const { imageUpdateChecks } = schema;
const CONCURRENCY = 4;

export interface CheckSummary {
  checked: number;
  available: string[];
  /** Containers whose update was not known before this run. */
  newlyAvailable: string[];
  errors: number;
}

async function mapLimited<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);

/**
 * Checks every container's image against its registry and replaces the stored results.
 * One registry request per distinct image reference, one inspect per distinct local image.
 */
export async function checkImageUpdates(db: Database, fetchImpl: typeof fetch = fetch): Promise<CheckSummary> {
  const containers = await listContainers();
  const previous = new Map((await db.select().from(imageUpdateChecks)).map((row) => [row.containerName, row]));

  const imageIds = [...new Set(containers.map((c) => c.imageId))];
  const digests = new Map<string, string[] | Error>();
  await mapLimited(imageIds, CONCURRENCY, async (id) => {
    digests.set(id, await getImageRepoDigests(id).catch((error: unknown) => new Error(message(error))));
  });

  // Images built on the server were never pulled: no registry knows them, so ask none.
  const pulled = containers.filter((c) => {
    const local = digests.get(c.imageId);
    return Array.isArray(local) && local.length > 0;
  });
  const refs = [...new Set(pulled.map((c) => c.image))];
  const remote = new Map<string, string | Error | null>();
  await mapLimited(refs, CONCURRENCY, async (image) => {
    const ref = parseImageRef(image);
    remote.set(image, ref ? await fetchRemoteDigest(ref, fetchImpl).catch((error: unknown) => new Error(message(error))) : null);
  });

  const rows = containers.map((container: ContainerInfo) => {
    const local = digests.get(container.imageId);
    const remoteDigest = remote.get(container.image);
    let status: UpdateStatus = "unknown";
    let digest: string | null = typeof remoteDigest === "string" ? remoteDigest : null;
    let error: string | null = null;
    if (local instanceof Error) error = local.message;
    else if (remoteDigest instanceof Error) error = remoteDigest.message;
    else if (remoteDigest && local) status = compareDigests(local, remoteDigest);
    // A registry hiccup (rate limit, timeout) keeps the last answer for the same local
    // image, so the update is neither forgotten nor announced again on the next good run.
    const before = previous.get(container.name);
    if (error && before && before.imageId === container.imageId && before.image === container.image) {
      status = before.status as UpdateStatus;
      digest = before.remoteDigest;
    }
    return {
      containerName: container.name,
      image: container.image,
      imageId: container.imageId,
      status,
      remoteDigest: digest,
      error,
      checkedAt: new Date(),
    };
  });

  // The whole table is this run's result: containers that are gone lose their row.
  await db.transaction(async (tx) => {
    await tx.delete(imageUpdateChecks);
    if (rows.length > 0) await tx.insert(imageUpdateChecks).values(rows);
  });

  const available = rows.filter((row) => row.status === "available");
  const newlyAvailable = available.filter((row) => {
    const before = previous.get(row.containerName);
    return !(before?.status === "available" && before.remoteDigest === row.remoteDigest);
  });
  return {
    checked: rows.length,
    available: available.map((row) => row.containerName),
    newlyAvailable: newlyAvailable.map((row) => row.containerName),
    errors: rows.filter((row) => row.error).length,
  };
}

/**
 * Container names with an update waiting. A row made for another local image is stale
 * (the container was updated since), so it counts only while the image id still matches.
 */
export async function containersWithUpdates(db: Database, containers: readonly Pick<ContainerInfo, "name" | "imageId">[]): Promise<Set<string>> {
  return new Set((await availableUpdates(db, containers)).keys());
}

/** Like containersWithUpdates, with the digest of the newer image (it tells one update from the next). */
export async function availableUpdates(db: Database, containers: readonly Pick<ContainerInfo, "name" | "imageId">[]): Promise<Map<string, string>> {
  const rows = await db.select().from(imageUpdateChecks);
  const current = new Map(containers.map((c) => [c.name, c.imageId]));
  return new Map(
    rows
      .filter((row) => row.status === "available" && current.get(row.containerName) === row.imageId)
      .map((row) => [row.containerName, row.remoteDigest ?? row.imageId]),
  );
}
