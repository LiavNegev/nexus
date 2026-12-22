"use client";

import { PageError } from "@/components/page-error";

// Any other page (sign-in, setup, invite) or the panel frame itself failed to load.
export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl items-center p-6">
      <PageError {...props} />
    </main>
  );
}
