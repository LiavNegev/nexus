"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Input } from "@/components/ui";

const MAX_LINES = 2000;
const RECONNECT_MS = 2000;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
// Docker prefixes each line with an RFC 3339 timestamp (nanoseconds, trailing zeros trimmed) when asked to.
const TIMESTAMP = /^((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z?)\s/;

interface LogLine {
  id: number;
  time: Date | null;
  /** Sortable form of Docker's timestamp ("2026-12-13T07:07:12" + 9 digits), for skipping repeats after a reconnect. */
  key: string | null;
  text: string;
}

function parseLine(raw: string, id: number): LogLine {
  const clean = raw.replace(ANSI, "").replace(/\r$/, "");
  const match = TIMESTAMP.exec(clean);
  if (!match) return { id, time: null, key: null, text: clean };
  const date = new Date(match[1]!);
  return {
    id,
    time: Number.isNaN(date.getTime()) ? null : date,
    key: match[2]! + (match[3] ?? "").padEnd(9, "0"),
    text: clean.slice(match[0].length),
  };
}

/** Docker's `since` takes Unix seconds with a fraction; the key keeps full nanosecond precision. */
function sinceParam(key: string): string {
  const seconds = Math.floor(Date.parse(`${key.slice(0, 19)}Z`) / 1000);
  return `${seconds}.${key.slice(19)}`;
}

/** The server's own words for a failed request, so the reader sees why and not just that it failed. */
async function failureReason(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: string; detail?: string } | null;
  const reason = body?.detail ?? body?.error;
  return reason ? `${reason} (HTTP ${response.status})` : `HTTP ${response.status} ${response.statusText}`.trim();
}

/** Recent log lines of a container, with live follow and a text filter. */
export function LogViewer({ name, running }: { name: string; running: boolean }) {
  const locale = useLocale();
  const t = useTranslations("server");
  // 24-hour clock in the user's language; a log line has no business showing AM/PM.
  const clock = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }), [locale]);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [follow, setFollow] = useState(true);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  // Read inside the stream loop; a change of state must not restart the stream and clear the lines.
  const runningRef = useRef(running);
  useEffect(() => {
    runningRef.current = running;
  });

  useEffect(() => {
    const controller = new AbortController();
    let nextId = 0;
    let lastKey: string | null = null;

    const readOnce = async () => {
      const query = new URLSearchParams({ tail: "300", follow: String(follow) });
      if (lastKey) query.set("since", sinceParam(lastKey));
      const response = await fetch(`/api/v1/server/containers/${encodeURIComponent(name)}/logs?${query}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok || !response.body) throw new Error(await failureReason(response));
      setError(null);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const parts = (pending + value).split("\n");
        pending = parts.pop() ?? "";
        // After a reconnect Docker repeats lines from the same instant; drop the ones already shown.
        const parsed = parts.map((part) => parseLine(part, nextId++)).filter((line) => !lastKey || !line.key || line.key > lastKey);
        if (parsed.length === 0) continue;
        lastKey = parsed.findLast((line) => line.key)?.key ?? lastKey;
        setLines((current) => [...current, ...parsed].slice(-MAX_LINES));
      }
    };

    const run = async () => {
      setLines([]);
      setError(null);
      for (;;) {
        try {
          await readOnce();
        } catch (caught) {
          if (controller.signal.aborted) return;
          setError(caught instanceof Error ? caught.message : String(caught));
        }
        // A proxy (Cloudflare) may cut a quiet stream; while the container runs, Live follow picks up where it left off.
        if (!follow || !runningRef.current || controller.signal.aborted) return;
        await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
        if (controller.signal.aborted) return;
      }
    };
    void run();
    return () => controller.abort();
  }, [name, follow]);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? lines.filter((line) => line.text.toLowerCase().includes(needle)) : lines;
  }, [lines, filter]);

  // Stay at the newest line unless the reader scrolled up to look at something.
  useEffect(() => {
    const element = box.current;
    if (element && pinnedToBottom.current) element.scrollTop = element.scrollHeight;
  }, [visible]);

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("logs")}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} className="size-4 accent-(--accent)" />
            {t("logsFollow")}
          </label>
          <Input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t("logsFilter")}
            aria-label={t("logsFilter")}
            className="h-9 w-48"
          />
        </div>
      </div>
      <Card className="p-0">
        {error && (
          <p role="alert" className="border-b border-border px-3 py-2 text-sm text-danger">
            {t("logsError")} <span dir="ltr" className="font-mono text-xs break-all">{error}</span>
          </p>
        )}
        <div
          ref={box}
          dir="ltr"
          tabIndex={0}
          onScroll={(event) => {
            const el = event.currentTarget;
            pinnedToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
          className="h-[28rem] overflow-auto p-3 font-mono text-xs leading-5"
        >
          {visible.length === 0 ? (
            !error && <p className="text-muted">{t("logsEmpty")}</p>
          ) : (
            visible.map((line) => (
              <div key={line.id} className="break-all whitespace-pre-wrap">
                {line.time && <span className="text-muted select-none">{clock.format(line.time)} </span>}
                {line.text}
              </div>
            ))
          )}
        </div>
        <div className="border-t border-border px-3 py-1.5 text-xs text-muted">
          {t("logsCount", { shown: visible.length, total: lines.length })}
        </div>
      </Card>
    </section>
  );
}
