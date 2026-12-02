import http from "node:http";
import { allowedDockerPath } from "@panel/core/docker-allowlist";

/**
 * The only process that opens the Docker socket. It forwards the handful of
 * calls on the allow-list and answers 403 to everything else. Request bodies
 * are never forwarded: none of the allowed calls needs one.
 */

const SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";
const PORT = Number(process.env.PORT ?? 2375);
// The dev stack sets this so testing can never stop containers on the live host (ADR-016).
const READ_ONLY = process.env.DOCKER_PROXY_READONLY === "true";

const server = http.createServer((request, response) => {
  const path = allowedDockerPath(request.method, request.url, { readOnly: READ_ONLY });
  if (path === null) {
    console.warn(`[docker-proxy] refused ${request.method} ${request.url}`);
    response.writeHead(403, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ message: "not allowed by the panel's Docker proxy" }));
    return;
  }
  request.resume(); // discard any body

  const upstream = http.request(
    { socketPath: SOCKET, method: request.method, path, headers: { Host: "docker" } },
    (dockerResponse) => {
      response.writeHead(dockerResponse.statusCode ?? 502, dockerResponse.headers);
      dockerResponse.pipe(response);
    },
  );
  upstream.on("error", (error) => {
    console.error(`[docker-proxy] ${request.method} ${path} failed:`, error.message);
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  // A client that stops following logs must not leave the Docker stream open.
  response.on("close", () => upstream.destroy());
  upstream.end();
});

server.listen(PORT, () => console.log(`Docker proxy listening on ${PORT}${READ_ONLY ? " (read-only)" : ""}`));
process.on("SIGTERM", () => {
  server.close();
  process.exit(0);
});
