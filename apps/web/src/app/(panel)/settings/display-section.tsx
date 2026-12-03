"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useState } from "react";
import { Segmented } from "@/components/segmented";
import type { DisplayPrefs } from "@/components/display-prefs";

type Theme = "system" | "light" | "dark";

/** Every choice is saved the moment it is made (PATCH /me) and the page re-renders with it. */
export function DisplaySection({ theme: initialTheme, prefs }: { theme: Theme; prefs: DisplayPrefs }) {
  const t = useTranslations("settings.display");
  const tTheme = useTranslations("theme");
  const locale = useLocale() as "he" | "en";
  const router = useRouter();
  const { setTheme } = useTheme();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async (body: Record<string, string>) => {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/v1/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(String(response.status));
      router.refresh();
    } catch {
      setError(true);
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <Segmented
        label={t("language")}
        value={locale}
        disabled={busy}
        options={[
          { value: "he", label: t("languageHe") },
          { value: "en", label: t("languageEn") },
        ]}
        onChange={(value) => void save({ locale: value })}
      />
      <Segmented
        label={tTheme("label")}
        value={initialTheme}
        disabled={busy}
        options={[
          { value: "system", label: tTheme("system") },
          { value: "light", label: tTheme("light") },
          { value: "dark", label: tTheme("dark") },
        ]}
        onChange={(value) => {
          setTheme(value);
          void save({ theme: value });
        }}
      />
      <Segmented
        label={t("timeFormat")}
        value={prefs.timeFormat}
        disabled={busy}
        options={[
          { value: "24h", label: t("time24") },
          { value: "12h", label: t("time12") },
        ]}
        onChange={(value) => void save({ timeFormat: value })}
      />
      <Segmented
        label={t("dateFormat")}
        value={prefs.dateFormat}
        disabled={busy}
        options={[
          { value: "dmy", label: t("dateDmy") },
          { value: "mdy", label: t("dateMdy") },
          { value: "ymd", label: t("dateYmd") },
        ]}
        onChange={(value) => void save({ dateFormat: value })}
      />
      <Segmented
        label={t("weekStart")}
        value={prefs.weekStart}
        disabled={busy}
        options={[
          { value: "sunday", label: t("sunday") },
          { value: "monday", label: t("monday") },
        ]}
        onChange={(value) => void save({ weekStart: value })}
      />
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t("failed")}
        </p>
      )}
    </div>
  );
}
