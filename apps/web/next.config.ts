import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Static files bypass the proxy (src/proxy.ts), so they get the header-only protections here.
const staticSecurityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/_next/:path*", headers: staticSecurityHeaders }, { source: "/favicon.ico", headers: staticSecurityHeaders }];
  },
  // The client router keeps prefetched and visited pages for 5 minutes, so moving between screens
  // is instant (components/live-data.tsx preloads every screen and refreshes them every 5 minutes).
  experimental: {
    staleTimes: { dynamic: 300, static: 300 },
  },
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  // Workspace packages are consumed as TypeScript source.
  transpilePackages: ["@panel/core", "@panel/db"],
  serverExternalPackages: ["pg"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
