import { excludedEntityIds } from "./mapping";
import { HaError, type HaClient, type HaSocket, type HaStateChange } from "./client";

/**
 * One long-lived WebSocket to one Home Assistant, shared by every browser watching it.
 * Reconnects with exponential backoff (1 s ... 60 s), fans `state_changed` events out to
 * subscribers and closes itself `idleCloseMs` after the last subscriber leaves.
 *
 * Framework-free on purpose: apps/web/src/lib/ha-hub.ts keeps instances in globalThis.
 */

export interface LiveOptions {
  idleCloseMs?: number;
  /** Delay before reconnect attempt n (0-based). Default: 1 s doubling, capped at 60 s. */
  backoffMs?: (attempt: number) => number;
}

export const defaultBackoff = (attempt: number) => Math.min(60_000, 1000 * 2 ** attempt);

export type LiveStatus = "idle" | "connecting" | "connected" | "unauthorized" | "closed";

interface Subscriber {
  onChange: (change: HaStateChange) => void;
  onEnd?: () => void;
}

export class HaLiveConnection {
  status: LiveStatus = "idle";
  private subscribers = new Set<Subscriber>();
  private socket: HaSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private excluded = new Set<string>();
  private readonly idleCloseMs: number;
  private readonly backoff: (attempt: number) => number;

  constructor(
    private readonly client: HaClient,
    options: LiveOptions = {},
  ) {
    this.idleCloseMs = options.idleCloseMs ?? 60_000;
    this.backoff = options.backoffMs ?? defaultBackoff;
  }

  get fingerprint() {
    return this.client.fingerprint;
  }
  get subscriberCount() {
    return this.subscribers.size;
  }
  get isStopped() {
    return this.stopped;
  }

  /** Returns an unsubscribe function. Starts connecting on the first subscriber. */
  subscribe(onChange: (change: HaStateChange) => void, onEnd?: () => void): () => void {
    if (this.stopped) {
      onEnd?.();
      return () => {};
    }
    const sub: Subscriber = { onChange, onEnd };
    this.subscribers.add(sub);
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.status === "idle") void this.connect();
    return () => {
      if (!this.subscribers.delete(sub)) return;
      if (this.subscribers.size === 0 && !this.stopped) {
        this.idleTimer = setTimeout(() => this.close(), this.idleCloseMs);
        this.idleTimer.unref?.();
      }
    };
  }

  /** True when the registry says this entity is hidden/disabled (known after connecting). */
  isExcluded(entityId: string) {
    return this.excluded.has(entityId);
  }

  /** Stops for good and tells subscribers (their streams end and clients reconnect). */
  close() {
    if (this.stopped) return;
    this.stopped = true;
    this.status = "closed";
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.socket?.close();
    const subs = [...this.subscribers];
    this.subscribers.clear();
    for (const s of subs) s.onEnd?.();
  }

  private async connect() {
    this.status = "connecting";
    const socket = this.client.createSocket();
    this.socket = socket;
    try {
      await socket.open();
      if (this.stopped) return socket.close();
      socket.onClose((error) => {
        if (this.socket !== socket || this.stopped) return;
        this.socket = null;
        this.scheduleReconnect(error);
      });
      await socket.subscribeStateChanges((change) => {
        for (const s of [...this.subscribers]) s.onChange(change);
      });
      // Best effort: without it we only lose the hidden/disabled filter.
      try {
        const entries = await socket.request<Parameters<typeof excludedEntityIds>[0]>({ type: "config/entity_registry/list" });
        this.excluded = excludedEntityIds(entries);
      } catch {
        // keep the previous set
      }
      this.attempt = 0;
      this.status = "connected";
    } catch (error) {
      socket.close();
      if (this.socket === socket) this.socket = null;
      if (this.stopped) return;
      this.scheduleReconnect(error instanceof HaError ? error : null);
    }
  }

  private scheduleReconnect(error: HaError | null) {
    if (error?.code === "ha_unauthorized") {
      // Retrying a rejected token only spams HA's login-attempt log; wait for a new token.
      this.status = "unauthorized";
      return;
    }
    if (this.retryTimer) return; // the close handler and the failed connect can both land here
    this.status = "connecting";
    const delay = this.backoff(this.attempt++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) void this.connect();
    }, delay);
    this.retryTimer.unref?.();
  }
}
