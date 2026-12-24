"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Modal } from "@/components/modal";
import { Segmented } from "@/components/segmented";
import { Button, Input } from "@/components/ui";
import { useServerTexts } from "./server-texts";
import type { ServerControl, StartError } from "./use-server-control";

type Action = "reboot" | "shutdown";

/** Reboot or shut down the server; both ask for the account password again. */
export function PowerDialog({ control, onClose }: { control: ServerControl; onClose: () => void }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const [action, setAction] = useState<Action>("reboot");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<StartError | null>(null);
  const [sending, setSending] = useState(false);
  const off = action === "shutdown";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    const result = await control.start(`power/${action}`, { password });
    setSending(false);
    setPassword("");
    if (result) setError(result);
    else onClose();
  };

  return (
    <Modal title={t("power.title")} onClose={onClose}>
      <form method="post" onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <Segmented
          label={t("power.what")}
          value={action}
          options={[
            { value: "reboot", label: t("power.reboot") },
            { value: "shutdown", label: t("power.shutdown") },
          ]}
          onChange={(next) => {
            setAction(next);
            setError(null);
          }}
          disabled={sending}
        />
        <p className={off ? "rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger" : "text-sm text-muted"}>{t(off ? "power.shutdownBody" : "power.rebootBody")}</p>
        {control.updates?.host.dryRun && <p className="text-sm text-muted">{t("simulationHint")}</p>}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("power.password")}
          <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {texts.start(error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant={off ? "outline" : "primary"} className={off ? "border-danger text-danger" : undefined} disabled={sending || !password}>
            {t(off ? "power.shutdown" : "power.reboot")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
