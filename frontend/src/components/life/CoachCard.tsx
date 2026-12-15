import { useQuery } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import { Link } from "react-router-dom";

import { coachApi, num, STATUS, goalUnit, type MorningReply } from "../../lib/coach";
import { Badge, colorVar } from "../ui";

/** Coach en la portada: el check-in que toca (o el foco del día) y cómo van tus retos. */
export default function CoachCard() {
  const q = useQuery({ queryKey: ["coach", "today"], queryFn: coachApi.today, refetchInterval: 60_000 });
  const v = q.data;
  if (!v) return null;
  const pending = v.moment === "morning" ? !v.morning : !v.evening;
  const plan = v.morning?.reply_status !== "pending" ? (v.morning?.reply as MorningReply | null) : null;
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const next = (plan?.plan ?? []).filter((b) => !b.time || b.time >= hhmm).slice(0, 3);
  const goals = [...v.goals].sort((a, b) => (a.status === "behind" ? -1 : 0) - (b.status === "behind" ? -1 : 0)).slice(0, 3);

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        {pending ? (
          <div className="flex flex-col items-start gap-3">
            <p className="flex items-center gap-2 text-muted">
              {v.moment === "morning" ? <Sun size={16} className="text-ochre" /> : <Moon size={16} className="text-violet" />}
              {v.moment === "morning" ? "Dos minutos: cómo llegas y tus 3 prioridades. Jarvis te arma el día." : "Cierra el día: lo mejor, lo que se torció y lo primero de mañana."}
            </p>
            <Link to="/coach" className="inline-flex h-9 items-center rounded-lg bg-cobalt px-3.5 text-sm font-semibold text-paper hover:brightness-110">
              {v.moment === "morning" ? "Check-in de la mañana" : "Check-in de la noche"}
            </Link>
          </div>
        ) : plan ? (
          <div className="flex flex-col gap-2">
            <p className="eyebrow text-cobalt">El foco de hoy</p>
            <p className="font-semibold text-balance">{plan.focus}</p>
            {next.length > 0 && (
              <ul className="flex flex-col gap-1 text-sm">
                {next.map((b, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-11 shrink-0 text-muted tabular">{b.time || "—"}</span>
                    <span className="min-w-0 truncate">{b.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-muted">Check-in hecho. Jarvis está preparando tu plan…</p>
        )}
      </div>
      <div className="min-w-0">
        {goals.length ? (
          <ul className="flex flex-col gap-3">
            {goals.map((g) => (
              <li key={g.id} className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{g.title}</span>
                  <span className="text-muted tabular">
                    {num(g.value)}/{num(g.target)} {goalUnit(g)}
                  </span>
                </div>
                <div className="relative h-1.5 rounded-full bg-white/[0.06]">
                  <span className="block h-full rounded-full" style={{ width: `${g.progress * 100}%`, background: colorVar(g.color) }} />
                  {g.expected > 0 && g.expected < 1 && g.status !== "done" && <span className="absolute -top-1 h-3.5 w-0.5 rounded-full bg-ink/70" style={{ left: `${g.expected * 100}%` }} aria-hidden />}
                </div>
                {g.status === "behind" && (
                  <Badge tone={STATUS.behind.tone} className="self-start">
                    {num(g.per_week_needed)} {goalUnit(g, g.per_week_needed)}/semana para llegar
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">
            Aún no tienes retos de 2027. <Link to="/coach" className="text-cobalt hover:underline">Crea el primero</Link>.
          </p>
        )}
      </div>
    </div>
  );
}
