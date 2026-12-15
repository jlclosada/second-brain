// Gráficos de la Rutina, en SVG/HTML a mano: ligeros, con su tooltip y legibles en el móvil.
// Colores: categorías con la paleta validada de lib/life.ts; cumplimiento con una rampa de un solo
// tono (azul), más claro = más cumplido; los días sin datos, en gris del fondo.
import { addDays, getDay, parseISO } from "date-fns";
import { motion } from "motion/react";
import { useRef, useState, type ReactNode } from "react";

import { capitalize, fmt } from "../../lib/dates";
import { CATEGORIES, CATEGORY, duration, pct, type CategoryKey, type Metrics } from "../../lib/life";
import { cx } from "../ui";

export const SCORE_RAMP = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#84b9f3"];
export const scoreColor = (s: number | null) => (s === null ? "rgb(255 255 255 / 0.045)" : SCORE_RAMP[Math.min(4, Math.max(0, Math.ceil(s * 5) - 1))]);

/** Anillo de cumplimiento del día. */
export function ScoreRing({ value, size = 96, stroke = 9, children }: { value: number | null; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={v >= 1 ? "var(--moss)" : "var(--cobalt)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ type: "spring", stiffness: 60, damping: 18 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

function Tip({ x, y, children }: { x: number | string; y: number; children: ReactNode }) {
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 w-max max-w-56 -translate-x-1/2 -translate-y-full rounded-lg border border-line-strong bg-raised px-2.5 py-1.5 text-xs shadow-lift"
      style={{ left: x, top: y - 8 }}
    >
      {children}
    </div>
  );
}

const dayLabel = (iso: string) => capitalize(fmt(iso, "EEEE d 'de' MMMM"));

/** Mapa de calor de un año: cada casilla, un día; el color, cuánto cumpliste. */
export function YearHeatmap({ year, days }: { year: number; days: { date: string; score: number | null; done: number; due: number }[] }) {
  const [hover, setHover] = useState<{ x: number; y: number; d: (typeof days)[number] } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const first = parseISO(`${year}-01-01`);
  const offset = (getDay(first) + 6) % 7; // lunes = 0
  const cell = 11;
  const gap = 3;
  const weeks = Math.ceil((days.length + offset) / 7);
  const width = weeks * (cell + gap);
  const months = Array.from({ length: 12 }, (_, m) => {
    const d = new Date(year, m, 1);
    const idx = Math.round((d.getTime() - first.getTime()) / 86_400_000) + offset;
    return { m, x: Math.floor(idx / 7) * (cell + gap) };
  });
  const today = fmt(new Date(), "yyyy-MM-dd");

  return (
    <div ref={box} className="scrollbar-thin relative overflow-x-auto pb-1" onMouseLeave={() => setHover(null)}>
      <svg
        viewBox={`0 0 ${width + 22} ${7 * (cell + gap) + 18}`}
        style={{ width: "100%", minWidth: 640, maxWidth: (width + 22) * 1.6 }}
        role="img"
        aria-label={`Cumplimiento diario de ${year}`}
      >
        {months.map(({ m, x }) => (
          <text key={m} x={22 + x} y={10} className="fill-[var(--faint)] text-[10px]">
            {fmt(new Date(year, m, 1), "MMM")}
          </text>
        ))}
        {["L", "X", "V"].map((l, i) => (
          <text key={l} x={0} y={16 + i * 2 * (cell + gap) + cell - 2} className="fill-[var(--faint)] text-[9px]">
            {l}
          </text>
        ))}
        {days.map((d, i) => {
          const idx = i + offset;
          const x = 22 + Math.floor(idx / 7) * (cell + gap);
          const y = 16 + (idx % 7) * (cell + gap);
          const future = d.date > today;
          return (
            <rect
              key={d.date}
              x={x}
              y={y}
              width={cell}
              height={cell}
              rx={2.5}
              fill={future ? "transparent" : scoreColor(d.score)}
              stroke={d.date === today ? "var(--ochre)" : future ? "var(--line)" : "none"}
              strokeWidth={d.date === today ? 1.5 : 1}
              strokeDasharray={future && d.date !== today ? "2 2" : undefined}
              onMouseEnter={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const c = box.current!.getBoundingClientRect();
                setHover({ x: r.left - c.left + box.current!.scrollLeft + r.width / 2, y: r.top - c.top, d });
              }}
            />
          );
        })}
      </svg>
      {hover && (
        <Tip x={hover.x} y={hover.y}>
          <p className="font-medium">{dayLabel(hover.d.date)}</p>
          <p className="text-muted">{hover.d.score === null ? (hover.d.due ? "Aún no ha llegado" : "Sin hábitos ese día") : `${hover.d.done} de ${hover.d.due} hábitos · ${pct(hover.d.score)}`}</p>
        </Tip>
      )}
      <div className="mt-2 flex items-center gap-1.5 text-[0.7rem] text-faint">
        Menos
        {SCORE_RAMP.map((c) => (
          <span key={c} className="size-2.5 rounded-[3px]" style={{ background: c }} />
        ))}
        Más
      </div>
    </div>
  );
}

/** Cumplimiento de cada día del rango, en columnas. */
export function ScoreColumns({ days }: { days: Metrics["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const h = 120;
  const today = fmt(new Date(), "yyyy-MM-dd");
  const many = days.length > 40;
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="relative flex items-end justify-around gap-[2px]" style={{ height: h }}>
        {[0.5, 1].map((g) => (
          <span key={g} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line" style={{ bottom: g * h }} />
        ))}
        {days.map((d, i) => (
          <div key={d.date} className="relative mx-auto flex h-full max-w-12 min-w-0 flex-1 items-end" onMouseEnter={() => setHover(i)}>
            {d.score !== null ? (
              <motion.span
                className="block w-full rounded-t-[4px]"
                style={{ background: d.score >= 1 ? "var(--moss)" : "#338ced", opacity: hover === null || hover === i ? 1 : 0.55 }}
                initial={{ height: 0 }}
                animate={{ height: Math.max(3, d.score * h) }}
                transition={{ delay: many ? 0 : i * 0.015, type: "spring", stiffness: 120, damping: 20 }}
              />
            ) : (
              <span className={cx("block h-[3px] w-full rounded-full", d.date > today ? "bg-transparent" : "bg-white/[0.06]")} />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.68rem] text-faint tabular">
        <span>{fmt(days[0].date, many ? "d MMM" : "EEE d")}</span>
        <span>{fmt(days[days.length - 1].date, many ? "d MMM" : "EEE d")}</span>
      </div>
      {hover !== null && (
        <Tip x={`${((hover + 0.5) / days.length) * 100}%`} y={h - (days[hover].score ?? 0) * h}>
          <p className="font-medium">{dayLabel(days[hover].date)}</p>
          <p className="text-muted">{days[hover].score === null ? "Sin datos" : `${days[hover].done} de ${days[hover].due} hábitos · ${pct(days[hover].score)}`}</p>
        </Tip>
      )}
    </div>
  );
}

const AWAKE = CATEGORIES.filter((c) => c.key !== "sueno");

/** Horas despierto por categoría y día, apiladas (el sueño va aparte). */
export function CategoryStack({ days }: { days: Metrics["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const h = 140;
  const totals = days.map((d) => AWAKE.reduce((s, c) => s + (d.minutes[c.key] ?? 0), 0));
  const max = Math.max(60, ...totals);
  const present = AWAKE.filter((c) => days.some((d) => d.minutes[c.key]));
  if (!present.length) return <p className="text-sm text-muted">Apunta lo que haces en la bitácora y aquí verás en qué se van tus horas.</p>;
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="flex items-end justify-around gap-[2px]" style={{ height: h }}>
        {days.map((d, i) => (
          <div key={d.date} className="mx-auto flex h-full max-w-12 min-w-0 flex-1 flex-col-reverse gap-[2px]" onMouseEnter={() => setHover(i)} style={{ opacity: hover === null || hover === i ? 1 : 0.55 }}>
            {present.map((c) =>
              d.minutes[c.key] ? <span key={c.key} className="block w-full first:rounded-b-[2px] last:rounded-t-[4px]" style={{ height: ((d.minutes[c.key] ?? 0) / max) * h, background: c.color }} /> : null,
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.68rem] text-faint tabular">
        <span>{fmt(days[0].date, days.length > 40 ? "d MMM" : "EEE d")}</span>
        <span>máx. {duration(max)}</span>
        <span>{fmt(days[days.length - 1].date, days.length > 40 ? "d MMM" : "EEE d")}</span>
      </div>
      <Legend keys={present.map((c) => c.key)} />
      {hover !== null && totals[hover] > 0 && (
        <Tip x={`${((hover + 0.5) / days.length) * 100}%`} y={h - (totals[hover] / max) * h}>
          <p className="font-medium">{dayLabel(days[hover].date)}</p>
          {present
            .filter((c) => days[hover].minutes[c.key])
            .map((c) => (
              <p key={c.key} className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-full" style={{ background: c.color }} /> {c.short}: <span className="text-ink tabular">{duration(days[hover].minutes[c.key]!)}</span>
              </p>
            ))}
        </Tip>
      )}
    </div>
  );
}

export function Legend({ keys }: { keys: CategoryKey[] }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
      {keys.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5 text-xs text-muted">
          <span className="size-2.5 rounded-[3px]" style={{ background: CATEGORY[k].color }} />
          {CATEGORY[k].label}
        </span>
      ))}
    </div>
  );
}

/** Horas de sueño por noche, con la línea de tu objetivo. */
export function SleepBars({ days, targetHours }: { days: Metrics["days"]; targetHours: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const h = 110;
  const max = Math.max(targetHours * 60 + 60, ...days.map((d) => d.sleep_minutes ?? 0));
  if (!days.some((d) => d.sleep_minutes)) return <p className="text-sm text-muted">Pulsa «Me voy a dormir» al acostarte y «Me he levantado» por la mañana: aquí verás tus noches.</p>;
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="relative flex items-end justify-around gap-[2px]" style={{ height: h }}>
        <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#9887ef]" style={{ bottom: ((targetHours * 60) / max) * h }}>
          <span className="absolute -top-4 right-0 text-[0.65rem] text-faint">objetivo {targetHours} h</span>
        </span>
        {days.map((d, i) => (
          <div key={d.date} className="mx-auto flex h-full max-w-12 min-w-0 flex-1 items-end" onMouseEnter={() => setHover(i)}>
            {d.sleep_minutes ? (
              <span className="block w-full rounded-t-[4px] bg-[#9887ef]" style={{ height: (d.sleep_minutes / max) * h, opacity: hover === null || hover === i ? 1 : 0.55 }} />
            ) : (
              <span className="block h-[3px] w-full rounded-full bg-white/[0.06]" />
            )}
          </div>
        ))}
      </div>
      {hover !== null && days[hover].sleep_minutes && (
        <Tip x={`${((hover + 0.5) / days.length) * 100}%`} y={h - (days[hover].sleep_minutes! / max) * h}>
          <p className="font-medium">Noche al {fmt(days[hover].date, "EEEE d")}</p>
          <p className="text-muted">
            {days[hover].bedtime} → {days[hover].wake} · <span className="text-ink">{duration(days[hover].sleep_minutes!)}</span>
          </p>
        </Tip>
      )}
    </div>
  );
}

/** Semana actual en miniatura: un punto por día con el color del cumplimiento. */
export function WeekStrip({ days }: { days: { date: string; score: number | null }[] }) {
  const today = fmt(new Date(), "yyyy-MM-dd");
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {days.map((d) => (
        <div key={d.date} className="flex flex-col items-center gap-1">
          <span className="text-[0.65rem] text-faint uppercase">{fmt(d.date, "EEEEE")}</span>
          <span
            title={`${dayLabel(d.date)}: ${pct(d.score)}`}
            className={cx("size-6 rounded-md", d.date === today && "ring-2 ring-ochre ring-offset-2 ring-offset-surface")}
            style={{ background: d.date > today ? "transparent" : scoreColor(d.score), border: d.date > today ? "1px dashed var(--line)" : undefined }}
          />
        </div>
      ))}
    </div>
  );
}

export const nextDays = (start: string, n: number) => Array.from({ length: n }, (_, i) => fmt(addDays(parseISO(start), i), "yyyy-MM-dd"));
