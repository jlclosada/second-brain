import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  BatteryMedium,
  Check,
  ChevronRight,
  Compass,
  Flag,
  Minus,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  TriangleAlert,
  Trophy,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { ScoreRing } from "../components/life/Charts";
import { Badge, Button, colorVar, cx, Empty, Field, Input, Loading, PageHeader, Segmented, Select, Sheet, Stat, Textarea } from "../components/ui";
import {
  coachApi,
  GOAL_KINDS,
  goalUnit,
  num,
  SCALE,
  STATUS,
  type CheckIn,
  type CheckInInput,
  type CheckInKind,
  type CoachToday,
  type EveningReply,
  type Goal,
  type GoalInput,
  type GoalKind,
  type MoodDay,
  type MorningReply,
  type Review,
  type Snapshot,
} from "../lib/coach";
import { capitalize, fmt } from "../lib/dates";
import { CATEGORIES, CATEGORY, duration, HABIT_COLORS, lifeApi, pct, type CategoryKey } from "../lib/life";
import { Page } from "../lib/nav";

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["coach"] });
}

function Panel({ title, icon, action, children, className, i = 0 }: { title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; i?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.04 * i, type: "spring", stiffness: 160, damping: 22 }}
      className={cx("glass min-w-0 rounded-2xl p-5", className)}
    >
      <header className="mb-4 flex items-center gap-2">
        {icon && <span className="text-faint">{icon}</span>}
        <h2 className="eyebrow flex-1">{title}</h2>
        {action}
      </header>
      {children}
    </motion.section>
  );
}

const anyPending = (v?: CoachToday) => !!v && [v.morning, v.evening].some((c) => c?.reply_status === "pending");

export default function CoachPage() {
  const today = useQuery({
    queryKey: ["coach", "today"],
    queryFn: coachApi.today,
    refetchInterval: (q) => (anyPending(q.state.data) ? 3000 : 60_000),
  });
  const v = today.data;
  const sub = v ? `${capitalize(fmt(v.date, "EEEE d 'de' MMMM"))}. Tu plan, tus retos de 2027 y cómo vas de verdad.` : undefined;

  return (
    <Page>
      <PageHeader title="Coach" sub={sub} />
      {!v ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <CheckInPanel view={v} />
            <div className="flex min-w-0 flex-col gap-4">
              <Panel title="Hoy en números" icon={<Compass size={15} />} i={1}>
                <TodayNumbers s={v.snapshot} />
              </Panel>
              <Panel title="Energía y ánimo · 30 días" icon={<BatteryMedium size={15} />} i={2}>
                <MoodChart days={v.mood} />
              </Panel>
            </div>
          </div>
          <GoalsPanel goals={v.goals} />
          <ReviewsPanel latest={v.latest_review} />
        </div>
      )}
    </Page>
  );
}

// ── Check-ins ─────────────────────────────────────────────────────────────

function CheckInPanel({ view }: { view: CoachToday }) {
  const [kind, setKind] = useState<CheckInKind>(view.moment);
  const [editing, setEditing] = useState(false);
  const c = kind === "morning" ? view.morning : view.evening;
  useEffect(() => setEditing(false), [kind]);

  return (
    <Panel
      title={kind === "morning" ? "Check-in de la mañana" : "Check-in de la noche"}
      icon={kind === "morning" ? <Sun size={15} /> : <Moon size={15} />}
      action={
        <Segmented<CheckInKind>
          label="Momento del día"
          value={kind}
          onChange={setKind}
          options={[
            { value: "morning", label: view.morning ? "Mañana ✓" : "Mañana" },
            { value: "evening", label: view.evening ? "Noche ✓" : "Noche" },
          ]}
        />
      }
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={`${kind}-${!!c && !editing}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
          {c && !editing ? (
            <CheckInResult c={c} onEdit={() => setEditing(true)} />
          ) : (
            <CheckInForm kind={kind} day={view.date} current={c} ai={view.ai} onDone={() => setEditing(false)} />
          )}
        </motion.div>
      </AnimatePresence>
    </Panel>
  );
}

function Scale({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-sm font-medium text-muted">
        {label}
        <span className="text-xs font-normal text-faint">{value ? SCALE[value] : "Sin marcar"}</span>
      </span>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n}: ${SCALE[n]}`}
            onClick={() => onChange(value === n ? null : n)}
            className={cx(
              "h-10 rounded-lg border text-sm font-semibold tabular transition-colors",
              value !== null && n <= value ? "border-cobalt/50 bg-cobalt-soft text-ink" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
            )}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function CheckInForm({ kind, day, current, ai, onDone }: { kind: CheckInKind; day: string; current: CheckIn | null; ai: boolean; onDone: () => void }) {
  const refresh = useRefresh();
  const a = current?.answers ?? {};
  const [energy, setEnergy] = useState<number | null>(current?.energy ?? null);
  const [mood, setMood] = useState<number | null>(current?.mood ?? null);
  const [prios, setPrios] = useState<string[]>(() => [0, 1, 2].map((i) => a.priorities?.[i] ?? ""));
  const [intention, setIntention] = useState(a.intention ?? "");
  const [wins, setWins] = useState(a.wins ?? "");
  const [blockers, setBlockers] = useState(a.blockers ?? "");
  const [gratitude, setGratitude] = useState(a.gratitude ?? "");
  const [tomorrow, setTomorrow] = useState(a.tomorrow ?? "");

  const save = useMutation({
    mutationFn: () => {
      const body: CheckInInput =
        kind === "morning"
          ? { energy, mood, priorities: prios.map((p) => p.trim()).filter(Boolean), intention: intention.trim() || null }
          : { energy, mood, wins: wins.trim() || null, blockers: blockers.trim() || null, gratitude: gratitude.trim() || null, tomorrow: tomorrow.trim() || null };
      return coachApi.saveCheckIn(day, kind, body);
    },
    onSuccess: () => {
      refresh();
      onDone();
      toast.success(ai ? "Guardado. Jarvis está preparando su respuesta." : "Check-in guardado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-muted">
        {kind === "morning"
          ? "Dos minutos para arrancar con la cabeza en su sitio. Jarvis cruza tus respuestas con tu agenda, tus huecos y tus retos y te arma el plan del día."
          : "Cierra el día antes de acostarte. Jarvis lo cruza con tus números de hoy y te deja un ajuste para mañana."}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Scale label="Energía" value={energy} onChange={setEnergy} />
        <Scale label="Ánimo" value={mood} onChange={setMood} />
      </div>
      {kind === "morning" ? (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-muted">Tus 3 prioridades de hoy</span>
            {prios.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-xs font-semibold text-muted tabular">{i + 1}</span>
                <Input
                  value={p}
                  maxLength={200}
                  onChange={(e) => setPrios((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={["Lo que haría que hoy fuera un buen día", "Algo del trabajo que no puede esperar", "Algo para ti: deporte, alguien, un hobby"][i]}
                  aria-label={`Prioridad ${i + 1}`}
                />
              </div>
            ))}
          </div>
          <Field label="Intención (opcional)">
            {(id) => <Input id={id} value={intention} onChange={(e) => setIntention(e.target.value)} maxLength={2000} placeholder="«Hoy voy con calma y sin multitarea»" />}
          </Field>
        </>
      ) : (
        <>
          <Field label="¿Qué ha salido bien?">
            {(id) => <Textarea id={id} rows={2} value={wins} onChange={(e) => setWins(e.target.value)} maxLength={2000} placeholder="Logros, por pequeños que sean" />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="¿Qué se ha torcido?">
              {(id) => <Textarea id={id} rows={2} value={blockers} onChange={(e) => setBlockers(e.target.value)} maxLength={2000} placeholder="Y por qué, si lo sabes" />}
            </Field>
            <Field label="Agradecido por…">
              {(id) => <Textarea id={id} rows={2} value={gratitude} onChange={(e) => setGratitude(e.target.value)} maxLength={2000} placeholder="Una persona, un momento" />}
            </Field>
          </div>
          <Field label="Lo primero que harás mañana">
            {(id) => <Input id={id} value={tomorrow} onChange={(e) => setTomorrow(e.target.value)} maxLength={300} placeholder="«Correr 30 min antes de trabajar»" />}
          </Field>
        </>
      )}
      <div className="flex items-center justify-end gap-2">
        {current && (
          <Button variant="ghost" onClick={onDone}>
            Cancelar
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {kind === "morning" ? "Armar mi día" : "Cerrar el día"}
        </Button>
      </div>
    </form>
  );
}

function Thinking({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.03] p-4" role="status">
      <Sparkles size={16} className="animate-pulse text-cobalt" />
      <span className="text-muted">{label}</span>
    </div>
  );
}

function CheckInResult({ c, onEdit }: { c: CheckIn; onEdit: () => void }) {
  const a = c.answers;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {c.energy && <Badge>Energía {c.energy}/5</Badge>}
        {c.mood && <Badge>Ánimo {c.mood}/5</Badge>}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={onEdit}>
          <Pencil size={13} /> Editar
        </Button>
      </div>
      {c.reply_status === "pending" || !c.reply ? (
        <Thinking label={c.kind === "morning" ? "Jarvis está armando tu plan del día…" : "Jarvis está repasando tu día…"} />
      ) : c.kind === "morning" ? (
        <MorningView r={c.reply as MorningReply} priorities={a.priorities ?? []} />
      ) : (
        <EveningView r={c.reply as EveningReply} />
      )}
      {c.reply_status === "error" && <p className="text-xs text-faint">Claude no respondió a tiempo: es un resumen hecho con tus datos.</p>}
    </div>
  );
}

function MorningView({ r, priorities }: { r: MorningReply; priorities: string[] }) {
  return (
    <>
      <div className="rounded-xl bg-cobalt-soft p-4 ring-1 ring-cobalt/25 ring-inset">
        <p className="eyebrow mb-1 text-cobalt">El foco de hoy</p>
        <p className="text-lg font-semibold text-balance">{r.focus}</p>
      </div>
      {r.message && <p className="text-pretty">{r.message}</p>}
      {r.plan.length > 0 && (
        <ol className="relative flex flex-col gap-0.5">
          {r.plan.map((b, i) => (
            <li key={i} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 rounded-lg px-1 py-2">
              <span className="pt-0.5 text-sm font-semibold text-muted tabular">{b.time || "—"}</span>
              <div className="min-w-0 border-l border-line pl-3">
                <p className="font-medium">{b.title}</p>
                <p className="text-sm text-muted">{b.why}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {r.watch_out && (
        <p className="flex gap-2 rounded-lg bg-ochre-soft p-3 text-sm ring-1 ring-ochre/25 ring-inset">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-ochre" /> {r.watch_out}
        </p>
      )}
      {priorities.length > 0 && (
        <div>
          <p className="eyebrow mb-1.5">Tus prioridades</p>
          <ul className="flex flex-wrap gap-1.5">
            {priorities.map((p, i) => (
              <li key={i}>
                <Badge>
                  {i + 1}. {p}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function EveningView({ r }: { r: EveningReply }) {
  return (
    <>
      <p className="text-pretty">{r.message}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {r.highlight && (
          <div className="rounded-xl bg-moss-soft p-4 ring-1 ring-moss/25 ring-inset">
            <p className="eyebrow mb-1 text-moss">Lo mejor de hoy</p>
            <p className="font-medium">{r.highlight}</p>
          </div>
        )}
        <div className="rounded-xl bg-cobalt-soft p-4 ring-1 ring-cobalt/25 ring-inset">
          <p className="eyebrow mb-1 text-cobalt">Un ajuste para mañana</p>
          <p className="font-medium">{r.tweak}</p>
        </div>
      </div>
      {r.tomorrow.length > 0 && (
        <div>
          <p className="eyebrow mb-1.5">Mañana</p>
          <ol className="flex flex-col gap-1">
            {r.tomorrow.map((t, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-faint tabular">{i + 1}.</span> {t}
              </li>
            ))}
          </ol>
        </div>
      )}
      {r.bedtime && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Moon size={14} className="text-violet" /> {r.bedtime}
        </p>
      )}
    </>
  );
}

// ── Hoy en números ────────────────────────────────────────────────────────

function TodayNumbers({ s }: { s: Snapshot }) {
  const cats = (Object.entries(s.minutes) as [CategoryKey, number][]).filter(([k]) => CATEGORY[k]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(([, m]) => m));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <ScoreRing value={s.score} size={72} stroke={7}>
          <span className="text-base font-semibold tabular">{s.score === null ? "—" : `${Math.round(s.score * 100)}%`}</span>
        </ScoreRing>
        <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Hábitos</dt>
          <dd className="text-right font-medium tabular">{s.habits_due ? `${s.habits_done}/${s.habits_due}` : "—"}</dd>
          <dt className="text-muted">Tareas cerradas</dt>
          <dd className="text-right font-medium tabular">{s.tasks_done}</dd>
          <dt className="text-muted">Aprendido</dt>
          <dd className="text-right font-medium tabular">{s.learned}</dd>
          <dt className="text-muted">Dormiste</dt>
          <dd className="text-right font-medium tabular">{s.sleep_minutes ? duration(s.sleep_minutes) : "—"}</dd>
        </dl>
      </div>
      {s.missing.length > 0 && (
        <p className="text-sm text-muted">
          Te falta: <span className="text-ink">{s.missing.join(", ")}</span>
        </p>
      )}
      {cats.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Horas de hoy por categoría">
          {cats.map(([k, m]) => (
            <li key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-sm">
              <span className="truncate text-muted">{CATEGORY[k].short}</span>
              <span className="h-2 rounded-full bg-white/[0.05]">
                <span className="block h-full rounded-full" style={{ width: `${(m / max) * 100}%`, background: CATEGORY[k].color }} />
              </span>
              <span className="text-right tabular">{duration(m)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Dos series: energía y ánimo (1-5). Colores: los dos primeros tonos de la paleta validada.
const SERIES = [
  { key: "energy" as const, label: "Energía", color: "#338ced" },
  { key: "mood" as const, label: "Ánimo", color: "#e76624" },
];

function MoodChart({ days }: { days: MoodDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 300;
  const H = 110;
  const pad = { l: 14, r: 6, t: 8, b: 16 };
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, days.length - 1);
  const y = (v: number) => pad.t + ((5 - v) * (H - pad.t - pad.b)) / 4;
  const has = days.some((d) => d.energy || d.mood);
  if (!has) {
    return <p className="text-sm text-muted">Haz el check-in de la mañana y de la noche y aquí verás cómo evolucionan tu energía y tu ánimo.</p>;
  }
  const segments = (key: "energy" | "mood") => {
    const out: string[] = [];
    let cur = "";
    days.forEach((d, i) => {
      const v = d[key];
      if (v === null) {
        if (cur) out.push(cur);
        cur = "";
      } else cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    if (cur) out.push(cur);
    return out;
  };
  const h = hover !== null ? days[hover] : null;
  return (
    <div>
      <div className="mb-2 flex gap-3">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-muted">
            <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Energía y ánimo de los últimos 30 días, de 1 a 5" onMouseLeave={() => setHover(null)}>
          {[1, 3, 5].map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="rgb(255 255 255 / 0.06)" />
              <text x={pad.l - 5} y={y(v) + 3} textAnchor="end" className="fill-[var(--faint)] text-[8px] tabular">
                {v}
              </text>
            </g>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="rgb(255 255 255 / 0.25)" />}
          {SERIES.map((s) =>
            segments(s.key).map((d, i) => <path key={`${s.key}${i}`} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />),
          )}
          {SERIES.map((s) =>
            days.map((d, i) =>
              d[s.key] !== null ? <circle key={`${s.key}${i}`} cx={x(i)} cy={y(d[s.key] as number)} r={hover === i ? 4 : 2.5} fill={s.color} stroke="var(--surface)" strokeWidth={1.5} /> : null,
            ),
          )}
          <text x={pad.l} y={H - 3} className="fill-[var(--faint)] text-[8px]">
            {fmt(days[0].date, "d MMM")}
          </text>
          <text x={W - pad.r} y={H - 3} textAnchor="end" className="fill-[var(--faint)] text-[8px]">
            Hoy
          </text>
          {days.map((_, i) => (
            <rect key={i} x={x(i) - (W / days.length) / 2} y={0} width={W / days.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%` }}
          >
            <p className="font-medium">{capitalize(fmt(h.date, "EEE d MMM"))}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}: <span className="text-ink tabular">{h[s.key] ?? "—"}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Retos ─────────────────────────────────────────────────────────────────

const TEMPLATES: (GoalInput & { title: string; kind: GoalKind })[] = [
  { title: "Deporte 300 días en 2027", kind: "habit", target: 300, color: "moss", why: "Hacer deporte cada día es la base del cambio." },
  { title: "150 h aprendiendo para el nuevo trabajo", kind: "hours", category: "aprendizaje", target: 150, color: "cyan" },
  { title: "Leer 12 libros", kind: "count", target: 12, unit: "libros", color: "ochre" },
  { title: "Quedar con amigos 40 veces", kind: "count", target: 40, unit: "quedadas", color: "rose" },
  { title: "Correr una media maratón", kind: "milestones", color: "clay", milestones: [{ title: "5 km sin parar" }, { title: "10 km" }, { title: "15 km" }, { title: "Media maratón (21 km)" }] },
];

function GoalsPanel({ goals }: { goals: Goal[] }) {
  const [editing, setEditing] = useState<Goal | null>(null);
  const [draft, setDraft] = useState<(GoalInput & { title: string; kind: GoalKind }) | null>(null);
  const [open, setOpen] = useState(false);
  const onTrack = goals.filter((g) => ["done", "ahead", "on_track"].includes(g.status)).length;
  const neu = (d: (typeof TEMPLATES)[number] | null) => {
    setEditing(null);
    setDraft(d);
    setOpen(true);
  };
  return (
    <Panel
      title={goals.length ? `Retos 2027 · ${onTrack} de ${goals.length} al día` : "Retos 2027"}
      icon={<Trophy size={15} />}
      i={3}
      action={
        <button type="button" onClick={() => neu(null)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
          <Plus size={13} /> Nuevo reto
        </button>
      }
    >
      {goals.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((g) => (
            <GoalCard
              key={g.id}
              g={g}
              onEdit={() => {
                setEditing(g);
                setDraft(null);
                setOpen(true);
              }}
            />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-4">
          <Empty icon={<Trophy size={20} />} title="Pon números a tu 2027">
            Cada reto se mide solo con lo que ya apuntas (tus hábitos y tus horas) o con un contador. Jarvis te dice si vas por delante o por detrás y cuánto te falta por semana.
          </Empty>
          <div className="flex flex-wrap justify-center gap-2">
            {TEMPLATES.map((t) => (
              <Button key={t.title} size="sm" onClick={() => neu(t)}>
                <Plus size={13} /> {t.title}
              </Button>
            ))}
          </div>
        </div>
      )}
      <GoalSheet open={open} goal={editing} draft={draft} onClose={() => setOpen(false)} />
    </Panel>
  );
}

function PaceBar({ g }: { g: Pick<Goal, "progress" | "expected" | "status" | "color"> }) {
  return (
    <div className="relative h-2.5 rounded-full bg-white/[0.06]" role="img" aria-label={`${Math.round(g.progress * 100)} % conseguido; a estas alturas tocaría el ${Math.round(g.expected * 100)} %`}>
      <motion.span
        className="block h-full rounded-full"
        style={{ background: colorVar(g.color) }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(g.progress > 0 ? 2 : 0, g.progress * 100)}%` }}
        transition={{ type: "spring", stiffness: 90, damping: 20 }}
      />
      {g.status !== "done" && g.expected > 0 && g.expected < 1 && (
        <span className="absolute -top-1 h-[calc(100%+8px)] w-0.5 rounded-full bg-ink/80" style={{ left: `${g.expected * 100}%` }} title="Donde tocaría ir hoy" aria-hidden />
      )}
    </div>
  );
}

function GoalCard({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const refresh = useRefresh();
  const st = STATUS[g.status];
  const bump = useMutation({
    mutationFn: (delta: number) => coachApi.progress(g.id, delta),
    onSuccess: (n) => {
      refresh();
      if (n.status === "done" && g.status !== "done") toast.success(`¡Reto conseguido: ${g.title}!`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) => coachApi.milestone(g.id, id, done),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const source =
    g.kind === "habit" ? `Cuenta tu hábito «${g.habit_name ?? "—"}»` : g.kind === "hours" && g.category ? `Suma tu bitácora de ${CATEGORY[g.category]?.label ?? g.category}` : null;

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white/[0.02] p-4">
      <div className="flex items-start gap-2">
        <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
          <p className="font-semibold text-pretty hover:underline">{g.title}</p>
          <p className="text-xs text-faint">
            Hasta el {fmt(g.ends_on, "d 'de' MMMM")}
            {g.days_left > 0 && g.status !== "done" ? ` · quedan ${g.days_left} días` : ""}
          </p>
        </button>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tabular">{num(g.value)}</span>
        <span className="text-muted tabular">
          / {num(g.target)} {goalUnit(g)}
        </span>
        {!!g.week_value && g.week_value > 0 && <span className="ml-auto text-xs text-moss tabular">+{num(g.week_value)} esta semana</span>}
      </div>
      <PaceBar g={g} />
      {g.status !== "done" && g.per_week_needed > 0 && (
        <p className="text-xs text-muted">
          Para llegar: <span className="text-ink tabular">{num(g.per_week_needed)}</span> {goalUnit(g, g.per_week_needed)} por semana
          {g.projection !== null && g.kind !== "milestones" ? ` · a este ritmo, ${num(g.projection)}` : ""}
        </p>
      )}
      {g.kind === "count" && (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" aria-label="Restar uno" onClick={() => bump.mutate(-1)} disabled={bump.isPending || g.value <= 0}>
            <Minus size={14} />
          </Button>
          <Button size="sm" onClick={() => bump.mutate(1)} disabled={bump.isPending}>
            <Plus size={14} /> 1 {g.unit ? goalUnit(g, 1).replace(/s$/, "") : ""}
          </Button>
        </div>
      )}
      {g.kind === "milestones" && (
        <ul className="flex flex-col gap-1">
          {g.milestones.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => toggle.mutate({ id: m.id, done: !m.done_on })} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-white/[0.04]" aria-pressed={!!m.done_on}>
                <span className={cx("flex size-5 shrink-0 items-center justify-center rounded-md border", m.done_on ? "border-transparent text-paper" : "border-line-strong")} style={m.done_on ? { background: colorVar(g.color) } : undefined}>
                  {m.done_on && <Check size={12} strokeWidth={3} />}
                </span>
                <span className={cx("flex-1", m.done_on && "text-muted line-through")}>{m.title}</span>
                {m.done_on && <span className="text-xs text-faint">{fmt(m.done_on, "d MMM")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {source && <p className="text-xs text-faint">{source}: avanza solo.</p>}
    </li>
  );
}

function GoalSheet({ open, goal, draft, onClose }: { open: boolean; goal: Goal | null; draft: (GoalInput & { title: string; kind: GoalKind }) | null; onClose: () => void }) {
  const refresh = useRefresh();
  const habits = useQuery({ queryKey: ["life", "habits"], queryFn: () => lifeApi.habits(), enabled: open });
  const year = new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear();
  const blank = { title: "", kind: "habit" as GoalKind, target: 100, unit: "", habit_id: "", category: "aprendizaje" as CategoryKey, color: "cobalt", why: "", starts_on: `${year}-01-01`, ends_on: `${year}-12-31`, milestones: [] as { id?: string; title: string; done_on?: string | null }[] };
  const [f, setF] = useState(blank);
  const [confirm, setConfirm] = useState(false);
  const [newMs, setNewMs] = useState("");

  useEffect(() => {
    if (!open) return;
    setConfirm(false);
    setNewMs("");
    const src = goal ?? draft;
    setF(
      src
        ? {
            ...blank,
            ...Object.fromEntries(Object.entries(src).filter(([, v]) => v !== null && v !== undefined)),
            habit_id: src.habit_id ?? "",
            unit: src.unit ?? "",
            category: (src.category ?? "aprendizaje") as CategoryKey,
            milestones: src.milestones ?? [],
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal, draft]);

  useEffect(() => {
    if (f.kind === "habit" && !f.habit_id && habits.data?.length) {
      const sport = habits.data.find((h) => h.category === "deporte") ?? habits.data[0];
      setF((x) => ({ ...x, habit_id: sport.id }));
    }
  }, [f.kind, f.habit_id, habits.data]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = (): GoalInput & { title: string; kind: GoalKind } => ({
    title: f.title.trim(),
    kind: f.kind,
    color: f.color,
    why: f.why,
    target: Number(f.target) || 1,
    unit: f.kind === "count" ? f.unit.trim() || null : null,
    habit_id: f.kind === "habit" ? f.habit_id || null : null,
    category: f.kind === "hours" ? f.category : null,
    milestones: f.kind === "milestones" ? f.milestones : [],
    starts_on: f.starts_on,
    ends_on: f.ends_on,
  });
  const save = useMutation({
    mutationFn: () => {
      const b = body();
      if (goal) {
        const { kind: _kind, ...rest } = b;
        return coachApi.updateGoal(goal.id, rest);
      }
      return coachApi.createGoal(b);
    },
    onSuccess: () => {
      refresh();
      onClose();
      toast.success(goal ? "Reto actualizado" : "Reto creado. A por él.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const archive = useMutation({
    mutationFn: () => coachApi.updateGoal(goal!.id, { archived: true }),
    onSuccess: () => {
      refresh();
      onClose();
      toast.success("Reto archivado");
    },
  });
  const remove = useMutation({
    mutationFn: () => coachApi.deleteGoal(goal!.id),
    onSuccess: () => {
      refresh();
      onClose();
      toast.success("Reto borrado");
    },
  });
  const kindInfo = GOAL_KINDS.find((k) => k.value === f.kind)!;

  return (
    <Sheet open={open} onClose={onClose} title={goal ? "Editar reto" : "Nuevo reto"}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (f.title.trim()) save.mutate();
        }}
      >
        <Field label="Reto">{(id) => <Input id={id} value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={160} placeholder="«Deporte 300 días en 2027»" required autoFocus />}</Field>
        {!goal && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-muted">Cómo se mide</span>
            <Segmented<GoalKind> label="Cómo se mide" value={f.kind} onChange={(k) => set("kind", k)} options={GOAL_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
            <span className="text-xs text-faint">{kindInfo.hint}</span>
          </div>
        )}
        {f.kind === "habit" && (
          <Field label="Hábito" hint={habits.data && !habits.data.length ? "Crea antes el hábito en Rutina." : undefined}>
            {(id) => (
              <Select id={id} value={f.habit_id} onChange={(e) => set("habit_id", e.target.value)}>
                {(habits.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {f.kind === "hours" && (
          <Field label="Categoría de la bitácora">
            {(id) => (
              <Select id={id} value={f.category} onChange={(e) => set("category", e.target.value as CategoryKey)}>
                {CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {f.kind !== "milestones" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.kind === "habit" ? "Días" : f.kind === "hours" ? "Horas" : "Objetivo"}>
              {(id) => <Input id={id} type="number" min={1} step="any" value={f.target} onChange={(e) => set("target", Number(e.target.value))} required />}
            </Field>
            {f.kind === "count" && <Field label="Unidad">{(id) => <Input id={id} value={f.unit} onChange={(e) => set("unit", e.target.value)} maxLength={30} placeholder="libros" />}</Field>}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-muted">Hitos, en orden</span>
            <ul className="flex flex-col gap-1">
              {f.milestones.map((m, i) => (
                <li key={m.id ?? i} className="flex items-center gap-2">
                  <span className="w-5 text-right text-xs text-faint tabular">{i + 1}.</span>
                  <Input value={m.title} onChange={(e) => set("milestones", f.milestones.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} aria-label={`Hito ${i + 1}`} className="h-9" />
                  <Button variant="ghost" size="sm" aria-label="Quitar hito" onClick={() => set("milestones", f.milestones.filter((_, j) => j !== i))}>
                    <Trash2 size={13} />
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Input
                value={newMs}
                onChange={(e) => setNewMs(e.target.value)}
                placeholder="Nuevo hito"
                aria-label="Nuevo hito"
                className="h-9"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (newMs.trim()) {
                      set("milestones", [...f.milestones, { title: newMs.trim() }]);
                      setNewMs("");
                    }
                  }
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  if (newMs.trim()) {
                    set("milestones", [...f.milestones, { title: newMs.trim() }]);
                    setNewMs("");
                  }
                }}
              >
                <Plus size={13} /> Añadir
              </Button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Empieza">{(id) => <Input id={id} type="date" value={f.starts_on} onChange={(e) => set("starts_on", e.target.value)} required />}</Field>
          <Field label="Termina">{(id) => <Input id={id} type="date" value={f.ends_on} onChange={(e) => set("ends_on", e.target.value)} required />}</Field>
        </div>
        <Field label="Por qué (Jarvis lo tiene en cuenta)">
          {(id) => <Textarea id={id} rows={2} value={f.why} onChange={(e) => set("why", e.target.value)} maxLength={4000} placeholder="Lo que cambia en tu vida si lo consigues" />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-muted">Color</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
            {HABIT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={f.color === c}
                aria-label={c}
                onClick={() => set("color", c)}
                className={cx("size-7 rounded-full ring-offset-2 ring-offset-[var(--surface)]", f.color === c && "ring-2 ring-ink")}
                style={{ background: colorVar(c) }}
              />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          {goal && (
            <>
              <Button variant="ghost" size="sm" onClick={() => archive.mutate()}>
                <Archive size={13} /> Archivar
              </Button>
              <Button variant="danger" size="sm" onClick={() => (confirm ? remove.mutate() : setConfirm(true))}>
                <Trash2 size={13} /> {confirm ? "¿Seguro? Borrar" : "Borrar"}
              </Button>
            </>
          )}
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={!f.title.trim() || save.isPending || (f.kind === "milestones" && !f.milestones.length)}>
            {goal ? "Guardar" : "Crear reto"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

// ── Revisiones ────────────────────────────────────────────────────────────

const periodLabel = (r: Pick<Review, "period" | "starts_on" | "ends_on">) =>
  r.period === "week" ? `Semana del ${fmt(r.starts_on, "d")} al ${fmt(r.ends_on, "d 'de' MMM")}` : capitalize(fmt(r.starts_on, "MMMM yyyy"));

function ReviewsPanel({ latest }: { latest: Review | null }) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const list = useQuery({ queryKey: ["coach", "reviews"], queryFn: () => coachApi.reviews() });
  const selected = params.get("revision") ?? latest?.id ?? null;
  const select = (id: string) => setParams((p) => {
    p.set("revision", id);
    return p;
  }, { replace: true });
  const open = useMutation({
    mutationFn: (period: "week" | "month") => coachApi.openReview(period),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["coach"] });
      select(r.id);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Panel
      title="Revisiones"
      icon={<Flag size={15} />}
      i={4}
      action={
        <div className="flex gap-1.5">
          <Button size="sm" onClick={() => open.mutate("week")} disabled={open.isPending}>
            Semana
          </Button>
          <Button size="sm" onClick={() => open.mutate("month")} disabled={open.isPending}>
            Mes
          </Button>
        </div>
      }
    >
      {!list.data?.length ? (
        <Empty icon={<Flag size={20} />} title="Tu primera revisión, el domingo">
          Cada domingo por la tarde y el último día de cada mes, Jarvis repasa tus números contigo: lo mejor, lo que mejorar y el foco siguiente. Puedes abrir la de esta semana cuando quieras.
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Revisiones">
            {list.data.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={selected === r.id}
                onClick={() => select(r.id)}
                className={cx(
                  "h-8 shrink-0 rounded-lg border px-3 text-sm whitespace-nowrap transition-colors",
                  selected === r.id ? "border-transparent bg-ink text-paper" : "border-line text-muted hover:text-ink",
                )}
              >
                {r.period === "week" ? `Semana ${fmt(r.starts_on, "d MMM")}` : capitalize(fmt(r.starts_on, "MMMM"))}
              </button>
            ))}
          </div>
          {selected && <ReviewView id={selected} />}
        </div>
      )}
    </Panel>
  );
}

function Delta({ now, before, unit = "pts", scale = 100 }: { now: number | null; before: number | null; unit?: string; scale?: number }) {
  if (now === null || before === null) return null;
  const d = Math.round((now - before) * scale);
  if (!d) return <span className="text-faint">igual que antes</span>;
  return (
    <span className={d > 0 ? "text-moss" : "text-clay"}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d)} {unit} vs. anterior
    </span>
  );
}

function ReviewView({ id }: { id: string }) {
  const refresh = useRefresh();
  const q = useQuery({
    queryKey: ["coach", "review", id],
    queryFn: () => coachApi.review(id),
    refetchInterval: (x) => (x.state.data?.status === "pending" ? 3000 : false),
  });
  const r = q.data;
  const [answers, setAnswers] = useState<Review["answers"]>({});
  useEffect(() => setAnswers(r?.answers ?? {}), [r?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => coachApi.reviewAnswers(id, answers),
    onSuccess: () => {
      refresh();
      toast.success("Guardado. Jarvis rehace la revisión con lo que le cuentas.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const notes = useMemo(() => Object.fromEntries((r?.ai?.goals ?? []).map((g) => [g.goal_id, g.note])), [r?.ai]);
  if (!r) return <Loading />;
  const s = r.stats;
  const maxCat = Math.max(1, ...s.categories.flatMap((c) => [c.minutes, c.previous]));

  return (
    <motion.div key={r.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{periodLabel(r)}</p>
          <h3 className="text-xl font-semibold text-balance">{r.ai?.title ?? "Preparando tu revisión…"}</h3>
        </div>
        {!r.complete && <Badge tone="accent">En curso</Badge>}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Cumplimiento" value={pct(s.score)} hint={<Delta now={s.score} before={s.previous_score} />} tone="accent" />
        <Stat label="Días perfectos" value={s.perfect_days} hint={`de ${s.tracked_days} con hábitos`} />
        <Stat label="Sueño medio" value={s.sleep.avg_minutes ? duration(s.sleep.avg_minutes) : "—"} hint={s.sleep.avg_bedtime ? `a la cama a las ${s.sleep.avg_bedtime}` : "sin noches apuntadas"} />
        <Stat label="Energía media" value={s.energy ?? "—"} hint={s.mood ? `ánimo ${s.mood}/5` : `${s.checkins} check-ins`} />
        <Stat label="Tareas cerradas" value={s.tasks_done} />
        <Stat label="Aprendido" value={s.learning.til + s.learning.concepts} hint={`${s.learning.questions} dudas apuntadas`} />
      </div>

      {r.status === "pending" && !r.ai ? (
        <Thinking label="Jarvis está repasando tus números…" />
      ) : (
        r.ai && (
          <>
            <p className="text-pretty">{r.ai.summary}</p>
            <div className="grid gap-3 md:grid-cols-3">
              <ListBox title="Lo mejor" tone="moss" items={r.ai.highlights} />
              <ListBox title="A mejorar" tone="ochre" items={r.ai.improve} />
              <ListBox title="Foco para el siguiente" tone="cobalt" items={r.ai.focus_next} />
            </div>
          </>
        )
      )}
      {r.status === "pending" && r.ai && (
        <p className="flex items-center gap-2 text-xs text-faint">
          <RefreshCw size={12} className="animate-spin" /> Actualizando con tus respuestas…
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {s.goals.length > 0 && (
          <div>
            <p className="eyebrow mb-2">Retos</p>
            <ul className="flex flex-col gap-3">
              {s.goals.map((g) => (
                <li key={g.id} className="flex flex-col gap-1">
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium">{g.title}</span>
                    {g.gained > 0 && <span className="text-xs text-moss tabular">+{num(g.gained)}</span>}
                    <Badge tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge>
                  </div>
                  <PaceBar g={g} />
                  {notes[g.id] && <p className="text-xs text-muted">{notes[g.id]}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.habits.length > 0 && (
          <div>
            <p className="eyebrow mb-2">Hábitos</p>
            <ul className="flex flex-col gap-1.5">
              {s.habits.map((h) => (
                <li key={h.name} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3rem] items-center gap-2 text-sm">
                  <span className="truncate text-muted">{h.name}</span>
                  <span className="h-2 rounded-full bg-white/[0.05]">
                    <span className="block h-full rounded-full" style={{ width: `${(h.adherence ?? 0) * 100}%`, background: colorVar(h.color) }} />
                  </span>
                  <span className="text-right tabular">{pct(h.adherence)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {s.categories.length > 0 && (
        <div>
          <p className="eyebrow mb-2">Horas · este periodo frente al anterior</p>
          <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
            {s.categories.map((c) => {
              const cat = CATEGORY[c.category];
              if (!cat) return null;
              return (
                <li key={c.category} className="grid grid-cols-[6.5rem_minmax(0,1fr)_6rem] items-center gap-2 text-sm">
                  <span className="truncate text-muted">{cat.short}</span>
                  <span className="flex flex-col gap-0.5">
                    <span className="h-2 rounded-full" style={{ width: `${(c.minutes / maxCat) * 100}%`, background: cat.color }} />
                    <span className="h-1 rounded-full bg-white/20" style={{ width: `${(c.previous / maxCat) * 100}%` }} title="Periodo anterior" />
                  </span>
                  <span className="text-right tabular">
                    {duration(c.minutes)}
                    <span className="block text-xs text-faint">antes {duration(c.previous)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <form
        className="flex flex-col gap-3 rounded-xl border border-line p-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <p className="font-medium">Tu parte {r.period === "week" ? "de la semana" : "del mes"}</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="¿De qué estás orgulloso?">{(fid) => <Textarea id={fid} rows={3} value={answers.wins ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, wins: e.target.value }))} maxLength={2000} />}</Field>
          <Field label="¿Qué has aprendido?">{(fid) => <Textarea id={fid} rows={3} value={answers.lessons ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, lessons: e.target.value }))} maxLength={2000} />}</Field>
          <Field label="¿En qué te vas a centrar?">{(fid) => <Textarea id={fid} rows={3} value={answers.focus ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, focus: e.target.value }))} maxLength={2000} />}</Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="sm" disabled={save.isPending}>
            Guardar y pedir a Jarvis <ChevronRight size={14} />
          </Button>
        </div>
      </form>
    </motion.div>
  );
}

function ListBox({ title, tone, items }: { title: string; tone: "moss" | "ochre" | "cobalt"; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="rounded-xl p-4 ring-1 ring-white/[0.06] ring-inset" style={{ background: `var(--${tone}-soft)` }}>
      <p className="eyebrow mb-2" style={{ color: colorVar(tone) }}>
        {title}
      </p>
      <ul className="flex flex-col gap-1.5 text-sm">
        {items.map((t, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden style={{ color: colorVar(tone) }}>
              •
            </span>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
