import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Flame, Minus, MoreHorizontal, Plus, SkipForward, Undo2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  CATEGORIES,
  duration,
  frequencyLabel,
  HABIT_COLORS,
  HABIT_ICONS,
  habitIcon,
  lifeApi,
  targetLabel,
  WEEKDAYS,
  type DayState,
  type Habit,
  type HabitInput,
  type HabitKind,
  type HabitToday,
} from "../../lib/life";
import { Button, colorVar, cx, Field, Input, Select, Sheet, Textarea } from "../ui";

export function useLifeRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["life"] });
  };
}

const STATE_STYLE: Record<DayState, string> = {
  done: "bg-[var(--c)]",
  partial: "bg-[color-mix(in_srgb,var(--c)_40%,transparent)]",
  missed: "bg-clay/70",
  pending: "ring-1 ring-inset ring-line-strong",
  skipped: "bg-white/10",
  rest: "bg-white/[0.04]",
  none: "bg-transparent",
};
const STATE_LABEL: Record<DayState, string> = {
  done: "hecho",
  partial: "a medias",
  missed: "sin hacer",
  pending: "pendiente",
  skipped: "saltado",
  rest: "no tocaba",
  none: "aún no existía",
};

export function WeekDots({ days, color }: { days: HabitToday["last7"]; color: string }) {
  return (
    <span className="flex items-center gap-1" style={{ ["--c" as string]: colorVar(color) }} aria-label="Últimos 7 días">
      {days.map((d) => (
        <span key={d.date} title={`${d.date}: ${STATE_LABEL[d.state]}`} className={cx("size-2 rounded-full", STATE_STYLE[d.state])} />
      ))}
    </span>
  );
}

function Progress({ value, target, color }: { value: number; target: number; color: string }) {
  const p = Math.min(1, value / target);
  return (
    <span className="relative block h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
      <motion.span
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ background: colorVar(color) }}
        initial={false}
        animate={{ width: `${p * 100}%` }}
        transition={{ type: "spring", stiffness: 160, damping: 22 }}
      />
    </span>
  );
}

/** Un hábito del día: un toque para cumplirlo; los de cantidad o minutos, con + y −. */
export function HabitRow({ habit, day, onEdit, compact }: { habit: HabitToday; day: string; onEdit?: (h: HabitToday) => void; compact?: boolean }) {
  const refresh = useLifeRefresh();
  const Icon = habitIcon(habit.icon);
  const log = useMutation({
    mutationFn: (body: { value?: number; add?: boolean; skipped?: boolean } | null) => (body === null ? lifeApi.unlog(habit.id, day) : lifeApi.log(habit.id, day, body)),
    onSuccess: (row, body) => {
      refresh();
      if (row?.done && !habit.done && body && !body.skipped) {
        toast.success(row.streak > 1 ? `${habit.name}: ¡${row.streak} seguidos!` : `${habit.name}: hecho`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const step = habit.kind === "duration" ? (habit.target >= 60 ? 15 : 5) : 1;
  const toggle = () => log.mutate(habit.done || habit.skipped ? null : {});
  const progress = habit.kind === "check" ? null : habit.kind === "duration" ? `${duration(habit.value)} / ${duration(habit.target)}` : `${habit.value} / ${habit.target} ${habit.unit ?? ""}`;
  const weekly = habit.per_week ? `${habit.week_done}/${habit.per_week} esta semana` : null;
  const off = !habit.scheduled && !habit.per_week;

  return (
    <li className={cx("group flex items-center gap-3 py-2.5", off && "opacity-55")} style={{ ["--c" as string]: colorVar(habit.color) }}>
      <motion.button
        type="button"
        whileTap={{ scale: 0.88 }}
        onClick={toggle}
        disabled={log.isPending}
        aria-pressed={habit.done}
        aria-label={habit.done ? `Desmarcar ${habit.name}` : `Marcar ${habit.name} como hecho`}
        className={cx(
          "relative flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors",
          habit.done ? "bg-[var(--c)] text-paper" : habit.skipped ? "bg-white/10 text-faint" : "bg-[color-mix(in_srgb,var(--c)_14%,transparent)] text-[var(--c)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--c)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--c)_22%,transparent)]",
        )}
      >
        {habit.done ? <Check size={19} strokeWidth={2.6} /> : habit.skipped ? <SkipForward size={17} /> : <Icon size={18} />}
      </motion.button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cx("truncate font-medium", habit.done && "text-muted")}>{habit.name}</span>
          {habit.streak > 1 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-ochre tabular" title={`Racha: ${habit.streak} (mejor: ${habit.best_streak})`}>
              <Flame size={12} /> {habit.streak}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-faint">
          {progress && <span className="tabular">{progress}</span>}
          {weekly && <span className="tabular">{weekly}</span>}
          {habit.skipped && <span>Saltado hoy</span>}
          {off && <span>Hoy no toca</span>}
          {!progress && !weekly && !habit.skipped && !off && <span>{frequencyLabel(habit)}</span>}
          {habit.tracked_minutes > 0 && habit.kind !== "duration" && <span>· {duration(habit.tracked_minutes)} en la bitácora</span>}
        </div>
        {habit.kind !== "check" && !compact && (
          <div className="mt-1.5 max-w-56">
            <Progress value={habit.value} target={habit.target} color={habit.color} />
          </div>
        )}
      </div>

      {!compact && <span className="hidden sm:block"><WeekDots days={habit.last7} color={habit.color} /></span>}

      {habit.kind !== "check" && (
        <div className="flex shrink-0 items-center rounded-lg border border-line">
          <button type="button" aria-label={`Quitar ${step}`} className="flex size-8 items-center justify-center text-muted hover:text-ink disabled:opacity-30" disabled={habit.value <= 0 || log.isPending} onClick={() => log.mutate({ value: -step, add: true })}>
            <Minus size={14} />
          </button>
          <button type="button" aria-label={`Añadir ${step}`} className="flex size-8 items-center justify-center text-muted hover:text-ink" disabled={log.isPending} onClick={() => log.mutate({ value: step, add: true })}>
            <Plus size={14} />
          </button>
        </div>
      )}

      {onEdit && (
        <HabitMenu
          onEdit={() => onEdit(habit)}
          onSkip={habit.skipped ? undefined : () => log.mutate({ skipped: true, value: 0 })}
          onReset={habit.logged !== null || habit.skipped ? () => log.mutate(null) : undefined}
        />
      )}
    </li>
  );
}

function HabitMenu({ onEdit, onSkip, onReset }: { onEdit: () => void; onSkip?: () => void; onReset?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  const item = "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/[0.05]";
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label="Más opciones"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="flex size-8 items-center justify-center rounded-lg text-faint hover:bg-white/[0.05] hover:text-ink"
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div role="menu" className="absolute top-9 right-0 z-20 w-48 overflow-hidden rounded-xl border border-line bg-raised py-1 shadow-lift">
          {onSkip && (
            <button type="button" role="menuitem" className={item} onClick={onSkip}>
              <SkipForward size={14} /> Saltar hoy (no rompe la racha)
            </button>
          )}
          {onReset && (
            <button type="button" role="menuitem" className={item} onClick={onReset}>
              <Undo2 size={14} /> Borrar lo de hoy
            </button>
          )}
          <button type="button" role="menuitem" className={item} onClick={onEdit}>
            <MoreHorizontal size={14} /> Editar hábito
          </button>
        </div>
      )}
    </div>
  );
}

// ── Crear y editar ────────────────────────────────────────────────────────

const EMPTY: HabitInput & { name: string } = { name: "", icon: "sparkles", color: "cobalt", kind: "check", target: 1, days: [0, 1, 2, 3, 4, 5, 6], per_week: null, category: null, time_of_day: null, unit: null, why: "" };

export function HabitSheet({ habit, open, onClose }: { habit: Habit | null; open: boolean; onClose: () => void }) {
  const refresh = useLifeRefresh();
  const [form, setForm] = useState<HabitInput & { name: string }>(EMPTY);
  const [flexible, setFlexible] = useState(false);
  useEffect(() => {
    if (!open) return;
    const base = habit ? { ...habit, why: habit.why ?? "" } : EMPTY;
    setForm(base);
    setFlexible(!!base.per_week);
  }, [open, habit]);
  const set = (patch: Partial<HabitInput>) => setForm((f) => ({ ...f, ...patch }));

  const save = useMutation({
    mutationFn: () => {
      const body: HabitInput & { name: string } = {
        ...form,
        name: form.name.trim(),
        per_week: flexible ? form.per_week || 3 : null,
        target: form.kind === "check" ? 1 : Number(form.target) || 1,
        why: form.why?.trim() || null,
      };
      return habit ? lifeApi.updateHabit(habit.id, body) : lifeApi.createHabit(body);
    },
    onSuccess: () => {
      refresh();
      toast.success(habit ? "Hábito guardado" : "Hábito creado");
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const archive = useMutation({
    mutationFn: () => lifeApi.updateHabit(habit!.id, { archived: !habit!.archived }),
    onSuccess: () => {
      refresh();
      toast.success(habit!.archived ? "Hábito recuperado" : "Hábito archivado: sus métricas se conservan");
      onClose();
    },
  });

  const days = form.days ?? [];
  return (
    <Sheet open={open} onClose={onClose} title={habit ? "Editar hábito" : "Nuevo hábito"}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim()) save.mutate();
        }}
      >
        <Field label="Nombre">{(id) => <Input id={id} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Deporte, leer, inglés…" autoFocus maxLength={80} />}</Field>

        <div>
          <p className="mb-1.5 text-sm font-medium text-muted">Icono y color</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(HABIT_ICONS).map(([key, Icon]) => (
              <button
                key={key}
                type="button"
                aria-label={key}
                aria-pressed={form.icon === key}
                onClick={() => set({ icon: key })}
                className={cx("flex size-9 items-center justify-center rounded-lg border", form.icon === key ? "border-cobalt bg-cobalt-soft text-ink" : "border-line text-muted hover:text-ink")}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {HABIT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={form.color === c}
                onClick={() => set({ color: c })}
                className={cx("size-7 rounded-full ring-offset-2 ring-offset-surface", form.color === c && "ring-2 ring-ink")}
                style={{ background: colorVar(c) }}
              />
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cómo se cumple">
            {(id) => (
              <Select id={id} value={form.kind} onChange={(e) => set({ kind: e.target.value as HabitKind, target: e.target.value === "duration" ? 30 : e.target.value === "count" ? 3 : 1 })}>
                <option value="check">Hecho o no</option>
                <option value="duration">Minutos al día</option>
                <option value="count">Veces al día</option>
              </Select>
            )}
          </Field>
          {form.kind !== "check" && (
            <Field label={form.kind === "duration" ? "Minutos" : "Objetivo"}>
              {(id) => (
                <div className="flex gap-2">
                  <Input id={id} type="number" min={1} inputMode="numeric" value={form.target ?? ""} onChange={(e) => set({ target: Number(e.target.value) })} />
                  {form.kind === "count" && <Input aria-label="Unidad" placeholder="vasos" value={form.unit ?? ""} onChange={(e) => set({ unit: e.target.value || null })} maxLength={20} />}
                </div>
              )}
            </Field>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-sm font-medium text-muted">Frecuencia</p>
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} className="accent-[var(--cobalt)]" />
              Flexible (N veces por semana)
            </label>
          </div>
          {flexible ? (
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" aria-pressed={form.per_week === n} onClick={() => set({ per_week: n })} className={cx("h-9 flex-1 rounded-lg border text-sm tabular", form.per_week === n ? "border-cobalt bg-cobalt-soft" : "border-line text-muted")}>
                  {n}×
                </button>
              ))}
            </div>
          ) : (
            <div className="flex gap-1.5">
              {WEEKDAYS.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.includes(i)}
                  onClick={() => set({ days: days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort() })}
                  className={cx("h-9 flex-1 rounded-lg border text-sm", days.includes(i) ? "border-cobalt bg-cobalt-soft" : "border-line text-faint")}
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Momento del día" hint="Para ordenar y proponerte huecos.">
            {(id) => (
              <Select id={id} value={form.time_of_day ?? ""} onChange={(e) => set({ time_of_day: (e.target.value || null) as HabitInput["time_of_day"] })}>
                <option value="">Cuando sea</option>
                <option value="morning">Mañana</option>
                <option value="afternoon">Tarde</option>
                <option value="evening">Noche</option>
              </Select>
            )}
          </Field>
          <Field label="Cuenta la bitácora" hint="El tiempo apuntado ahí lo completa solo.">
            {(id) => (
              <Select id={id} value={form.category ?? ""} onChange={(e) => set({ category: (e.target.value || null) as HabitInput["category"] })}>
                <option value="">No</option>
                {CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <Field label="Por qué lo haces" hint="Jarvis te lo recordará cuando flojees.">
          {(id) => <Textarea id={id} rows={2} value={form.why ?? ""} onChange={(e) => set({ why: e.target.value })} maxLength={500} />}
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {habit ? (
            <Button variant="danger" onClick={() => archive.mutate()}>
              {habit.archived ? "Recuperar" : "Archivar"}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={!form.name.trim() || save.isPending}>
              Guardar
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

export function HabitSummary({ habit }: { habit: Habit }) {
  const Icon = habitIcon(habit.icon);
  const t = targetLabel(habit);
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${colorVar(habit.color)} 16%, transparent)`, color: colorVar(habit.color) }}>
        <Icon size={17} />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{habit.name}</span>
        <span className="block truncate text-xs text-faint">
          {[frequencyLabel(habit), t].filter(Boolean).join(" · ")}
        </span>
      </span>
    </span>
  );
}
