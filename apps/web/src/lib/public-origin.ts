import "server-only";

/**
 * The addresses the panel is reached at: its main address first, then the extra trusted
 * origins. docker-compose hands PANEL_URL to the web container as BETTER_AUTH_URL.
 */
export function panelOrigins(): string[] {
  const values = [process.env.BETTER_AUTH_URL || process.env.PANEL_URL || "", ...(process.env.PANEL_TRUSTED_ORIGINS ?? "").split(",")];
  const origins: string[] = [];
  for (const value of values) {
    try {
      if (value.trim()) origins.push(new URL(value.trim()).origin);
    } catch {
      // A malformed entry is skipped.
    }
  }
  return [...new Set(origins)];
}

/**
 * The address the browser used to reach this request. Behind tailscale serve the server
 * itself listens on 0.0.0.0, which is what `request.url` reports, so redirects built from
 * it send the browser nowhere. The Host (or X-Forwarded-Host) header is used instead, but
 * only when it names one of the panel's own addresses; otherwise the main address.
 */
export function publicOrigin(request: Request): string {
  const allowed = panelOrigins();
  const headers = request.headers;
  const first = (name: string) => (headers.get(name) ?? "").split(",")[0]!.trim();
  const forwardedProto = first("x-forwarded-proto");
  for (const host of [first("x-forwarded-host"), first("host")].filter(Boolean)) {
    for (const proto of [forwardedProto, "https", "http"].filter(Boolean)) {
      try {
        const origin = new URL(`${proto}://${host}`).origin;
        if (allowed.includes(origin)) return origin;
      } catch {
        // Not a valid host; try the next guess, then fall back.
      }
    }
  }
  return allowed[0] ?? new URL(request.url).origin;
}
