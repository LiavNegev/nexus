"use client";

import type { IssueSeverity, ServerIssue } from "@panel/core/server-issues";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button, Card, Led } from "@/components/ui";
import { cn } from "@/lib/cn";

/**
 * The issues list with acknowledgements applied at once (before the server confirms), so a tap
 * moves the item straight away. The next refresh of the overview brings the server's answer.
 */
export function useIssues(issues: ServerIssue[], refresh: () => Promise<void>) {
  const t = useTranslations("server.issues");
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const merged = issues.map((issue) => (issue.key in pending ? { ...issue, acknowledged: pending[issue.key]! } : issue));

  const setAcknowledged = async (issue: ServerIssue, acknowledged: boolean) => {
    setError(null);
    setPending((current) => ({ ...current, [issue.key]: acknowledged }));
    try {
      const response = await fetch("/api/v1/server/issues/acks", {
        method: acknowledged ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(acknowledged ? { issueKey: issue.key, signature: issue.signature } : { issueKey: issue.key }),
      });
      if (!response.ok) setError(response.status === 409 ? t("changed") : t("failed"));
      await refresh();
    } catch {
      setError(t("failed"));
    } finally {
      setPending((current) => {
        const next = { ...current };
        delete next[issue.key];
        return next;
      });
    }
  };

  return { issues: merged, setAcknowledged, error };
}

/**
 * What a container's issues mean for its card: `muted` when every warning or critical issue it has
 * was acknowledged (its status line is then drawn neutral, not red), and whether its update was.
 */
export function containerIssueState(issues: ServerIssue[], name: string) {
  const own = issues.filter((issue) => issue.container === name);
  const serious = own.filter((issue) => issue.severity !== "info");
  return {
    muted: serious.length > 0 && serious.every((issue) => issue.acknowledged),
    updateAcknowledged: own.some((issue) => issue.kind === "updateAvailable" && issue.acknowledged),
  };
}

const severityStyles: Record<IssueSeverity, string> = {
  critical: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
  info: "bg-surface-2 text-text",
};

export function IssuesSection({
  issues,
  setAcknowledged,
  error,
}: {
  issues: ServerIssue[];
  setAcknowledged: (issue: ServerIssue, acknowledged: boolean) => Promise<void>;
  error: string | null;
}) {
  const t = useTranslations("server.issues");
  const active = issues.filter((issue) => !issue.acknowledged);
  const acknowledged = issues.filter((issue) => issue.acknowledged);

  return (
    <section aria-labelledby="issues-title">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 id="issues-title" className="text-lg font-semibold">
          {t("title")}
        </h2>
        {active.length > 0 && <span className="text-sm text-muted">{t("activeCount", { count: active.length })}</span>}
      </div>
      <Card className="p-0">
        {error && (
          <p role="alert" className="border-b border-border px-4 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        {active.length === 0 ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-sm">
            <Led tone="ok" />
            <span className="font-medium">{t("allGood")}</span>
            {acknowledged.length > 0 && <span className="text-muted">· {t("acknowledgedCount", { count: acknowledged.length })}</span>}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {active.map((issue) => (
              <IssueRow key={issue.key} issue={issue} action={t("acknowledge")} onAction={() => setAcknowledged(issue, true)} />
            ))}
          </ul>
        )}
        {acknowledged.length > 0 && (
          <details className="group border-t border-border">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-muted hover:text-text [&::-webkit-details-marker]:hidden">
              <ChevronDown aria-hidden className="size-4 shrink-0 transition group-open:rotate-180" />
              {t("acknowledgedGroup", { count: acknowledged.length })}
            </summary>
            <ul className="divide-y divide-border border-t border-border">
              {acknowledged.map((issue) => (
                <IssueRow key={issue.key} issue={issue} muted action={t("undo")} onAction={() => setAcknowledged(issue, false)} />
              ))}
            </ul>
          </details>
        )}
      </Card>
    </section>
  );
}

function IssueRow({ issue, muted = false, action, onAction }: { issue: ServerIssue; muted?: boolean; action: string; onAction: () => void }) {
  const t = useTranslations("server");
  const target = issue.target === "host" && !issue.container ? t("issues.host") : issue.target === "root" && !issue.container ? t("diskRoot") : issue.target;
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", muted ? "bg-surface-2 text-muted" : severityStyles[issue.severity])}>
          {t(`issues.severity.${issue.severity}`)}
        </span>
        <span dir="ltr" className={cn("font-medium wrap-anywhere", muted && "text-muted")}>
          {target}
        </span>
      </span>
      <span className="text-sm text-muted">{t(`issues.reason.${issue.kind}`, issue.params)}</span>
    </>
  );
  // Tapping opens the container; disk issues jump to the disks section.
  const href = issue.container ? `/server/${encodeURIComponent(issue.container)}` : issue.kind.startsWith("disk") ? "#disks" : null;
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      {href ? (
        <Link href={href} className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1 text-start underline-offset-4 hover:[&>span:first-child>span:last-child]:underline">
          {body}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1 text-start">{body}</div>
      )}
      <Button variant="outline" className="h-11 shrink-0 px-3" onClick={onAction}>
        {action}
      </Button>
    </li>
  );
}
