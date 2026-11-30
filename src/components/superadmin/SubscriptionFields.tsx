"use client";

import { useId } from "react";
import { PLAN_LABELS, STORE_PLANS, type StorePlan } from "@/lib/subscription";
import { INPUT_CLASS, LABEL_CLASS } from "./styles";

interface SubscriptionFieldsProps {
  plan: StorePlan;
  onPlanChange: (plan: StorePlan) => void;
  /** "YYYY-MM-DD", o "" = sin vencimiento. */
  paidUntil: string;
  onPaidUntilChange: (value: string) => void;
  minDate?: string;
  disabled?: boolean;
  /** Foco inicial cuando los campos abren un modal. */
  autoFocusPlan?: boolean;
}

/** Plan + vencimiento (alta y edición). */
export function SubscriptionFields({
  plan,
  onPlanChange,
  paidUntil,
  onPaidUntilChange,
  minDate,
  disabled,
  autoFocusPlan,
}: SubscriptionFieldsProps) {
  const id = useId();

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={`${id}-plan`} className={LABEL_CLASS}>
          Plan
        </label>
        <select
          id={`${id}-plan`}
          value={plan}
          onChange={(e) => onPlanChange(e.target.value as StorePlan)}
          disabled={disabled}
          data-autofocus={autoFocusPlan ? "" : undefined}
          className={INPUT_CLASS}
        >
          {STORE_PLANS.map((value) => (
            <option key={value} value={value}>
              {PLAN_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${id}-until`} className={LABEL_CLASS}>
          Vencimiento
        </label>
        <input
          id={`${id}-until`}
          type="date"
          value={paidUntil}
          min={minDate}
          max="2099-12-31"
          onChange={(e) => onPaidUntilChange(e.target.value)}
          disabled={disabled}
          aria-describedby={`${id}-until-hint`}
          className={`${INPUT_CLASS} tabular-nums`}
        />
        <p id={`${id}-until-hint`} className="mt-1 text-xs text-text-secondary">
          {paidUntil
            ? "Vence al final de ese día (hora argentina)."
            : "Sin fecha: el local queda sin vencimiento."}
        </p>
        {paidUntil && (
          <button
            type="button"
            onClick={() => onPaidUntilChange("")}
            disabled={disabled}
            className="min-h-[44px] text-xs font-semibold text-brand-fg hover:underline underline-offset-4 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
          >
            Quitar vencimiento
          </button>
        )}
      </div>
    </div>
  );
}
