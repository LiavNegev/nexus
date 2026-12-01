// Settings from the environment, checked once at start.

function absolute(name: string, fallback: string): string {
  const value = process.env[name] || fallback;
  if (!/^\/[a-zA-Z0-9/._-]+$/.test(value) || value.includes("..") || value === "/") throw new Error(`${name} must be an absolute folder, got ${value}`);
  return value.replace(/\/+$/, "");
}

function id(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 0 || value > 65535) throw new Error(`${name} must be a uid/gid`);
  return value;
}

const panelProject = process.env.PANEL_COMPOSE_PROJECT || "home-panel";
const containerPrefix = process.env.APPS_CONTAINER_PREFIX ?? "";
if (!/^[a-z0-9-]*$/.test(containerPrefix)) throw new Error("APPS_CONTAINER_PREFIX may hold only a-z, 0-9 and -");

export const config = {
  /** Where apps live; mounted at the same path in this container, since Docker resolves bind paths on the host. */
  appsRoot: absolute("APPS_ROOT", "/opt/panel-apps"),
  panelProject,
  /** Every app is its own Compose project named <panel project>-app-<id>. */
  projectPrefix: `${panelProject}-app-`,
  containerPrefix,
  /** This agent's own image, reused for the throwaway port probe. */
  agentImage: process.env.AGENT_IMAGE || `${panelProject}-agent`,
  mediaUid: id("APPS_MEDIA_UID", 1000),
  mediaGid: id("APPS_MEDIA_GID", 1000),
  tz: process.env.TZ || "Asia/Jerusalem",
};
