"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A dialog over the page, open for as long as it is rendered. Escape and `onClose` close it;
 * the browser keeps the keyboard inside and gives the focus back afterwards.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // The close event arrives late; React's development double mount has opened it again by then.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(92vw,32rem)] overflow-y-auto overscroll-contain card p-5 text-text backdrop:bg-black/50"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}
