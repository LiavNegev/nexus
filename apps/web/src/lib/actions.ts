"use server";

import { createNotification } from "@panel/core/notifications";
import { getDb, schema } from "@panel/db";
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { countUsers, getAuth } from "./auth";
import { getCurrentUser } from "./session";

export async function setLocale(locale: string): Promise<void> {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  // A signed-in user's saved language wins over the cookie, so keep it in step (ADR-013).
  const user = await getCurrentUser();
  if (user) await getDb().update(schema.user).set({ locale, updatedAt: new Date() }).where(eq(schema.user.id, user.id));
}

const setupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(10).max(200),
});

export type SetupState = { error: "closed" | "failed" } | null;

/** Creates the first user. Refused once any user exists. */
export async function createFirstUser(_prev: SetupState, formData: FormData): Promise<SetupState> {
  if ((await countUsers()) > 0) return { error: "closed" };

  const parsed = setupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "failed" };

  try {
    const result = await getAuth().api.signUpEmail({
      body: parsed.data,
      headers: await headers(),
    });
    await createNotification(getDb(), {
      userId: result.user.id,
      module: "system",
      kind: "system.welcome",
    });
  } catch (error) {
    console.error("First-user setup failed:", error);
    return { error: "failed" };
  }
  redirect("/");
}
