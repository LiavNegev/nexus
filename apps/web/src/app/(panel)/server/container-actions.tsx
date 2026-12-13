"use client";

import type { ContainerAction, ContainerInfo } from "@panel/core/docker";
import { Lock, Play, RotateCw, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";

type Target = Pick<ContainerInfo, "name" | "state" | "protected">;

/**
 * Start / stop / restart buttons for one container.
 * Stop and restart ask for confirmation first; start does not.
 */
export function ContainerActions({ container, onDone }: { container: Target; onDone: () => void | Promise<void> }) {
  const t = useTranslations("server.actions");
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState<"stop" | "restart" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (container.protected) {
    return (
      <span className="inline-flex size-11 items-center justify-center text-muted" title={t("protected")}>
        <Lock aria-hidden className="size-4" />
        <span className="sr-only">{t("protected")}</span>
      </span>
    );
  }

  const run = async (action: ContainerAction) => {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/v1/server/containers/${encodeURIComponent(container.name)}/${action}`, {
        method: "POST",
      });
      if (!response.ok) throw new Error(String(response.status));
      await onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const ask = (action: "stop" | "restart") => {
    setConfirming(action);
    dialog.current?.showModal();
  };

  const isUp = container.state === "running" || container.state === "restarting" || container.state === "paused";
  // 44 px: the smallest comfortable touch target on a phone.
  const iconButton = "size-11 px-0";

  return (
    <div className="flex items-center gap-1">
      {failed && (
        <span role="alert" className="text-xs text-danger">
          {t("failed")}
        </span>
      )}
      {isUp ? (
        <>
          <Button variant="ghost" className={iconButton} disabled={busy} title={t("restart")} aria-label={`${t("restart")} ${container.name}`} onClick={() => ask("restart")}>
            <RotateCw aria-hidden className={busy ? "size-4 animate-spin" : "size-4"} />
          </Button>
          <Button variant="ghost" className={iconButton} disabled={busy} title={t("stop")} aria-label={`${t("stop")} ${container.name}`} onClick={() => ask("stop")}>
            <Square aria-hidden className="size-4" />
          </Button>
        </>
      ) : (
        <Button variant="ghost" className={iconButton} disabled={busy} title={t("start")} aria-label={`${t("start")} ${container.name}`} onClick={() => run("start")}>
          <Play aria-hidden className="size-4" />
        </Button>
      )}

      <dialog
        ref={dialog}
        onClose={() => setConfirming(null)}
        className="m-auto w-[min(92vw,24rem)] card p-5 text-text backdrop:bg-black/50"
      >
        {confirming && (
          <>
            <h2 className="text-lg font-semibold">
              {t(confirming === "stop" ? "confirmStop" : "confirmRestart", { name: container.name })}
            </h2>
            <p className="mt-2 text-sm text-muted">{t(confirming === "stop" ? "confirmStopBody" : "confirmRestartBody")}</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => dialog.current?.close()}>
                {t("cancel")}
              </Button>
              <Button
                onClick={() => {
                  const action = confirming;
                  dialog.current?.close();
                  void run(action);
                }}
              >
                {t(confirming)}
              </Button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
