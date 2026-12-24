import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { callHost, HostUnavailableError } from "./server-host";

let dir: string;
let server: Server | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "nexus-host-client-"));
  process.env.NEXUS_HOST_SOCKET = path.join(dir, "s.sock");
});
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
  server = undefined;
  delete process.env.NEXUS_HOST_SOCKET;
  rmSync(dir, { recursive: true, force: true });
});
const serve = (handler: RequestListener) => new Promise<void>((resolve) => (server = createServer(handler)).listen(process.env.NEXUS_HOST_SOCKET, resolve));

it("no service: unavailable", async () => {
  await expect(callHost("GET", ["updates"])).rejects.toBeInstanceOf(HostUnavailableError);
});

it("passes answers on and encodes names, so one cannot reach another action", async () => {
  await serve((request, response) => {
    response.statusCode = 409;
    response.end(JSON.stringify({ method: request.method, url: request.url }));
  });
  expect(await callHost("POST", ["updates", "containers", "../../power/reboot?x"], { body: {} })).toEqual({
    status: 409,
    body: { method: "POST", url: "/updates/containers/..%2F..%2Fpower%2Freboot%3Fx" },
  });
});

it("silence, broken JSON and 500 all count as unavailable", async () => {
  await serve((request, response) => {
    if (request.url === "/text") response.end("<html>");
    else if (request.url === "/500") response.writeHead(500).end("{}");
  });
  for (const segment of ["silent", "text", "500"]) await expect(callHost("GET", [segment], { timeoutMs: 200 }), segment).rejects.toBeInstanceOf(HostUnavailableError);
});
