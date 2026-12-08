-- Migración: horarios de apertura automáticos (opcional por local)
-- hours_mode = 'manual' (por defecto): se usa is_open como hasta ahora; nada cambia para los locales.
-- hours_mode = 'auto': abierto según opening_hours (hora de Mendoza), salvo que closed_until
--   esté en el futuro ("cerrar hasta el próximo turno" desde el panel).
-- opening_hours: [{ "day": 0-6 (0 = domingo), "open": "HH:MM", "close": "HH:MM" }, ...]
--   close <= open significa que el turno termina al día siguiente (ej. 20:00 a 01:00).
-- Sigue rigiendo la regla de stores: sólo service_role escribe (validación en el servidor).

BEGIN;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS hours_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS opening_hours jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS closed_until timestamptz;

ALTER TABLE public.stores
  DROP CONSTRAINT IF EXISTS stores_hours_mode_check,
  ADD CONSTRAINT stores_hours_mode_check CHECK (hours_mode IN ('manual', 'auto')),
  DROP CONSTRAINT IF EXISTS stores_opening_hours_check,
  ADD CONSTRAINT stores_opening_hours_check CHECK (
    jsonb_typeof(opening_hours) = 'array' AND jsonb_array_length(opening_hours) <= 21
  );

COMMIT;

-- Verificación posterior (los locales existentes quedan en 'manual'):
-- SELECT hours_mode, count(*) FROM public.stores GROUP BY 1;
