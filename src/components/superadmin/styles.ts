/** Clases y textos compartidos del panel de superadmin. */
export const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface transition-colors disabled:opacity-60";

export const LABEL_CLASS = "block text-xs font-medium text-text-secondary mb-1";

const BUTTON_BASE =
  "min-h-[44px] px-4 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

export const PRIMARY_BUTTON = `${BUTTON_BASE} bg-brand text-brand-contrast hover:bg-brand-dark`;

export const SECONDARY_BUTTON = `${BUTTON_BASE} border border-border-strong bg-surface text-text-primary hover:bg-surface-2`;

export const DANGER_BUTTON = `${BUTTON_BASE} bg-error-solid text-white hover:bg-error-solid/90`;

/** Error de red en una action: no se sabe si el servidor llegó a aplicar el cambio. */
export const NETWORK_ERROR =
  "No pudimos confirmar el resultado. Recargá la página y revisá el local antes de reintentar.";
