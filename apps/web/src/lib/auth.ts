import "server-only";
import { getDb, schema } from "@panel/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { count } from "drizzle-orm";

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
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    databaseHooks: {
      user: {
        create: {
          // Sign-up is only open while the system has no users (first-time setup).
          before: async (newUser) => {
            if ((await countUsers()) > 0 && process.env.PANEL_ALLOW_SIGNUP !== "true") {
              throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
            }
            return { data: newUser };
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
