import { useTranslations } from "next-intl";

/** "1.2.3 → 1.3.0". Left to right in every language, like the version numbers themselves. */
export function Versions({ current, next }: { current: string | null; next: string | null }) {
  const t = useTranslations("server.control");
  if (!current && !next) return null;
  return (
    <span dir="ltr" className="inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 font-mono text-xs tabular-nums">
      {current && <span className="break-all text-muted">{current}</span>}
      {next && next !== current && (
        <>
          <span aria-hidden className="text-muted">
            →
          </span>
          <span className="sr-only">{t("becomes")}</span>
          <span className="break-all">{next}</span>
        </>
      )}
    </span>
  );
}
