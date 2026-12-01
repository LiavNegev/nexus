import { redirect } from "next/navigation";
import { countUsers } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  if ((await countUsers()) === 0) redirect("/setup");
  return <LoginForm />;
}
