import { apkStream, readLatestRelease } from "@panel/core/mobile-release";
import { jsonError } from "@/lib/http";

/** Public by contract: serves the signed APK; the app checks its sha256 from /mobile/app before installing. */
export async function GET() {
  const release = await readLatestRelease();
  if (!release) return jsonError("not_found", 404);
  return new Response(apkStream(release.path), {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      // Next's proxy layer may still answer chunked and drop this; the app knows the size from /mobile/app anyway.
      "Content-Length": String(release.size),
      "Content-Disposition": 'attachment; filename="nexus.apk"',
      "Cache-Control": "no-store",
    },
  });
}
