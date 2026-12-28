"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

/** A new object per save, so two saves in a row are two messages. */
export interface SaveState {
  kind: "idle" | "saving" | "saved" | "error";
}

/**
 * Settings that are saved the moment they change (PUT of the whole value). Saves go one at a time
 * and only the newest waits, so quick changes cannot arrive out of order. When one fails, the
 * screen goes back to what the server has.
 */
export function useSaved<T>(url: string, initial: T) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<SaveState>({ kind: "idle" });
  const saved = useRef(initial);
  const waiting = useRef<{ value: T } | null>(null);
  const busy = useRef(false);

  const save = async (next: T) => {
    setValue(next);
    setStatus({ kind: "saving" });
    waiting.current = { value: next };
    if (busy.current) return;
    busy.current = true;
    let ok = true;
    while (waiting.current) {
      const { value: body }: { value: T } = waiting.current;
      waiting.current = null;
      try {
        const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        ok = response.ok;
      } catch {
        ok = false;
      }
      if (ok) saved.current = body;
    }
    busy.current = false;
    if (!ok) setValue(saved.current);
    setStatus({ kind: ok ? "saved" : "error" });
    // The bar in the shell, and this page when it is opened again, come from the server.
    router.refresh();
  };

  return { value, save: (next: T) => void save(next), status };
}
