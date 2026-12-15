import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, addMonths, addWeeks, addYears, parseISO } from "date-fns";
import { Activity, BedDouble, CalendarRange, ChevronLeft, ChevronRight, Clock, Flame, Hourglass, ListChecks, Moon, Plus, Sparkles, Target, TrendingDown, TrendingUp } from "lucide-react";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";

import { CategoryStack, ScoreColumns, ScoreRing, SleepBars, WeekStrip, YearHeatmap } from "../components/life/Charts";
import { GapsPanel, useGaps } from "../components/life/GapsPanel";
import { HabitRow, HabitSheet, HabitSummary, useLifeRefresh } from "../components/life/HabitParts";
import { AddEntryButton, DayStrip, EntryList, EntrySheet, TimerPanel } from "../components/life/TimeParts";
import { Button, colorVar, cx, Empty, Field, Input, Loading, PageHeader, Segmented, Stat, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { capitalize, fmt, isoDay, time } from "../lib/dates";
import { CATEGORY, duration, HABIT_TEMPLATES, habitIcon, lifeApi, pct, WEEKDAYS, type DayView, type Habit, type MetricsRange, type TimeEntry } from "../lib/life";
import { Page } from "../lib/nav";

type Tab = "hoy" | "metricas" | "habitos";

function Panel({ title, icon, action, children, className, i = 0 }: { title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; i?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.04 * i, type: "spring", stiffness: 160, damping: 22 }}
      className={cx("glass min-w-0 rounded-2xl p-5", className)}
    >
      <header className="mb-3 flex items-center gap-2">
        {icon && <span className="text-faint">{icon}</span>}
        <h2 className="eyebrow flex-1">{title}</h2>
        {action}
      </header>
      {children}
    </motion.section>
  );
}

export default function RoutinePage() {
  const { pathname } = useLocation();
  const tab: Tab = pathname.endsWith("/metricas") ? "metricas" : pathname.endsWith("/habitos") ? "habitos" : "hoy";
  const tabs: { value: Tab; label: string; to: string }[] = [
    { value: "hoy", label: "Hoy", to: "/rutina" },
    { value: "metricas", label: "Métricas", to: "/rutina/metricas" },
    { value: "habitos", label: "Hábitos", to: "/rutina/habitos" },
  ];
  return (
    <Page>
      <PageHeader title="Rutina" sub="Lo que haces cada día, cuánto duermes y cuánto cumples.">
        <nav aria-label="Vistas de la rutina" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {tabs.map((t) => (
            <Link
              key={t.value}
              to={t.to}
              aria-current={tab === t.value ? "page" : undefined}
              className={cx("flex h-8 items-center rounded-md px-3 text-sm transition-colors", tab === t.value ? "bg-ink text-paper" : "text-muted hover:text-ink")}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </PageHeader>
      {tab === "hoy" && <TodayTab />}
      {tab === "metricas" && <MetricsTab />}
      {tab === "habitos" && <HabitsTab />}
    </Page>
  );
}

// ── Hoy ───────────────────────────────────────────────────────────────────

function TodayTab() {
  const [day, setDay] = useState(() => isoDay(new Date()));
  const today = isoDay(new Date());
  const view = useQuery({ queryKey: ["life", "day", day], queryFn: () => lifeApi.day(day === today ? undefined : day), refetchInterval: day === today ? 60_000 : false });
  const week = useQuery({ queryKey: ["life", "metrics", "week", day], queryFn: () => lifeApi.metrics("week", day) });
  const gaps = useGaps();
  const [habit, setHabit] = useState<Habit | null>(null);
  const [habitOpen, setHabitOpen] = useState(false);
  const [entry, setEntry] = useState<TimeEntry | null>(null);
  const [entryOpen, setEntryOpen] = useState(false);
  const v = view.data;

  const move = (n: number) => setDay(isoDay(addDays(parseISO(day), n)));
  const label = day === today ? "Hoy" : capitalize(fmt(day, "EEEE d 'de' MMMM"));
  const pending = v?.habits.filter((h) => h.scheduled && !h.done && !h.skipped).length ?? 0;

  return (
    <>
      <div className="mb-5 flex items-center gap-2">
        <button type="button" aria-label="Día anterior" onClick={() => move(-1)} className="flex size-9 items-center justify-center rounded-lg border border-line text-muted hover:text-ink">
          <ChevronLeft size={17} />
        </button>
        <button type="button" aria-label="Día siguiente" onClick={() => move(1)} disabled={day >= today} className="flex size-9 items-center justify-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-30">
          <ChevronRight size={17} />
        </button>
        <h2 className="ml-1 text-lg font-semibold">{label}</h2>
        {day !== today && (
          <Button size="sm" variant="ghost" onClick={() => setDay(today)}>
            Volver a hoy
          </Button>
        )}
      </div>

      {!v ? (
        <Loading />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Panel
            title="Hábitos"
            icon={<ListChecks size={15} />}
            i={0}
            action={
              <button
                type="button"
                onClick={() => {
                  setHabit(null);
                  setHabitOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
              >
                <Plus size={13} /> Nuevo
              </button>
            }
          >
            {v.habits.length ? (
              <>
                <div className="mb-2 flex items-center gap-4">
                  <ScoreRing value={v.score}>
                    <span className="text-xl font-semibold tabular">{v.score === null ? "—" : Math.round(v.score * 100)}</span>
                    <span className="text-[0.65rem] text-faint">{v.score === null ? "libre" : "%"}</span>
                  </ScoreRing>
                  <div>
                    <p className="font-display text-lg font-semibold">
                      {v.due === 0 ? "Hoy no toca nada fijo" : v.done === v.due ? "Día completo" : `${v.done} de ${v.due} hechos`}
                    </p>
                    <p className="text-sm text-muted">
                      {v.due === 0 ? "Aprovecha para los flexibles." : pending ? `Te ${pending === 1 ? "queda 1" : `quedan ${pending}`}. Un toque para marcar cada uno.` : "Lo has clavado. Así se construye 2027."}
                    </p>
                  </div>
                </div>
                <ul className="divide-y divide-line">
                  {v.habits.map((h) => (
                    <HabitRow
                      key={h.id}
                      habit={h}
                      day={v.date}
                      onEdit={(x) => {
                        setHabit(x);
                        setHabitOpen(true);
                      }}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <Templates />
            )}
          </Panel>

          <div className="flex min-w-0 flex-col gap-4">
            {v.is_today && (
              <Panel title="Ahora" icon={<Clock size={15} />} i={1}>
                <TimerPanel view={v} />
              </Panel>
            )}
            {v.is_today && gaps.data && (
              <Panel title="Huecos libres" icon={<Hourglass size={15} />} i={2}>
                <GapsPanel data={gaps.data} habits={Object.fromEntries(v.habits.map((h) => [h.id, h.icon]))} limit={4} />
              </Panel>
            )}
            <Panel title="Anoche" icon={<Moon size={15} />} i={2}>
              <NightCard view={v} />
            </Panel>
            {week.data && (
              <Panel title="Esta semana" icon={<CalendarRange size={15} />} i={3} action={<Link to="/rutina/metricas" className="text-xs text-muted hover:text-ink">Métricas</Link>}>
                <WeekStrip days={week.data.days} />
                <p className="mt-3 text-sm text-muted">
                  Cumplimiento <span className="font-semibold text-ink tabular">{pct(week.data.summary.score)}</span>
                  {week.data.summary.perfect_days > 0 && <> · {week.data.summary.perfect_days} {week.data.summary.perfect_days === 1 ? "día perfecto" : "días perfectos"}</>}
                </p>
              </Panel>
            )}
          </div>

          <Panel
            title="Tu día, hora a hora"
            icon={<Activity size={15} />}
            className="lg:col-span-2"
            i={4}
            action={
              <AddEntryButton
                onClick={() => {
                  setEntry(null);
                  setEntryOpen(true);
                }}
              />
            }
          >
            <DayStrip view={v} gaps={v.is_today ? gaps.data?.gaps : undefined} />
            <div className="mt-4">
              <EntryList
                view={v}
                onEdit={(e) => {
                  setEntry(e);
                  setEntryOpen(true);
                }}
              />
            </div>
          </Panel>
        </div>
      )}

      <HabitSheet habit={habit} open={habitOpen} onClose={() => setHabitOpen(false)} />
      <EntrySheet entry={entry} open={entryOpen} day={day} onClose={() => setEntryOpen(false)} />
    </>
  );
}

function NightCard({ view }: { view: DayView }) {
  const n = view.night;
  const target = view.prefs.sleep_hours_target * 60;
  if (!n) {
    return (
      <p className="text-sm text-muted">
        Sin datos. Al acostarte pulsa <span className="text-ink">Me voy a dormir</span> (aparece a partir de las 21:00) o díselo a Jarvis: «me voy a la cama».
        Objetivo: acostarte a las {view.prefs.bedtime_target}.
      </p>
    );
  }
  const ok = n.minutes >= target - 15;
  return (
    <div className="flex items-center gap-4">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: "color-mix(in srgb, #9887ef 18%, transparent)", color: "#9887ef" }}>
        <BedDouble size={22} />
      </span>
      <div className="min-w-0">
        <p className="font-display text-xl font-semibold tabular">{duration(n.minutes)}</p>
        <p className="text-sm text-muted tabular">
          {time(n.bedtime)} → {time(n.wake)} · {ok ? "objetivo cumplido" : `te faltaron ${duration(target - n.minutes)}`}
          {n.rating ? ` · ${"★".repeat(n.rating)}` : ""}
        </p>
      </div>
    </div>
  );
}

/** Para empezar: los hábitos típicos de un 2027 a tope, eligiendo con un toque. */
function Templates() {
  const refresh = useLifeRefresh();
  const [picked, setPicked] = useState<Set<number>>(() => new Set([0, 1, 2, 3, 4]));
  const create = useMutation({
    mutationFn: async () => {
      for (const i of [...picked].sort()) await lifeApi.createHabit(HABIT_TEMPLATES[i]);
    },
    onSuccess: () => {
      refresh();
      toast.success("Hábitos creados. A por 2027.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div>
      <p className="mb-3 text-sm text-muted">Elige con qué empiezas. Luego puedes cambiar objetivos, días y añadir los tuyos.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {HABIT_TEMPLATES.map((t, i) => {
          const Icon = habitIcon(t.icon ?? "sparkles");
          const on = picked.has(i);
          return (
            <button
              key={t.name}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (n.has(i)) n.delete(i);
                  else n.add(i);
                  return n;
                })
              }
              className={cx("flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors", on ? "border-cobalt/60 bg-cobalt-soft" : "border-line hover:border-line-strong")}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg" style={{ color: colorVar(t.color), background: `color-mix(in srgb, ${colorVar(t.color)} 15%, transparent)` }}>
                <Icon size={16} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{t.name}</span>
                <span className="block truncate text-xs text-faint">
                  {t.per_week ? `${t.per_week}× por semana` : t.days?.length === 5 ? "Entre semana" : "Cada día"}
                  {t.kind === "duration" ? ` · ${duration(t.target ?? 0)}` : t.kind === "count" ? ` · ${t.target} ${t.unit}` : ""}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <Button variant="primary" className="mt-4" disabled={!picked.size || create.isPending} onClick={() => create.mutate()}>
        <Sparkles size={16} /> Crear {picked.size} {picked.size === 1 ? "hábito" : "hábitos"}
      </Button>
    </div>
  );
}

// ── Métricas ──────────────────────────────────────────────────────────────

const RANGES: { value: MetricsRange; label: string }[] = [
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
  { value: "quarter", label: "Trimestre" },
  { value: "year", label: "Año" },
];

function shift(range: MetricsRange, day: string, n: number) {
  const d = parseISO(day);
  const next = range === "week" ? addWeeks(d, n) : range === "month" ? addMonths(d, n) : range === "quarter" ? addMonths(d, 3 * n) : addYears(d, n);
  return isoDay(next);
}

function MetricsTab() {
  const [range, setRange] = useState<MetricsRange>("week");
  const [end, setEnd] = useState(() => isoDay(new Date()));
  const m = useQuery({ queryKey: ["life", "metrics", range, end], queryFn: () => lifeApi.metrics(range, end) });
  const year = Number(end.slice(0, 4));
  const heat = useQuery({ queryKey: ["life", "year", year], queryFn: () => lifeApi.year(year) });
  const today = isoDay(new Date());
  const d = m.data;

  const title = !d
    ? ""
    : range === "week"
      ? `${fmt(d.first, "d MMM")} – ${fmt(d.last, "d MMM yyyy")}`
      : range === "month"
        ? capitalize(fmt(d.first, "MMMM yyyy"))
        : range === "quarter"
          ? `${Math.floor(parseISO(d.first).getMonth() / 3) + 1}.º trimestre ${fmt(d.first, "yyyy")}`
          : fmt(d.first, "yyyy");
  const delta = d && d.summary.score !== null && d.summary.previous_score !== null ? d.summary.score - d.summary.previous_score : null;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented label="Periodo" value={range} options={RANGES} onChange={setRange} />
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="Periodo anterior" onClick={() => setEnd(shift(range, end, -1))} className="flex size-8 items-center justify-center rounded-lg border border-line text-muted hover:text-ink">
            <ChevronLeft size={16} />
          </button>
          <button type="button" aria-label="Periodo siguiente" onClick={() => setEnd(shift(range, end, 1))} disabled={!!d && d.last >= today} className="flex size-8 items-center justify-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-30">
            <ChevronRight size={16} />
          </button>
          <span className="ml-1 font-medium">{title}</span>
        </div>
      </div>

      {!d ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat
              label="Cumplimiento"
              value={pct(d.summary.score)}
              tone="accent"
              icon={<Target size={14} />}
              hint={delta === null ? "sin periodo anterior" : <span className={cx("inline-flex items-center gap-1", delta >= 0 ? "text-moss" : "text-clay")}>{delta >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{`${delta >= 0 ? "+" : ""}${Math.round(delta * 100)} pts vs. anterior`}</span>}
            />
            <Stat label="Días perfectos" value={d.summary.perfect_days} hint={`de ${d.summary.tracked_days} con hábitos`} tone="success" icon={<Sparkles size={14} />} />
            <Stat label="Mejor racha" value={d.summary.best_streak} hint="días seguidos" tone="warning" icon={<Flame size={14} />} />
            <Stat label="Sueño medio" value={d.sleep.avg_minutes ? duration(d.sleep.avg_minutes) : "—"} hint={`objetivo ${d.sleep.target_hours} h · ${d.sleep.nights} noches`} icon={<BedDouble size={14} />} />
            <Stat label="A la cama" value={d.sleep.avg_bedtime ?? "—"} hint={d.sleep.bedtime_on_target === null ? `objetivo ${d.sleep.bedtime_target}` : `${pct(d.sleep.bedtime_on_target)} a tiempo (${d.sleep.bedtime_target})`} icon={<Moon size={14} />} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Cumplimiento por día" icon={<Target size={15} />}>
              <ScoreColumns days={d.days} />
            </Panel>
            <Panel title="Noches" icon={<BedDouble size={15} />}>
              <SleepBars days={d.days} targetHours={d.sleep.target_hours} />
              {d.sleep.nights > 0 && (
                <p className="mt-3 text-sm text-muted">
                  Te acuestas de media a las <span className="text-ink tabular">{d.sleep.avg_bedtime}</span> y te levantas a las <span className="text-ink tabular">{d.sleep.avg_wake}</span>.
                  {d.sleep.consistency_minutes !== null && d.sleep.nights > 2 && <> Tu hora de acostarte varía ±{d.sleep.consistency_minutes} min.</>}
                </p>
              )}
            </Panel>
          </div>

          <Panel title="Hábitos" icon={<ListChecks size={15} />}>
            {d.habits.length ? (
              <div className="scrollbar-thin overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-faint">
                      <th className="pb-2 font-normal">Hábito</th>
                      <th className="pb-2 font-normal">Cumplimiento</th>
                      <th className="pb-2 text-right font-normal">Hechos</th>
                      <th className="pb-2 text-right font-normal">Racha</th>
                      <th className="pb-2 text-right font-normal">Mejor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {d.habits.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 pr-3">
                          <HabitSummary habit={h} />
                        </td>
                        <td className="w-[36%] py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                              <motion.span className="absolute inset-y-0 left-0 rounded-full" style={{ background: colorVar(h.color) }} initial={{ width: 0 }} animate={{ width: `${(h.adherence ?? 0) * 100}%` }} />
                            </span>
                            <span className="w-11 text-right tabular">{pct(h.adherence)}</span>
                          </div>
                        </td>
                        <td className="py-2.5 text-right text-muted tabular">
                          {h.done}/{h.due}
                        </td>
                        <td className="py-2.5 text-right tabular">{h.streak}</td>
                        <td className="py-2.5 text-right text-muted tabular">{h.best_streak}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="Aún no tienes hábitos">Créalos en la pestaña Hábitos o pídeselo a Jarvis.</Empty>
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Panel title="En qué se van tus horas (despierto)" icon={<Activity size={15} />}>
              <CategoryStack days={d.days} />
            </Panel>
            <Panel title="Total del periodo" icon={<Clock size={15} />}>
              {d.categories.length ? (
                <ul className="flex flex-col gap-2">
                  {d.categories.map((c) => {
                    const cat = CATEGORY[c.category];
                    const Icon = cat.icon;
                    return (
                      <li key={c.category} className="flex items-center gap-2.5 text-sm">
                        <Icon size={15} style={{ color: cat.color }} />
                        <span className="flex-1">{cat.label}</span>
                        <span className="font-medium tabular">{duration(c.minutes)}</span>
                        <span className="w-20 text-right text-xs text-faint tabular">{duration(c.per_day)}/día</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">Sin nada apuntado en este periodo.</p>
              )}
            </Panel>
          </div>

          <Panel title={`Tu ${year}, día a día`} icon={<CalendarRange size={15} />}>
            {heat.data ? <YearHeatmap year={year} days={heat.data.days} /> : <Loading />}
          </Panel>
        </div>
      )}
    </>
  );
}

// ── Hábitos ───────────────────────────────────────────────────────────────

function HabitsTab() {
  const [archived, setArchived] = useState(false);
  const habits = useQuery({ queryKey: ["life", "habits", archived], queryFn: () => lifeApi.habits(archived) });
  const [habit, setHabit] = useState<Habit | null>(null);
  const [open, setOpen] = useState(false);
  const list = (habits.data ?? []).filter((h) => h.archived === archived);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Panel
        title={archived ? "Archivados" : "Tus hábitos"}
        icon={<ListChecks size={15} />}
        action={
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setArchived((v) => !v)} className="text-xs text-muted hover:text-ink">
              {archived ? "Ver activos" : "Ver archivados"}
            </button>
            {!archived && (
              <button
                type="button"
                onClick={() => {
                  setHabit(null);
                  setOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
              >
                <Plus size={13} /> Nuevo
              </button>
            )}
          </div>
        }
      >
        {habits.isPending ? (
          <Loading />
        ) : list.length ? (
          <ul className="divide-y divide-line">
            {list.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  onClick={() => {
                    setHabit(h);
                    setOpen(true);
                  }}
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <HabitSummary habit={h} />
                  </span>
                  {h.why && <span className="hidden max-w-[40%] truncate text-xs text-faint italic md:block">«{h.why}»</span>}
                  <ChevronRight size={15} className="text-faint" />
                </button>
              </li>
            ))}
          </ul>
        ) : archived ? (
          <p className="text-sm text-muted">No has archivado ninguno.</p>
        ) : (
          <Templates />
        )}
      </Panel>
      <Panel title="Objetivos y horario" icon={<Target size={15} />}>
        <ScheduleGoals />
      </Panel>
      <HabitSheet habit={habit} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

type Schedule = { goals_text: string; bedtime_target: string; wake_target: string; sleep_hours_target: number; work_days: number[]; work_start: string; work_end: string; gap_alerts: boolean; min_gap_minutes: number };

function ScheduleGoals() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const p = me.data?.prefs;
  const [form, setForm] = useState<Schedule | null>(null);
  const value: Schedule = form ?? {
    goals_text: p?.goals_text ?? "",
    bedtime_target: p?.bedtime_target ?? "23:30",
    wake_target: p?.wake_target ?? "07:30",
    sleep_hours_target: p?.sleep_hours_target ?? 7.5,
    work_days: p?.work_days ?? [0, 1, 2, 3, 4],
    work_start: p?.work_start ?? "09:00",
    work_end: p?.work_end ?? "18:00",
    gap_alerts: p?.gap_alerts ?? true,
    min_gap_minutes: p?.min_gap_minutes ?? 25,
  };
  const set = (patch: Partial<Schedule>) => setForm({ ...value, ...patch });
  const save = useMutation({
    mutationFn: () => api.prefs(value),
    onSuccess: (data) => {
      qc.setQueryData(["me"], data);
      qc.invalidateQueries({ queryKey: ["life"] });
      setForm(null);
      toast.success("Horario guardado");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!p) return <Loading />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Tus objetivos y retos de 2027" hint="Jarvis los tiene en cuenta para decidir qué proponerte en cada hueco libre.">
        {(id) => (
          <Textarea
            id={id}
            rows={5}
            maxLength={4000}
            value={value.goals_text}
            onChange={(e) => set({ goals_text: e.target.value })}
            placeholder={"Correr una media maratón en octubre\nLeer 24 libros\nSer autónomo en el nuevo trabajo en 90 días\nVer a mis amigos al menos dos veces por semana"}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Me levanto a las">{(id) => <Input id={id} type="time" value={value.wake_target} onChange={(e) => set({ wake_target: e.target.value })} />}</Field>
        <Field label="Me acuesto a las">{(id) => <Input id={id} type="time" value={value.bedtime_target} onChange={(e) => set({ bedtime_target: e.target.value })} />}</Field>
      </div>
      <Field label="Horas de sueño" hint="Media hora antes de acostarte, Jarvis te avisa en el móvil.">
        {(id) => <Input id={id} type="number" step={0.25} min={4} max={12} value={value.sleep_hours_target} onChange={(e) => set({ sleep_hours_target: Number(e.target.value) })} />}
      </Field>
      <div>
        <p className="mb-1.5 text-sm font-medium text-muted">Días de trabajo</p>
        <div className="flex gap-1.5">
          {WEEKDAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={value.work_days.includes(i)}
              onClick={() => set({ work_days: value.work_days.includes(i) ? value.work_days.filter((x) => x !== i) : [...value.work_days, i].sort() })}
              className={cx("h-9 flex-1 rounded-lg border text-sm", value.work_days.includes(i) ? "border-cobalt bg-cobalt-soft" : "border-line text-faint")}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Entro a trabajar">{(id) => <Input id={id} type="time" value={value.work_start} onChange={(e) => set({ work_start: e.target.value })} />}</Field>
        <Field label="Salgo">{(id) => <Input id={id} type="time" value={value.work_end} onChange={(e) => set({ work_end: e.target.value })} />}</Field>
      </div>
      <label className="flex items-start gap-3 rounded-xl border border-line p-3">
        <input type="checkbox" className="mt-1 accent-[var(--cobalt)]" checked={value.gap_alerts} onChange={(e) => set({ gap_alerts: e.target.checked })} />
        <span className="text-sm">
          <span className="block font-medium">Avisarme cuando empiece un hueco libre</span>
          <span className="text-muted">Con lo mejor que puedes hacer en ese rato. Nunca si tienes algo en marcha.</span>
        </span>
      </label>
      <Field label="Hueco mínimo (minutos)">
        {(id) => <Input id={id} type="number" min={15} max={240} step={5} value={value.min_gap_minutes} onChange={(e) => set({ min_gap_minutes: Number(e.target.value) })} />}
      </Field>
      <div>
        <Button type="submit" variant="primary" disabled={!form || save.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
