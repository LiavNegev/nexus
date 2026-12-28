import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import type { HaArea, HaDevice, HaEntityRegistryEntry, HaState } from "./client";

/** A tiny in-process Home Assistant for tests: REST + WebSocket, records service calls. */
export class FakeHa {
  token = "test-token-aaaaaaaaaaaaaaaaaaaa";
  states: HaState[] = [];
  /** What /api/history/period answers for any entity. */
  history: HaState[] = [];
  areas: HaArea[] = [];
  devices: HaDevice[] = [];
  entities: HaEntityRegistryEntry[] = [];
  serviceCalls: Array<{ domain: string; service: string; data: Record<string, unknown> }> = [];
  private server!: Server;
  private wss!: WebSocketServer;
  private sockets = new Set<WebSocket>();
  private subscribers = new Map<WebSocket, number>();
  port = 0;

  get url() {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(port = 0) {
    this.server = createServer((req, res) => void this.handle(req, res));
    this.wss = new WebSocketServer({ server: this.server, path: "/api/websocket" });
    this.wss.on("connection", (ws) => this.onSocket(ws));
    await new Promise<void>((resolve) => this.server.listen(port, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }

  /** Drops all sockets and stops listening, like HA restarting. */
  async stop() {
    for (const ws of this.sockets) ws.terminate();
    this.sockets.clear();
    this.subscribers.clear();
    this.wss.close();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  emitStateChanged(newState: HaState) {
    const old = this.states.find((s) => s.entity_id === newState.entity_id) ?? null;
    this.states = this.states.filter((s) => s.entity_id !== newState.entity_id).concat(newState);
    for (const [ws, id] of this.subscribers) {
      ws.send(JSON.stringify({ id, type: "event", event: { event_type: "state_changed", data: { entity_id: newState.entity_id, old_state: old, new_state: newState } } }));
    }
  }

  private authorized(req: IncomingMessage) {
    return req.headers.authorization === `Bearer ${this.token}`;
  }

  private async handle(req: IncomingMessage, res: import("node:http").ServerResponse) {
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (!this.authorized(req)) return json(401, { message: "401: Unauthorized" });
    const url = new URL(req.url ?? "/", this.url);
    if (req.method === "GET" && url.pathname === "/api/") return json(200, { message: "API running." });
    if (req.method === "GET" && url.pathname === "/api/config") return json(200, { version: "2026.1.0" });
    if (req.method === "GET" && url.pathname === "/api/states") return json(200, this.states);
    if (req.method === "GET" && url.pathname.startsWith("/api/history/period/")) return json(200, [this.history]);
    const one = url.pathname.match(/^\/api\/states\/(.+)$/);
    if (req.method === "GET" && one) {
      const state = this.states.find((s) => s.entity_id === decodeURIComponent(one[1]!));
      return state ? json(200, state) : json(404, { message: "Entity not found." });
    }
    const svc = url.pathname.match(/^\/api\/services\/([a-z0-9_]+)\/([a-z0-9_]+)$/);
    if (req.method === "POST" && svc) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      this.serviceCalls.push({ domain: svc[1]!, service: svc[2]!, data });
      return json(200, []);
    }
    return json(404, {});
  }

  private onSocket(ws: WebSocket) {
    this.sockets.add(ws);
    ws.on("close", () => {
      this.sockets.delete(ws);
      this.subscribers.delete(ws);
    });
    ws.send(JSON.stringify({ type: "auth_required", ha_version: "2026.1.0" }));
    let authed = false;
    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as { id?: number; type: string; access_token?: string };
      if (!authed) {
        if (msg.type === "auth" && msg.access_token === this.token) {
          authed = true;
          ws.send(JSON.stringify({ type: "auth_ok" }));
        } else {
          ws.send(JSON.stringify({ type: "auth_invalid", message: "Invalid access token" }));
        }
        return;
      }
      const reply = (result: unknown) => ws.send(JSON.stringify({ id: msg.id, type: "result", success: true, result }));
      switch (msg.type) {
        case "get_states": return reply(this.states);
        case "config/area_registry/list": return reply(this.areas);
        case "config/device_registry/list": return reply(this.devices);
        case "config/entity_registry/list": return reply(this.entities);
        case "subscribe_events":
          this.subscribers.set(ws, msg.id!);
          return reply(null);
        default:
          ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "unknown_command", message: "nope" } }));
      }
    });
  }
}

export const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): HaState => ({
  entity_id,
  state: value,
  attributes,
  last_changed: "2026-01-01T10:00:00+00:00",
  last_updated: "2026-01-01T10:00:00+00:00",
});
