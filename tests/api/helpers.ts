import { randomUUID } from "node:crypto";
import { createDatabase, schema } from "@panel/db";
import { hashPassword } from "better-auth/crypto";

export const BASE_URL = process.env.API_TEST_BASE_URL ?? "http://127.0.0.1:3201";
export const PASSWORD = "correct-horse-battery";

export function connect() {
  return createDatabase(process.env.API_TEST_DATABASE_URL);
}
export type TestDb = ReturnType<typeof connect>["db"];

/** Inserts a user with a password hashed by better-auth itself, so the normal sign-in accepts it. */
export async function seedUser(db: TestDb, name: string, role: "admin" | "member" = "member") {
  const id = randomUUID();
  const email = `${name.toLowerCase()}@example.test`;
  await db.insert(schema.user).values({ id, name, email, role });
  await db.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(PASSWORD) });
  return { id, name, email };
}

// A random start, so test files running in parallel do not share the per-address sign-in limit.
let hop = 10 + Math.floor(Math.random() * 200);

export interface Reply {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

/** A tiny HTTP client that keeps one session cookie. */
export class Client {
  /** Each client comes from its own made-up address, so the per-address rate limits never mix between tests. */
  readonly ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
  constructor(public cookie = "") {}

  async request(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Reply> {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: BASE_URL,
        "x-forwarded-for": this.ip,
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // not JSON (an HTML page)
    }
    return { status: response.status, body: parsed, headers: response.headers };
  }
  get = (path: string) => this.request("GET", path);
  post = (path: string, body?: unknown) => this.request("POST", path, body ?? {});
  patch = (path: string, body: unknown) => this.request("PATCH", path, body);
  put = (path: string, body: unknown) => this.request("PUT", path, body);
  delete = (path: string, body?: unknown) => this.request("DELETE", path, body);
}

/** Cookie header value from a response's Set-Cookie headers. */
export function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => c && !c.endsWith("="))
    .join("; ");
}

export async function signIn(email: string, password = PASSWORD): Promise<Client> {
  // Each sign-in comes from its own made-up address, so the sign-in rate limit never trips.
  const response = await fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE_URL, "x-forwarded-for": `198.51.100.${hop++}` },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`sign-in failed for ${email}: ${response.status}`);
  const client = new Client(cookieFrom(response.headers));
  return client;
}

/** The unique address helper for tests that call fetch directly. */
export const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
