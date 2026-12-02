import "server-only";
import { getDb, schema } from "@panel/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { count } from "drizzle-orm";
import { ensureInstances } from "@panel/core/authz";

export async function countUsers(): Promise<number> {
  const [row] = await getDb().select({ value: count() }).from(schema.user);
  return row?.value ?? 0;
}

function createAuth() {
  const db = getDb();
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: (process.env.PANEL_TRUSTED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    user: {
      // Exposed on the session so every request knows the role without another query.
      // input: false = clients can never set these through sign-up or update-user.
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "member", input: false },
        locale: { type: "string", required: false, input: false },
        theme: { type: "string", required: false, defaultValue: "system", input: false },
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    databaseHooks: {
      user: {
        create: {
          // Sign-up through better-auth is only open while the system has no users (first-time
          // setup, ADR-004); that first user is the admin. Everyone else registers through an
          // invite, which creates the account itself (packages/core/src/invites.ts) and so
          // never passes through here. Any other path to /api/auth/sign-up/* is refused.
          before: async (newUser) => {
            if ((await countUsers()) > 0) {
              throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
            }
            return { data: { ...newUser, role: "admin" } };
          },
          // Every user owns one instance of each shareable module (ADR-003a).
          after: async (created) => {
            await ensureInstances(getDb(), created.id);
          },
        },
      },
    },
    // Must stay last: lets server actions set the session cookie.
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const globalStore = globalThis as unknown as { __panelAuth?: Auth };

// Created on first use so that `next build` does not need a database.
export function getAuth(): Auth {
  globalStore.__panelAuth ??= createAuth();
  return globalStore.__panelAuth;
}
