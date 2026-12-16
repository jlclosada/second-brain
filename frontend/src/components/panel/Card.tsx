import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useCallback, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { PANEL_KEY, type PanelToday } from "../../lib/panel";
import { cx } from "../ui";

/** Tarjeta del panel: cristal con el radio y el brillo del tema. */
export function Card({
  title,
  icon,
  meta,
  children,
  className,
  hero,
  i = 0,
}: {
  title?: string;
  icon?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  hero?: boolean;
  i?: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 14, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: 0.035 * i, type: "spring", stiffness: 170, damping: 22 }}
      className={cx("panel-card flex h-full min-w-0 flex-col p-5", hero && "panel-card-hero", className)}
    >
      {title && (
        <header className="mb-4 flex items-center gap-2.5">
          {icon && (
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-cobalt-soft text-cobalt ring-1 ring-cobalt/25 ring-inset">{icon}</span>
          )}
          <h2 className="panel-title min-w-0 flex-1 truncate">{title}</h2>
          {meta && <span className="shrink-0 font-mono text-[0.7rem] text-faint tabular">{meta}</span>}
        </header>
      )}
      {children}
    </motion.section>
  );
}

/** Anillo de progreso con el color del tema. */
export function Ring({ value, size = 120, stroke = 10, children, label }: { value: number; size?: number; stroke?: number; children?: ReactNode; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / 0.07)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--cobalt)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ type: "spring", stiffness: 55, damping: 16 }}
          style={{ filter: "drop-shadow(0 0 8px color-mix(in srgb, var(--cobalt) 55%, transparent))" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

/** Botón redondo de sumar o restar. */
export function RoundBtn({ label, onClick, children, accent, disabled, className }: { label: string; onClick: () => void; children: ReactNode; accent?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "flex size-9 shrink-0 items-center justify-center rounded-full transition active:scale-90 disabled:opacity-40",
        accent ? "panel-accent-btn" : "bg-white/[0.06] text-muted ring-1 ring-white/10 ring-inset hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Barra de N segmentos: se pulsa uno para fijar el valor (rueda de la vida, ánimo…). */
export function Segments({ value, max, onPick, label, size = "md" }: { value: number | null; max: number; onPick?: (v: number) => void; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {Array.from({ length: max }, (_, i) => {
        const on = value !== null && i < value;
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={value === i + 1}
            aria-label={`${i + 1}`}
            disabled={!onPick}
            onClick={() => onPick?.(i + 1)}
            className={cx("flex-1 rounded-full transition-colors", size === "sm" ? "h-1.5" : "h-2", on ? "bg-cobalt" : "bg-white/[0.08] hover:bg-white/[0.16]")}
          />
        );
      })}
    </div>
  );
}

/** Ejecuta un cambio del panel y deja la respuesta (el día completo) en la caché. */
export function usePanelAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<PanelToday | unknown>, opts: { ok?: string; refresh?: string[][] } = {}) => {
      setBusy(true);
      try {
        const out = await fn();
        if (out && typeof out === "object" && "progress" in out && "plan" in out) qc.setQueryData(PANEL_KEY, out);
        else qc.invalidateQueries({ queryKey: PANEL_KEY });
        for (const key of opts.refresh ?? []) qc.invalidateQueries({ queryKey: key });
        if (opts.ok) toast.success(opts.ok);
        return out;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo guardar");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [qc],
  );
  return { run, busy };
}
