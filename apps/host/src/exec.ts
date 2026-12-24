import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Config } from "./config.ts";
import type { JobLog } from "./jobs.ts";

// The only place that starts programs. Always an argument array and never a shell, so a name can
// not turn into a command. Callers put values after a fixed option or `--`.

export const isRoot = () => process.getuid?.() === 0;

/**
 * A small fixed environment. Compose files read variables from the environment, so whatever the
 * service itself was started with must not leak into them (it would also change the config hash).
 */
export const baseEnv = (): Record<string, string> => ({
  PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
  HOME: process.env.HOME ?? "/root",
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
});

export interface RunOptions {
  env?: Record<string, string>;
  cwd?: string;
  timeoutMs?: number;
  /** Copies output to the job log, line by line. */
  log?: JobLog;
  /** Gets raw stdout instead of it being collected. */
  onStdout?: (chunk: Buffer) => void | Promise<void>;
  maxBytes?: number;
}
export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a program and waits. Rejects only when it cannot start, times out or says too much. */
export function run(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const maxBytes = options.maxBytes ?? 32 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...baseEnv(), ...options.env }, cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"], shell: false });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failure: Error | null = null;
    const stop = (error: Error) => {
      failure ??= error;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => stop(new Error(`${command} took longer than ${Math.round((options.timeoutMs ?? 60_000) / 1000)} s`)), options.timeoutMs ?? 60_000);
    const collect = (list: Buffer[]) => (chunk: Buffer) => {
      // Streamed output is already in the log: keep only its end, for error messages.
      size += chunk.length;
      list.push(chunk);
      if (options.log) {
        options.log.write(chunk);
        while (list.length > 200) list.shift();
      } else if (size > maxBytes) stop(new Error(`${command} printed too much`));
    };
    if (options.onStdout) {
      const sink = options.onStdout;
      child.stdout.on("data", (chunk: Buffer) => {
        child.stdout.pause();
        Promise.resolve()
          .then(() => sink(chunk))
          .then(() => child.stdout.resume(), (error: unknown) => {
            child.stdout.resume();
            stop(error instanceof Error ? error : new Error(String(error)));
          });
      });
    } else child.stdout.on("data", collect(out));
    child.stderr.on("data", collect(err));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      options.log?.flush();
      if (failure) reject(failure);
      else resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") });
    });
  });
}

/** Like run, but a non-zero exit code is an error. The message holds the command name, not its output. */
export async function must(command: string, args: string[], options: RunOptions = {}): Promise<string> {
  const result = await run(command, args, options);
  if (result.code !== 0) throw new Error(`${command} ${args[0] ?? ""} failed (exit code ${result.code})`);
  return result.stdout;
}

/** Home folder of an account, from /etc/passwd. */
function homeOf(user: string): string {
  const line = readFileSync("/etc/passwd", "utf8").split("\n").find((l) => l.startsWith(`${user}:`));
  const home = line?.split(":")[5];
  if (!home) throw new Error(`no such account: ${user}`);
  return home;
}

/** Runs something from the live checkout as its owner: root never executes code from the repository. */
export function runAsOwner(config: Config, command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  if (!config.liveDir || !config.liveOwner) throw new Error("no live checkout configured");
  const env = { HOME: homeOf(config.liveOwner), USER: config.liveOwner, LOGNAME: config.liveOwner, GIT_TERMINAL_PROMPT: "0", ...options.env };
  const all = { cwd: config.liveDir, ...options, env };
  if (isRoot()) return run("runuser", ["-u", config.liveOwner, "--", command, ...args], all);
  return run(command, args, all);
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
