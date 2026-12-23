import { redirect } from "next/navigation";
import { countUsers } from "@/lib/auth";
import { SetupForm } from "./setup-form";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "../skeleton";

async function SetupPage() {
  if ((await countUsers()) > 0) redirect("/login");
  return <SetupForm />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(SetupPage, <Skeleton />);
