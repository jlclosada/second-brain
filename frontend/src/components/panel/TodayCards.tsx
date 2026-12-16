import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  Clock,
  Droplet,
  Flame,
  Footprints,
  Inbox,
  ListTodo,
  Mic,
  Minus,
  Moon,
  PenLine,
  Plus,
  Repeat,
  RotateCcw,
  Smile,
  Target,
  Undo2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { api } from "../../lib/api";
import { capitalize, fmt } from "../../lib/dates";
import { lifeApi } from "../../lib/life";
import { ENERGY_LABELS, MOOD_LABELS, PANEL_KEY, panelApi, type DumpItem, type PanelToday, type PlanItem } from "../../lib/panel";
import { useVoice } from "../../lib/voice";
import { EmailRow } from "../EmailParts";
import { cx } from "../ui";
import { Card, RoundBtn, Ring, Segments, usePanelAction } from "./Card";

type P = { v: PanelToday; i?: number };

const inputCls =
  "w-full rounded-xl border border-white/10 bg-black/25 px-3.5 text-sm text-ink placeholder:text-faint focus:border-cobalt/60 focus:outline-none focus:ring-2 focus:ring-cobalt/20";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

// ── Hoy ───────────────────────────────────────────────────────────────────

export function TodayHero({ v, i }: P) {
  const now = useClock();
  const pct = Math.round(v.progress * 100);
  const next = v.next_up;
  const nextYear = new Date(v.date).getFullYear() + 1;
  return (
    <Card hero i={i} className="justify-between gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">{capitalize(fmt(v.date, "EEEE"))}</p>
          <p className="panel-display mt-1 text-[clamp(3.6rem,9vw,6.2rem)]">
            {fmt(v.date, "MMM").replace(".", "")} <span className="text-cobalt">{fmt(v.date, "d")}</span>
          </p>
        </div>
        <Ring value={v.progress} size={118} stroke={10} label={`${pct} % del día hecho`}>
          <span className="font-display text-3xl font-bold tabular">
            {pct}
            <span className="text-base text-muted">%</span>
          </span>
          <span className="text-[0.65rem] text-faint">hoy</span>
        </Ring>
      </div>
      <div>
        <p className="text-lg font-semibold">
          {v.greeting}
          {v.name ? `, ${v.name}` : ""}.
        </p>
        <p className="mt-0.5 min-h-5 text-sm text-muted">
          {next ? (
            <>
              Lo siguiente: <span className="text-ink">{next.title}</span>
              {next.time && <> a las {next.time}</>}.
            </>
          ) : v.plan.length ? (
            "Nada más pendiente con hora. Buen momento para la lista."
          ) : (
            "Día despejado. Vacía la cabeza y Jarvis lo ordena."
          )}
        </p>
      </div>
      <div>
        <div className="mb-2 flex justify-between font-mono text-[0.7rem] text-faint">
          <span>
            {v.days_left_year} {v.days_left_year === 1 ? "día" : "días"} para {nextYear}
          </span>
          <span className="tabular">{fmt(now, "HH:mm")}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
          <motion.div className="h-full rounded-full bg-cobalt" initial={{ width: 0 }} animate={{ width: `${v.year_progress * 100}%` }} transition={{ type: "spring", stiffness: 50, damping: 16 }} />
        </div>
      </div>
    </Card>
  );
}

// ── Vacía la cabeza ───────────────────────────────────────────────────────

const BUCKET: Record<DumpItem["bucket"], string> = { hoy: "Hoy", semana: "Semana", lista: "Lista", notas: "Notas" };
const DUMP_EXAMPLES = ["dentista mar 16h", "gimnasio lun mié vie 7h", "comprar flores", "llamar a mamá sáb 10h"];

export function DumpCard({ v, i }: P) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<DumpItem[] | null>(null);
  const qc = useQueryClient();
  const { run, busy } = usePanelAction();
  const voice = useVoice({ onFinal: (t) => setText((cur) => (cur.trim() ? `${cur.trimEnd()}\n${t}` : t)) });

  const sort = async () => {
    if (!text.trim()) return;
    const out = (await run(() => panelApi.dump(text))) as { parsed_by: string; items: DumpItem[] } | null;
    if (!out) return;
    setResult(out.items);
    setText("");
    qc.invalidateQueries({ queryKey: ["tasks"] });
    qc.invalidateQueries({ queryKey: ["events"] });
    toast.success(`${out.items.length} ${out.items.length === 1 ? "cosa ordenada" : "cosas ordenadas"}${out.parsed_by === "claude" ? " por Jarvis" : ""}`);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) sort();
  };

  return (
    <Card title="Vacía la cabeza" icon={<Brain size={15} />} meta="una idea por línea" i={i}>
      <AnimatePresence mode="wait" initial={false}>
        {result ? (
          <motion.div key="r" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-1 flex-col gap-2">
            <ul className="scrollbar-thin flex max-h-44 flex-col gap-1.5 overflow-y-auto">
              {result.map((it, k) => (
                <li key={k} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 rounded-md bg-cobalt-soft px-1.5 py-0.5 text-center font-mono text-[0.65rem] text-cobalt uppercase">{BUCKET[it.bucket]}</span>
                  <span className="min-w-0 flex-1 truncate">{it.title || it.body || "Nota"}</span>
                  <span className="shrink-0 text-xs text-faint tabular">
                    {it.starts_at ? fmt(it.starts_at, "EEE d · HH:mm") : it.due_date ? fmt(it.due_date, "EEE d") : ""}
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setResult(null)} className="mt-auto self-start text-sm text-cobalt hover:underline">
              Vaciar más
            </button>
          </motion.div>
        ) : (
          <motion.div key="f" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-1 flex-col gap-3">
            <textarea
              value={voice.listening && voice.interim ? `${text}${text ? "\n" : ""}${voice.interim}` : text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              rows={4}
              aria-label="Lo que tienes en la cabeza"
              placeholder={"dentista mar 16h\ngimnasio lun mié vie 7h\ncomprar flores"}
              className={cx(inputCls, "min-h-28 flex-1 resize-none py-3 leading-relaxed")}
            />
            <div className="flex items-center gap-2">
              {voice.supported && (
                <RoundBtn label={voice.listening ? "Parar el dictado" : "Dictar"} onClick={() => (voice.listening ? voice.stop() : voice.start())} className={cx(voice.listening && "bg-cobalt-soft text-cobalt ring-cobalt/40")}>
                  <Mic size={16} />
                </RoundBtn>
              )}
              <div className="scrollbar-none flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
                {DUMP_EXAMPLES.map((ex) => (
                  <button key={ex} type="button" onClick={() => setText((cur) => (cur.trim() ? `${cur.trimEnd()}\n${ex}` : ex))} className="h-8 shrink-0 rounded-full border border-white/10 px-3 text-xs whitespace-nowrap text-muted hover:text-ink">
                    {ex}
                  </button>
                ))}
              </div>
              <button type="button" disabled={busy || !text.trim()} onClick={sort} className="panel-accent-btn inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold disabled:opacity-50">
                {busy ? "Ordenando…" : "Ordénalo"} <ArrowRight size={15} />
              </button>
            </div>
            {!v.ai && <p className="text-xs text-faint">Sin clave de Anthropic se ordena con reglas.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

// ── Tus 3 de hoy ──────────────────────────────────────────────────────────

export function Top3Card({ v, i }: P) {
  const { run } = usePanelAction();
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const { items, done } = v.top3;
  const save = (next: string[]) => run(() => panelApi.top3(v.date, next), { refresh: [["coach"]] }).then(() => qc.invalidateQueries({ queryKey: ["coach"] }));
  const toggle = (k: number) => run(() => panelApi.day(v.date, { top_done: done.includes(k) ? done.filter((d) => d !== k) : [...done, k] }));
  const add = () => {
    if (!draft.trim()) return;
    save([...items, draft.trim()]);
    setDraft("");
  };
  return (
    <Card title="Tus 3 de hoy" icon={<Target size={15} />} meta={`${done.length}/${Math.max(items.length, 3)}`} i={i}>
      <ul className="flex flex-col">
        {items.map((t, k) => {
          const on = done.includes(k);
          return (
            <li key={k} className="group flex items-center gap-3 border-b border-white/[0.06] py-2.5 last:border-0">
              <CheckDot on={on} onClick={() => toggle(k)} label={on ? `Desmarcar ${t}` : `Marcar ${t}`} />
              <span className={cx("min-w-0 flex-1 truncate", on && "text-faint line-through")}>{t}</span>
              <button type="button" aria-label={`Quitar ${t}`} onClick={() => save(items.filter((_, j) => j !== k))} className="text-faint opacity-0 group-hover:opacity-100 hover:text-ink focus:opacity-100">
                <X size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      {items.length < 3 && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          onBlur={add}
          placeholder={items.length ? "Otra prioridad…" : "Lo más importante de hoy…"}
          aria-label="Añadir prioridad"
          className={cx(inputCls, "mt-2 h-10")}
        />
      )}
    </Card>
  );
}

function CheckDot({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.85 }}
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className={cx("flex size-6 shrink-0 items-center justify-center rounded-full transition-colors", on ? "bg-cobalt text-paper" : "ring-1 ring-white/25 ring-inset hover:ring-cobalt")}
    >
      {on && <Check size={14} strokeWidth={3} />}
    </motion.button>
  );
}

// ── Plan de hoy ───────────────────────────────────────────────────────────

const PARTS: { key: PlanItem["part"]; label: string }[] = [
  { key: "morning", label: "Mañana" },
  { key: "afternoon", label: "Tarde" },
  { key: "evening", label: "Noche" },
  { key: "anytime", label: "Cuando sea" },
];

export function PlanCard({ v, i }: P) {
  const { run } = usePanelAction();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const doneCount = v.plan.filter((p) => p.done).length;

  const toggle = (p: PlanItem) =>
    p.kind === "task" && run(() => api.updateTask(p.id, { done: !p.done })).then(() => qc.invalidateQueries({ queryKey: ["tasks"] }));
  const add = async () => {
    const t = text.trim();
    if (!t) return;
    setAdding(true);
    // Lo que se añade aquí es para hoy, salvo que digas otro día.
    const dated = /\b(hoy|mañana|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo|lun|mar|mié|mie|jue|vie|sáb|sab|dom|\d{1,2}\/\d{1,2}|\d{1,2} de)\b/i.test(t);
    try {
      const out = await api.capture(dated ? t : `${t} hoy`);
      toast.success(out.kind === "event" ? `Evento: ${out.title}` : `Tarea: ${out.title}`);
      setText("");
      qc.invalidateQueries({ queryKey: PANEL_KEY });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo añadir");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Card title="Plan de hoy" icon={<Clock size={15} />} meta={`${doneCount} de ${v.plan.length}`} i={i}>
      <div className="scrollbar-thin -mr-2 flex max-h-[26rem] flex-1 flex-col gap-3 overflow-y-auto pr-2">
        {v.plan.length === 0 && <p className="text-sm text-muted">Nada en la agenda. Añade algo abajo o vacía la cabeza.</p>}
        {PARTS.map(({ key, label }) => {
          const rows = v.plan.filter((p) => p.part === key);
          if (!rows.length) return null;
          return (
            <div key={key}>
              <p className="mb-1 font-mono text-[0.65rem] tracking-[0.16em] text-faint uppercase">{label}</p>
              <ul className="flex flex-col">
                {rows.map((p) => (
                  <li key={`${p.kind}-${p.id}-${p.time}`} className="flex items-center gap-3 py-1.5">
                    <span className="w-11 shrink-0 text-right font-mono text-xs text-faint tabular">{p.time ?? "—"}</span>
                    <span className={cx("size-2 shrink-0 rounded-full", p.done ? "bg-white/20" : p.kind === "event" ? "bg-cobalt" : "ring-2 ring-cobalt/70 ring-inset")} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className={cx("truncate text-sm font-medium", p.done && "text-faint line-through")}>{p.title}</p>
                      <p className="text-xs text-faint">
                        {[p.minutes ? (p.minutes >= 60 ? `${Math.round((p.minutes / 60) * 10) / 10} h` : `${p.minutes} min`) : null, p.repeats ? "se repite" : null, p.overdue ? "atrasada" : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {p.kind === "task" && <CheckDot on={p.done} onClick={() => toggle(p)} label={p.done ? `Desmarcar ${p.title}` : `Hecho: ${p.title}`} />}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <input
        value={text}
        disabled={adding}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        placeholder="Añadir a hoy: comida con Sam 14h"
        aria-label="Añadir a hoy"
        className={cx(inputCls, "mt-3 h-11")}
      />
    </Card>
  );
}

// ── Agua ──────────────────────────────────────────────────────────────────

export function WaterCard({ v, i }: P) {
  const { run, busy } = usePanelAction();
  const { value, target } = v.water;
  const fill = Math.min(1, value / target);
  const add = (d: number) => run(() => panelApi.day(v.date, { water_delta: d }));
  return (
    <Card title="Agua" icon={<Droplet size={15} />} i={i}>
      <div className="flex flex-1 items-center gap-4">
        <button type="button" onClick={() => add(1)} disabled={busy} aria-label="Un vaso más" className="relative h-24 w-16 shrink-0 overflow-hidden rounded-b-2xl rounded-t-md border-2 border-white/15 bg-white/[0.03] transition active:scale-95">
          <motion.span
            className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-cobalt to-[color-mix(in_srgb,var(--cobalt)_55%,white)]"
            initial={false}
            animate={{ height: `${fill * 100}%` }}
            transition={{ type: "spring", stiffness: 90, damping: 15 }}
          />
        </button>
        <div className="min-w-0">
          <p className="font-display text-4xl font-bold tabular">
            {value}
            <span className="text-lg text-muted">/{target}</span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {Array.from({ length: target }, (_, k) => (
              <span key={k} className={cx("size-2 rounded-full", k < value ? "bg-cobalt" : "bg-white/15")} />
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <RoundBtn label="Un vaso menos" onClick={() => add(-1)} disabled={busy || value === 0}>
              <Minus size={15} />
            </RoundBtn>
            <RoundBtn label="Un vaso más" accent onClick={() => add(1)} disabled={busy}>
              <Plus size={15} />
            </RoundBtn>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ── Sueño ─────────────────────────────────────────────────────────────────

export function SleepCard({ v, i }: P) {
  const { run, busy } = usePanelAction();
  const { nights, last, average, target } = v.sleep;
  const shown = last ?? target;
  const log = (h: number) => run(() => panelApi.sleep(v.date, Math.max(0.5, Math.min(16, h))));
  const max = Math.max(target + 1.5, ...nights.map((n) => n.hours ?? 0));
  return (
    <Card title="Sueño" icon={<Moon size={15} />} meta={average ? `media 7 noches ${average} h` : undefined} i={i}>
      <div className="flex items-start justify-between gap-3">
        <p className={cx("font-display text-5xl font-bold tabular", last === null && "text-faint")}>
          {String(shown).replace(".", ",")}
          <span className="text-xl text-muted">h</span>
        </p>
        <div className="flex gap-2">
          <RoundBtn label="Media hora menos" onClick={() => log(shown - 0.5)} disabled={busy}>
            <Minus size={15} />
          </RoundBtn>
          <RoundBtn label={last === null ? "Apuntar la noche" : "Media hora más"} accent onClick={() => log(last === null ? target : shown + 0.5)} disabled={busy}>
            <Plus size={15} />
          </RoundBtn>
        </div>
      </div>
      {last === null && <p className="text-xs text-faint">Pulsa + para apuntar esta noche con tu objetivo ({target} h) y ajusta.</p>}
      <div className="mt-auto flex h-20 items-end gap-1.5 pt-3">
        {nights.map((n, k) => {
          const h = n.hours ?? 0;
          const isLast = k === nights.length - 1;
          return (
            <div key={n.date} className="flex flex-1 flex-col items-center gap-1" title={`${capitalize(fmt(n.date, "EEEE d"))}: ${n.hours ?? "—"} h`}>
              <motion.div
                className={cx("w-full rounded-md", isLast ? "bg-cobalt" : h ? "bg-white/20" : "bg-white/[0.06]")}
                initial={{ height: 4 }}
                animate={{ height: `${Math.max(6, (h / max) * 56)}px` }}
                transition={{ type: "spring", stiffness: 120, damping: 18, delay: k * 0.03 }}
              />
              <span className="font-mono text-[0.6rem] text-faint uppercase">{fmt(n.date, "EEEEE")}</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ── Movimiento ────────────────────────────────────────────────────────────

export function MoveCard({ v, i }: P) {
  const { run, busy } = usePanelAction();
  const last = useRef<number[]>([]);
  const { value, target, tracked } = v.move;
  const add = (m: number) => {
    last.current.push(m);
    run(() => panelApi.day(v.date, { move_minutes_delta: m }));
  };
  const undo = () => {
    const m = last.current.pop();
    if (m) run(() => panelApi.day(v.date, { move_minutes_delta: -m }));
  };
  return (
    <Card title="Movimiento" icon={<Footprints size={15} />} meta={`objetivo ${target} min`} i={i}>
      <div className="flex flex-1 items-center gap-4">
        <Ring value={value / target} size={104} stroke={9} label={`${value} de ${target} minutos`}>
          <span className="font-display text-3xl font-bold tabular">{value}</span>
          <span className="text-[0.65rem] text-faint">min</span>
        </Ring>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <button type="button" disabled={busy} onClick={() => add(10)} className="panel-accent-btn h-10 rounded-full text-sm font-semibold">
            + 10
          </button>
          <button type="button" disabled={busy} onClick={() => add(5)} className="h-10 rounded-full bg-white/[0.06] text-sm font-semibold ring-1 ring-white/10 ring-inset">
            + 5
          </button>
          <button type="button" disabled={busy || !last.current.length} onClick={undo} className="inline-flex items-center justify-center gap-1 text-xs text-muted hover:text-ink disabled:opacity-40">
            <Undo2 size={12} /> Deshacer
          </button>
        </div>
      </div>
      {tracked > 0 && <p className="mt-2 text-xs text-faint">Incluye {tracked} min de deporte de tu bitácora.</p>}
    </Card>
  );
}

// ── Hábitos ───────────────────────────────────────────────────────────────

export function HabitsCard({ v, i }: P) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const due = v.habits.filter((h) => h.scheduled || h.per_week);
  const doneCount = due.filter((h) => h.done).length;
  const toggle = async (id: string, done: boolean) => {
    setPending(id);
    try {
      await (done ? lifeApi.unlog(id, v.date) : lifeApi.log(id, v.date, {}));
      qc.invalidateQueries({ queryKey: ["life"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setPending(null);
    }
  };
  return (
    <Card title="Hábitos" icon={<Repeat size={15} />} meta={`${doneCount}/${due.length} hoy`} i={i}>
      {v.habits.length === 0 ? (
        <p className="text-sm text-muted">
          Aún no tienes hábitos. <Link to="/rutina/habitos" className="text-cobalt hover:underline">Crea el primero</Link> y elige qué días cuenta.
        </p>
      ) : (
        <ul className="flex flex-col">
          {v.habits.slice(0, 7).map((h) => (
            <li key={h.id} className={cx("flex items-center gap-3 border-b border-white/[0.06] py-2 last:border-0", !h.scheduled && !h.per_week && "opacity-50")}>
              <CheckDot on={h.done} onClick={() => pending !== h.id && toggle(h.id, h.done)} label={h.done ? `Desmarcar ${h.name}` : `Hecho: ${h.name}`} />
              <span className={cx("min-w-0 flex-1 truncate text-sm font-medium", h.done && "text-muted")}>{h.name}</span>
              <span className="hidden gap-1 sm:flex" aria-label="Últimos 7 días">
                {h.last7.map((d) => (
                  <span key={d.date} className={cx("size-1.5 rounded-full", d.state === "done" ? "bg-cobalt" : d.state === "rest" || d.state === "none" ? "bg-white/[0.06]" : "bg-white/20")} />
                ))}
              </span>
              <span className="inline-flex w-10 shrink-0 items-center justify-end gap-0.5 font-mono text-xs text-cobalt tabular" title={`Racha actual (mejor: ${h.best_streak})`}>
                {h.streak > 0 && <Flame size={11} />}
                {h.streak}d
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ── Lectura y check-in ────────────────────────────────────────────────────

export function ReadingCard({ v, i }: P) {
  const { run, busy } = usePanelAction();
  const [book, setBook] = useState("");
  const { pages, target, streak } = v.reading;
  const saveBook = () => book.trim() && run(() => panelApi.settings({ reading_book: book.trim() }), { ok: "Libro guardado" });
  const check = (field: "energy" | "mood", value: number) =>
    run(() => panelApi.check(v.date, { energy: v.checkin.energy, mood: v.checkin.mood, [field]: value }), { refresh: [["coach"]] });
  return (
    <Card title="Lectura y ánimo" icon={<BookOpen size={15} />} meta={streak > 1 ? `${streak} días seguidos` : undefined} i={i}>
      {v.reading.book ? (
        <>
          <p className="truncate text-sm text-muted" title={v.reading.book}>
            {v.reading.book}
          </p>
          <div className="mt-1 flex items-end justify-between gap-2">
            <p className="font-display text-4xl font-bold tabular">
              {pages}
              <span className="text-base text-muted">/{target} pág.</span>
            </p>
            <div className="flex gap-1.5">
              <RoundBtn label="Una página menos" onClick={() => run(() => panelApi.day(v.date, { pages_delta: -1 }))} disabled={busy || pages === 0}>
                <Minus size={14} />
              </RoundBtn>
              <RoundBtn label="Cinco páginas más" accent onClick={() => run(() => panelApi.day(v.date, { pages_delta: 5 }))} disabled={busy}>
                <span className="text-xs font-bold">+5</span>
              </RoundBtn>
            </div>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div className="h-full rounded-full bg-cobalt" animate={{ width: `${Math.min(1, pages / target) * 100}%` }} />
          </div>
        </>
      ) : (
        <input value={book} onChange={(e) => setBook(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveBook()} onBlur={saveBook} placeholder="¿Qué estás leyendo?" aria-label="Libro que estás leyendo" className={cx(inputCls, "h-10")} />
      )}
      <div className="mt-4 flex flex-col gap-2.5 border-t border-white/[0.06] pt-3">
        <div>
          <div className="mb-1 flex justify-between text-xs">
            <span className="inline-flex items-center gap-1 text-muted">
              <Smile size={12} /> Ánimo
            </span>
            <span className="text-faint">{v.checkin.mood ? MOOD_LABELS[v.checkin.mood - 1] : "—"}</span>
          </div>
          <Segments value={v.checkin.mood} max={5} onPick={(n) => check("mood", n)} label="Ánimo de 1 a 5" />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-muted">Energía</span>
            <span className="text-faint">{v.checkin.energy ? ENERGY_LABELS[v.checkin.energy - 1] : "—"}</span>
          </div>
          <Segments value={v.checkin.energy} max={5} onPick={(n) => check("energy", n)} label="Energía de 1 a 5" />
        </div>
      </div>
    </Card>
  );
}

// ── Rachas de lo que has dejado ───────────────────────────────────────────

export function QuitsCard({ v, i }: P) {
  const { run, busy } = usePanelAction();
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const add = () => name.trim() && run(() => panelApi.createQuit({ name: name.trim() }), { ok: "Racha empezada. Día 0: a por ello." }).then(() => setName(""));
  return (
    <Card title="Rachas" icon={<Flame size={15} />} meta="días sin" i={i}>
      <ul className="flex flex-col gap-2">
        {v.quits.map((q) => (
          <li key={q.id} className="panel-inner flex items-center gap-3 bg-white/[0.03] px-3 py-2 ring-1 ring-white/[0.06] ring-inset">
            <span className="font-display text-3xl font-bold text-cobalt tabular">{q.days}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{q.name}</p>
              <p className="text-xs text-faint">
                {q.days === 1 ? "día" : "días"} · mejor {q.best_days}
              </p>
            </div>
            {confirm === q.id ? (
              <div className="flex items-center gap-1.5 text-xs">
                <button type="button" disabled={busy} onClick={() => run(() => panelApi.resetQuit(q.id)).then(() => setConfirm(null))} className="rounded-full bg-clay/20 px-2.5 py-1 text-clay">
                  Volver a 0
                </button>
                <button type="button" onClick={() => setConfirm(null)} className="text-faint hover:text-ink" aria-label="Cancelar">
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setConfirm(q.id)} aria-label={`He recaído en ${q.name}`} title="He recaído: empezar de nuevo" className="rounded-full p-1.5 text-faint hover:text-ink">
                  <RotateCcw size={14} />
                </button>
                <button type="button" onClick={() => run(() => panelApi.updateQuit(q.id, { archived: true }))} aria-label={`Quitar ${q.name}`} className="rounded-full p-1.5 text-faint hover:text-ink">
                  <X size={14} />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        placeholder={v.quits.length ? "Otra cosa que dejas…" : "Algo que dejas: tabaco, azúcar, redes…"}
        aria-label="Añadir algo que dejas"
        className={cx(inputCls, "mt-3 h-10")}
      />
    </Card>
  );
}

// ── Una línea al día ──────────────────────────────────────────────────────

export function LineCard({ v, i }: P) {
  const { run } = usePanelAction();
  const [text, setText] = useState(v.line ?? "");
  useEffect(() => setText(v.line ?? ""), [v.line]);
  const save = () => (text.trim() || "") !== (v.line ?? "") && run(() => panelApi.day(v.date, { line: text }), { ok: "Guardado" });
  return (
    <Card title="Una línea al día" icon={<PenLine size={15} />} meta={`${text.length}/280`} i={i}>
      <textarea
        value={text}
        maxLength={280}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
        rows={3}
        placeholder="Lo que quieres recordar de hoy…"
        aria-label="Una línea sobre hoy"
        className={cx(inputCls, "flex-1 resize-none py-3 font-display text-lg leading-snug")}
      />
      <p className="mt-2 text-xs text-faint">Aparece al pasar por este día en «Tu año en días».</p>
    </Card>
  );
}

// ── La lista ──────────────────────────────────────────────────────────────

export function ListCard({ v, i }: P) {
  const { run } = usePanelAction();
  const qc = useQueryClient();
  return (
    <Card title="La lista" icon={<ListTodo size={15} />} meta={`${v.list.count} abiertas`} i={i}>
      {v.list.items.length === 0 ? (
        <p className="text-sm text-muted">Lo que no tiene día cae aquí. Vacía la cabeza y Jarvis lo deja ordenado.</p>
      ) : (
        <ul className="flex flex-col">
          {v.list.items.map((t) => (
            <li key={t.id} className="flex items-center gap-3 border-b border-white/[0.06] py-2 last:border-0">
              <CheckDot on={false} onClick={() => run(() => api.updateTask(t.id, { done: true }), { ok: `Hecho: ${t.title}` }).then(() => qc.invalidateQueries({ queryKey: ["tasks"] }))} label={`Hecho: ${t.title}`} />
              <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
              {t.priority >= 3 && <span className="font-mono text-[0.65rem] text-cobalt uppercase">urgente</span>}
            </li>
          ))}
        </ul>
      )}
      <Link to="/tareas" className="mt-auto inline-flex items-center gap-1 pt-3 text-sm text-cobalt hover:underline">
        Ver todas <ArrowRight size={14} />
      </Link>
    </Card>
  );
}

// ── Correo ────────────────────────────────────────────────────────────────

export function MailCard({ i }: { i?: number }) {
  const q = useQuery({ queryKey: ["today"], queryFn: api.today, refetchInterval: 2 * 60_000 });
  const inbox = q.data?.inbox;
  return (
    <Card title="Correo" icon={<Inbox size={15} />} meta={inbox ? `${inbox.counts.attention} por contestar` : undefined} i={i}>
      {!q.data ? null : !inbox ? (
        <p className="text-sm text-muted">
          Conecta Google en <Link to="/ajustes" className="text-cobalt hover:underline">Ajustes</Link> y aquí verás lo que necesita respuesta.
        </p>
      ) : inbox.emails.length ? (
        <ul className="-mx-2 divide-y divide-white/[0.06]">
          {inbox.emails.slice(0, 4).map((e) => (
            <EmailRow key={e.id} email={e} dense />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Bandeja al día.</p>
      )}
      <Link to="/bandeja" className="mt-auto inline-flex items-center gap-1 pt-3 text-sm text-cobalt hover:underline">
        Abrir el correo <ArrowRight size={14} />
      </Link>
    </Card>
  );
}
