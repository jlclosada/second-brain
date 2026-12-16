import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { api } from "../../lib/api";
import { fmt, isoDay } from "../../lib/dates";
import { PANEL_KEY, panelApi, type PlanItem } from "../../lib/panel";
import { cx, Loading } from "../ui";

const HOUR_PX = 46;
const EXAMPLES = ["pilates lun y mié 8h", "llamada de equipo jue 11h 45 min", "cena sáb 21:30", "cumple de mamá 20 de enero"];

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** La semana en columnas. Se escribe como se dice («dentista mar 16h») y aparece en su sitio. */
export function WeekBoard() {
  const qc = useQueryClient();
  const [start, setStart] = useState<string | undefined>(undefined);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const q = useQuery({ queryKey: ["life", "panel", "week", start ?? "now"], queryFn: () => panelApi.week(start) });
  const w = q.data;

  const add = async (value = text) => {
    const t = value.trim();
    if (!t) return;
    setBusy(true);
    try {
      const out = await api.capture(t);
      const when = out.starts_at ? fmt(out.starts_at, "EEEE d 'a las' HH:mm") : out.due_date ? fmt(out.due_date, "EEEE d") : "sin fecha (a la lista)";
      toast.success(`${out.title}: ${when}${out.parsed_by === "claude" ? " · Jarvis" : ""}`);
      setText("");
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
      qc.invalidateQueries({ queryKey: PANEL_KEY });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo añadir");
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (p: PlanItem) => {
    if (p.kind !== "task") return;
    try {
      await api.updateTask(p.id, { done: !p.done });
      qc.invalidateQueries({ queryKey: ["life", "panel"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };

  if (!w) return <Loading />;
  const timed = w.days.flatMap((d) => d.items.filter((p) => p.time));
  const first = Math.min(7, ...timed.map((p) => Math.floor(toMin(p.time!) / 60)));
  const last = Math.max(22, ...timed.map((p) => Math.ceil((toMin(p.time!) + (p.minutes ?? 30)) / 60)));
  const hours = Array.from({ length: Math.min(24, last) - first }, (_, k) => first + k);
  const s = parseISO(w.start);
  const e = parseISO(w.end);
  const range = s.getMonth() === e.getMonth() ? `${fmt(s, "MMM d")} – ${fmt(e, "d")}` : `${fmt(s, "MMM d")} – ${fmt(e, "MMM d")}`;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayIso = isoDay(now);
  const isThisWeek = w.days.some((d) => d.date === w.today);

  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="panel-card p-4 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <h2 className="panel-display text-[clamp(2.4rem,6vw,4rem)]">{range.replace(/\./g, "")}</h2>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Semana anterior" onClick={() => setStart(isoDay(addDays(s, -7)))} className="flex size-9 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10 hover:text-ink">
              <ChevronLeft size={16} />
            </button>
            <button type="button" onClick={() => setStart(undefined)} disabled={isThisWeek} className="h-9 rounded-full bg-white/[0.06] px-3.5 text-sm ring-1 ring-white/10 disabled:opacity-50">
              Esta semana
            </button>
            <button type="button" aria-label="Semana siguiente" onClick={() => setStart(isoDay(addDays(s, 7)))} className="flex size-9 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-white/10 hover:text-ink">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        <div className="relative lg:ml-auto lg:w-[28rem]">
          <Sparkles size={15} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-cobalt" aria-hidden />
          <input
            value={text}
            disabled={busy}
            onChange={(ev) => setText(ev.target.value)}
            onKeyDown={(ev) => ev.key === "Enter" && add()}
            placeholder="Escríbelo como lo dirías: dentista mar 16h"
            aria-label="Añadir a la semana"
            className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 pr-4 pl-10 text-sm placeholder:text-faint focus:border-cobalt/60 focus:ring-2 focus:ring-cobalt/20 focus:outline-none"
          />
        </div>
      </div>
      <div className="scrollbar-none mt-3 flex gap-2 overflow-x-auto">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" onClick={() => setText(ex)} className="h-8 shrink-0 rounded-full border border-white/10 px-3 text-xs whitespace-nowrap text-muted hover:text-ink">
            {ex}
          </button>
        ))}
      </div>

      <div className="scrollbar-thin mt-5 overflow-x-auto">
        <div className="grid min-w-[760px] grid-cols-[3rem_repeat(7,minmax(0,1fr))]">
          <div />
          {w.days.map((d) => {
            const isToday = d.date === todayIso;
            return (
              <div key={d.date} className="pb-3 text-center">
                <p className="font-mono text-[0.65rem] tracking-[0.18em] text-faint uppercase">{fmt(d.date, "EEE").replace(".", "")}</p>
                <p className={cx("panel-display mt-1 text-3xl", isToday && "text-cobalt")}>{fmt(d.date, "d")}</p>
              </div>
            );
          })}
          {/* Sin hora: todo el día y tareas del día */}
          <div className="border-t border-white/[0.06] pt-1.5 pr-2 text-right font-mono text-[0.6rem] text-faint">día</div>
          {w.days.map((d) => (
            <div key={d.date} className="flex min-h-9 flex-col gap-1 border-t border-l border-white/[0.06] p-1">
              {d.items
                .filter((p) => !p.time)
                .map((p) => (
                  <Chip key={`${p.kind}-${p.id}`} p={p} onClick={() => toggle(p)} />
                ))}
            </div>
          ))}
          {/* Horas */}
          <div className="relative border-t border-white/[0.06]" style={{ height: hours.length * HOUR_PX }}>
            {hours.map((h, k) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[0.65rem] text-faint" style={{ top: k * HOUR_PX }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {w.days.map((d) => {
            const isToday = d.date === todayIso;
            const items = d.items.filter((p) => p.time);
            return (
              <div key={d.date} className={cx("relative border-t border-l border-white/[0.06]", isToday && "bg-cobalt/[0.04]")} style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, k) => (
                  <span key={h} className="absolute inset-x-0 border-t border-white/[0.04]" style={{ top: k * HOUR_PX }} />
                ))}
                {items.map((p, k) => {
                  const top = ((toMin(p.time!) - first * 60) / 60) * HOUR_PX;
                  const height = Math.max(24, ((p.minutes ?? 30) / 60) * HOUR_PX - 3);
                  const overlap = items.filter((o, j) => j < k && Math.abs(toMin(o.time!) - toMin(p.time!)) < 30).length;
                  return (
                    <button
                      key={`${p.kind}-${p.id}-${p.time}`}
                      type="button"
                      onClick={() => toggle(p)}
                      title={`${p.time} · ${p.title}`}
                      className={cx(
                        "absolute overflow-hidden rounded-lg border px-2 py-1 text-left text-xs transition hover:brightness-125",
                        p.kind === "event" ? "border-cobalt/50 bg-[color-mix(in_srgb,var(--cobalt)_20%,var(--surface))]" : "border-white/15 bg-white/[0.06]",
                        p.done && "opacity-50",
                      )}
                      style={{ top, height, left: `${3 + overlap * 40}%`, right: "3%" }}
                    >
                      <span className={cx("block truncate font-semibold", p.done && "line-through")}>{p.title}</span>
                      {height > 30 && <span className="block font-mono text-[0.6rem] text-muted">{p.time}</span>}
                    </button>
                  );
                })}
                {isToday && nowMin >= first * 60 && nowMin <= last * 60 && (
                  <span className="absolute inset-x-0 z-10 h-0.5 bg-cobalt" style={{ top: ((nowMin - first * 60) / 60) * HOUR_PX }}>
                    <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-cobalt" />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </motion.section>
  );
}

function Chip({ p, onClick }: { p: PlanItem; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={p.title}
      className={cx("truncate rounded-md px-1.5 py-0.5 text-left text-[0.7rem]", p.kind === "event" ? "bg-cobalt-soft text-cobalt" : "bg-white/[0.06] text-muted", p.done && "line-through opacity-50")}
    >
      {p.title}
    </button>
  );
}
