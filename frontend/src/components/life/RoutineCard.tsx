import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { lifeApi } from "../../lib/life";
import { ScoreRing } from "./Charts";
import { NextGapLine, useGaps } from "./GapsPanel";
import { HabitRow } from "./HabitParts";
import { TimerPanel } from "./TimeParts";

/** Rutina en la portada: cómo va el día, lo que falta por marcar y el cronómetro. */
export default function RoutineCard() {
  const view = useQuery({ queryKey: ["life", "day", "today"], queryFn: () => lifeApi.day(), refetchInterval: 60_000 });
  const gaps = useGaps();
  const v = view.data;
  if (!v) return null;
  if (!v.habits.length) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">Crea tus hábitos de 2027 (deporte, aprender, leer, dormir bien…) y Jarvis lleva la cuenta contigo.</p>
        <Link to="/rutina" className="inline-flex h-9 items-center rounded-lg bg-cobalt px-3.5 text-sm font-semibold text-paper hover:brightness-110">
          Empezar
        </Link>
      </div>
    );
  }
  const open = v.habits.filter((h) => !h.done && !h.skipped && (h.scheduled || (h.per_week && h.week_done < h.per_week)));
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 gap-4">
        <ScoreRing value={v.score} size={72} stroke={7}>
          <span className="text-base font-semibold tabular">{v.score === null ? "—" : `${Math.round(v.score * 100)}%`}</span>
        </ScoreRing>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">{v.due ? `${v.done} de ${v.due} hábitos de hoy` : "Hoy solo flexibles"}</p>
          {open.length ? (
            <ul className="divide-y divide-line">
              {open.slice(0, 4).map((h) => (
                <HabitRow key={h.id} habit={h} day={v.date} compact />
              ))}
            </ul>
          ) : (
            <p className="mt-1 font-medium text-moss">Todo hecho por hoy.</p>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {gaps.data && <NextGapLine data={gaps.data} />}
        <TimerPanel view={v} compact />
      </div>
    </div>
  );
}
