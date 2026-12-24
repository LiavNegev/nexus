import { existsSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.ts";
import { must, run, type RunOptions } from "./exec.ts";
import { envMap, type Labels } from "./parse.ts";

export interface Mount {
  Type: string;
  Name?: string;
  Source: string;
  Destination: string;
  RW: boolean;
}
export interface Container {
  Id: string;
  Name: string;
  /** Id of the image it was created from. */
  Image: string;
  RestartCount: number;
  Config: { Image: string; Env: string[] | null; Labels: Labels; StopTimeout?: number | null };
  HostConfig: { NetworkMode: string; RestartPolicy?: { Name?: string } };
  State: { Status: string; StartedAt: string; ExitCode: number; Health?: { Status: string } | null };
  Mounts: Mount[];
}
export interface Image {
  Id: string;
  RepoDigests: string[] | null;
  Config: { Env: string[] | null; Labels: Labels; Healthcheck?: { StartPeriod?: number; Interval?: number; Timeout?: number; Retries?: number } | null } | null;
}

export const nameOf = (c: Container) => c.Name.replace(/^\//, "");
export const isUp = (c: Container) => ["running", "restarting", "paused"].includes(c.State.Status);

/** `inspect` prints what it found and fails for the rest (removed meanwhile): keep what it found. */
async function inspect<T>(type: "container" | "image", ids: string[]): Promise<T[]> {
  if (ids.length === 0) return [];
  const { stdout } = await run("docker", ["inspect", "--type", type, "--", ...ids]);
  return stdout.trim() ? (JSON.parse(stdout) as T[]) : [];
}

/** Every container this service may see, sorted by name. The output holds secrets: never log it. */
export async function listContainers(config: Pick<Config, "onlyContainers">): Promise<Container[]> {
  const ids = (await must("docker", ["ps", "--all", "--no-trunc", "--quiet"])).split("\n").filter(Boolean);
  const all = await inspect<Container>("container", ids);
  return all.filter((c) => config.onlyContainers === null || nameOf(c).startsWith(config.onlyContainers)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}

export const inspectContainer = async (id: string) => (await inspect<Container>("container", [id]))[0] ?? null;
export const inspectImages = (ids: string[]) => inspect<Image>("image", [...new Set(ids)]);
export const inspectImage = async (id: string) => (await inspectImages([id]))[0] ?? null;

export interface ComposeRef {
  project: string;
  service: string;
  files: string[];
  workdir: string;
  envFiles: string[];
}

/** Which Compose files a container came from, by the labels Compose leaves. null = not from Compose. */
export function composeRef(labels: Labels): ComposeRef | null {
  const get = (key: string) => labels?.[`com.docker.compose.${key}`] ?? "";
  const list = (value: string) => value.split(",").filter(Boolean);
  const project = get("project");
  const service = get("service");
  const files = list(get("project.config_files"));
  const workdir = get("project.working_dir");
  if (get("oneoff").toLowerCase() === "true") return null;
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(service)) return null;
  if (files.length === 0 || !path.isAbsolute(workdir)) return null;
  return { project, service, files, workdir, envFiles: list(get("project.environment_file")) };
}

export const composeFilesExist = (ref: ComposeRef) => [...ref.files, ref.workdir, ...ref.envFiles].every((f) => path.isAbsolute(f) && existsSync(f));

export function compose(ref: ComposeRef, args: string[], options: RunOptions = {}) {
  const base = ["compose", "--project-name", ref.project, "--project-directory", ref.workdir];
  for (const file of ref.files) base.push("--file", file);
  for (const file of ref.envFiles) base.push("--env-file", file);
  return run("docker", [...base, ...args], { cwd: ref.workdir, timeoutMs: 60_000, ...options });
}

/** Values that must never reach a log: everything in the environment that looks like a secret. */
export function secretsOf(env: readonly string[] | null | undefined): string[] {
  return [...envMap(env)].filter(([key]) => /pass|secret|token|key|auth|credential|dsn|url|uri|salt|private/i.test(key)).map(([, value]) => value);
}
