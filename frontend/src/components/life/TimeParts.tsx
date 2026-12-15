import { useMutation } from "@tanstack/react-query";
import { BedDouble, Pencil, Plus, Square, Star, Sun, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { time, toLocalInput } from "../../lib/dates";
import { CATEGORIES, CATEGORY, duration, lifeApi, type CategoryKey, type DayView, type Gap, type TimeEntry } from "../../lib/life";
import { Button, cx, Field, Input, Sheet, Textarea } from "../ui";
import { useLifeRefresh } from "./HabitParts";

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

function Stars({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} de 5`} onClick={() => onChange(n)} className="p-1 text-faint hover:text-ochre">
          <Star size={20} className={cx(!!value && n <= value && "fill-ochre text-ochre")} />
        </button>
      ))}
    </div>
  );
}

/** Lo que está en marcha, con cronómetro, y los botones para empezar otra cosa. */
export function TimerPanel({ view, compact }: { view: DayView; compact?: boolean }) {
  const refresh = useLifeRefresh();
  const now = useNow();
  const [stopping, setStopping] = useState(false);
  const running = view.running;
  const hour = new Date().getHours();
  const sleeping = running?.category === "sueno";

  const start = useMutation({
    mutationFn: ({ category, title }: { category: CategoryKey; title?: string }) => lifeApi.start(category, title),
    onSuccess: (r) => {
      refresh();
      if (r.stopped) toast(`${r.stopped.title || CATEGORY[r.stopped.category].label}: ${duration(r.stopped.minutes)} apuntados`);
      if (r.running.category === "sueno") toast("Buenas noches. Mañana, al levantarte, pulsa «Me he levantado».");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const stop = useMutation({
    mutationFn: (body: { rating?: number }) => lifeApi.stop(body),
    onSuccess: (r) => {
      refresh();
      setStopping(false);
      const e = r.stopped;
      toast.success(e.category === "sueno" ? `Buenos días: has dormido ${duration(e.minutes)}` : `${e.title || CATEGORY[e.category].label}: ${duration(e.minutes)}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!view.is_today) return null;
  const Cat = running ? CATEGORY[running.category] : null;
  const night = hour >= 21 || hour < 4;

  return (
    <div className="flex flex-col gap-3">
      <AnimatePresence mode="wait" initial={false}>
        {running && Cat ? (
          <motion.div
            key={running.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="relative overflow-hidden rounded-2xl border border-line p-4"
            style={{ background: `linear-gradient(120deg, color-mix(in srgb, ${Cat.color} 18%, transparent), transparent 70%)` }}
          >
            <div className="flex items-center gap-3">
              <span className="pulse-dot flex size-2.5 rounded-full" style={{ background: Cat.color, color: Cat.color }} />
              <div className="min-w-0 flex-1">
                <p className="eyebrow">{sleeping ? "Durmiendo desde" : "En marcha"} · {time(running.started_at)}</p>
                <p className="truncate font-medium">{running.title || Cat.label}</p>
              </div>
              <span className="mono text-2xl font-semibold tabular">{clock(now - new Date(running.started_at).getTime())}</span>
            </div>
            {stopping ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-muted">{sleeping ? "¿Qué tal has dormido?" : "¿Qué tal ha ido?"}</span>
                <div className="flex items-center gap-2">
                  <Stars value={null} label="Valoración" onChange={(n) => stop.mutate({ rating: n })} />
                  <Button size="sm" variant="ghost" onClick={() => stop.mutate({})}>
                    Sin valorar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant={sleeping ? "primary" : "quiet"} onClick={() => setStopping(true)} disabled={stop.isPending}>
                  {sleeping ? <Sun size={15} /> : <Square size={13} fill="currentColor" />}
                  {sleeping ? "Me he levantado" : "Parar"}
                </Button>
              </div>
            )}
          </motion.div>
        ) : (
          !compact && (
            <motion.p key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm text-muted">
              Nada en marcha. Toca lo que vas a hacer y Jarvis lo cronometra.
            </motion.p>
          )
        )}
      </AnimatePresence>

      {!sleeping && (
        <div className="flex flex-wrap gap-1.5">
          {night && (
            <button
              type="button"
              onClick={() => start.mutate({ category: "sueno" })}
              disabled={start.isPending}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[#9887ef] px-3.5 text-sm font-semibold text-paper transition hover:brightness-110"
            >
              <BedDouble size={15} /> Me voy a dormir
            </button>
          )}
          {CATEGORIES.filter((c) => c.key !== running?.category && (c.key !== "sueno" || !night)).slice(0, compact ? 5 : 9).map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => start.mutate({ category: c.key })}
                disabled={start.isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <Icon size={14} style={{ color: c.color }} /> {c.short}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** El día de 0 a 24 h en una franja: lo apuntado en color y la agenda en contorno. */
export function DayStrip({ view, gaps = [] }: { view: DayView; gaps?: Gap[] }) {
  const now = useNow(60_000);
  const dayStart = new Date(`${view.date}T00:00:00`).getTime();
  const span = 24 * 3600_000;
  const pos = (iso: string | number) => Math.min(100, Math.max(0, (((typeof iso === "number" ? iso : new Date(iso).getTime()) - dayStart) / span) * 100));
  const nowPos = view.is_today ? pos(now) : null;

  return (
    <div>
      <div className="relative h-12 overflow-hidden rounded-xl bg-sunken ring-1 ring-line ring-inset">
        {[6, 12, 18].map((h) => (
          <span key={h} className="absolute inset-y-0 w-px bg-line" style={{ left: `${(h / 24) * 100}%` }} />
        ))}
        {gaps.map((g) => (
          <span
            key={g.start}
            title={`Libre ${time(g.start)}–${time(g.end)}`}
            className="gap-hatch absolute inset-y-0"
            style={{ left: `${pos(g.start)}%`, width: `${pos(g.end) - pos(g.start)}%` }}
          />
        ))}
        {view.events
          .filter((e) => !e.all_day)
          .map((e) => (
            <span
              key={`${e.id}-${e.starts_at}`}
              title={`${time(e.starts_at)}–${time(e.ends_at)} · ${e.title}`}
              className="absolute top-1 h-3 rounded-sm border border-dashed border-muted/60"
              style={{ left: `${pos(e.starts_at)}%`, width: `max(3px, calc(${pos(e.ends_at) - pos(e.starts_at)}% - 2px))` }}
            />
          ))}
        {view.entries.map((e) => {
          const c = CATEGORY[e.category];
          const end = e.ended_at ?? new Date(now).toISOString();
          return (
            <span
              key={e.id}
              title={`${time(e.started_at)}–${e.ended_at ? time(e.ended_at) : "ahora"} · ${e.title || c.label} (${duration(e.minutes)})`}
              className="absolute top-5 bottom-1.5 rounded-[4px]"
              style={{ left: `${pos(e.started_at)}%`, width: `max(3px, calc(${pos(end) - pos(e.started_at)}% - 2px))`, background: c.color, opacity: e.running ? 0.75 : 1 }}
            />
          );
        })}
        {nowPos !== null && <span className="absolute inset-y-0 w-0.5 bg-ochre" style={{ left: `${nowPos}%` }} aria-label="Ahora" />}
      </div>
      <div className="mt-1 flex justify-between text-[0.68rem] text-faint tabular mono" aria-hidden>
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
    </div>
  );
}

export function EntryList({ view, onEdit }: { view: DayView; onEdit: (e: TimeEntry) => void }) {
  const totals = useMemo(() => {
    const t: Partial<Record<CategoryKey, number>> = {};
    const dayStart = new Date(`${view.date}T00:00:00`).getTime();
    const dayEnd = dayStart + 24 * 3600_000;
    for (const e of view.entries) {
      const s = Math.max(dayStart, new Date(e.started_at).getTime());
      const en = Math.min(dayEnd, e.ended_at ? new Date(e.ended_at).getTime() : Date.now());
      t[e.category] = (t[e.category] ?? 0) + Math.max(0, (en - s) / 60_000);
    }
    // El sueño ya se ve entero en «Anoche»; aquí solo lo que hiciste despierto.
    return CATEGORIES.filter((c) => c.key !== "sueno" && t[c.key]).map((c) => ({ ...c, minutes: t[c.key]! }));
  }, [view]);

  if (!view.entries.length) return <p className="text-sm text-muted">Aún no has apuntado nada este día.</p>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
        {totals.map((c) => (
          <span key={c.key} className="inline-flex items-center gap-1.5 text-sm">
            <span className="size-2.5 rounded-full" style={{ background: c.color }} />
            <span className="text-muted">{c.short}</span>
            <span className="font-medium tabular">{duration(c.minutes)}</span>
          </span>
        ))}
      </div>
      <ul className="divide-y divide-line">
        {view.entries.map((e) => {
          const c = CATEGORY[e.category];
          const Icon = c.icon;
          return (
            <li key={e.id}>
              <button type="button" onClick={() => onEdit(e)} className="group flex w-full items-center gap-3 py-2 text-left">
                <span className="mono w-[6.5rem] shrink-0 text-xs text-muted tabular">
                  {time(e.started_at)}–{e.ended_at ? time(e.ended_at) : "ahora"}
                </span>
                <Icon size={15} style={{ color: c.color }} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm">{e.title || c.label}</span>
                {e.rating && <span className="text-xs text-ochre tabular">{"★".repeat(e.rating)}</span>}
                <span className="text-xs text-faint tabular">{duration(e.minutes)}</span>
                <Pencil size={13} className="text-faint opacity-0 group-hover:opacity-100" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Apuntar o corregir un tramo: «ayer de 23:40 a 7:10 dormí». */
export function EntrySheet({ entry, open, day, onClose }: { entry: TimeEntry | null; open: boolean; day: string; onClose: () => void }) {
  const refresh = useLifeRefresh();
  const [category, setCategory] = useState<CategoryKey>("trabajo");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [rating, setRating] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    if (entry) {
      setCategory(entry.category);
      setTitle(entry.title ?? "");
      setStart(toLocalInput(entry.started_at));
      setEnd(entry.ended_at ? toLocalInput(entry.ended_at) : "");
      setNote(entry.note ?? "");
      setRating(entry.rating);
    } else {
      const now = new Date();
      const base = day === toLocalInput(now).slice(0, 10) ? now : new Date(`${day}T12:00:00`);
      const s = new Date(base.getTime() - 3600_000);
      setCategory("trabajo");
      setTitle("");
      setStart(toLocalInput(s));
      setEnd(toLocalInput(base));
      setNote("");
      setRating(null);
    }
  }, [open, entry, day]);

  const iso = (v: string) => new Date(v).toISOString();
  const save = useMutation({
    mutationFn: () => {
      const body = { category, title: title || undefined, started_at: iso(start), ended_at: end ? iso(end) : null, note: note || undefined, rating };
      return entry ? lifeApi.updateEntry(entry.id, body) : lifeApi.createEntry(body);
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => lifeApi.deleteEntry(entry!.id),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });

  return (
    <Sheet open={open} onClose={onClose} title={entry ? "Editar tramo" : "Apuntar tramo"}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={category === c.key}
                onClick={() => setCategory(c.key)}
                className={cx("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm", category === c.key ? "border-transparent text-paper" : "border-line text-muted")}
                style={category === c.key ? { background: c.color } : undefined}
              >
                <Icon size={14} /> {c.short}
              </button>
            );
          })}
        </div>
        <Field label="Qué (opcional)">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={CATEGORY[category].label} maxLength={200} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde">{(id) => <Input id={id} type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />}</Field>
          <Field label="Hasta" hint={entry?.running ? "Vacío = sigue en marcha" : undefined}>
            {(id) => <Input id={id} type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required={!entry?.running} />}
          </Field>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium text-muted">{category === "sueno" ? "Calidad del sueño" : "Cómo ha ido"}</p>
          <Stars value={rating} onChange={setRating} label="Valoración" />
        </div>
        <Field label="Nota">{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />}</Field>
        <div className="flex items-center justify-between gap-2">
          {entry ? (
            <Button variant="danger" onClick={() => remove.mutate()}>
              <Trash2 size={15} /> Borrar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={save.isPending || !start}>
              Guardar
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

export function AddEntryButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
      <Plus size={13} /> Apuntar
    </button>
  );
}

