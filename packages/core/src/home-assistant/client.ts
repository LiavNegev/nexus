import { createHash } from "node:crypto";

/**
 * Home Assistant client: REST for the version check, states and service calls, and a
 * WebSocket for the registries (areas, devices, entities) and live `state_changed` events.
 *
 * Nexus only reads state and calls services. It never changes HA settings. Errors carry
 * a code and never the token or a response body.
 */

export type HaErrorCode = "ha_unreachable" | "ha_unauthorized" | "ha_not_found" | "ha_rejected";

export class HaError extends Error {
  constructor(
    readonly code: HaErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "HaError";
  }
}

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
  last_updated?: string;
}

export interface HaArea {
  area_id: string;
  name: string;
}
export interface HaDevice {
  id: string;
  area_id: string | null;
  disabled_by?: string | null;
}
export interface HaEntityRegistryEntry {
  entity_id: string;
  device_id?: string | null;
  area_id?: string | null;
  disabled_by?: string | null;
  hidden_by?: string | null;
  entity_category?: string | null;
}

export interface HaSnapshot {
  states: HaState[];
  areas: HaArea[];
  devices: HaDevice[];
  entities: HaEntityRegistryEntry[];
}

export const HA_TIMEOUT_MS = 10_000;

// --------------------------------------------------------------------------- URL

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: "invalid" | "protocol" | "credentials" | "path" };

/**
 * Accepts `http(s)://host[:port]` only. No credentials, path, query or fragment, so the
 * token can only ever be sent to the root of the host the owner typed. Private LAN
 * addresses are fine: Home Assistant lives on the LAN. Returns the normalized origin.
 */
export function validateHaUrl(input: string): UrlCheck {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { ok: false, reason: "protocol" };
  if (parsed.username || parsed.password) return { ok: false, reason: "credentials" };
  if ((parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) return { ok: false, reason: "path" };
  return { ok: true, url: parsed.origin };
}

// ------------------------------------------------------------------------- socket

interface WsLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: never) => void): void;
}
export type WebSocketFactory = (url: string) => WsLike;

const defaultSocketFactory: WebSocketFactory = (url) => new (globalThis.WebSocket as unknown as new (u: string) => WsLike)(url);

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: HaError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface HaStateChange {
  entityId: string;
  oldState: HaState | null;
  newState: HaState | null;
}

/** One authenticated WebSocket session. Use `open()` first; `close()` is idempotent. */
export class HaSocket {
  private ws: WsLike | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private eventHandlers = new Map<number, (event: unknown) => void>();
  private closeHandlers: Array<(error: HaError | null) => void> = [];
  private closed = false;

  constructor(
    private readonly wsUrl: string,
    private readonly token: string,
    private readonly factory: WebSocketFactory = defaultSocketFactory,
    private readonly timeoutMs = HA_TIMEOUT_MS,
  ) {}

  /** Connects and runs the auth handshake. Rejects with `ha_unreachable` / `ha_unauthorized`. */
  open(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: HaError) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
        this.teardown(error);
      };
      const timer = setTimeout(() => fail(new HaError("ha_unreachable", "timeout")), this.timeoutMs);
      let ws: WsLike;
      try {
        ws = this.factory(this.wsUrl);
      } catch {
        clearTimeout(timer);
        reject(new HaError("ha_unreachable", "bad address"));
        return;
      }
      this.ws = ws;
      ws.addEventListener("error", (() => fail(new HaError("ha_unreachable"))) as (e: never) => void);
      ws.addEventListener("close", (() => fail(new HaError("ha_unreachable", "closed"))) as (e: never) => void);
      ws.addEventListener("message", ((event: { data: unknown }) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!settled) {
          if (msg.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
          else if (msg.type === "auth_ok") {
            settled = true;
            clearTimeout(timer);
            resolve();
          } else if (msg.type === "auth_invalid") fail(new HaError("ha_unauthorized"));
          return;
        }
        this.dispatch(msg);
      }) as (e: never) => void);
    });
  }

  private dispatch(msg: Record<string, unknown>) {
    const id = typeof msg.id === "number" ? msg.id : -1;
    if (msg.type === "result") {
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (msg.success) pending.resolve(msg.result);
      else pending.reject(new HaError("ha_rejected", String((msg.error as { code?: string } | undefined)?.code ?? "error")));
    } else if (msg.type === "event") {
      this.eventHandlers.get(id)?.(msg.event);
    }
  }

  /** Sends one command and waits for its result (each message gets its own id). */
  request<T>(payload: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.ws || this.closed) return reject(new HaError("ha_unreachable", "not open"));
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HaError("ha_unreachable", "timeout"));
      }, this.timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      try {
        this.ws.send(JSON.stringify({ ...payload, id }));
      } catch {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new HaError("ha_unreachable", "send failed"));
      }
    });
  }

  /** Subscribes to `state_changed` events; resolves once HA confirmed the subscription. */
  async subscribeStateChanges(handler: (change: HaStateChange) => void): Promise<void> {
    if (!this.ws || this.closed) throw new HaError("ha_unreachable", "not open");
    const id = this.nextId++;
    this.eventHandlers.set(id, (event) => {
      const data = (event as { event_type?: string; data?: { entity_id?: string; old_state?: HaState | null; new_state?: HaState | null } } | null) ?? {};
      if (data.event_type !== "state_changed" || !data.data?.entity_id) return;
      handler({ entityId: data.data.entity_id, oldState: data.data.old_state ?? null, newState: data.data.new_state ?? null });
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new HaError("ha_unreachable", "timeout")), this.timeoutMs);
      this.pending.set(id, {
        resolve: () => resolve(),
        reject,
        timer,
      });
      this.ws!.send(JSON.stringify({ id, type: "subscribe_events", event_type: "state_changed" }));
    });
  }

  /** Called once when the socket ends, with the reason (null for a deliberate `close()`). */
  onClose(handler: (error: HaError | null) => void) {
    this.closeHandlers.push(handler);
  }

  close() {
    this.teardown(null);
  }

  private teardown(error: HaError | null) {
    if (this.closed) return;
    this.closed = true;
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error ?? new HaError("ha_unreachable", "closed"));
    }
    this.pending.clear();
    this.eventHandlers.clear();
    try {
      this.ws?.close();
    } catch {
      // already closed
    }
    for (const handler of this.closeHandlers) handler(error);
    this.closeHandlers = [];
  }
}

// --------------------------------------------------------------------------- client

export interface HaClientOptions {
  url: string;
  token: string;
  fetch?: typeof fetch;
  socketFactory?: WebSocketFactory;
  timeoutMs?: number;
}

export interface HaClient {
  /** Normalized origin, e.g. http://192.168.1.10:8123 */
  readonly url: string;
  /** Changes when URL or token change; not reversible to the token. For cache keys. */
  readonly fingerprint: string;
  /** `GET /api/`: the cheapest way to prove URL and token work. */
  ping(): Promise<void>;
  /** HA version from `GET /api/config`, or null when it cannot be read. */
  getVersion(): Promise<string | null>;
  getStates(): Promise<HaState[]>;
  getState(entityId: string): Promise<HaState | null>;
  /** Every state of one entity since then, attributes included, from HA's recorder. */
  getHistory(entityId: string, since: Date): Promise<HaState[]>;
  /** Returns the states HA reports as changed by the call. */
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<HaState[]>;
  /**
   * Latest image of a camera entity via `GET /api/camera_proxy/<entity_id>`, or null when
   * HA has no such camera. The token never leaves this client. Rejects non-images and
   * images larger than `maxBytes`.
   */
  cameraSnapshot(entityId: string, maxBytes?: number): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /** A fresh, not yet opened WebSocket session. */
  createSocket(): HaSocket;
  /** One-shot read of states plus area/device/entity registries over a short WebSocket. */
  fetchSnapshot(): Promise<HaSnapshot>;
}

const SEGMENT = /^[a-z0-9_]+$/;

export function createHaClient(options: HaClientOptions): HaClient {
  const { token } = options;
  const checked = validateHaUrl(options.url);
  if (!checked.ok) throw new HaError("ha_unreachable", "invalid url");
  const base = checked.url;
  const timeoutMs = options.timeoutMs ?? HA_TIMEOUT_MS;
  const doFetch = options.fetch ?? fetch;
  const wsUrl = base.replace(/^http/, "ws") + "/api/websocket";

  async function rest(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(base + path, {
        method: init.method ?? "GET",
        headers: {
          authorization: `Bearer ${token}`,
          ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        // A redirect could carry the token to another host; treat it as a failure.
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new HaError("ha_unreachable");
    }
    if (response.status === 401 || response.status === 403) throw new HaError("ha_unauthorized");
    if (response.status === 404) throw new HaError("ha_not_found");
    if (response.status >= 400 && response.status < 500) throw new HaError("ha_rejected", String(response.status));
    if (!response.ok) throw new HaError("ha_unreachable", String(response.status));
    try {
      return await response.json();
    } catch {
      throw new HaError("ha_unreachable", "bad response");
    }
  }

  const createSocket = () => new HaSocket(wsUrl, token, options.socketFactory, timeoutMs);

  return {
    url: base,
    fingerprint: createHash("sha256").update(`${base}\0${token}`).digest("hex").slice(0, 24),
    async ping() {
      await rest("/api/");
    },
    async getVersion() {
      try {
        const config = (await rest("/api/config")) as { version?: unknown };
        return typeof config.version === "string" ? config.version : null;
      } catch {
        return null;
      }
    },
    async getStates() {
      const states = await rest("/api/states");
      return Array.isArray(states) ? (states as HaState[]) : [];
    },
    async getState(entityId) {
      try {
        return (await rest(`/api/states/${encodeURIComponent(entityId)}`)) as HaState;
      } catch (error) {
        if (error instanceof HaError && error.code === "ha_not_found") return null;
        throw error;
      }
    },
    async getHistory(entityId, since) {
      const history = await rest(`/api/history/period/${encodeURIComponent(since.toISOString())}?filter_entity_id=${encodeURIComponent(entityId)}`);
      return Array.isArray(history) ? (history as HaState[][]).flat() : [];
    },
    async callService(domain, service, data = {}) {
      if (!SEGMENT.test(domain) || !SEGMENT.test(service)) throw new HaError("ha_rejected", "bad service name");
      const changed = await rest(`/api/services/${domain}/${service}`, { method: "POST", body: data });
      return Array.isArray(changed) ? (changed as HaState[]) : [];
    },
    async cameraSnapshot(entityId, maxBytes = 8 * 1024 * 1024) {
      if (!/^camera\.[a-z0-9_]+$/.test(entityId)) throw new HaError("ha_rejected", "bad camera id");
      let response: Response;
      try {
        response = await doFetch(`${base}/api/camera_proxy/${entityId}`, {
          headers: { authorization: `Bearer ${token}` },
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new HaError("ha_unreachable");
      }
      if (response.status === 401 || response.status === 403) throw new HaError("ha_unauthorized");
      if (response.status === 404) return null;
      if (!response.ok) throw new HaError("ha_unreachable", String(response.status));
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.startsWith("image/")) throw new HaError("ha_unreachable", "not an image");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) throw new HaError("ha_unreachable", "bad image");
      return { bytes, contentType };
    },
    createSocket,
    async fetchSnapshot() {
      const socket = createSocket();
      await socket.open();
      try {
        const [states, areas, devices, entities] = await Promise.all([
          socket.request<HaState[]>({ type: "get_states" }),
          socket.request<HaArea[]>({ type: "config/area_registry/list" }),
          socket.request<HaDevice[]>({ type: "config/device_registry/list" }),
          socket.request<HaEntityRegistryEntry[]>({ type: "config/entity_registry/list" }),
        ]);
        return { states, areas, devices, entities };
      } finally {
        socket.close();
      }
    },
  };
}
