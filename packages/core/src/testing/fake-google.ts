/**
 * A fake Google for tests (node:http): the OAuth token endpoint, the Tasks API and an empty
 * Calendar API. It checks bearer tokens it issued itself, so token-refresh flows can be
 * tested for real. Never talks to the internet; no credentials involved.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface FakeTask {
  id: string;
  title?: string;
  notes?: string;
  status: "needsAction" | "completed";
  due?: string;
  completed?: string;
  parent?: string;
  updated: string;
}

export interface FakeList {
  id: string;
  title: string;
  updated: string;
}

/** Who the fake says just signed in (OIDC id token claims). */
export interface FakeIdentity {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
}

export interface FakeGoogle {
  url: string;
  /** The identity in the id_token of the next authorization_code exchange. */
  identity: FakeIdentity;
  /** The form of the last authorization_code request (client id, redirect_uri, code_verifier...). */
  lastCodeExchange: Record<string, string>;
  lists: FakeList[];
  tasks: Map<string, FakeTask[]>;
  /** Every API request as "METHOD path?query" (token endpoint included). */
  requests: string[];
  /** Tasks API answers 403 ACCESS_TOKEN_SCOPE_INSUFFICIENT while false. */
  tasksScope: boolean;
  /** Answer the next N Tasks API calls with 401, as for a revoked access token. */
  failWithUnauthorized: number;
  /** Answer the next N Tasks API calls with 500. */
  failWithServerError: number;
  /** Largest page the fake returns, whatever maxResults asks for (to force paging). */
  pageCap: number;
  /** Lifetime of issued access tokens, seconds. */
  expiresIn: number;
  /** Refresh requests answer invalid_grant while true. */
  revoked: boolean;
  issued: string[];
  close(): Promise<void>;
}

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

const send = (response: ServerResponse, status: number, body?: unknown) => {
  if (status === 204 || body === undefined) {
    response.writeHead(status).end();
    return;
  }
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
};

const googleError = (response: ServerResponse, status: number, message: string, reasons: string[] = [], code = "ERROR") =>
  send(response, status, { error: { code: status, message, status: code, errors: reasons.map((reason) => ({ reason })), details: reasons.map((reason) => ({ reason })) } });

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function fakeIdToken(identity: FakeIdentity, audience: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://accounts.google.com", aud: audience, azp: audience, iat: now, exp: now + 3600, picture: "", ...identity };
  return `${b64({ alg: "RS256", typ: "JWT", kid: "fake" })}.${b64(claims)}.${Buffer.from("fake-signature").toString("base64url")}`;
}

export async function startFakeGoogle(port = 0): Promise<FakeGoogle> {
  let counter = 0;
  const now = () => new Date().toISOString();
  const state: FakeGoogle = {
    url: "",
    identity: { sub: "google-sub-1", email: "someone@example.test", email_verified: true, name: "Some One" },
    lastCodeExchange: {},
    lists: [{ id: "L1", title: "My tasks", updated: now() }],
    tasks: new Map([["L1", []]]),
    requests: [],
    tasksScope: true,
    failWithUnauthorized: 0,
    failWithServerError: 0,
    pageCap: 100,
    expiresIn: 3600,
    revoked: false,
    issued: [],
    close: async () => undefined,
  };

  const page = <T>(items: T[], query: URLSearchParams) => {
    const size = Math.min(Number(query.get("maxResults") ?? 100), state.pageCap);
    const start = Number(query.get("pageToken") ?? 0);
    const end = start + size;
    return { items: items.slice(start, end), ...(end < items.length ? { nextPageToken: String(end) } : {}) };
  };

  const withPosition = (list: FakeTask[]) => list.map((task, index) => ({ ...task, position: String(index).padStart(20, "0") }));

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://fake");
    const method = request.method ?? "GET";
    state.requests.push(`${method} ${url.pathname}${url.search}`);
    const raw = method === "GET" || method === "DELETE" ? "" : await readBody(request);
    // The token endpoint takes a form body, the APIs JSON.
    const body = raw && raw.startsWith("{") ? (JSON.parse(raw) as Record<string, unknown>) : {};

    // ----- OAuth -----
    if (url.pathname === "/token") {
      const form = new URLSearchParams(raw);
      if (form.get("grant_type") === "refresh_token" && (state.revoked || form.get("refresh_token") !== "refresh-1")) {
        return send(response, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
      }
      if (form.get("grant_type") === "authorization_code" && form.get("code") !== "good-code") {
        return send(response, 400, { error: "invalid_grant", error_description: "Bad code" });
      }
      const token = `access-${++counter}`;
      state.issued.push(token);
      const isCode = form.get("grant_type") === "authorization_code";
      if (isCode) state.lastCodeExchange = Object.fromEntries(form.entries());
      return send(response, 200, {
        // Unsigned on purpose: better-auth reads the claims from the id token of the token response.
        ...(isCode ? { id_token: fakeIdToken(state.identity, form.get("client_id") ?? "") } : {}),
        access_token: token,
        expires_in: state.expiresIn,
        refresh_token: form.get("grant_type") === "authorization_code" ? "refresh-1" : undefined,
        scope: "https://www.googleapis.com/auth/tasks",
      });
    }
    if (url.pathname === "/revoke") return send(response, 200, {});

    // ----- APIs: bearer token must be one this fake issued -----
    const token = (request.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!state.issued.includes(token)) return googleError(response, 401, "Invalid Credentials", [], "UNAUTHENTICATED");
    if (url.pathname.startsWith("/calendar/v3/users/me/calendarList")) return send(response, 200, { items: [] });
    if (url.pathname.startsWith("/calendar/v3/")) return send(response, 200, { items: [] });

    const parts = url.pathname.replace(/^\/tasks\/v1\//, "").split("/").map(decodeURIComponent);
    if (!url.pathname.startsWith("/tasks/v1/")) return googleError(response, 404, "Not found");
    if (state.failWithUnauthorized > 0) {
      state.failWithUnauthorized -= 1;
      return googleError(response, 401, "Invalid Credentials", [], "UNAUTHENTICATED");
    }
    if (state.failWithServerError > 0) {
      state.failWithServerError -= 1;
      return googleError(response, 500, "secret upstream detail that must not leak", [], "INTERNAL");
    }
    if (!state.tasksScope) {
      return googleError(response, 403, "Request had insufficient authentication scopes.", ["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"], "PERMISSION_DENIED");
    }

    // /users/@me/lists[/id]
    if (parts[0] === "users" && parts[2] === "lists") {
      const id = parts[3];
      if (!id) {
        if (method === "GET") return send(response, 200, page(state.lists, url.searchParams));
        if (method === "POST") {
          const list = { id: `L${state.lists.length + 1 + counter++}`, title: String(body.title ?? ""), updated: now() };
          state.lists.push(list);
          state.tasks.set(list.id, []);
          return send(response, 200, list);
        }
      } else {
        const list = state.lists.find((entry) => entry.id === id);
        if (!list) return googleError(response, 404, "Requested entity was not found.", ["notFound"], "NOT_FOUND");
        if (method === "PATCH") {
          if (typeof body.title === "string") list.title = body.title;
          list.updated = now();
          return send(response, 200, list);
        }
        if (method === "DELETE") {
          state.lists = state.lists.filter((entry) => entry !== list);
          state.tasks.delete(id);
          return send(response, 204);
        }
      }
    }

    // /lists/{list}/tasks[/id[/move]]
    if (parts[0] === "lists" && parts[2] === "tasks") {
      const listId = parts[1]!;
      const tasks = state.tasks.get(listId);
      if (!tasks) return googleError(response, 404, "Requested entity was not found.", ["notFound"], "NOT_FOUND");
      const id = parts[3];
      if (!id) {
        if (method === "GET") {
          const showCompleted = url.searchParams.get("showCompleted") !== "false";
          // The real API's reply order is not the display order (subtasks can come before their
          // parent); reversed here so callers must sort by parent/position like they must with Google.
          const visible = withPosition(tasks)
            .reverse()
            .filter((task) => showCompleted || task.status !== "completed");
          return send(response, 200, page(visible, url.searchParams));
        }
        if (method === "POST") {
          const task: FakeTask = { id: `T${++counter}`, status: "needsAction", updated: now() };
          Object.assign(task, body);
          const parent = url.searchParams.get("parent");
          if (parent) task.parent = parent;
          const previous = url.searchParams.get("previous");
          const at = previous ? tasks.findIndex((entry) => entry.id === previous) + 1 : parent ? tasks.findIndex((entry) => entry.id === parent) + 1 : 0;
          tasks.splice(at, 0, task);
          return send(response, 200, withPosition(tasks).find((entry) => entry.id === task.id));
        }
      } else {
        const index = tasks.findIndex((entry) => entry.id === id);
        if (index < 0) return googleError(response, 404, "Requested entity was not found.", ["notFound"], "NOT_FOUND");
        const task = tasks[index]!;
        const out = () => withPosition(tasks).find((entry) => entry.id === id);
        if (parts[4] === "move" && method === "POST") {
          tasks.splice(index, 1);
          const parent = url.searchParams.get("parent");
          const previous = url.searchParams.get("previous");
          if (parent) task.parent = parent;
          else delete task.parent;
          const at = previous ? tasks.findIndex((entry) => entry.id === previous) + 1 : parent ? tasks.findIndex((entry) => entry.id === parent) + 1 : 0;
          tasks.splice(at, 0, task);
          return send(response, 200, out());
        }
        if (method === "GET") return send(response, 200, out());
        if (method === "PATCH") {
          for (const [key, value] of Object.entries(body)) {
            if (value === null) delete (task as unknown as Record<string, unknown>)[key];
            else (task as unknown as Record<string, unknown>)[key] = value;
          }
          if (task.status === "completed" && !task.completed) task.completed = now();
          task.updated = now();
          return send(response, 200, out());
        }
        if (method === "DELETE") {
          tasks.splice(index, 1);
          return send(response, 204);
        }
      }
    }
    return googleError(response, 404, "Not found");
  };

  const server: Server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => send(response, 500, { error: { message: String(error) } }));
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  state.url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : port}`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return state;
}
