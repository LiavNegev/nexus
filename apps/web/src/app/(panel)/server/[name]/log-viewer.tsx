"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Input } from "@/components/ui";

const MAX_LINES = 2000;
const REOPEN_MS = 3000;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
// Docker prefixes each line with an RFC 3339 timestamp when asked to.
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)\s/;

interface LogLine {
  id: number;
  time: Date | null;
  text: string;
}

function parseLine(raw: string, id: number): LogLine {
  const clean = raw.replace(ANSI, "").replace(/\r$/, "");
  const match = TIMESTAMP.exec(clean);
  if (!match) return { id, time: null, text: clean };
  const date = new Date(match[1]!);
  return { id, time: Number.isNaN(date.getTime()) ? null : date, text: clean.slice(match[0].length) };
}

/** Recent log lines of a container, with live follow and a text filter. */
export function LogViewer({ name }: { name: string }) {
  const locale = useLocale();
  const t = useTranslations("server");
  // 24-hour clock in the user's language; a log line has no business showing AM/PM.
  const clock = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }), [locale]);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [follow, setFollow] = useState(true);
  const [filter, setFilter] = useState("");
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let nextId = 0;
    /** Docker's stamp of the newest line shown; the stamps have a fixed width, so they compare as text. */
    let newest = "";

    const read = async (again: boolean) => {
      const response = await fetch(`/api/v1/server/containers/${encodeURIComponent(name)}/logs?tail=300&follow=${follow}`, { signal, cache: "no-store" });
      if (!response.ok || !response.body) throw new Error(String(response.status));
      setFailed(false);
      const seen = again ? newest : "";
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const parts = (pending + value).split("\n");
        pending = parts.pop() ?? "";
        const fresh = parts.filter((part) => {
          const stamp = TIMESTAMP.exec(part)?.[1];
          if (!stamp) return true;
          if (stamp > newest) newest = stamp;
          return stamp > seen;
        });
        if (fresh.length === 0) continue;
        const parsed = fresh.map((part) => parseLine(part, nextId++));
        setLines((current) => [...current, ...parsed].slice(-MAX_LINES));
      }
    };

    const run = async () => {
      setLines([]);
      setFailed(false);
      // A followed log ends when the container restarts or a proxy closes the stream: open it
      // again and go on after the last line shown.
      for (let again = false; !signal.aborted; again = true) {
        try {
          if (!again || !document.hidden) await read(again);
        } catch {
          if (!signal.aborted) setFailed(true);
        }
        if (!follow) return;
        await new Promise((resolve) => setTimeout(resolve, REOPEN_MS));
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
          <label className="flex cursor-pointer items-center gap-2 text-sm">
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
          {failed && lines.length === 0 ? (
            <p className="text-danger">{t("logsError")}</p>
          ) : visible.length === 0 ? (
            <p className="text-muted">{t("logsEmpty")}</p>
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
          {failed && lines.length > 0 && <span className="text-danger"> · {t("logsError")}</span>}
        </div>
      </Card>
    </section>
  );
}
