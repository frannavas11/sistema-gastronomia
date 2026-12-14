"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { addCashMovement, closeCashSession, openCashSession } from "@/app/admin/actions";
import {
  MAX_CASH_NOTE_LENGTH,
  MAX_MOVEMENT_REASON_LENGTH,
  describeDifference,
  expectedCash,
  formatCash,
  type CashMovement,
  type CashMovementKind,
  type CashSummary,
} from "@/lib/cashRegister";
import { formatDateTimeAR, formatTimeAR, parseAmountInput } from "@/lib/format";

const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 bg-background border border-border rounded-xl text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-brand focus:bg-surface";
const PRIMARY_CLASS =
  "min-h-[44px] px-6 rounded-full bg-brand text-brand-contrast text-sm font-semibold hover:bg-brand-dark disabled:opacity-60 active:scale-[0.97] transition-[background-color,transform,opacity] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/30 inline-flex items-center justify-center gap-2";
const SECONDARY_CLASS =
  "min-h-[44px] px-4 rounded-full border border-border bg-surface text-sm font-semibold text-text-primary hover:border-border-strong disabled:opacity-60 active:scale-[0.97] transition-[border-color,transform,opacity] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand inline-flex items-center justify-center gap-2";
const CARD_CLASS = "bg-surface border border-border rounded-3xl p-6 sm:p-8 space-y-5";

const MOVEMENT_OPTIONS: { value: CashMovementKind; label: string }[] = [
  { value: "out", label: "Retiro o gasto" },
  { value: "in", label: "Ingreso" },
];

/** Ejecuta una acción del panel evitando el doble envío y mostrando el error. */
function useSubmit() {
  const busy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit<T extends object>(
    run: () => Promise<({ success: true } & T) | { success: false; error: string }>,
    onSuccess: (result: T) => void,
  ) {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await run();
      if (res.success) onSuccess(res);
      else setError(res.error);
    } catch {
      // Sin respuesta no se sabe si se guardó: se pide revisar antes de repetir
      setError("Se cortó la conexión. Recargá la página para ver si se guardó antes de repetirlo.");
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return { submitting, error, setError, submit };
}

function FormError({ id, message }: { id: string; message: string | null }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="p-3.5 rounded-xl bg-error-soft border border-error-border text-xs text-error">
      {message}
    </p>
  );
}

function AmountField({
  label,
  name,
  value,
  onChange,
  errorId,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  errorId?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-3.5 flex items-center text-sm text-text-tertiary pointer-events-none"
        >
          $
        </span>
        <input
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          maxLength={14}
          value={value}
          placeholder="0"
          aria-describedby={errorId}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
          className={`${INPUT_CLASS} pl-7 tabular-nums`}
        />
      </div>
    </div>
  );
}

function OpenForm({ storeId }: { storeId: string }) {
  const [amount, setAmount] = useState("");
  const { submitting, error, setError, submit } = useSubmit();
  const errorId = useId();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseAmountInput(amount);
    if (value === null) {
      setError("Ingresá con cuánto efectivo arrancás (puede ser 0).");
      return;
    }
    submit(
      () => openCashSession(storeId, value),
      () => toast.success("Caja abierta."),
    );
  };

  return (
    <form onSubmit={handleSubmit} noValidate className={CARD_CLASS}>
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Abrir la caja</h2>
        <p className="text-sm text-text-secondary">Contá el cambio que tenés antes de empezar.</p>
      </div>
      <AmountField
        label="Efectivo inicial"
        name="opening_amount"
        value={amount}
        onChange={setAmount}
        errorId={error ? errorId : undefined}
      />
      <FormError id={errorId} message={error} />
      <button type="submit" disabled={submitting} className={PRIMARY_CLASS}>
        {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        {submitting ? "Abriendo…" : "Abrir caja"}
      </button>
    </form>
  );
}

function MovementForm({ storeId, sessionId }: { storeId: string; sessionId: string }) {
  const [kind, setKind] = useState<CashMovementKind>("out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { submitting, error, setError, submit } = useSubmit();
  const errorId = useId();
  const reasonId = useId();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = parseAmountInput(amount);
    if (!value) {
      setError("Ingresá un monto mayor a 0.");
      return;
    }
    if (!reason.trim()) {
      setError("Escribí el motivo del movimiento.");
      return;
    }
    submit(
      () => addCashMovement({ storeId, sessionId, kind, amount: value, reason }),
      () => {
        setAmount("");
        setReason("");
        toast.success(kind === "out" ? "Retiro anotado." : "Ingreso anotado.");
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} noValidate className={CARD_CLASS}>
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Anotar un movimiento</h2>
        <p className="text-sm text-text-secondary">
          Efectivo que entra o sale sin ser una venta: proveedores, cadete, más cambio.
        </p>
      </div>
      <div
        role="group"
        aria-label="Tipo de movimiento"
        className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 border border-border"
      >
        {MOVEMENT_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={kind === option.value}
            onClick={() => setKind(option.value)}
            className={`min-h-[44px] px-2 rounded-lg text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              kind === option.value
                ? "bg-surface text-brand-fg shadow-xs font-semibold"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <AmountField
          label="Monto"
          name="movement_amount"
          value={amount}
          onChange={setAmount}
          errorId={error ? errorId : undefined}
        />
        <div>
          <label htmlFor={reasonId} className="block text-xs font-medium text-text-secondary mb-1">
            Motivo
          </label>
          <input
            id={reasonId}
            name="movement_reason"
            type="text"
            autoComplete="off"
            maxLength={MAX_MOVEMENT_REASON_LENGTH}
            value={reason}
            placeholder="Ej. Pago al verdulero…"
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => setReason(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
      </div>
      <FormError id={errorId} message={error} />
      <button type="submit" disabled={submitting} className={SECONDARY_CLASS}>
        {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        {submitting ? "Anotando…" : "Anotar"}
      </button>
    </form>
  );
}

function CloseForm({
  storeId,
  sessionId,
  expected,
}: {
  storeId: string;
  sessionId: string;
  expected: number;
}) {
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { submitting, error, setError, submit } = useSubmit();
  const errorId = useId();
  const noteId = useId();
  const value = parseAmountInput(counted);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value === null) {
      setError("Ingresá cuánto efectivo contaste.");
      return;
    }
    if (!confirming) {
      setError(null);
      setConfirming(true);
      return;
    }
    submit(
      () => closeCashSession({ storeId, sessionId, countedAmount: value, note }),
      // El resultado que vale es el del servidor: pudo entrar una venta mientras contaban
      (res) => toast.success(`Caja cerrada. ${describeDifference(res.difference)}.`),
    );
  };

  return (
    <form onSubmit={handleSubmit} noValidate className={CARD_CLASS}>
      <div>
        <h2 className="font-serif text-2xl text-text-primary">Cerrar la caja</h2>
        <p className="text-sm text-text-secondary">Contá todo el efectivo, incluido el cambio inicial.</p>
      </div>
      <AmountField
        label="Efectivo contado"
        name="counted_amount"
        value={counted}
        onChange={(next) => {
          setCounted(next);
          setConfirming(false);
        }}
        errorId={error ? errorId : undefined}
      />
      <p aria-live="polite" className="text-sm font-semibold text-text-primary tabular-nums min-h-[1.25rem]">
        {value !== null && describeDifference(value - expected)}
      </p>
      <div>
        <label htmlFor={noteId} className="block text-xs font-medium text-text-secondary mb-1">
          Nota (opcional)
        </label>
        <textarea
          id={noteId}
          name="note"
          rows={2}
          maxLength={MAX_CASH_NOTE_LENGTH}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={`${INPUT_CLASS} py-2.5`}
        />
      </div>
      <FormError id={errorId} message={error} />
      {confirming && (
        <p role="status" className="text-sm text-warning-fg">
          Una vez cerrada no se puede modificar.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={submitting} className={PRIMARY_CLASS}>
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {submitting ? "Cerrando…" : confirming ? "Confirmar cierre" : "Cerrar caja"}
        </button>
        {confirming && !submitting && (
          <button type="button" onClick={() => setConfirming(false)} className={SECONDARY_CLASS}>
            Volver
          </button>
        )}
      </div>
    </form>
  );
}

interface CashRegisterClientProps {
  storeId: string;
  /** `null`: no hay caja abierta. */
  open: {
    session: { id: string; opened_at: string; opening_amount: number };
    summary: CashSummary;
    movements: CashMovement[];
  } | null;
}

/** Caja del turno: apertura, movimientos y cierre. Los montos llegan siempre del servidor. */
export function CashRegisterClient({ storeId, open }: CashRegisterClientProps) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();

  if (!open) return <OpenForm storeId={storeId} />;

  const { session, summary, movements } = open;
  const expected = expectedCash(session.opening_amount, summary);
  const rows = [
    { label: "Efectivo inicial", value: session.opening_amount },
    { label: `Ventas en efectivo (${summary.cash_orders})`, value: summary.cash_sales },
    { label: "Ingresos", value: summary.movements_in },
    { label: "Retiros y gastos", value: summary.movements_out ? -summary.movements_out : 0 },
  ];

  return (
    <div className="space-y-6">
      <section aria-labelledby="open-title" className={CARD_CLASS}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="open-title" className="font-serif text-2xl text-text-primary">
              Caja abierta
            </h2>
            <p className="text-sm text-text-secondary">Desde el {formatDateTimeAR(session.opened_at)}</p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => startRefresh(() => router.refresh())}
            className={SECONDARY_CLASS}
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
              aria-hidden="true"
            />
            Actualizar
          </button>
        </div>
        <dl className="space-y-2 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline gap-2">
              <dt className="text-text-secondary">{row.label}</dt>
              <span className="leader" aria-hidden="true" />
              <dd className="tabular-nums text-text-primary">{formatCash(row.value)}</dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 pt-3 border-t border-border">
            <dt className="font-semibold text-text-primary">Tendría que haber</dt>
            <dd className="font-serif text-3xl tabular-nums text-text-primary">{formatCash(expected)}</dd>
          </div>
        </dl>
        <p className="text-xs text-text-secondary">
          Cuenta los pedidos en efectivo registrados desde que abriste y las mesas cobradas en efectivo.
          Si un pedido no se concretó, cancelalo antes de cerrar.
        </p>
        {movements.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-text-primary">Movimientos</h3>
            <ul className="mt-2 divide-y divide-border max-h-72 overflow-y-auto">
              {movements.map((movement) => (
                <li key={movement.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words text-text-primary">
                    <span className="text-text-tertiary tabular-nums">{formatTimeAR(movement.created_at)}</span>{" "}
                    {movement.reason}
                  </span>
                  <span className="shrink-0 tabular-nums text-text-primary">
                    {movement.kind === "out" ? "−" : "+"}
                    {formatCash(movement.amount)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-text-secondary">
              ¿Te equivocaste? Anotá el movimiento contrario por el mismo monto.
            </p>
          </div>
        )}
      </section>

      <MovementForm storeId={storeId} sessionId={session.id} />
      <CloseForm storeId={storeId} sessionId={session.id} expected={expected} />
    </div>
  );
}
