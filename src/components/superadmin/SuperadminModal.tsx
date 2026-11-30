"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface SuperadminModalProps {
  eyebrow: string;
  title: string;
  /** Mientras hay una acción en curso no se puede cerrar. */
  busy?: boolean;
  /** false: sólo cierra con la X, ni Escape ni un toque afuera (contenido que no se vuelve a ver). */
  dismissOnOverlay?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** Carcasa de los modales del superadmin (mismo patrón que CloseTableDialog). */
export function SuperadminModal({
  eyebrow,
  title,
  busy = false,
  dismissOnOverlay = true,
  onClose,
  children,
}: SuperadminModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const closeRef = useRef({ onClose, busy, dismissOnOverlay });
  useEffect(() => {
    closeRef.current = { onClose, busy, dismissOnOverlay };
  }, [onClose, busy, dismissOnOverlay]);

  // Escape, foco contenido, bloqueo de scroll, foco inicial y restauración del foco
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => {
      const panel = panelRef.current;
      (panel?.querySelector<HTMLElement>("[data-autofocus]") ?? panel)?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        const current = closeRef.current;
        if (!current.busy && current.dismissOnOverlay) current.onClose();
        return;
      }
      const panel = panelRef.current;
      if (e.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !panel.contains(active) || active === panel;
      if (!first) {
        e.preventDefault();
        panel.focus();
      } else if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6 animate-fade [animation-duration:200ms]"
      onMouseDown={(e) => {
        if (dismissOnOverlay && !busy && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl shadow-xl text-text-primary flex flex-col max-h-dvh overflow-y-auto focus:outline-none"
      >
        <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <p className="eyebrow text-brand-fg">{eyebrow}</p>
            <h2 id={titleId} className="mt-1 font-serif text-3xl text-text-primary break-words">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar"
            className="shrink-0 min-h-[44px] min-w-[44px] rounded-full text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors flex items-center justify-center disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>
        <div className="px-5 safe-bottom space-y-5">
          <div className="perforation" aria-hidden="true" />
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
