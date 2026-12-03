import { useTranslations } from "next-intl";
import type { InstanceView } from "@/lib/instance";

/** Shown above a module page that displays someone else's shared instance. */
export function SharedBanner({ view }: { view: InstanceView }) {
  const t = useTranslations("sharing");
  if (view.access === "owner" || !view.ownerName) return null;
  return (
    <p role="status" className="rounded-lg border border-border bg-surface-2 px-4 py-2.5 text-sm font-medium text-text">
      {t(view.access === "edit" ? "bannerEdit" : "bannerView", { owner: view.ownerName })}
    </p>
  );
}
