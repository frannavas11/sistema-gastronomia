"use client";

import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { formatCurrencyARS } from "@/lib/format";
import type {
  ProductOptionGroupWithItems,
  ProductOptionItem,
  ProductWithOptions,
  SelectedOptionItem,
} from "@/types/store";

function initialSelection(groups: ProductOptionGroupWithItems[]) {
  const map: Record<string, ProductOptionItem[]> = {};
  for (const group of groups) {
    // Si un grupo obligatorio tiene una única opción, se preselecciona
    map[group.id] = group.is_required && group.items.length === 1 ? [group.items[0]] : [];
  }
  return map;
}

/**
 * Estado compartido de selección de grupos/adicionales (carta pública y POS).
 */
export function useOptionSelection(product: ProductWithOptions) {
  const visibleGroups = useMemo(
    () => product.option_groups.filter((g) => g.items.length > 0),
    [product.option_groups],
  );
  const [selection, setSelection] = useState<Record<string, ProductOptionItem[]>>(() =>
    initialSelection(visibleGroups),
  );

  const missingRequired = visibleGroups.filter(
    (g) => g.is_required && (selection[g.id]?.length ?? 0) === 0,
  );
  const isValid = missingRequired.length === 0;

  const unitPrice = useMemo(
    () =>
      product.base_price +
      Object.values(selection)
        .flat()
        .reduce((sum, item) => sum + (item.price ?? 0), 0),
    [product.base_price, selection],
  );

  const toggleOption = (groupId: string, item: ProductOptionItem, max: number | null) => {
    setSelection((prev) => {
      const current = prev[groupId] ?? [];
      if (current.some((i) => i.id === item.id)) {
        return { ...prev, [groupId]: current.filter((i) => i.id !== item.id) };
      }
      if (max === 1) return { ...prev, [groupId]: [item] };
      if (max !== null && current.length >= max) return prev;
      return { ...prev, [groupId]: [...current, item] };
    });
  };

  const buildSelectedOptions = (): SelectedOptionItem[] =>
    visibleGroups.flatMap((group) =>
      (selection[group.id] ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price ?? 0,
        group_id: group.id,
        group_name: group.name,
      })),
    );

  return {
    visibleGroups,
    selection,
    missingRequired,
    isValid,
    unitPrice,
    toggleOption,
    buildSelectedOptions,
  };
}

interface OptionGroupsListProps {
  groups: ProductOptionGroupWithItems[];
  selection: Record<string, ProductOptionItem[]>;
  onToggle: (groupId: string, item: ProductOptionItem, max: number | null) => void;
  namePrefix: string;
  compact?: boolean;
}

export function OptionGroupsList({
  groups,
  selection,
  onToggle,
  namePrefix,
  compact = false,
}: OptionGroupsListProps) {
  return (
    <>
      {groups.map((group) => {
        const isSingle = group.max_selectable === 1;
        const selected = selection[group.id] ?? [];
        const isMissing = group.is_required && selected.length === 0;
        const atMax =
          !isSingle && group.max_selectable !== null && selected.length >= group.max_selectable;
        const rule = isSingle
          ? "Elegí 1"
          : group.max_selectable
            ? `Hasta ${group.max_selectable}`
            : "Elegí las que quieras";

        return (
          <fieldset key={group.id} className={compact ? undefined : "mt-8"}>
            <div className="flex items-baseline justify-between gap-3">
              <legend
                className={compact ? "font-serif text-lg text-text-primary" : "font-serif text-xl text-text-primary"}
              >
                {group.name}
              </legend>
              <span
                className={`eyebrow shrink-0 px-2 py-0.5 rounded-full ${
                  isMissing
                    ? "bg-brand-light text-brand-fg"
                    : group.is_required
                      ? "bg-success-soft text-success"
                      : "text-text-tertiary"
                }`}
              >
                {group.is_required ? (isMissing ? "Obligatorio" : "Listo") : "Opcional"}
              </span>
            </div>
            <p className="text-xs text-text-tertiary mt-0.5">{rule}</p>

            <div className={`${compact ? "mt-2" : "mt-3"} divide-y divide-border border-y border-border`}>
              {group.items.map((item) => {
                const isSelected = selected.some((i) => i.id === item.id);
                const disabled = atMax && !isSelected;
                return (
                  <label
                    key={item.id}
                    className={`flex items-center gap-3 ${
                      compact ? "min-h-[48px] py-2" : "py-3.5"
                    } select-none group/opt ${
                      disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                    }`}
                  >
                    <input
                      type={isSingle && group.is_required ? "radio" : "checkbox"}
                      name={`${namePrefix}-${group.id}`}
                      checked={isSelected}
                      disabled={disabled}
                      onChange={() => onToggle(group.id, item, group.max_selectable)}
                      className="peer sr-only"
                    />
                    <span
                      className={`w-5 h-5 shrink-0 flex items-center justify-center border-[1.5px] transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand ring-offset-2 ${
                        isSingle ? "rounded-full" : "rounded-md"
                      } ${
                        isSelected
                          ? "border-brand bg-brand text-brand-contrast"
                          : "border-border-strong group-hover/opt:border-text-tertiary"
                      }`}
                    >
                      {isSelected &&
                        (isSingle ? (
                          <span className="w-2 h-2 rounded-full bg-current" />
                        ) : (
                          <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        ))}
                    </span>
                    <span
                      className={`flex-1 ${compact ? "text-sm" : "text-[0.95rem]"} ${
                        isSelected ? "text-text-primary font-medium" : "text-text-secondary"
                      }`}
                    >
                      {item.name}
                    </span>
                    <span className="text-sm tabular-nums text-text-secondary">
                      {item.price ? `+${formatCurrencyARS(item.price)}` : "—"}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}
