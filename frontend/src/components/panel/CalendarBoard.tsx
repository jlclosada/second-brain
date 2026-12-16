import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, addMonths, endOfMonth, endOfWeek, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Lock, Repeat, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { toast } from "sonner";

import { api } from "../../lib/api";
import { capitalize, fmt, isoDay } from "../../lib/dates";
import { PANEL_KEY, panelApi, type PlanItem } from "../../lib/panel";
import { EventSheet, eventToDraft, type EventDraft } from "../EventParts";
import { cx, Loading } from "../ui";

type View = "dia" | "semana" | "mes";
const HOUR_PX = 52;
const FIRST_HOUR = 6;
const LAST_HOUR = 24;
const SNAP = 15;
const EXAMPLES = ["pilates lun 8h", "llamada de equipo jue 11h 45 min", "cena sáb 21:30", "cumple de mamá 20 de enero"];

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const atDay = (day: string, minutes: number) => {
  const d = parseISO(`${day}T00:00:00`);
  d.setMinutes(minutes);
  return d;
};
const dur = (p: PlanItem) => (p.kind === "event" ? (p.minutes ?? 60) : 30);

type Drag = { item: PlanItem; mode: "move" | "resize"; x0: number; y0: number; day0: number; start0: number; len0: number; day: number; start: number; len: number; moved: boolean };
type Draft = { day: number; start: number; end: number; open: boolean };

/** Agenda: día, semana y mes. Arrastra para mover o alargar, arrastra en un hueco para crear y escribe como hablas. */
export function CalendarBoard() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>(() => (window.innerWidth < 768 ? "dia" : "semana"));
  const [anchor, setAnchor] = useState(() => new Date());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<EventDraft | null>(null);

  const [first, last] = useMemo(() => {
    if (view === "dia") return [anchor, anchor];
    if (view === "semana") return [startOfWeek(anchor, { weekStartsOn: 1 }), endOfWeek(anchor, { weekStartsOn: 1 })];
    return [startOfWeek(startOfMonth(anchor), { weekStartsOn: 1 }), endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 })];
  }, [view, anchor]);
  const range = useQuery({
    queryKey: ["life", "panel", "range", isoDay(first), isoDay(last)],
    queryFn: () => panelApi.range(isoDay(first), isoDay(last)),
    placeholderData: (prev) => prev,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["life", "panel"] });
    qc.invalidateQueries({ queryKey: PANEL_KEY });
    qc.invalidateQueries({ queryKey: ["events"] });
    qc.invalidateQueries({ queryKey: ["tasks"] });
  };

  const add = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      const out = await api.capture(t);
      const when = out.starts_at ? fmt(out.starts_at, "EEEE d 'a las' HH:mm") : out.due_date ? fmt(out.due_date, "EEEE d") : "sin fecha (a la lista)";
      toast.success(`${out.title}: ${when}${out.parsed_by === "claude" ? " · Jarvis" : ""}`);
      setText("");
      if (out.starts_at) setAnchor(parseISO(out.starts_at));
      else if (out.due_date) setAnchor(parseISO(out.due_date));
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo añadir");
    } finally {
      setBusy(false);
    }
  };

  const open = async (p: PlanItem) => {
    if (p.kind === "task") {
      try {
        await api.updateTask(p.id, { done: !p.done });
        refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo guardar");
      }
      return;
    }
    try {
      setSheet(eventToDraft(await api.event(p.id)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir");
    }
  };

  const move = async (p: PlanItem, day: string, start: number | null, len: number | null) => {
    try {
      if (p.kind === "event") {
        if (start === null) {
          // Mover un evento de día completo a otro día.
          const shift = Math.round((parseISO(`${day}T00:00:00`).getTime() - parseISO(`${isoDay(parseISO(p.starts_at!))}T00:00:00`).getTime()) / 86_400_000);
          await api.updateEvent(p.id, { starts_at: addDays(parseISO(p.starts_at!), shift).toISOString(), ends_at: addDays(parseISO(p.ends_at!), shift).toISOString() });
        } else {
          await api.updateEvent(p.id, { starts_at: atDay(day, start).toISOString(), ends_at: atDay(day, start + (len ?? dur(p))).toISOString() });
        }
      } else {
        await api.updateTask(p.id, { due_date: day, due_time: start === null ? p.time : hhmm(start) });
      }
      toast.success(`${p.title}: ${capitalize(fmt(day, "EEEE d"))}${start !== null ? ` a las ${hhmm(start)}` : ""}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo mover");
    }
    refresh();
  };

  const create = async (day: string, start: number, end: number, title: string) => {
    try {
      await api.createEvent({ title, starts_at: atDay(day, start).toISOString(), ends_at: atDay(day, end).toISOString() });
      toast.success(`${title}: ${capitalize(fmt(day, "EEEE d"))} a las ${hhmm(start)}`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear");
    }
  };

  const step = (dir: 1 | -1) => setAnchor((a) => (view === "dia" ? addDays(a, dir) : view === "semana" ? addDays(a, 7 * dir) : addMonths(a, dir)));
  const title =
    view === "dia"
      ? fmt(anchor, "EEE d MMM")
      : view === "semana"
        ? first.getMonth() === last.getMonth()
          ? `${fmt(first, "MMM d")} – ${fmt(last, "d")}`
          : `${fmt(first, "MMM d")} – ${fmt(last, "MMM d")}`
        : fmt(anchor, "MMMM yyyy");

  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="panel-card p-4 sm:p-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="panel-display min-w-[10ch] text-[clamp(2.2rem,5vw,3.6rem)]">{title.replace(/\./g, "")}</h2>
          <div className="flex items-center gap-1.5">
            <NavBtn label="Anterior" onClick={() => step(-1)}>
              <ChevronLeft size={16} />
            </NavBtn>
            <button type="button" onClick={() => setAnchor(new Date())} className="h-9 rounded-full bg-white/[0.06] px-3.5 text-sm ring-1 ring-white/10 hover:text-ink">
              Hoy
            </button>
            <NavBtn label="Siguiente" onClick={() => step(1)}>
              <ChevronRight size={16} />
            </NavBtn>
          </div>
          <div role="radiogroup" aria-label="Vista" className="flex rounded-full border border-white/10 bg-black/25 p-0.5">
            {(["dia", "semana", "mes"] as View[]).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cx("h-8 rounded-full px-3 text-sm capitalize", view === v ? "bg-ink text-paper" : "text-muted hover:text-ink")}>
                {v === "dia" ? "Día" : v === "semana" ? "Semana" : "Mes"}
              </button>
            ))}
          </div>
        </div>
        <div className="relative xl:ml-auto xl:w-[26rem]">
          <Sparkles size={15} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-cobalt" aria-hidden />
          <input
            value={text}
            disabled={busy}
            onChange={(ev) => setText(ev.target.value)}
            onKeyDown={(ev) => ev.key === "Enter" && add()}
            placeholder="Escríbelo como lo dirías: dentista mar 16h"
            aria-label="Añadir a la agenda"
            className="h-11 w-full rounded-2xl border border-white/10 bg-black/25 pr-4 pl-10 text-sm placeholder:text-faint focus:border-cobalt/60 focus:ring-2 focus:ring-cobalt/20 focus:outline-none"
          />
        </div>
      </div>
      <div className="scrollbar-none mt-3 flex gap-2 overflow-x-auto">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" onClick={() => setText(ex)} className="h-7 shrink-0 rounded-full border border-white/10 px-3 text-xs whitespace-nowrap text-muted hover:text-ink">
            {ex}
          </button>
        ))}
        <span className="ml-auto hidden shrink-0 items-center text-xs text-faint md:flex">Arrastra para mover · tira del borde para alargar · arrastra en un hueco para crear</span>
      </div>

      <div className="mt-4">
        {!range.data ? (
          <Loading />
        ) : view === "mes" ? (
          <MonthGrid days={range.data.days} anchor={anchor} onOpen={open} onMove={move} onPickDay={(d) => (setAnchor(parseISO(d)), setView("dia"))} />
        ) : (
          <TimeGrid days={range.data.days} onOpen={open} onMove={move} onCreate={create} />
        )}
      </div>
      <EventSheet draft={sheet} onClose={() => (setSheet(null), refresh())} />
    </motion.section>
  );
}

function NavBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex size-9 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10 hover:text-ink">
      {children}
    </button>
  );
}

// ── Día y semana: rejilla por horas ───────────────────────────────────────

function lanes(items: PlanItem[]) {
  const sorted = [...items].sort((a, b) => toMin(a.time!) - toMin(b.time!));
  const out = new Map<PlanItem, { lane: number; lanes: number }>();
  let group: PlanItem[] = [];
  let groupEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    const lane = new Map<PlanItem, number>();
    for (const p of group) {
      const s = toMin(p.time!);
      let l = ends.findIndex((e) => e <= s);
      if (l === -1) l = ends.length;
      ends[l] = s + dur(p);
      lane.set(p, l);
    }
    for (const p of group) out.set(p, { lane: lane.get(p)!, lanes: ends.length });
    group = [];
  };
  for (const p of sorted) {
    const s = toMin(p.time!);
    if (group.length && s >= groupEnd) flush();
    group.push(p);
    groupEnd = Math.max(groupEnd, s + dur(p));
  }
  if (group.length) flush();
  return out;
}

function TimeGrid({
  days,
  onOpen,
  onMove,
  onCreate,
}: {
  days: { date: string; items: PlanItem[] }[];
  onOpen: (p: PlanItem) => void;
  onMove: (p: PlanItem, day: string, start: number | null, len: number | null) => void;
  onCreate: (day: string, start: number, end: number, title: string) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [now, setNow] = useState(() => new Date());
  const todayIso = isoDay(now);
  const n = days.length;
  const height = (LAST_HOUR - FIRST_HOUR) * HOUR_PX;

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    // Abre la agenda una hora antes de ahora (o a las 8 si es otro día).
    const h = days.some((d) => d.date === todayIso) ? Math.max(FIRST_HOUR, now.getHours() - 1) : 8;
    scroller.current?.scrollTo({ top: Math.max(0, (h - FIRST_HOUR) * HOUR_PX - 12) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]?.date, n]);

  const at = (clientX: number, clientY: number) => {
    const r = grid.current!.getBoundingClientRect();
    const day = Math.max(0, Math.min(n - 1, Math.floor(((clientX - r.left) / r.width) * n)));
    const min = FIRST_HOUR * 60 + Math.round(((clientY - r.top) / HOUR_PX) * 60 / SNAP) * SNAP;
    return { day, min: Math.max(FIRST_HOUR * 60, Math.min(LAST_HOUR * 60, min)) };
  };

  const startDrag = (e: RPointerEvent, p: PlanItem, dayIdx: number, mode: Drag["mode"]) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const s = toMin(p.time!);
    setDrag({ item: p, mode, x0: e.clientX, y0: e.clientY, day0: dayIdx, start0: s, len0: dur(p), day: dayIdx, start: s, len: dur(p), moved: false });
  };
  const onPointerMove = (e: RPointerEvent) => {
    if (drag) {
      const dy = Math.round(((e.clientY - drag.y0) / HOUR_PX) * 60 / SNAP) * SNAP;
      const moved = drag.moved || Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) > 5;
      if (drag.mode === "resize") setDrag({ ...drag, moved, len: Math.max(SNAP, drag.len0 + dy) });
      else {
        const { day } = at(e.clientX, e.clientY);
        const start = Math.max(FIRST_HOUR * 60, Math.min(LAST_HOUR * 60 - drag.len0, drag.start0 + dy));
        setDrag({ ...drag, moved, day, start });
      }
    } else if (draft && !draft.open) {
      const { min } = at(e.clientX, e.clientY);
      setDraft({ ...draft, end: Math.max(draft.start + SNAP, min) });
    }
  };
  const onPointerUp = () => {
    if (drag) {
      const d = drag;
      setDrag(null);
      if (!d.moved) onOpen(d.item);
      else if (d.mode === "resize") onMove(d.item, days[d.day].date, d.start, d.len);
      else if (d.day !== d.day0 || d.start !== d.start0) onMove(d.item, days[d.day].date, d.start, d.len);
    } else if (draft && !draft.open) {
      setDraft({ ...draft, end: draft.end - draft.start < 30 ? draft.start + 60 : draft.end, open: true });
      setDraftTitle("");
    }
  };
  const startCreate = (e: RPointerEvent) => {
    if (e.button !== 0 || drag) return;
    if (draft?.open) {
      setDraft(null);
      return;
    }
    const { day, min } = at(e.clientX, e.clientY);
    setDraft({ day, start: min, end: min + SNAP, open: false });
  };
  const saveDraft = () => {
    if (draft && draftTitle.trim()) onCreate(days[draft.day].date, draft.start, Math.min(draft.end, LAST_HOUR * 60), draftTitle.trim());
    setDraft(null);
  };

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const cols = `3.25rem repeat(${n}, minmax(0, 1fr))`;
  return (
    <div className={cx(n > 1 && "scrollbar-thin overflow-x-auto")}>
      <div className={cx(n > 1 && "min-w-[720px]")}>
        {/* Cabecera de días */}
        <div className="grid" style={{ gridTemplateColumns: cols }}>
          <div />
          {days.map((d) => {
            const isToday = d.date === todayIso;
            const wk = [5, 6].includes((parseISO(d.date).getDay() + 6) % 7);
            return (
              <div key={d.date} className={cx("pb-2 text-center", wk && "opacity-80")}>
                <p className="font-mono text-[0.65rem] tracking-[0.18em] text-faint uppercase">{fmt(d.date, n === 1 ? "EEEE" : "EEE").replace(".", "")}</p>
                <p className={cx("panel-display mt-1 inline-flex size-11 items-center justify-center rounded-full text-3xl", isToday && "bg-cobalt text-paper")}>{fmt(d.date, "d")}</p>
              </div>
            );
          })}
        </div>
        {/* Todo el día y tareas sin hora: se arrastran a otro día */}
        <div className="grid border-t border-white/[0.07]" style={{ gridTemplateColumns: cols }}>
          <div className="pt-2 pr-2 text-right font-mono text-[0.6rem] text-faint">todo el día</div>
          {days.map((d) => (
            <DayDrop key={d.date} day={d.date} onDropItem={(p) => onMove(p, d.date, null, null)} className="flex min-h-10 flex-col gap-1 border-l border-white/[0.07] p-1">
              {d.items
                .filter((p) => !p.time)
                .map((p) => (
                  <Chip key={`${p.kind}-${p.id}`} p={p} onClick={() => onOpen(p)} />
                ))}
            </DayDrop>
          ))}
        </div>
        {/* Horas */}
        <div ref={scroller} className="scrollbar-thin relative max-h-[68vh] overflow-y-auto border-t border-white/[0.07]">
          <div className="grid pt-2 pb-1" style={{ gridTemplateColumns: cols }}>
            <div className="relative" style={{ height }}>
              {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, k) => (
                <span key={k} className="absolute right-2 -translate-y-1/2 font-mono text-[0.65rem] text-faint" style={{ top: k * HOUR_PX }}>
                  {k === 0 ? "" : `${String(FIRST_HOUR + k).padStart(2, "0")}:00`}
                </span>
              ))}
            </div>
            <div
              ref={grid}
              className="relative touch-pan-y select-none"
              style={{ gridColumn: `2 / span ${n}`, height }}
              onPointerDown={startCreate}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => (setDrag(null), setDraft(null))}
            >
              {/* Fondo: columnas, horas, fin de semana */}
              <div className="pointer-events-none absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                {days.map((d) => {
                  const wk = [5, 6].includes((parseISO(d.date).getDay() + 6) % 7);
                  return <div key={d.date} className={cx("border-l border-white/[0.07]", d.date === todayIso && "bg-cobalt/[0.05]", wk && n > 1 && "bg-white/[0.015]")} />;
                })}
              </div>
              {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, k) => (
                <span key={k} className="pointer-events-none absolute inset-x-0 border-t border-white/[0.05]" style={{ top: k * HOUR_PX }} />
              ))}
              {/* Elementos con hora */}
              {days.map((d, dayIdx) => {
                const timed = d.items.filter((p) => p.time && toMin(p.time) >= FIRST_HOUR * 60);
                const lane = lanes(timed);
                return timed.map((p) => {
                  const dragging = drag?.item === p;
                  if (dragging && drag.moved) return null;
                  const l = lane.get(p)!;
                  const top = ((toMin(p.time!) - FIRST_HOUR * 60) / 60) * HOUR_PX;
                  const h = Math.max(22, (dur(p) / 60) * HOUR_PX - 2);
                  return (
                    <Block
                      key={`${p.kind}-${p.id}-${p.time}`}
                      p={p}
                      style={{ top, height: h, left: `calc(${(dayIdx / n) * 100}% + ${(l.lane / l.lanes) * (100 / n)}% + 2px)`, width: `calc(${100 / n / l.lanes}% - 4px)` }}
                      onDown={(e, mode) => (p.movable ? startDrag(e, p, dayIdx, mode) : (e.stopPropagation(), setTimeout(() => onOpen(p))))}
                    />
                  );
                });
              })}
              {/* Lo que estás arrastrando */}
              {drag?.moved && (
                <Block
                  p={{ ...drag.item, time: hhmm(drag.start), minutes: drag.len }}
                  ghost
                  style={{ top: ((drag.start - FIRST_HOUR * 60) / 60) * HOUR_PX, height: Math.max(22, (drag.len / 60) * HOUR_PX - 2), left: `calc(${(drag.day / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` }}
                />
              )}
              {/* El hueco que estás creando */}
              {draft && (
                <div
                  className="absolute z-20 rounded-lg border-2 border-cobalt bg-cobalt/20"
                  style={{ top: ((draft.start - FIRST_HOUR * 60) / 60) * HOUR_PX, height: Math.max(22, ((draft.end - draft.start) / 60) * HOUR_PX), left: `calc(${(draft.day / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <p className="px-2 pt-1 font-mono text-[0.65rem] text-cobalt">
                    {hhmm(draft.start)} – {hhmm(Math.min(draft.end, LAST_HOUR * 60))}
                  </p>
                  {draft.open && (
                    <input
                      autoFocus
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveDraft();
                        if (e.key === "Escape") setDraft(null);
                      }}
                      onBlur={() => (draftTitle.trim() ? saveDraft() : setDraft(null))}
                      placeholder="Título y Enter"
                      aria-label="Título del evento nuevo"
                      className="mx-1.5 mt-1 h-8 w-[calc(100%-0.75rem)] rounded-md border border-cobalt/50 bg-black/60 px-2 text-sm focus:outline-none"
                    />
                  )}
                </div>
              )}
              {/* Ahora */}
              {days.some((d) => d.date === todayIso) && nowMin >= FIRST_HOUR * 60 && (
                <span className="pointer-events-none absolute z-10 h-0.5 bg-cobalt" style={{ top: ((nowMin - FIRST_HOUR * 60) / 60) * HOUR_PX, left: `${(days.findIndex((d) => d.date === todayIso) / n) * 100}%`, width: `${100 / n}%` }}>
                  <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-cobalt" />
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Block({ p, style, onDown, ghost }: { p: PlanItem; style: React.CSSProperties; onDown?: (e: RPointerEvent, mode: Drag["mode"]) => void; ghost?: boolean }) {
  const event = p.kind === "event";
  const end = p.time ? hhmm(Math.min(24 * 60, toMin(p.time) + dur(p))) : "";
  return (
    <div
      role="button"
      tabIndex={0}
      title={`${p.title} · ${p.time}${event ? `–${end}` : ""}${p.movable ? "" : p.repeats ? " · se repite: ábrelo para cambiarlo" : " · solo lectura"}`}
      onPointerDown={(e) => onDown?.(e, "move")}
      className={cx(
        "group absolute overflow-hidden rounded-lg border-l-[3px] px-2 py-1 text-left text-xs transition-[box-shadow,filter]",
        event ? "border-cobalt bg-[color-mix(in_srgb,var(--cobalt)_22%,var(--surface))]" : "border-white/40 bg-white/[0.07]",
        p.done && "opacity-50",
        p.movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        ghost ? "z-30 shadow-[0_12px_30px_-8px_rgb(0_0_0/0.8)] ring-2 ring-cobalt" : "hover:brightness-125",
      )}
      style={style}
    >
      <span className={cx("flex items-center gap-1 truncate font-semibold", p.done && "line-through")}>
        {!event && <span className="size-2 shrink-0 rounded-full ring-1 ring-current" aria-hidden />}
        <span className="truncate">{p.title}</span>
        {p.repeats && <Repeat size={10} className="shrink-0 opacity-60" />}
        {!p.movable && !p.repeats && <Lock size={10} className="shrink-0 opacity-60" />}
      </span>
      {(parseFloat(String(style.height)) || 0) > 34 && (
        <span className="block font-mono text-[0.6rem] text-muted">
          {p.time}
          {event && `–${end}`}
        </span>
      )}
      {event && p.movable && onDown && (
        <span onPointerDown={(e) => onDown(e, "resize")} className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize opacity-0 group-hover:opacity-100" aria-hidden>
          <span className="mx-auto mt-0.5 block h-1 w-6 rounded-full bg-white/50" />
        </span>
      )}
    </div>
  );
}

// ── Mes ───────────────────────────────────────────────────────────────────

function MonthGrid({
  days,
  anchor,
  onOpen,
  onMove,
  onPickDay,
}: {
  days: { date: string; items: PlanItem[] }[];
  anchor: Date;
  onOpen: (p: PlanItem) => void;
  onMove: (p: PlanItem, day: string, start: number | null, len: number | null) => void;
  onPickDay: (d: string) => void;
}) {
  const todayIso = isoDay(new Date());
  const qc = useQueryClient();
  const [adding, setAdding] = useState<string | null>(null);
  const [text, setText] = useState("");
  const quickAdd = async (day: string) => {
    const t = text.trim();
    setAdding(null);
    setText("");
    if (!t) return;
    try {
      const d = parseISO(day);
      const out = await api.capture(`${t} el ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`);
      toast.success(`${out.title}: ${capitalize(fmt(day, "EEEE d"))}`);
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo añadir");
    }
  };
  return (
    <div>
      <div className="grid grid-cols-7 pb-2">
        {["lun", "mar", "mié", "jue", "vie", "sáb", "dom"].map((d) => (
          <p key={d} className="text-center font-mono text-[0.65rem] tracking-[0.18em] text-faint uppercase">
            {d}
          </p>
        ))}
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-white/[0.07]">
        {days.map((d) => {
          const inMonth = isSameMonth(parseISO(d.date), anchor);
          const items = [...d.items].sort((a, b) => (a.time ?? "") .localeCompare(b.time ?? ""));
          return (
            <DayDrop
              key={d.date}
              day={d.date}
              onDropItem={(p) => onMove(p, d.date, p.time ? toMin(p.time) : null, p.minutes)}
              className={cx("group flex min-h-28 flex-col gap-0.5 border-t border-l border-white/[0.07] p-1.5 [&:nth-child(7n+1)]:border-l-0", !inMonth && "bg-black/20 opacity-50")}
            >
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => onPickDay(d.date)} className={cx("flex size-7 items-center justify-center rounded-full font-display text-sm font-semibold", d.date === todayIso ? "bg-cobalt text-paper" : "hover:bg-white/10")}>
                  {fmt(d.date, "d")}
                </button>
                <button type="button" onClick={() => setAdding(d.date)} aria-label={`Añadir el ${fmt(d.date, "d 'de' MMMM")}`} className="flex size-6 items-center justify-center rounded-full text-faint opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-ink focus:opacity-100">
                  +
                </button>
              </div>
              {adding === d.date && (
                <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? quickAdd(d.date) : e.key === "Escape" && setAdding(null))} onBlur={() => quickAdd(d.date)} placeholder="cena 21h…" aria-label="Añadir a este día" className="h-7 w-full rounded-md border border-cobalt/50 bg-black/50 px-1.5 text-xs focus:outline-none" />
              )}
              {items.slice(0, 4).map((p) => (
                <Chip key={`${p.kind}-${p.id}-${p.time}`} p={p} onClick={() => onOpen(p)} withTime />
              ))}
              {items.length > 4 && (
                <button type="button" onClick={() => onPickDay(d.date)} className="text-left text-[0.7rem] text-muted hover:text-ink">
                  +{items.length - 4} más
                </button>
              )}
            </DayDrop>
          );
        })}
      </div>
    </div>
  );
}

// ── Piezas comunes ────────────────────────────────────────────────────────

const DRAG_MIME = "application/x-jarvis-plan";
let dragged: PlanItem | null = null;

function Chip({ p, onClick, withTime }: { p: PlanItem; onClick: () => void; withTime?: boolean }) {
  return (
    <button
      type="button"
      draggable={p.movable}
      onDragStart={(e) => {
        dragged = p;
        e.dataTransfer.setData(DRAG_MIME, p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={onClick}
      title={p.title}
      className={cx(
        "flex w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-[0.7rem]",
        p.kind === "event" ? "bg-cobalt-soft text-ink" : "bg-white/[0.06] text-muted",
        p.done && "line-through opacity-50",
        p.movable && "cursor-grab",
      )}
    >
      {p.kind === "event" ? <span className="size-1.5 shrink-0 rounded-full bg-cobalt" /> : <span className="size-1.5 shrink-0 rounded-full ring-1 ring-current" />}
      {withTime && p.time && <span className="shrink-0 font-mono text-[0.6rem] text-faint">{p.time}</span>}
      <span className="truncate">{p.title}</span>
    </button>
  );
}

function DayDrop({ day, onDropItem, className, children }: { day: string; onDropItem: (p: PlanItem) => void; className?: string; children: React.ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cx(className, over && "bg-cobalt/10 ring-2 ring-cobalt/50 ring-inset")}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_MIME)) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const p = dragged;
        dragged = null;
        if (p) {
          const from = p.kind === "task" ? p.due_date : p.starts_at ? isoDay(parseISO(p.starts_at)) : null;
          if (from !== day) onDropItem(p);
        }
      }}
    >
      {children}
    </div>
  );
}
