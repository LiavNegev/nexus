/**
 * The complete list of Docker API calls the panel may make. The socket proxy
 * refuses everything else, so even a compromised web app or worker cannot
 * create, delete or exec into containers, or touch images and volumes. Images can
 * only be inspected, and only by their full id (for update checks).
 */

const ID = "[a-zA-Z0-9][a-zA-Z0-9_.-]*";
const VERSION_PREFIX = /^\/v\d+\.\d+(?=\/)/;

const READ = [
  new RegExp(`^/containers/json$`),
  new RegExp(`^/containers/${ID}/(json|stats|logs)$`),
  /^\/images\/sha256:[a-f0-9]{64}\/json$/,
];
const CONTROL = [new RegExp(`^/containers/${ID}/(start|stop|restart)$`)];

/**
 * Returns the path to forward to Docker, or null when the request is refused.
 * Control calls are forwarded without their query string.
 */
export function allowedDockerPath(
  method: string | undefined,
  url: string | undefined,
  /** Read-only mode (dev stack, ADR-016): start/stop/restart are refused too. */
  options: { readOnly?: boolean } = {},
): string | null {
  if (!method || !url || !url.startsWith("/")) return null;
  const queryStart = url.indexOf("?");
  const rawPath = queryStart === -1 ? url : url.slice(0, queryStart);
  const path = rawPath.replace(VERSION_PREFIX, "");
  // Encoded characters could smuggle a different path past the patterns below.
  if (rawPath.includes("%") || rawPath.includes("..")) return null;

  if (method === "GET" && READ.some((pattern) => pattern.test(path))) return url;
  if (options.readOnly) return null;
  if (method === "POST" && CONTROL.some((pattern) => pattern.test(path))) return rawPath;
  return null;
}
