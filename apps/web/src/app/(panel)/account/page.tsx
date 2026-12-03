import { redirect } from "next/navigation";

/** The account page moved into Settings (ADR-021); old bookmarks and links keep working. */
export default function AccountPage() {
  redirect("/settings");
}
