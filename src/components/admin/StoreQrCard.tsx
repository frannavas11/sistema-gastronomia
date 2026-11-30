"use client";

import { useMemo, useState } from "react";
import { Copy, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { encode } from "uqr";
import { copyText } from "@/lib/clipboard";

/** Margen blanco obligatorio del QR, en módulos. */
const QUIET_ZONE = 4;
const MIN_PNG_SIZE = 1200;

const BUTTON_CLASS =
  "min-h-[44px] px-4 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

interface StoreQrCardProps {
  slug: string;
  /** URL pública de la carta (la arma el servidor). */
  url: string;
}

/** QR de la carta. Siempre negro sobre blanco, también en modo oscuro: es para imprimir. */
export function StoreQrCard({ slug, url }: StoreQrCardProps) {
  const [downloading, setDownloading] = useState(false);
  // `data` y `size` ya incluyen el margen
  const { data, size } = useMemo(() => encode(url, { ecc: "M", border: QUIET_ZONE }), [url]);

  const path = useMemo(
    () =>
      data
        .map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")).join(""))
        .join(""),
    [data],
  );

  const handleDownload = () => {
    const fail = () => {
      setDownloading(false);
      toast.error("No se pudo generar el PNG. Probá desde otro navegador.");
    };

    setDownloading(true);
    try {
      // Píxeles enteros por módulo: los bordes quedan nítidos al imprimir
      const scale = Math.ceil(MIN_PNG_SIZE / size);
      const canvas = document.createElement("canvas");
      canvas.width = size * scale;
      canvas.height = size * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return fail();

      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "black";
      data.forEach((row, y) =>
        row.forEach((dark, x) => {
          if (dark) ctx.fillRect(x * scale, y * scale, scale, scale);
        }),
      );

      canvas.toBlob((blob) => {
        if (!blob) return fail();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = `qr-${slug}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        // Diferido: revocarla en el acto corta la descarga en algunos navegadores
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        setDownloading(false);
      }, "image/png");
    } catch {
      fail();
    }
  };

  const handleCopy = async () => {
    if (await copyText(url)) toast.success("Enlace copiado.");
    else toast.error("No se pudo copiar. Copiá el enlace a mano.");
  };

  return (
    <section
      aria-labelledby="qr-title"
      className="rounded-3xl border border-border bg-surface p-5 sm:p-6 flex flex-col sm:flex-row gap-6 sm:items-center"
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`Código QR de la carta: ${url}`}
        shapeRendering="crispEdges"
        className="w-full max-w-[13rem] h-auto shrink-0 mx-auto sm:mx-0 rounded-xl border border-border"
      >
        <rect width={size} height={size} fill="white" />
        <path d={path} fill="black" />
      </svg>

      <div className="min-w-0">
        <p className="eyebrow text-brand-fg">Para la mesa y la vidriera</p>
        <h2 id="qr-title" className="mt-1 font-serif text-3xl text-text-primary">
          Código QR de tu carta
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          Imprimilo tal cual, sin recortar el margen blanco. Antes de imprimir muchos, escanealo con el
          celular.
        </p>
        <p className="mt-2 text-sm text-text-primary break-all select-all">{url}</p>
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className={`${BUTTON_CLASS} bg-brand text-brand-contrast hover:bg-brand-dark`}
          >
            {downloading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-4 h-4" aria-hidden="true" />
            )}
            Descargar PNG
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className={`${BUTTON_CLASS} border border-border-strong bg-surface text-text-primary hover:bg-surface-2`}
          >
            <Copy className="w-4 h-4" aria-hidden="true" />
            Copiar enlace
          </button>
        </div>
      </div>
    </section>
  );
}
