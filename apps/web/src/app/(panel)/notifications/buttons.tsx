"use client";

import { Check, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui";

function usePost() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const post = (url: string) =>
    startTransition(async () => {
      await fetch(url, { method: "POST" });
      router.refresh();
    });
  return { pending, post };
}

export function MarkAllReadButton({ label }: { label: string }) {
  const { pending, post } = usePost();
  return (
    <Button variant="outline" disabled={pending} onClick={() => post("/api/v1/notifications/read-all")}>
      <CheckCheck aria-hidden className="size-4" />
      {label}
    </Button>
  );
}

export function MarkReadButton({ id, label }: { id: string; label: string }) {
  const { pending, post } = usePost();
  return (
    <Button
      variant="ghost"
      className="size-9 shrink-0 px-0"
      disabled={pending}
      aria-label={label}
      title={label}
      onClick={() => post(`/api/v1/notifications/${id}/read`)}
    >
      <Check aria-hidden className="size-4" />
    </Button>
  );
}
