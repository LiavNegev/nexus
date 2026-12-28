"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button, Card, Led, type LedTone } from "@/components/ui";

type State = "checking" | "insecure" | "unsupported" | "noKey" | "blocked" | "on" | "off";

const tones: Record<State, LedTone> = { checking: "off", insecure: "off", unsupported: "off", noKey: "off", blocked: "warning", on: "ok", off: "off" };

const API = "/api/v1/me/web-push";
const send = (method: "PUT" | "DELETE", body: unknown) => fetch(API, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

async function readState(publicKey: string | null, active: boolean): Promise<State> {
  // Over plain http the browser hides these features altogether, so this comes first.
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (!publicKey) return "noKey";
  if (Notification.permission === "denied") return "blocked";
  // Both sides must agree: the browser keeps its half when someone signs out, the server does not.
  return active && Notification.permission === "granted" && (await subscription()) ? "on" : "off";
}

/** Pushes to this one browser. Asked for only by the button: a permission prompt out of nowhere is refused, and then stays refused. */
export function BrowserPush({ publicKey, active, paused }: { publicKey: string | null; active: boolean; paused: boolean }) {
  const t = useTranslations("settings.notifications.push");
  const router = useRouter();
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    readState(publicKey, active).then(
      (next) => current && setState(next),
      () => current && setState("unsupported"),
    );
    return () => {
      current = false;
    };
  }, [publicKey, active]);

  const turnOn = async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return setState(permission === "denied" ? "blocked" : "off");
    await navigator.serviceWorker.register("/sw.js");
    const { pushManager } = await navigator.serviceWorker.ready;
    // Start clean: a subscription left by another account, or made with another key, is of no use.
    await (await pushManager.getSubscription())?.unsubscribe();
    const created = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey! });
    const response = await send("PUT", created.toJSON());
    if (!response.ok) {
      await created.unsubscribe();
      throw new Error(String(response.status));
    }
    setState("on");
  };

  const turnOff = async () => {
    const existing = await subscription();
    if (existing) {
      const response = await send("DELETE", { endpoint: existing.endpoint });
      if (!response.ok) throw new Error(String(response.status));
      await existing.unsubscribe();
    }
    setState("off");
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      router.refresh();
    } catch (error) {
      console.warn("Web push:", error);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-semibold">{t("title")}</h2>
        <span role="status" className="flex items-center gap-2 text-sm">
          <Led tone={tones[state]} />
          {t(`states.${state}.label`)}
        </span>
      </div>
      {state !== "checking" && <p className="text-sm text-muted">{t(`states.${state}.text`)}</p>}
      {paused && state === "on" && <p className="text-sm">{t("paused")}</p>}
      {state === "off" && (
        <Button className="self-start" disabled={busy} onClick={() => void run(turnOn)}>
          {busy ? t("working") : t("turnOn")}
        </Button>
      )}
      {state === "on" && (
        <Button variant="outline" className="self-start" disabled={busy} onClick={() => void run(turnOff)}>
          {busy ? t("working") : t("turnOff")}
        </Button>
      )}
      {failed && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t("failed")}
        </p>
      )}
    </Card>
  );
}
