import "server-only";
import { getDb, schema } from "@panel/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { bearer } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { count } from "drizzle-orm";
import { protectIdToken } from "@panel/core/account-tokens";
import { clientIp, recordAudit, type AuditAction, type AuditMeta } from "@panel/core/audit";
import { ensureInstances } from "@panel/core/authz";
import { LIMITS } from "@panel/core/rate-limit";

export async function countUsers(): Promise<number> {
  const [row] = await getDb().select({ value: count() }).from(schema.user);
  return row?.value ?? 0;
}

/** Audit lines must never make a sign-in fail, and never carry secrets (ADR-014). */
async function audit(action: AuditAction, actorId: string | null, headers: Headers | undefined, meta?: AuditMeta) {
  try {
    await recordAudit(getDb(), { actorId, action, target: actorId ? `user:${actorId}` : null, meta, ip: headers ? clientIp(headers) : null });
  } catch (error) {
    console.error(`Audit write failed for ${action}:`, error instanceof Error ? error.message : "unknown error");
  }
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
    // 10 characters for new passwords (setup, invites, changes); existing shorter passwords still sign in.
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    // better-auth encrypts access/refresh tokens in `account`; the id token is handled in the hooks below.
    account: { encryptOAuthTokens: true },
    // Rate limits are on in every environment (default is production only). The store is
    // better-auth's in-memory one: one web process, see packages/core/src/rate-limit.ts.
    rateLimit: {
      enabled: true,
      storage: "memory",
      customRules: {
        "/sign-in/*": { window: LIMITS.signIn.window, max: LIMITS.signIn.max },
        "/sign-up/*": { window: LIMITS.signIn.window, max: LIMITS.signIn.max },
        "/change-password": { window: 60, max: 5 },
      },
    },
    user: {
      // Exposed on the session so every request knows the role without another query.
      // input: false = clients can never set these through sign-up or update-user.
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "member", input: false },
        locale: { type: "string", required: false, input: false },
        theme: { type: "string", required: false, defaultValue: "system", input: false },
      },
    },
    // 30-day sessions, renewed at most once a day while in use.
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    hooks: {
      // Sign-out: the session is gone after the endpoint runs, so read the user before.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-out") return;
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session) await audit("auth.sign_out", session.user.id, ctx.headers ?? ctx.request?.headers);
      }),
      after: createAuthMiddleware(async (ctx) => {
        const failed = ctx.context.returned instanceof APIError;
        if (ctx.path.startsWith("/sign-in/")) {
          if (failed) {
            const email = typeof ctx.body?.email === "string" ? ctx.body.email.trim().slice(0, 200) : null;
            await audit("auth.sign_in_failed", null, ctx.headers, { email });
          } else if (ctx.context.newSession) {
            await audit("auth.sign_in", ctx.context.newSession.user.id, ctx.headers ?? ctx.request?.headers);
          }
        } else if (ctx.path === "/change-password" && !failed && ctx.context.session) {
          await audit("auth.password_change", ctx.context.session.user.id, ctx.headers ?? ctx.request?.headers);
        }
      }),
    },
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
      account: {
        // idToken is the one token better-auth stores in clear text; encrypt it here.
        create: { before: async (account) => ({ data: { ...account, idToken: protectIdToken(account.idToken) } }) },
        update: { before: async (account) => ({ data: { ...account, ...("idToken" in account ? { idToken: protectIdToken(account.idToken) } : {}) } }) },
      },
    },
    // `bearer` lets `Authorization: Bearer <session token>` authenticate (Android app, ADR-008).
    // nextCookies must stay last: lets server actions set the session cookie.
    plugins: [bearer(), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const globalStore = globalThis as unknown as { __panelAuth?: Auth };

// Created on first use so that `next build` does not need a database.
export function getAuth(): Auth {
  globalStore.__panelAuth ??= createAuth();
  return globalStore.__panelAuth;
}
