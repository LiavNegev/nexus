import { schema } from "@panel/db";
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from "@panel/db/testing";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey } from "../crypto";
import type { HaState } from "../home-assistant/client";
import { deleteConnection, saveConnection } from "../home-assistant/store";
import { P, printerStates } from "./fixtures.testutil";
import { discoverForOwner, getCameraSnapshot, getPrinterStatus, runPrinterAction, savePrinterSettings } from "./store";

// Needs a real Postgres (TEST_DATABASE_URL). Skipped otherwise; CI always sets it.
const suite = testDatabaseUrl ? describe : describe.skip;

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const TOKEN = "printer-test-token-aaaaaaaaaaaa";

/** Minimal HA: /api/, /api/config, states, services (recorded), camera_proxy. */
class MiniHa {
  states: HaState[] = [];
  calls: Array<{ path: string; body: unknown }> = [];
  cameraRequests = 0;
  private server!: Server;
  url = "";
  async start() {
    this.server = createServer(async (req, res) => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, {});
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/api/") return json(200, {});
      if (url.pathname === "/api/config") return json(200, { version: "2026.1.0" });
      if (url.pathname === "/api/states") return json(200, this.states);
      if (req.method === "POST" && url.pathname.startsWith("/api/services/")) {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        this.calls.push({ path: url.pathname, body: JSON.parse(raw || "{}") });
        return json(200, []);
      }
      if (url.pathname.startsWith("/api/camera_proxy/")) {
        this.cameraRequests += 1;
        res.writeHead(200, { "content-type": "image/jpeg" });
        return res.end(Buffer.from(JPEG));
      }
      return json(404, {});
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop() {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

suite("printer store (real database, fake HA)", () => {
  let t: TestDatabase;
  let ha: MiniHa;
  const owner = "printer-owner";
  const previousKey = process.env.APP_ENCRYPTION_KEY;

  beforeAll(async () => {
    process.env.APP_ENCRYPTION_KEY = generateKey();
    t = await createTestDatabase();
    await t.db.insert(schema.user).values({ id: owner, name: owner, email: "printer-owner@example.test" });
  }, 60_000);
  afterAll(async () => {
    await t?.drop();
    if (previousKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = previousKey;
  });
  beforeEach(async () => {
    ha = new MiniHa();
    ha.states = printerStates({ buttons: ["pause", "resume", "stop"] });
    await ha.start();
  });
  afterEach(async () => {
    await deleteConnection(t.db, owner);
    await t.db.update(schema.moduleInstances).set({ settings: {} });
    await ha.stop();
  });

  const connect = () => saveConnection(t.db, owner, { url: ha.url, token: TOKEN });

  it("is not configured without HA or without a prefix", async () => {
    expect(await getPrinterStatus(t.db, owner)).toMatchObject({ configured: false, source: "none" });
    expect(await savePrinterSettings(t.db, owner, P)).toEqual({ ok: false, error: "ha_not_connected" });
    await connect();
    expect(await getPrinterStatus(t.db, owner)).toMatchObject({ configured: false, source: "none" });
    expect(await discoverForOwner(t.db, owner)).toEqual([{ entityPrefix: P, name: "A1" }]);
  });

  it("rejects an unknown prefix and stores nothing", async () => {
    await connect();
    expect(await savePrinterSettings(t.db, owner, "nope_123")).toEqual({ ok: false, error: "printer_not_found" });
    expect((await getPrinterStatus(t.db, owner)).configured).toBe(false);
  });

  it("saves a valid prefix and reads the status", async () => {
    await connect();
    const saved = await savePrinterSettings(t.db, owner, P);
    expect(saved.ok && saved.status.state).toBe("printing");
    expect(await getPrinterStatus(t.db, owner)).toMatchObject({ configured: true, source: "home_assistant", state: "printing", progress: 42, capabilities: { pause: true, resume: false, stop: true } });
  });

  it("refuses an action when the capability is false, without calling HA", async () => {
    ha.states = printerStates({ buttons: [] });
    await connect();
    await savePrinterSettings(t.db, owner, P);
    expect(await runPrinterAction(t.db, owner, "pause")).toEqual({ ok: false, error: "capability_unavailable" });
    expect(ha.calls).toHaveLength(0);
    // state rule: resume is not allowed while printing even with a working button
    ha.states = printerStates({ buttons: ["pause", "resume", "stop"] });
    expect(await runPrinterAction(t.db, owner, "resume")).toEqual({ ok: false, error: "capability_unavailable" });
    expect(ha.calls).toHaveLength(0);
  });

  it("presses exactly the matching button when allowed", async () => {
    await connect();
    await savePrinterSettings(t.db, owner, P);
    const r = await runPrinterAction(t.db, owner, "pause");
    expect(r.ok).toBe(true);
    expect(ha.calls).toEqual([{ path: "/api/services/button/press", body: { entity_id: `button.${P}_pause` } }]);
  });

  it("proxies the camera snapshot bytes, and returns null without a camera", async () => {
    await connect();
    await savePrinterSettings(t.db, owner, P);
    const img = await getCameraSnapshot(t.db, owner);
    expect(img?.contentType).toBe("image/jpeg");
    expect([...img!.bytes]).toEqual([...JPEG]);
    ha.states = printerStates({ camera: false });
    expect(await getCameraSnapshot(t.db, owner)).toBeNull();
    expect(ha.cameraRequests).toBe(1);
  });
});
