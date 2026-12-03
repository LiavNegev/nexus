"use server";

import { createNotification } from "@panel/core/notifications";
import { getDb } from "@panel/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { countUsers, getAuth } from "./auth";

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
