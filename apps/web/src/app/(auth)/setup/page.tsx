import { redirect } from "next/navigation";
import { countUsers } from "@/lib/auth";
import { SetupForm } from "./setup-form";

export default async function SetupPage() {
  if ((await countUsers()) > 0) redirect("/login");
  return <SetupForm />;
}
