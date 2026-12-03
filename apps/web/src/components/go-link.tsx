import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A "go to" text link ("All notifications", "Open the list"): text colour, underline on hover and
 * a chevron that points forward in either direction. Not orange: orange is kept for the current
 * selection, the main action and things that need attention.
 */
export function GoLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-0.5 text-sm font-medium text-text underline-offset-4 hover:underline", className)}>
      {children}
      <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
    </Link>
  );
}
