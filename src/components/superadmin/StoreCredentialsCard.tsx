"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, MessageCircle, X } from "lucide-react";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { cleanWhatsAppNumber } from "@/lib/whatsapp";
import type { StoreCredentials } from "@/types/superadmin";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "./styles";

interface StoreCredentialsCardProps {
  credentials: StoreCredentials;
  /** URL pública del sitio (la define el servidor). */
  baseUrl: string;
  warning?: string;
  /** Dentro de un modal: sin marco ni encabezado (los pone el modal). */
  embedded?: boolean;
  onClose?: () => void;
}

/** Acceso del dueño para entregar. La contraseña vive sólo en memoria: al cerrar se pierde. */
export function StoreCredentialsCard({
  credentials,
  baseUrl,
  warning,
  embedded = false,
  onClose,
}: StoreCredentialsCardProps) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);

  // Alta nueva: lleva el foco (y el scroll) a la tarjeta
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const { storeName, slug, email, password } = credentials;
  const publicUrl = `${baseUrl}/${slug}`;
  const loginUrl = `${baseUrl}/admin/login`;
  const phone = cleanWhatsAppNumber(credentials.phoneWhatsapp);

  const message = [
    `¡Hola! Estos son los datos de *${storeName}*:`,
    "",
    `Tu carta: ${publicUrl}`,
    `Tu panel: ${loginUrl}`,
    `Email: ${email}`,
    `Contraseña: ${password}`,
    "",
    "Guardalos en un lugar seguro y no los compartas. Cualquier duda, escribinos.",
  ].join("\n");

  const handleCopy = async () => {
    if (await copyText(message)) {
      setCopied(true);
      toast.success("Datos copiados.");
    } else {
      toast.error("No se pudo copiar. Seleccioná los datos a mano.");
    }
  };

  const links = [
    { label: "Carta pública", href: publicUrl },
    { label: "Panel", href: loginUrl },
  ];

  const body = (
    <>
      {warning && (
        <p className="flex items-start gap-2 p-3 rounded-2xl bg-warning-soft border border-warning-border text-sm text-warning-fg">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          {warning}
        </p>
      )}

      <p className="text-sm text-text-secondary">
        Copiá o enviá estos datos ahora: la contraseña no se vuelve a mostrar.
      </p>

      <dl className="space-y-3 text-sm">
        {links.map((link) => (
          <div key={link.label}>
            <dt className="eyebrow text-text-tertiary">{link.label}</dt>
            <dd>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center text-brand-fg hover:underline underline-offset-4 break-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
              >
                {link.href}
              </a>
            </dd>
          </div>
        ))}
        <div>
          <dt className="eyebrow text-text-tertiary">Email</dt>
          <dd className="mt-0.5 text-text-primary break-all select-all">{email}</dd>
        </div>
        <div>
          <dt className="eyebrow text-text-tertiary">Contraseña</dt>
          <dd className="mt-0.5 font-mono text-base text-text-primary break-all select-all">{password}</dd>
        </div>
      </dl>

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={handleCopy}
          data-autofocus={embedded ? "" : undefined}
          className={`${PRIMARY_BUTTON} flex-1`}
        >
          {copied ? (
            <Check className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Copy className="w-4 h-4" aria-hidden="true" />
          )}
          {copied ? "Copiado" : "Copiar todo"}
        </button>
        {phone.length >= 10 && (
          <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${SECONDARY_BUTTON} flex-1`}
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Enviar por WhatsApp
          </a>
        )}
      </div>
    </>
  );

  if (embedded) return <div className="space-y-4">{body}</div>;

  return (
    <section
      aria-labelledby={titleId}
      className="rounded-3xl border border-success-border bg-surface p-5 sm:p-6 space-y-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow text-success">Local creado</p>
          <h3
            id={titleId}
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 font-serif text-3xl text-text-primary break-words focus:outline-none"
          >
            {storeName}
          </h3>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Cerrar los datos de acceso de ${storeName}`}
            className="shrink-0 min-h-[44px] min-w-[44px] rounded-full text-text-secondary hover:text-text-primary hover:bg-surface-2 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="perforation" aria-hidden="true" />
      {body}
    </section>
  );
}
