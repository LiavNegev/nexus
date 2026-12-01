import { getModule } from "@panel/core/modules";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ModuleIcon } from "./module-icon";
import { Card, StatusBadge } from "./ui";

/** Page body for a module that is registered but not built yet. */
export async function ModulePlaceholder({ id }: { id: string }) {
  const panelModule = getModule(id);
  if (!panelModule || panelModule.status === "active") notFound();

  const t = await getTranslations();
  const features = t.raw(`modules.${id}.features`) as string[];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <span className="rounded-xl bg-accent-soft p-3 text-accent">
          <ModuleIcon name={panelModule.icon} className="size-7" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">{t(`modules.${id}.name`)}</h1>
            <StatusBadge status={panelModule.status} label={t(`status.${panelModule.status}`)} />
          </div>
          <p className="mt-1 text-muted">{t(`modules.${id}.description`)}</p>
        </div>
      </div>

      <Card>
        <p>{t(`placeholder.${panelModule.status}`)}</p>
        <h2 className="mt-5 text-sm font-medium text-muted">{t("placeholder.whatsComing")}</h2>
        <ul className="mt-2 list-disc space-y-1.5 ps-5">
          {features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
