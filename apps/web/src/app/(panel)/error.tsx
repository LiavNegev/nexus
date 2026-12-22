"use client";

import { PageError } from "@/components/page-error";

// A panel page whose data failed to load: the message replaces only the page, the menu stays.
export default function PanelError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageError {...props} />;
}
