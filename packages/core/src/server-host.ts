import { request } from "node:http";
import type { components } from "./api/openapi.gen";

/**
 * Client of the host service `nexus-host` (apps/host, ADR-028), over its Unix socket. The service
 * checks everything again itself; this side only decides who may ask (admins) and writes the audit log.
 */

type Schemas = components["schemas"];
export type ServerUpdates = Schemas["ServerUpdates"];
export type ServerJob = Schemas["ServerJob"];

const socketPath = () => process.env.NEXUS_HOST_SOCKET ?? "/run/nexus-host/nexus-host.sock";
const MAX_ANSWER = 8 * 1024 * 1024;

/** Not installed, not running, too slow, or not speaking our language. */
export class HostUnavailableError extends Error {}

export interface HostAnswer {
  status: number;
  body: unknown;
}

/** `segments` are encoded here, so a name can never change which action is asked for. */
export function callHost(method: "GET" | "POST", segments: readonly string[], options: { body?: unknown; query?: Record<string, string>; timeoutMs?: number } = {}): Promise<HostAnswer> {
  const query = options.query ? `?${new URLSearchParams(options.query)}` : "";
  const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const unavailable = (reason: unknown) => reject(new HostUnavailableError(String(reason)));
    const call = request(
      {
        socketPath: socketPath(),
        method,
        path: `/${segments.map(encodeURIComponent).join("/")}${query}`,
        headers: payload === undefined ? { "Content-Length": "0" } : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        // Overall limit, not only for a silent connection.
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER) call.destroy(new Error("answer too large"));
          else chunks.push(chunk);
        });
        response.on("error", unavailable);
        response.on("end", () => {
          try {
            const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const status = response.statusCode ?? 500;
            if (status >= 500) unavailable(`the host service answered ${status}`);
            else resolve({ status, body });
          } catch (error) {
            unavailable(error);
          }
        });
      },
    );
    call.on("error", unavailable);
    call.end(payload);
  });
}

/** What the page shows when the service is not there. */
export const NO_HOST: ServerUpdates = {
  host: { available: false, version: null, dryRun: false },
  checkedAt: null,
  containers: [],
  components: [],
  debian: null,
  activeJob: null,
};
