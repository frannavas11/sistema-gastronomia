"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { checkSlugAvailability, createStore } from "@/app/superadmin/actions";
import { generatePassword } from "@/lib/password";
import { SLUG_MAX_LENGTH, slugError, slugify } from "@/lib/slug";
import type { StorePlan } from "@/lib/subscription";
import type { StoreCredentials } from "@/types/superadmin";
import { StoreCredentialsCard } from "./StoreCredentialsCard";
import { SubscriptionFields } from "./SubscriptionFields";
import { INPUT_CLASS, LABEL_CLASS, NETWORK_ERROR, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./styles";

const SLUG_DEBOUNCE_MS = 400;

interface CreateStoreFormProps {
  baseUrl: string;
  /** Hoy y vencimiento sugerido ("YYYY-MM-DD", hora AR). Los calcula el servidor: no rompen la hidratación. */
  today: string;
  defaultPaidUntil: string;
}

interface CreatedStore {
  storeId: string;
  credentials: StoreCredentials;
  warning?: string;
}

/** Resultado del chequeo, atado al slug consultado: si el slug cambió, se ignora. */
interface SlugCheck {
  slug: string;
  /** null = no se pudo verificar. */
  available: boolean | null;
  message: string;
}

export function CreateStoreForm({ baseUrl, today, defaultPaidUntil }: CreateStoreFormProps) {
  const id = useId();

  const [name, setName] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [plan, setPlan] = useState<StorePlan>("standard");
  const [paidUntil, setPaidUntil] = useState(defaultPaidUntil);
  const [withTemplate, setWithTemplate] = useState(true);

  const [slugCheck, setSlugCheck] = useState<SlugCheck | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // Se apilan: crear otro local no descarta credenciales que todavía no se entregaron
  const [created, setCreated] = useState<CreatedStore[]>([]);

  // Automático desde el nombre hasta que se edita a mano
  const slug = customSlug ?? slugify(name);
  const localSlugError = slug ? slugError(slug) : null;
  const currentCheck = slugCheck?.slug === slug ? slugCheck : null;
  const slugTaken = currentCheck?.available === false;

  useEffect(() => {
    if (!slug || slugError(slug)) return;
    let stale = false;
    const timer = setTimeout(async () => {
      let check: SlugCheck;
      try {
        const res = await checkSlugAvailability(slug);
        check = res.success
          ? {
              slug,
              available: res.available,
              message: res.available ? "Disponible." : (res.reason ?? "Ese slug no está disponible."),
            }
          : { slug, available: null, message: res.error };
      } catch {
        check = {
          slug,
          available: null,
          message: "No se pudo verificar. Se vuelve a revisar al crear el local.",
        };
      }
      if (!stale) setSlugCheck(check);
    }, SLUG_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const handleGenerate = () => {
    setPassword(generatePassword());
    setShowPassword(true);
  };

  const resetForm = () => {
    setName("");
    setCustomSlug(null);
    setPhone("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setPlan("standard");
    setPaidUntil(defaultPaidUntil);
    setWithTemplate(true);
    setSlugCheck(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const invalidSlug = slugError(slug);
    if (invalidSlug) {
      setError(invalidSlug);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createStore({
        name,
        slug,
        phoneWhatsapp: phone,
        ownerEmail: email,
        password,
        plan,
        paidUntilDate: paidUntil || null,
        withTemplate,
      });
      if (res.success) {
        const { storeId, credentials, warning } = res;
        setCreated((prev) => [{ storeId, credentials, warning }, ...prev]);
        resetForm();
        if (warning) toast.warning("Local creado, con un aviso.", { description: warning });
        else toast.success("Local creado.");
      } else {
        setError(res.error);
      }
    } catch {
      setError(NETWORK_ERROR);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const slugMessage = !slug
    ? "Se arma solo a partir del nombre."
    : (localSlugError ?? currentCheck?.message ?? "Verificando…");
  const slugTone =
    localSlugError || slugTaken
      ? "text-error"
      : currentCheck?.available
        ? "text-success"
        : "text-text-secondary";

  return (
    <div className="space-y-5">
      {created.map((item) => (
        <StoreCredentialsCard
          key={item.storeId}
          credentials={item.credentials}
          warning={item.warning}
          baseUrl={baseUrl}
          onClose={() => setCreated((prev) => prev.filter((c) => c.storeId !== item.storeId))}
        />
      ))}

      <form
        onSubmit={handleSubmit}
        autoComplete="off"
        aria-busy={submitting}
        className="rounded-3xl border border-border bg-surface p-5 sm:p-6"
      >
        <fieldset disabled={submitting} className="min-w-0 space-y-5">
          <legend className="sr-only">Datos del local nuevo</legend>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-name`} className={LABEL_CLASS}>
                Nombre del local
              </label>
              <input
                id={`${id}-name`}
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Pizzería Don José"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor={`${id}-slug`} className={LABEL_CLASS}>
                Slug (dirección de la carta)
              </label>
              <input
                id={`${id}-slug`}
                type="text"
                required
                maxLength={SLUG_MAX_LENGTH}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={slug}
                // Vaciarlo vuelve al modo automático
                onChange={(e) =>
                  setCustomSlug(e.target.value.toLowerCase().replace(/\s+/g, "-") || null)
                }
                placeholder="pizzeria-don-jose"
                aria-invalid={Boolean(localSlugError) || slugTaken}
                aria-describedby={`${id}-slug-hint`}
                className={INPUT_CLASS}
              />
              <p id={`${id}-slug-hint`} className="mt-1 text-xs break-words">
                {slug && (
                  <span className="text-text-tertiary break-all">{`${baseUrl}/${slug}`} · </span>
                )}
                <span aria-live="polite" className={slugTone}>
                  {slugMessage}
                </span>
              </p>
            </div>

            <div>
              <label htmlFor={`${id}-phone`} className={LABEL_CLASS}>
                WhatsApp
              </label>
              <input
                id={`${id}-phone`}
                type="tel"
                inputMode="tel"
                required
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="5491122334455"
                className={`${INPUT_CLASS} tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor={`${id}-email`} className={LABEL_CLASS}>
                Email del dueño
              </label>
              <input
                id={`${id}-email`}
                type="email"
                required
                maxLength={254}
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="dueno@comercio.com"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${id}-password`} className={LABEL_CLASS}>
              Contraseña
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  id={`${id}-password`}
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={72}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${INPUT_CLASS} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute inset-y-0 right-0 w-11 flex items-center justify-center rounded-xl text-text-tertiary hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <button type="button" onClick={handleGenerate} className={SECONDARY_BUTTON}>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Generar
              </button>
            </div>
          </div>

          <SubscriptionFields
            plan={plan}
            onPlanChange={setPlan}
            paidUntil={paidUntil}
            onPaidUntilChange={setPaidUntil}
            minDate={today}
          />

          <label className="min-h-[44px] flex items-center gap-3 text-sm text-text-primary cursor-pointer">
            <input
              type="checkbox"
              checked={withTemplate}
              onChange={(e) => setWithTemplate(e.target.checked)}
              className="w-5 h-5 shrink-0 accent-brand"
            />
            Crear carta plantilla (categorías y productos de ejemplo)
          </label>

          {error && (
            <p
              role="alert"
              className="p-3 rounded-2xl bg-error-soft border border-error-border text-sm text-error break-words"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || slugTaken || Boolean(localSlugError)}
            className={`${PRIMARY_BUTTON} w-full sm:w-auto min-h-[48px] px-6`}
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="w-4 h-4" aria-hidden="true" />
            )}
            {submitting ? "Creando local…" : "Crear local"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
