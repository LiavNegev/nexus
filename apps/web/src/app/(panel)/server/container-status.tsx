import type { ContainerInfo } from "@panel/core/docker";
import { CircleAlert, CircleCheck, CircleDashed, CircleStop, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

type StatusInput = Pick<ContainerInfo, "state" | "health" | "exitCode" | "oomKilled">;

export type StatusTone = "good" | "warning" | "bad" | "idle";

/** One verdict per container, combining run state, health check and exit code. */
export function statusTone(c: StatusInput): StatusTone {
  if (c.state === "running") return c.health === "unhealthy" ? "bad" : c.health === "starting" ? "warning" : "good";
  if (c.state === "restarting") return "warning";
  if (c.state === "dead" || c.oomKilled) return "bad";
  if (c.state === "exited" && ![0, 137, 143].includes(c.exitCode)) return "bad";
  return "idle";
}

const toneStyles: Record<StatusTone, string> = {
  good: "text-accent",
  warning: "text-warning",
  bad: "text-danger",
  idle: "text-muted",
};

/** Icon plus words, so the state never depends on color alone. */
export function ContainerStatus({ container, className }: { container: StatusInput; className?: string }) {
  const t = useTranslations("server");
  const tone = statusTone(container);
  const Icon =
    tone === "good" ? CircleCheck : tone === "bad" ? CircleAlert : container.state === "restarting" ? LoaderCircle : tone === "warning" ? CircleDashed : CircleStop;

  let label = t(`state.${container.state}`);
  if (container.state === "running" && container.health) label = `${label} · ${t(`health.${container.health}`)}`;
  if (tone === "bad" && container.state === "exited") label = `${label} · ${t("exitCode", { code: container.exitCode })}`;

  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap", toneStyles[tone], className)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {label}
    </span>
  );
}
