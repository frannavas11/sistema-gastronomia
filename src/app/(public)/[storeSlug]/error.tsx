"use client";

/** La carta no se pudo cargar (ej. corte de la base): no es un 404 ni una carta vacía. */
export default function StoreError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="paper min-h-screen flex flex-col items-center justify-center p-6 text-center">
      <p className="eyebrow text-brand-fg">Un momento</p>
      <h1 className="mt-3 font-serif text-5xl text-text-primary tracking-tight">
        No pudimos cargar la carta
      </h1>
      <p className="mt-4 font-serif italic text-lg text-text-secondary max-w-sm">
        Puede ser un problema de conexión. Probá de nuevo en unos segundos.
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
