"use client";

import type { LucideIcon } from "lucide-react";

/** Botonera segmentada con estilo del panel. */
export function PosSegmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; icon: LucideIcon }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="block text-xs font-medium text-text-secondary mb-1.5">{label}</legend>
      <div
        className={`grid gap-1 rounded-xl bg-surface-2 p-1 border border-border ${
          options.length === 3 ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        {options.map((opt) => {
          const active = opt.value === value;
          const Icon = opt.icon;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? "bg-surface text-brand-fg shadow-xs font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
