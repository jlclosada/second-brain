import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Armchair, Brain, Briefcase, CalendarPlus, CheckSquare, Coffee, Focus, Lightbulb, MessageCircleQuestion, Play, Repeat, Sparkles, UsersRound } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { time } from "../../lib/dates";
import { CATEGORY, duration, habitIcon, lifeApi, planApi, type Gap, type GapsView, type Suggestion } from "../../lib/life";
import { cx } from "../ui";

const KIND_ICON = { task: CheckSquare, focus: Focus, rest: Coffee, social: UsersRound, habit: Sparkles, study: Brain, review: Repeat, question: MessageCircleQuestion, idea: Lightbulb } as const;

export function useGaps(day?: string) {
  // Mientras Claude piensa qué proponerte, se pregunta cada pocos segundos.
  return useQuery({
    queryKey: ["life", "gaps", day ?? "today"],
    queryFn: () => planApi.gaps(day),
    refetchInterval: (q) => (q.state.data?.ai === "pending" ? 4_000 : 60_000),
  });
}

function SuggestionRow({ s, gap, first, habits }: { s: Suggestion; gap: Gap; first: boolean; habits: Record<string, string> }) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["life"] });
    qc.invalidateQueries({ queryKey: ["today"] });
  };
  const start = new Date(gap.now ? Math.max(Date.now(), new Date(gap.start).getTime()) : new Date(gap.start).getTime());
  start.setSeconds(0, 0);
  const minutes = Math.round(start.getMinutes() / 5) * 5;
  start.setMinutes(minutes);
  const end = new Date(Math.min(start.getTime() + s.minutes * 60_000, new Date(gap.end).getTime()));

  const block = useMutation({
    mutationFn: () => planApi.block({ title: s.title, starts_at: start.toISOString(), ends_at: end.toISOString(), habit_id: s.habit_id, task_id: s.task_id }),
    onSuccess: () => {
      refresh();
      toast.success(`Reservado de ${time(start)} a ${time(end)}: ${s.title}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const go = useMutation({
    mutationFn: () => lifeApi.start(s.topic_id ? "aprendizaje" : (s.category ?? "trabajo"), s.title, 0, s.topic_id),
    onSuccess: () => {
      refresh();
      toast.success(`En marcha: ${s.title}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const Icon = s.kind === "habit" ? habitIcon(habits[s.habit_id ?? ""] ?? "sparkles") : KIND_ICON[s.kind];
  const color = s.category ? CATEGORY[s.category].color : "var(--cobalt)";
  return (
    <li className={cx("flex items-center gap-3 rounded-xl px-3 py-2", first ? "bg-white/[0.045]" : "")}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}>
        <Icon size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cx("truncate text-sm", first && "font-medium")}>{s.title}</p>
        <p className="truncate text-xs text-faint">
          {duration(s.minutes)} · {s.reason}
        </p>
      </div>
      {gap.now && (
        <button type="button" onClick={() => go.mutate()} disabled={go.isPending} aria-label={`Empezar ${s.title} ahora`} title="Empezar ahora" className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-white/[0.06] hover:text-ink">
          <Play size={15} />
        </button>
      )}
      <button
        type="button"
        onClick={() => block.mutate()}
        disabled={block.isPending}
        title={`Reservar de ${time(start)} a ${time(end)} en el calendario`}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs text-muted hover:border-line-strong hover:text-ink"
      >
        <CalendarPlus size={14} /> <span className="hidden sm:inline">Reservar</span>
      </button>
    </li>
  );
}

/** Los huecos que te quedan hoy y qué hacer en cada uno. */
export function GapsPanel({ data, habits, limit }: { data: GapsView; habits: Record<string, string>; limit?: number }) {
  if (!data.gaps.length) {
    return <p className="text-sm text-muted">No te quedan huecos libres de más de {data.prefs.min_gap_minutes} min hoy. Día completo.</p>;
  }
  const gaps = limit ? data.gaps.slice(0, limit) : data.gaps;
  return (
    <div>
      {data.headline && (
        <motion.p key={data.headline} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-3 flex gap-2.5 rounded-xl bg-cobalt-soft px-3.5 py-2.5 text-sm text-ink">
          <Sparkles size={16} className="mt-0.5 shrink-0 text-cobalt" />
          {data.headline}
        </motion.p>
      )}
      <p className="mb-3 flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span>
          Te quedan <span className="font-medium text-ink tabular">{duration(data.free_minutes)}</span> libres en {data.gaps.length} {data.gaps.length === 1 ? "hueco" : "huecos"}.
        </span>
        {data.ai === "pending" && (
          <span className="inline-flex items-center gap-1.5 text-xs text-cobalt">
            <span className="pulse-dot size-1.5 rounded-full bg-cobalt text-cobalt" /> Jarvis está pensando qué te conviene…
          </span>
        )}
        {data.ai === "ready" && <span className="text-xs text-faint">Propuestas de Jarvis según tus objetivos</span>}
        {data.ai === "off" && <span className="text-xs text-faint">Añade la clave de Claude para que Jarvis decida las propuestas</span>}
      </p>
      <ol className="flex flex-col gap-3">
        {gaps.map((g, i) => (
          <motion.li key={g.start} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className={cx("rounded-2xl border p-3", g.now ? "border-ochre/40 bg-ochre-soft/40" : "border-line")}>
            <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
              {g.now && <span className="now-dot size-2 rounded-full bg-ochre" aria-hidden />}
              <span className="mono text-sm font-medium tabular">
                {time(g.start)}–{time(g.end)}
              </span>
              <span className="text-xs text-faint">{duration(g.minutes)}</span>
              <span className={cx("ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7rem]", g.context === "work" ? "bg-cobalt-soft text-cobalt" : "bg-moss-soft text-moss")}>
                {g.context === "work" ? <Briefcase size={11} /> : <Armchair size={11} />}
                {g.context === "work" ? "Horario de trabajo" : "Tiempo libre"}
              </span>
              {g.now && <span className="text-xs font-medium text-ochre">Ahora</span>}
            </div>
            {g.suggestions.length ? (
              <ul className="flex flex-col gap-0.5">
                {g.suggestions.map((s, j) => (
                  <SuggestionRow key={`${s.kind}-${s.habit_id ?? s.task_id ?? s.title}`} s={s} gap={g} first={j === 0} habits={habits} />
                ))}
              </ul>
            ) : (
              <p className="px-1 text-sm text-muted">Nada pendiente para este rato: es tuyo.</p>
            )}
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

/** Una línea para la portada: el hueco actual o el siguiente y la mejor idea. */
export function NextGapLine({ data }: { data: GapsView }) {
  const g = data.gaps[0];
  const s = g?.suggestions[0];
  if (!g) return null;
  if (data.headline) {
    return (
      <p className="flex gap-2 text-sm">
        <Sparkles size={15} className="mt-0.5 shrink-0 text-cobalt" />
        <span>
          <span className={cx("font-medium", g.now ? "text-ochre" : "text-ink")}>{g.now ? `Libre hasta las ${time(g.end)}.` : `Libre de ${time(g.start)} a ${time(g.end)}.`}</span>{" "}
          <span className="text-muted">{data.headline}</span>
        </span>
      </p>
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm">
      <span className={cx("font-medium", g.now ? "text-ochre" : "text-ink")}>{g.now ? `Libre hasta las ${time(g.end)}` : `Próximo hueco ${time(g.start)}–${time(g.end)}`}</span>
      {s && (
        <span className="text-muted">
          · {s.title} ({duration(s.minutes)})
        </span>
      )}
    </p>
  );
}
