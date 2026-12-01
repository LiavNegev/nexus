import { spawn } from "node:child_process";

// Runs the docker CLI with an argument list, never through a shell, so nothing
// in a value can become a second command.

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class CommandError extends Error {
  constructor(
    message: string,
    readonly result: RunResult,
  ) {
    super(message);
  }
}

const ENV = {
  PATH: "/usr/local/bin:/usr/bin:/bin",
  // The root filesystem is read-only; the CLI keeps its config in /tmp.
  HOME: "/tmp",
  DOCKER_CONFIG: "/tmp/docker",
};

export function docker(args: string[], options: { timeoutMs?: number; onOutput?: (text: string) => void } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { env: ENV, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs ?? 15 * 60 * 1000);
    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      options.onOutput?.(text);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      options.onOutput?.(text);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** Like docker(), but throws when the command fails. */
export async function dockerOk(args: string[], options?: Parameters<typeof docker>[1]): Promise<RunResult> {
  const result = await docker(args, options);
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout).trim().split("\n").slice(-5).join("\n");
    throw new CommandError(`docker ${args.slice(0, 6).join(" ")} failed (${result.code}): ${detail}`, result);
  }
  return result;
}
