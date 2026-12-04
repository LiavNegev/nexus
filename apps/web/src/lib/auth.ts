import "server-only";
import { getDb, schema } from "@panel/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { bearer, twoFactor } from "better-auth/plugins";
import { deleteSessionCookie } from "better-auth/cookies";
import { generateRandomString } from "better-auth/crypto";
import { nextCookies } from "better-auth/next-js";
import { validateAuthorizationCode } from "better-auth/oauth2";
import { AsyncLocalStorage } from "node:async_hooks";
import { count, eq, isNotNull } from "drizzle-orm";
import { protectIdToken } from "@panel/core/account-tokens";
import { CLIENT_IP_HEADER } from "@panel/core/client-ip";
import { clientIp, recordAudit, type AuditAction, type AuditMeta } from "@panel/core/audit";
import { ensureInstances } from "@panel/core/authz";
import { googleLoginStatus, INVITE_COOKIE, readCookie, verifyInviteMarker } from "@panel/core/google-login";
import { safeNextPath } from "@panel/core/security";
import { claimInvite, finishGoogleInvite } from "@panel/core/invites";
import { LIMITS } from "@panel/core/rate-limit";
import { getRegistrationMode } from "@panel/core/registration";
import { claimTotpCode } from "@panel/core/two-factor";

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

/**
 * Marks a sign-up that comes from our own POST /api/v1/register (which has already rate limited
 * and strength-checked it). The user-create hook allows a member account only inside this scope
 * and only while registration is open, so the generic /api/auth/sign-up/email endpoint stays shut:
 * an outside request can never be inside the scope, which lives in this process only.
 */
const registrationScope = new AsyncLocalStorage<true>();
export const runAsRegistration = <T>(fn: () => Promise<T>): Promise<T> => registrationScope.run(true, fn);

/** Invites claimed by a Google sign-up, waiting for the user row to exist (see user.create hooks). */
const claimedInvites = new Map<string, string>();

/** Users who were confirming a new two-step setup (verify-totp with a session), between the before and after hooks. */
const enablingTwoFactor = new Set<string>();

/** better-auth's two-factor plugin keeps a pending sign-in in this signed cookie (plugins/two-factor/constant). */
const TWO_FACTOR_COOKIE = "two_factor";
/** How long a pending two-step sign-in stays valid, in seconds (the plugin's default). */
const TWO_FACTOR_CHALLENGE_SECONDS = 600;

/** Where a sign-in that still needs a code continues. `next` is re-checked by the page too. */
export function twoFactorPagePath(next: string | null): string {
  const safe = safeNextPath(next);
  return safe && safe !== "/" ? `/login/two-factor?next=${encodeURIComponent(safe)}` : "/login/two-factor";
}

/** The paths through which better-auth can create a user from a social provider. */
const isSocialPath = (path: string | undefined) => path === "/callback/:id" || path === "/sign-in/social";

/** True when the request carries a pending two-step sign-in cookie (any prefix, e.g. __Secure-). */
function hasTwoFactorChallenge(headers: Headers | undefined): boolean {
  const cookie = headers?.get("cookie") ?? "";
  return cookie.split(";").some((part) => part.trim().split("=")[0]?.endsWith(`.${TWO_FACTOR_COOKIE}`));
}

function createAuth() {
  const db = getDb();
  const google = googleLoginStatus();
  const auth = betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: (process.env.PANEL_TRUSTED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    // better-auth switches its origin and callbackURL checks off by itself whenever NODE_ENV=test or
    // TEST is set. Pin them on, so no environment variable can open redirects or cross-site posts.
    // Client address for better-auth's own rate limits and session rows: the header our proxy sets
    // from the real TCP peer (never X-Forwarded-For, which a client can forge). See ADR-023.
    advanced: { disableOriginCheck: false, ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        twoFactor: schema.twoFactor,
      },
    }),
    // 10 characters for new passwords (setup, invites, changes); existing shorter passwords still sign in.
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    // Google sign-in (ADR-004): registered only when the flag, the server client and an https
    // address are all there, otherwise its endpoints do not exist. Scopes stay at better-auth's
    // openid/email/profile; Calendar and Tasks ask for their own consent separately, hence
    // includeGrantedScopes:false. `redirectURI` makes both the authorize and the token request use
    // the https address even when the panel's main address is plain http.
    socialProviders: google.enabled
      ? { google: { clientId: google.clientId, clientSecret: google.clientSecret, redirectURI: google.redirectUri, includeGrantedScopes: false } }
      : {},
    // better-auth encrypts access/refresh tokens in `account`; the id token is handled in the hooks below.
    // Linking: an existing user is linked to Google on first sign-in when Google says the e-mail
    // is verified (trustedProviders is empty, so an unverified e-mail is never enough). The local
    // e-mail need not be verified: the admin or an invite typed it, and Google proves ownership.
    account: {
      encryptOAuthTokens: true,
      accountLinking: { enabled: true, trustedProviders: [], requireLocalEmailVerified: false, allowDifferentEmails: false },
    },
    // Failures that never reach a callback URL land on the login page instead of better-auth's own error page.
    onAPIError: { errorURL: "/login" },
    // Rate limits are on in every environment (default is production only). The store is
    // better-auth's in-memory one: one web process, see packages/core/src/rate-limit.ts.
    rateLimit: {
      enabled: true,
      storage: "memory",
      customRules: {
        "/sign-in/*": { window: LIMITS.signIn.window, max: LIMITS.signIn.max },
        "/sign-up/*": { window: LIMITS.signIn.window, max: LIMITS.signIn.max },
        "/callback/*": { window: LIMITS.signIn.window, max: LIMITS.signIn.max },
        "/change-password": { window: 60, max: 5 },
        // Codes: per address, on top of the plugin's per-challenge (5) and per-account (10 → 15 min) limits.
        "/two-factor/*": { window: 60, max: 10 },
      },
    },
    user: {
      // Exposed on the session so every request knows the role without another query.
      // input: false = clients can never set these through sign-up or update-user.
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "member", input: false },
        locale: { type: "string", required: false, input: false },
        theme: { type: "string", required: false, defaultValue: "system", input: false },
        username: { type: "string", required: false, input: false },
        timeFormat: { type: "string", required: false, defaultValue: "24h", input: false },
        dateFormat: { type: "string", required: false, defaultValue: "dmy", input: false },
        weekStart: { type: "string", required: false, defaultValue: "sunday", input: false },
      },
    },
    // 30-day sessions, renewed at most once a day while in use.
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    hooks: {
      // Sign-out: the session is gone after the endpoint runs, so read the user before.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/two-factor/verify-totp") {
          // Whose code is this? During sign-in: the pending challenge (signed cookie → verification
          // row). Otherwise: the session (confirming a new setup, which the after hook audits).
          let userId: string | null = null;
          if (hasTwoFactorChallenge(ctx.headers)) {
            const identifier = await ctx.getSignedCookie(ctx.context.createAuthCookie(TWO_FACTOR_COOKIE).name, ctx.context.secret);
            if (identifier) userId = (await ctx.context.internalAdapter.findVerificationValue(identifier))?.value ?? null;
          } else {
            const session = await getSessionFromCtx(ctx).catch(() => null);
            userId = session?.user.id ?? null;
            if (session && !(session.user as { twoFactorEnabled?: boolean }).twoFactorEnabled) enablingTwoFactor.add(session.user.id);
          }
          // better-auth accepts a code for ~90 s and does not remember used ones: refuse a replay.
          const code = typeof ctx.body?.code === "string" ? ctx.body.code : null;
          if (userId && code && !(await claimTotpCode(getDb(), userId, code))) {
            throw new APIError("UNAUTHORIZED", { code: "INVALID_CODE", message: "Invalid code" });
          }
          return;
        }
        if (ctx.path === "/unlink-account") {
          // Only Google can be unlinked, and only while a password remains, or the person is locked out.
          const session = await getSessionFromCtx(ctx).catch(() => null);
          if (!session) return;
          const rows = await getDb().select({ id: schema.account.id, providerId: schema.account.providerId, hasPassword: isNotNull(schema.account.password) }).from(schema.account).where(eq(schema.account.userId, session.user.id));
          const target = rows.find((row) => row.id === ctx.body?.accountId);
          if (target && target.providerId !== "google") throw new APIError("BAD_REQUEST", { code: "ONLY_GOOGLE", message: "Only Google can be unlinked" });
          if (!rows.some((row) => row.providerId === "credential" && row.hasPassword)) throw new APIError("BAD_REQUEST", { code: "PASSWORD_REQUIRED", message: "Set a password before unlinking Google" });
          return;
        }
        if (ctx.path !== "/sign-out") return;
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session) await audit("auth.sign_out", session.user.id, ctx.headers ?? ctx.request?.headers);
      }),
      after: createAuthMiddleware(async (ctx) => {
        const failed = ctx.context.returned instanceof APIError;
        const headers = ctx.headers ?? ctx.request?.headers;
        if (ctx.path.startsWith("/sign-in/")) {
          if (failed) {
            const email = typeof ctx.body?.email === "string" ? ctx.body.email.trim().slice(0, 200) : null;
            await audit("auth.sign_in_failed", null, ctx.headers, { email });
          } else if (ctx.context.newSession) {
            // This hook runs before the two-factor plugin's: ask it whether a code is still needed.
            // If so, the password was right but the sign-in is not finished (the plugin removes the session).
            const pending = await ctx.context.getPlugin("two-factor")?.shouldRequireTwoFactor(ctx);
            await audit(pending ? "auth.two_factor_challenge" : "auth.sign_in", ctx.context.newSession.user.id, headers);
          }
        } else if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") {
          const method = ctx.path.endsWith("totp") ? "totp" : "backup_code";
          const result = failed ? null : (ctx.context.returned as { user?: { id?: string } } | undefined);
          if (hasTwoFactorChallenge(headers)) {
            if (failed) await audit("auth.sign_in_failed", null, headers, { reason: "two_factor", method, code: (ctx.context.returned as APIError).body?.code ?? null });
            else if (result?.user?.id) await audit("auth.sign_in", result.user.id, headers, { method: `password+${method}` });
          } else if (method === "totp") {
            const session = await getSessionFromCtx(ctx).catch(() => null);
            const userId = result?.user?.id ?? session?.user.id;
            if (userId && enablingTwoFactor.delete(userId) && !failed) await audit("auth.two_factor_enabled", userId, headers);
          }
        } else if (ctx.path === "/two-factor/disable" && !failed && ctx.context.session) {
          await audit("auth.two_factor_disabled", ctx.context.session.user.id, headers);
        } else if (ctx.path === "/two-factor/generate-backup-codes" && !failed && ctx.context.session) {
          await audit("auth.backup_codes_regenerated", ctx.context.session.user.id, headers);
        } else if (ctx.path === "/callback/:id" && ctx.params?.id === "google") {
          // A callback always "fails" as far as better-auth is concerned (it ends in a redirect),
          // so success is judged by whether a session was created.
          const created = ctx.context.newSession;
          if (created && (created.user as { twoFactorEnabled?: boolean }).twoFactorEnabled) {
            // The two-factor plugin only guards password sign-in. Google must not skip the second
            // step, so the new session is dropped and the same challenge the plugin uses is started.
            deleteSessionCookie(ctx, true);
            await ctx.context.internalAdapter.deleteSession(created.session.token);
            ctx.context.setNewSession(null);
            const identifier = `2fa-${generateRandomString(20)}`;
            const expiresAt = new Date(Date.now() + TWO_FACTOR_CHALLENGE_SECONDS * 1000);
            await ctx.context.internalAdapter.createVerificationValue({ value: created.user.id, identifier, expiresAt });
            await ctx.context.internalAdapter.createVerificationValue({ value: "0", identifier: `2fa-attempts-${identifier}`, expiresAt });
            const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE, { maxAge: TWO_FACTOR_CHALLENGE_SECONDS });
            await ctx.setSignedCookie(cookie.name, identifier, ctx.context.secret, cookie.attributes);
            await audit("auth.two_factor_challenge", created.user.id, headers, { method: "google" });
            // better-call keeps the callback's redirect target on the shared response headers.
            const location =
              ((ctx.context.returned as APIError | undefined)?.headers as Headers | undefined)?.get?.("location") ?? ctx.context.responseHeaders?.get("location") ?? null;
            const target = location ? new URL(location, "http://x") : null;
            throw ctx.redirect(twoFactorPagePath(target ? target.pathname + target.search : null));
          }
          if (created) {
            await audit("auth.sign_in", created.user.id, headers, { method: "google" });
          } else {
            const location = failed ? ((ctx.context.returned as APIError).headers as Headers | undefined)?.get?.("location") : null;
            const reason = location ? new URL(location, "http://x").searchParams.get("error") : null;
            if (reason) await audit("auth.sign_in_failed", null, ctx.headers, { method: "google", reason: reason.slice(0, 80) });
          }
        } else if (ctx.path === "/unlink-account" && !failed && ctx.context.session) {
          await audit("auth.account_unlinked", ctx.context.session.user.id, ctx.headers ?? ctx.request?.headers, { provider: "google" });
        } else if (ctx.path === "/change-password" && !failed && ctx.context.session) {
          await audit("auth.password_change", ctx.context.session.user.id, ctx.headers ?? ctx.request?.headers);
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // Sign-up through better-auth is only open while the system has no users (first-time
          // setup, ADR-004); that first user is the admin. The one exception is POST /api/v1/register
          // while the admin has set registration to "open" (ADR-021): a member, never an admin. Everyone else registers through an
          // invite, which creates the account itself (packages/core/src/invites.ts) and so
          // never passes through here. Any other path to /api/auth/sign-up/* is refused.
          // Google can create a user only through a valid invite (below); /setup stays e-mail + password.
          before: async (newUser, context) => {
            const users = await countUsers();
            if (isSocialPath(context?.path)) {
              const noAccount = () => new APIError("FORBIDDEN", { code: "NO_NEXUS_ACCOUNT", message: "No Nexus account for this Google account" });
              if (users === 0) throw noAccount();
              if (newUser.emailVerified !== true) throw new APIError("FORBIDDEN", { code: "GOOGLE_EMAIL_NOT_VERIFIED", message: "Google has not verified this e-mail" });
              // "Closed" also stops invites from being used, Google ones included (ADR-021).
              if ((await getRegistrationMode(getDb())) === "closed") throw new APIError("FORBIDDEN", { code: "REGISTRATION_CLOSED", message: "Registration is closed" });
              const cookie = context?.headers?.get("cookie") ?? context?.request?.headers.get("cookie");
              const token = verifyInviteMarker(readCookie(cookie, INVITE_COOKIE), process.env.BETTER_AUTH_SECRET ?? "");
              if (!token) throw noAccount();
              const claim = await claimInvite(getDb(), { token, email: newUser.email });
              if (!claim.ok) throw noAccount();
              claimedInvites.set(newUser.email.toLowerCase(), claim.inviteId);
              return { data: { ...newUser, role: claim.role } };
            }
            if (users > 0) {
              if (registrationScope.getStore() && (await getRegistrationMode(getDb())) === "open") return { data: { ...newUser, role: "member" } };
              throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
            }
            return { data: { ...newUser, role: "admin" } };
          },
          // Every user owns one instance of each shareable module (ADR-003a).
          after: async (created) => {
            await ensureInstances(getDb(), created.id);
            const inviteId = claimedInvites.get(created.email.toLowerCase());
            if (inviteId) {
              claimedInvites.delete(created.email.toLowerCase());
              await finishGoogleInvite(getDb(), inviteId, created.id);
              await audit("invite.accept", created.id, undefined, { method: "google", role: (created as { role?: string }).role ?? "member" });
            }
          },
        },
      },
      account: {
        // idToken is the one token better-auth stores in clear text; encrypt it here.
        create: {
          before: async (account) => ({ data: { ...account, idToken: protectIdToken(account.idToken) } }),
          after: async (account) => {
            if (account.providerId === "google") await audit("auth.account_linked", account.userId, undefined, { provider: "google" });
          },
        },
        update: { before: async (account) => ({ data: { ...account, ...("idToken" in account ? { idToken: protectIdToken(account.idToken) } : {}) } }) },
      },
    },
    // `bearer` lets `Authorization: Bearer <session token>` authenticate (Android app, ADR-008).
    // nextCookies must stay last: lets server actions set the session cookie.
    // twoFactor: optional TOTP two-step sign-in with backup codes (ADR-018). Secrets and backup
    // codes are encrypted with BETTER_AUTH_SECRET. Turning it on and off needs the password.
    plugins: [
      bearer(),
      twoFactor({
        issuer: "Nexus",
        twoFactorCookieMaxAge: TWO_FACTOR_CHALLENGE_SECONDS,
        accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
      }),
      nextCookies(),
    ],
  });

  // Tests point the Google token request at a fake (the same variable the Calendar code honours).
  // better-auth hard-codes Google's token endpoint, so the provider is adjusted once it exists.
  const tokenUrl = process.env.GOOGLE_OAUTH_TOKEN_URL;
  if (google.enabled && tokenUrl) {
    void auth.$context.then((context) => {
      const provider = context.socialProviders.find((p) => p.id === "google");
      if (provider) provider.validateAuthorizationCode = (data) => validateAuthorizationCode({ ...data, options: provider.options ?? {}, tokenEndpoint: tokenUrl });
    });
  }
  return auth;
}

type Auth = ReturnType<typeof createAuth>;
const globalStore = globalThis as unknown as { __panelAuth?: Auth };

// Created on first use so that `next build` does not need a database.
export function getAuth(): Auth {
  globalStore.__panelAuth ??= createAuth();
  return globalStore.__panelAuth;
}
