import type { ContainerInfo } from "@panel/core/docker";
import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Led } from "@/components/ui";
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

const labelStyles: Record<StatusTone, string> = {
  good: "text-text",
  warning: "text-warning",
  bad: "text-danger",
  idle: "text-muted",
};

/**
 * LED plus words, so the state never depends on colour alone: a glowing green LED for running,
 * a yellow one (pulsing while it is busy restarting or starting) for warnings, an alert icon for
 * failures, and a hollow ring for stopped.
 */
export function ContainerStatus({ container, muted = false, className }: { container: StatusInput; muted?: boolean; className?: string }) {
  const t = useTranslations("server");
  const tone = statusTone(container);
  // Acknowledged problems stay visible, in neutral colours: seen, not alarming.
  const quiet = muted && (tone === "bad" || tone === "warning");

  let label = t(`state.${container.state}`);
  if (container.state === "running" && container.health) label = `${label} · ${t(`health.${container.health}`)}`;
  if (tone === "bad" && container.state === "exited") label = `${label} · ${t("exitCode", { code: container.exitCode })}`;

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2 text-start text-sm font-medium", quiet ? "text-muted" : labelStyles[tone], className)}>
      {tone === "bad" ? (
        <CircleAlert aria-hidden className="size-4 shrink-0" />
      ) : (
        <Led tone={tone === "good" ? "ok" : tone === "warning" && !quiet ? "warning" : "off"} working={tone === "warning" && !quiet} />
      )}
      <span className="min-w-0">
        {label}
        {quiet && <span className="font-normal"> · {t("issues.acknowledged")}</span>}
      </span>
    </span>
  );
}
