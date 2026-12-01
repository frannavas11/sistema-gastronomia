"use client";

/** Está en /admin (no en el grupo) para cubrir también los errores del layout del panel. */
export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="paper min-h-screen flex flex-col items-center justify-center p-6 text-center">
      <p className="eyebrow text-brand-fg">Panel</p>
      <h1 className="mt-3 font-serif text-4xl text-text-primary tracking-tight">
        No pudimos cargar tus datos
      </h1>
      <p className="mt-4 font-serif italic text-lg text-text-secondary max-w-sm">
        Tus datos no se perdieron: falló la conexión con el servidor. Probá de nuevo.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-8 min-h-[48px] px-6 rounded-full bg-ink text-ink-contrast text-sm font-semibold hover:bg-ink/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
      >
        Reintentar
      </button>
    </main>
  );
}
