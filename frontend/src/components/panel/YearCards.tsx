import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, CalendarDays, Check, Compass, Goal as GoalIcon, Plus, Sparkles, Target, Trash2, WandSparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api } from "../../lib/api";
import { coachApi, type Goal } from "../../lib/coach";
import { capitalize, fmt, isoDay } from "../../lib/dates";
import { panelApi, type PanelPrefs, type Wheel, type WheelAdvice, type YearPlan } from "../../lib/panel";
import { cx, Loading, Sheet } from "../ui";
import { Card, Segments } from "./Card";

const inputCls =
  "w-full rounded-xl border border-white/10 bg-black/25 px-3.5 text-sm text-ink placeholder:text-faint focus:border-cobalt/60 focus:outline-none focus:ring-2 focus:ring-cobalt/20";

/** El año que se planea: el siguiente si ya estamos en diciembre. */
export const planYear = () => {
  const d = new Date();
  return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
};

// ── Palabra del año ───────────────────────────────────────────────────────

export function WordCard({ prefs, wheel, onPlan }: { prefs: PanelPrefs; wheel: Wheel | undefined; onPlan: () => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [word, setWord] = useState(prefs.word);
  const [line, setLine] = useState(prefs.word_line);
  useEffect(() => {
    setWord(prefs.word);
    setLine(prefs.word_line);
  }, [prefs.word, prefs.word_line]);
  const save = async () => {
    try {
      await panelApi.settings({ word, word_line: line });
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
      setEditing(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };
  const year = planYear();
  return (
    <Card hero title={`Mi palabra para ${year}`} icon={<Compass size={15} />} className="lg:col-span-7" i={0}>
      {editing ? (
        <div className="flex flex-col gap-3">
          <input autoFocus value={word} maxLength={40} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="Constancia" aria-label="Tu palabra del año" className={cx(inputCls, "h-14 font-display text-2xl font-bold")} />
          <input value={line} maxLength={160} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="Cosas pequeñas, todos los días." aria-label="Qué significa para ti" className={cx(inputCls, "h-11")} />
          <div className="flex gap-2">
            <button type="button" onClick={save} className="panel-accent-btn h-10 rounded-full px-4 text-sm font-semibold">
              Guardar
            </button>
            <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-full px-4 text-sm text-muted hover:text-ink">
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="text-left" aria-label="Editar tu palabra del año">
          <p className={cx("panel-display text-[clamp(3.4rem,10vw,7.5rem)] break-words", !prefs.word && "text-white/25")}>{prefs.word || "Tu palabra"}</p>
          <p className="mt-4 text-muted">{prefs.word_line || "Una palabra que guíe el año. Pulsa para escribirla."}</p>
        </button>
      )}
      <div className="mt-6 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-center">
        <button type="button" onClick={onPlan} className="panel-accent-btn inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold">
          <WandSparkles size={16} /> Planear {year} con Jarvis
        </button>
        <p className="text-sm text-muted">
          Jarvis lee tu palabra, tu rueda{wheel?.lowest ? "" : " (puntúala primero)"}, tus retos y tus hábitos, y te propone objetivos con pasos.
        </p>
      </div>
    </Card>
  );
}

// ── Rueda de la vida ──────────────────────────────────────────────────────

export function WheelCard({ wheel }: { wheel: Wheel }) {
  const [advice, setAdvice] = useState<WheelAdvice | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const n = wheel.areas.length;
  const size = 320;
  const c = size / 2;
  const R = 112;
  const pt = (k: number, v: number) => {
    const a = (Math.PI * 2 * k) / n - Math.PI / 2;
    return [c + Math.cos(a) * R * (v / 10), c + Math.sin(a) * R * (v / 10)] as const;
  };
  const poly = wheel.areas.map((a, k) => pt(k, a.score ?? 0).join(",")).join(" ");
  const lowest = wheel.areas.find((a) => a.key === wheel.lowest);

  const ask = async (refresh = false) => {
    setBusy(true);
    try {
      setAdvice(await panelApi.advice(refresh));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Jarvis no ha podido contestar");
    } finally {
      setBusy(false);
    }
  };
  const addTask = async (title: string) => {
    try {
      await api.createTask({ title });
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
      toast.success("A tu lista");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo añadir");
    }
  };

  return (
    <Card title="Rueda de la vida" icon={<Target size={15} />} meta={wheel.average ? `media ${String(wheel.average).replace(".", ",")}` : undefined} className="lg:col-span-5 lg:row-span-2" i={1}>
      <div className="flex flex-1 items-center justify-center">
        <svg viewBox={`-50 -20 ${size + 100} ${size + 40}`} className="w-full max-w-[30rem]" role="img" aria-label="Tu rueda de la vida">
          {[2, 4, 6, 8, 10].map((r) => (
            <polygon key={r} points={wheel.areas.map((_, k) => pt(k, r).join(",")).join(" ")} fill="none" stroke="rgb(255 255 255 / 0.08)" />
          ))}
          {wheel.areas.map((a, k) => {
            const [x, y] = pt(k, 10);
            const [lx, ly] = pt(k, 12.4);
            return (
              <g key={a.key}>
                <line x1={c} y1={c} x2={x} y2={y} stroke="rgb(255 255 255 / 0.06)" />
                <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" className="fill-[var(--muted)] font-mono text-[11px] tracking-[0.14em] uppercase">
                  {a.label}
                </text>
              </g>
            );
          })}
          <motion.polygon
            points={poly}
            initial={false}
            animate={{ points: poly }}
            transition={{ type: "spring", stiffness: 90, damping: 16 }}
            fill="color-mix(in srgb, var(--cobalt) 32%, transparent)"
            stroke="var(--cobalt)"
            strokeWidth={2.5}
            strokeLinejoin="round"
            style={{ filter: "drop-shadow(0 0 14px color-mix(in srgb, var(--cobalt) 45%, transparent))" }}
          />
          {wheel.areas.map((a, k) => {
            if (a.score === null) return null;
            const [x, y] = pt(k, a.score);
            return <circle key={a.key} cx={x} cy={y} r={4.5} fill="var(--ink)" stroke="var(--cobalt)" strokeWidth={2.5} />;
          })}
        </svg>
      </div>
      <AnimatePresence mode="wait">
        {advice ? (
          <motion.div key="a" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="panel-inner mt-2 bg-white/[0.04] p-4 ring-1 ring-white/[0.06] ring-inset">
            <p className="text-sm">{advice.message}</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {advice.actions.map((a) => (
                <li key={a} className="flex items-center gap-2 text-sm text-muted">
                  <span className="size-1.5 shrink-0 rounded-full bg-cobalt" />
                  <span className="min-w-0 flex-1">{a}</span>
                  <button type="button" onClick={() => addTask(a)} className="shrink-0 rounded-full p-1 text-faint hover:text-cobalt" aria-label={`Añadir «${a}» a la lista`} title="A la lista">
                    <Plus size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between text-xs text-faint">
              <span>{advice.by === "claude" ? "Jarvis con Claude" : "Sugerencias básicas (sin clave de Anthropic)"}</span>
              <button type="button" disabled={busy} onClick={() => ask(true)} className="text-cobalt hover:underline">
                Otra idea
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="l" className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {lowest ? (
                <>
                  Lo más bajo ahora: <span className="font-semibold text-ink">{lowest.label}</span>. Empieza por ahí.
                </>
              ) : (
                "Puntúa cada área de 1 a 10 y verás por dónde empezar."
              )}
            </p>
            {lowest && (
              <button type="button" disabled={busy} onClick={() => ask()} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-cobalt-soft px-3.5 text-sm font-medium text-cobalt ring-1 ring-cobalt/30 ring-inset">
                <Sparkles size={14} /> {busy ? "Pensando…" : "¿Por dónde empiezo?"}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

export function RateCard({ wheel }: { wheel: Wheel }) {
  const qc = useQueryClient();
  const rate = async (key: string, score: number) => {
    qc.setQueryData<Wheel>(["life", "panel", "wheel"], (w) => (w ? { ...w, areas: w.areas.map((a) => (a.key === key ? { ...a, score } : a)) } : w));
    try {
      qc.setQueryData(["life", "panel", "wheel"], await panelApi.rate({ [key]: score }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
      qc.invalidateQueries({ queryKey: ["life", "panel", "wheel"] });
    }
  };
  return (
    <Card title="Puntúa cada área, de 1 a 10" icon={<Activity size={15} />} meta="pulsa una barra" className="lg:col-span-7" i={2}>
      <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
        {wheel.areas.map((a) => (
          <div key={a.key} className="border-b border-white/[0.06] py-2.5">
            <div className="mb-1.5 flex items-baseline justify-between">
              <span className="font-medium">{a.label}</span>
              <span className="flex items-baseline gap-2">
                {a.previous !== null && a.score !== null && a.previous !== a.score && (
                  <span className={cx("font-mono text-[0.65rem]", a.score > a.previous ? "text-moss" : "text-clay")}>
                    {a.score > a.previous ? "+" : ""}
                    {a.score - a.previous}
                  </span>
                )}
                <span className="panel-display text-3xl tabular">{a.score ?? "–"}</span>
              </span>
            </div>
            <Segments value={a.score} max={10} onPick={(v) => rate(a.key, v)} label={`${a.label}, de 1 a 10`} />
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Objetivos con pasos ───────────────────────────────────────────────────

export function GoalsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["coach", "goals"], queryFn: () => coachApi.goals() });
  const [title, setTitle] = useState("");
  const [splitting, setSplitting] = useState<string | null>(null);
  const [proposal, setProposal] = useState<{ goal: Goal; steps: string[] } | null>(null);
  const year = planYear();
  const refresh = () => qc.invalidateQueries({ queryKey: ["coach"] });

  const create = async () => {
    const t = title.trim();
    if (!t) return;
    try {
      const g = await coachApi.createGoal({ title: t, kind: "milestones", starts_on: `${year}-01-01`, ends_on: `${year}-12-31` });
      setTitle("");
      refresh();
      split(g);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear");
    }
  };
  const split = async (g: Goal) => {
    setSplitting(g.id);
    try {
      const out = await panelApi.steps(g.id);
      setProposal({ goal: g, steps: out.steps });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (!/clave/i.test(msg)) toast.error(msg || "Jarvis no ha podido dividirlo");
    } finally {
      setSplitting(null);
    }
  };
  const acceptSteps = async () => {
    if (!proposal) return;
    const { goal, steps } = proposal;
    try {
      await coachApi.updateGoal(goal.id, { milestones: [...goal.milestones, ...steps.filter((s) => s.trim()).map((s) => ({ title: s.trim() }))] });
      setProposal(null);
      refresh();
      toast.success("Pasos añadidos");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };
  const tick = async (g: Goal, id: string, done: boolean) => {
    qc.setQueryData<Goal[]>(["coach", "goals"], (list) => list?.map((x) => (x.id === g.id ? { ...x, milestones: x.milestones.map((m) => (m.id === id ? { ...m, done_on: done ? isoDay(new Date()) : null } : m)) } : x)));
    try {
      await coachApi.milestone(g.id, id, done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
    refresh();
  };
  const addStep = async (g: Goal, step: string) => {
    if (!step.trim()) return;
    await coachApi.updateGoal(g.id, { milestones: [...g.milestones, { title: step.trim() }] }).catch((e: Error) => toast.error(e.message));
    refresh();
  };

  const goals = (q.data ?? []).filter((g) => !g.archived);
  return (
    <Card title={`Objetivos para ${year}`} icon={<GoalIcon size={15} />} meta={goals.length ? `${goals.filter((g) => g.status === "done").length}/${goals.length} hechos` : undefined} className="lg:col-span-12" i={3}>
      {q.isPending ? (
        <Loading />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((g) => (
            <GoalBox key={g.id} g={g} splitting={splitting === g.id} onSplit={() => split(g)} onTick={(id, d) => tick(g, id, d)} onAdd={(s) => addStep(g, s)} />
          ))}
          <div className="panel-inner flex flex-col justify-center gap-2 border border-dashed border-white/15 p-4">
            <p className="text-sm text-muted">Escribe un objetivo y Jarvis lo divide en pasos.</p>
            <input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Correr una media maratón" aria-label="Nuevo objetivo" className={cx(inputCls, "h-10")} />
          </div>
        </div>
      )}
      <Sheet open={!!proposal} onClose={() => setProposal(null)} title={proposal ? `Pasos para «${proposal.goal.title}»` : ""}>
        {proposal && (
          <div className="flex flex-col gap-3 p-5">
            <p className="text-sm text-muted">Jarvis propone estos pasos. Edítalos o quita los que sobren.</p>
            {proposal.steps.map((s, k) => (
              <div key={k} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-right font-mono text-xs text-faint">{k + 1}</span>
                <input value={s} onChange={(e) => setProposal({ ...proposal, steps: proposal.steps.map((x, j) => (j === k ? e.target.value : x)) })} className={cx(inputCls, "h-10")} aria-label={`Paso ${k + 1}`} />
                <button type="button" aria-label="Quitar paso" onClick={() => setProposal({ ...proposal, steps: proposal.steps.filter((_, j) => j !== k) })} className="text-faint hover:text-ink">
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setProposal(null)} className="h-10 rounded-full px-4 text-sm text-muted">
                Descartar
              </button>
              <button type="button" onClick={acceptSteps} className="panel-accent-btn h-10 rounded-full px-5 text-sm font-semibold">
                Añadir pasos
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </Card>
  );
}

function GoalBox({ g, splitting, onSplit, onTick, onAdd }: { g: Goal; splitting: boolean; onSplit: () => void; onTick: (id: string, done: boolean) => void; onAdd: (s: string) => void }) {
  const [step, setStep] = useState("");
  const done = g.milestones.filter((m) => m.done_on).length;
  const progress = g.kind === "milestones" ? (g.milestones.length ? done / g.milestones.length : 0) : g.progress;
  return (
    <div className="panel-inner flex flex-col bg-white/[0.03] p-4 ring-1 ring-white/[0.06] ring-inset">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-semibold">{g.title}</p>
        <span className="shrink-0 font-mono text-xs text-cobalt tabular">{Math.round(progress * 100)} %</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]">
        <motion.div className="h-full rounded-full bg-cobalt" animate={{ width: `${progress * 100}%` }} />
      </div>
      {g.kind === "milestones" ? (
        <ul className="mt-3 flex flex-col gap-1">
          {g.milestones.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onTick(m.id, !m.done_on)} className="flex w-full items-center gap-2.5 py-1 text-left text-sm">
                <span className={cx("flex size-4.5 shrink-0 items-center justify-center rounded-md", m.done_on ? "bg-cobalt text-paper" : "ring-1 ring-white/25 ring-inset")}>{m.done_on && <Check size={12} strokeWidth={3} />}</span>
                <span className={cx("min-w-0 flex-1", m.done_on && "text-faint line-through")}>{m.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">
          {Math.round(g.value)} de {Math.round(g.target)} {g.unit ?? ""} · se mide solo en Coach
        </p>
      )}
      {g.kind === "milestones" && (
        <div className="mt-auto flex items-center gap-2 pt-3">
          <input
            value={step}
            onChange={(e) => setStep(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                onAdd(step);
                setStep("");
              }
            }}
            placeholder="Otro paso…"
            aria-label={`Añadir paso a ${g.title}`}
            className={cx(inputCls, "h-9 text-xs")}
          />
          <button type="button" disabled={splitting} onClick={onSplit} title="Dividir en pasos con Jarvis" aria-label="Dividir en pasos con Jarvis" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-cobalt-soft text-cobalt ring-1 ring-cobalt/30 ring-inset disabled:animate-pulse">
            <WandSparkles size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

// ── Plan del año con Jarvis ───────────────────────────────────────────────

export function PlanYearSheet({ open, onClose, prefs }: { open: boolean; onClose: () => void; prefs: PanelPrefs }) {
  const qc = useQueryClient();
  const [plan, setPlan] = useState<YearPlan | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const year = planYear();

  useEffect(() => {
    if (!open) return;
    setPlan(null);
    setError(null);
    setBusy(true);
    panelApi
      .planYear()
      .then((p) => {
        setPlan(p);
        setPicked(new Set(p.goals.map((_, k) => k)));
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  }, [open]);

  const accept = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      for (const [k, g] of plan.goals.entries()) {
        if (!picked.has(k)) continue;
        await coachApi.createGoal({ title: g.title, kind: "milestones", area: g.area, why: g.why, milestones: g.steps.map((s) => ({ title: s })), starts_on: `${year}-01-01`, ends_on: `${year}-12-31` });
      }
      if (plan.word && !prefs.word) await panelApi.settings({ word: plan.word });
      qc.invalidateQueries({ queryKey: ["coach"] });
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
      toast.success(`${picked.size} objetivos para ${year}`);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={`Plan ${year} con Jarvis`} wide>
      <div className="flex flex-col gap-4 p-5">
        {busy && !plan && <p className="animate-pulse text-muted">Jarvis está leyendo tu rueda, tus retos y tus hábitos…</p>}
        {error && <p className="text-clay">{error}</p>}
        {plan && (
          <>
            <p className="text-balance">{plan.message}</p>
            {plan.word && !prefs.word && (
              <p className="text-sm text-muted">
                Palabra propuesta: <span className="font-display text-lg font-bold text-cobalt uppercase">{plan.word}</span>
              </p>
            )}
            <ul className="grid gap-3 md:grid-cols-2">
              {plan.goals.map((g, k) => {
                const on = picked.has(k);
                return (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => setPicked((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])))}
                      aria-pressed={on}
                      className={cx("panel-inner flex h-full w-full flex-col gap-2 p-4 text-left ring-1 ring-inset transition", on ? "bg-cobalt-soft ring-cobalt/50" : "bg-white/[0.03] ring-white/10 opacity-70")}
                    >
                      <span className="flex items-start gap-2">
                        <span className={cx("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md", on ? "bg-cobalt text-paper" : "ring-1 ring-white/25")}>{on ? <Check size={13} strokeWidth={3} /> : <X size={12} className="text-faint" />}</span>
                        <span className="font-semibold">{g.title}</span>
                      </span>
                      <span className="text-sm text-muted">{g.why}</span>
                      <ol className="ml-7 list-decimal text-sm text-muted">
                        {g.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="h-10 rounded-full px-4 text-sm text-muted">
                Ahora no
              </button>
              <button type="button" disabled={busy || !picked.size} onClick={accept} className="panel-accent-btn h-10 rounded-full px-5 text-sm font-semibold disabled:opacity-50">
                Añadir {picked.size} {picked.size === 1 ? "objetivo" : "objetivos"}
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

// ── Tu año en días ────────────────────────────────────────────────────────

export function YearDays() {
  const year = new Date().getFullYear();
  const q = useQuery({ queryKey: ["life", "panel", "year", year], queryFn: () => panelApi.year(year) });
  const [hover, setHover] = useState<{ date: string; score: number | null; line: string | null } | null>(null);
  const today = isoDay(new Date());
  const weeks = useMemo(() => {
    const days = q.data?.days ?? [];
    if (!days.length) return [];
    const lead = (new Date(`${days[0].date}T00:00:00`).getDay() + 6) % 7;
    const cells: (typeof days[number] | null)[] = [...Array(lead).fill(null), ...days];
    const out = [];
    for (let k = 0; k < cells.length; k += 7) out.push(cells.slice(k, k + 7));
    return out;
  }, [q.data]);

  return (
    <Card title={`${year} en días`} icon={<CalendarDays size={15} />} meta={q.data ? `${q.data.logged} con registro` : undefined} className="lg:col-span-12" i={4}>
      <div className="scrollbar-thin overflow-x-auto pb-1">
        <div className="flex min-w-[720px] gap-[3px]">
          {weeks.map((w, k) => (
            <div key={k} className="flex flex-1 flex-col gap-[3px]">
              {Array.from({ length: 7 }, (_, j) => {
                const d = w[j];
                if (!d) return <span key={j} className="aspect-square" />;
                const future = d.date > today;
                const s = d.score ?? 0;
                return (
                  <span
                    key={j}
                    onMouseEnter={() => setHover(d)}
                    onMouseLeave={() => setHover(null)}
                    title={`${capitalize(fmt(d.date, "EEEE d 'de' MMMM"))}${d.score !== null ? ` · ${Math.round(s * 100)} %` : ""}${d.line ? ` · ${d.line}` : ""}`}
                    className={cx("aspect-square rounded-[3px]", d.date === today && "ring-2 ring-ink ring-offset-1 ring-offset-transparent", future && "opacity-40")}
                    style={{
                      background: d.score === null ? "rgb(255 255 255 / 0.06)" : `color-mix(in srgb, var(--cobalt) ${Math.round(25 + s * 75)}%, rgb(255 255 255 / 0.06))`,
                      boxShadow: s >= 0.8 ? "0 0 10px color-mix(in srgb, var(--cobalt) 55%, transparent)" : undefined,
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 min-h-5 text-sm text-muted">
        {hover ? (
          <>
            <span className="text-ink">{capitalize(fmt(hover.date, "EEEE d 'de' MMMM"))}</span>
            {hover.score !== null && <> · {Math.round(hover.score * 100)} %</>}
            {hover.line && <> · «{hover.line}»</>}
          </>
        ) : (
          "Un cuadrado por día. Cuanto más haces (hábitos, agua, movimiento, lectura, tareas, check-in), más brilla."
        )}
      </p>
    </Card>
  );
}
