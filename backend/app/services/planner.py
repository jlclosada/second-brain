"""Huecos libres y qué hacer en ellos.

Un hueco es un rato sin nada en la agenda dentro de tu día activo (de tu hora de levantarte a la de
acostarte). Para cada hueco se proponen acciones concretas, ordenadas por lo que más te acerca a tus
objetivos: el hábito que te falta hoy (y que encaja en ese momento del día), la tarea que vence, un
rato de estudio, o descansar si llevas mucho seguido.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Item, Task
from app.security import get_account
from app.services import life
from app.services.calendar import events_between

DEFAULT_PLAN_PREFS = {
    "work_days": [0, 1, 2, 3, 4],
    "work_start": "09:00",
    "work_end": "18:00",
    "gap_alerts": True,
    "min_gap_minutes": 25,
}
# Margen alrededor de cada evento (llegar, cambiar de chip).
BUFFER = timedelta(minutes=5)
MOMENTS = {"morning": (5, 13), "afternoon": (13, 20), "evening": (19, 24)}


def plan_prefs(db: Session) -> dict:
    prefs = get_account(db).prefs or {}
    out = {k: prefs.get(k, v) for k, v in DEFAULT_PLAN_PREFS.items()}
    out.update(life.life_prefs(db))
    return out


def _at(day: date, hhmm: str) -> datetime:
    h, m = map(int, hhmm.split(":"))
    return datetime.combine(day, time(h, m), tzinfo=life.tz())


def active_window(day: date, prefs: dict) -> tuple[datetime, datetime]:
    start = _at(day, prefs["wake_target"])
    end = _at(day, prefs["bedtime_target"])
    if end <= start:  # te acuestas después de medianoche
        end += timedelta(days=1)
    return start, end


def work_window(day: date, prefs: dict) -> tuple[datetime, datetime] | None:
    if day.weekday() not in prefs["work_days"]:
        return None
    return _at(day, prefs["work_start"]), _at(day, prefs["work_end"])


@dataclass
class Suggestion:
    kind: str  # habit | task | focus | rest | social | review | study | question
    title: str
    minutes: int
    reason: str
    score: float
    category: str | None = None
    habit_id: str | None = None
    task_id: str | None = None
    topic_id: str | None = None

    def out(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if k != "score"}


@dataclass
class Gap:
    start: datetime
    end: datetime
    context: str  # work | free
    suggestions: list[Suggestion] = field(default_factory=list)

    @property
    def minutes(self) -> int:
        return int((self.end - self.start).total_seconds() // 60)

    def out(self, now: datetime) -> dict:
        return {"start": self.start, "end": self.end, "minutes": self.minutes, "context": self.context,
                "now": self.start <= now < self.end, "suggestions": [s.out() for s in self.suggestions]}


def busy_blocks(db: Session, start: datetime, end: datetime) -> list[tuple[datetime, datetime, str]]:
    blocks = []
    for o in events_between(db, start.astimezone(UTC), end.astimezone(UTC)):
        if o.event.all_day:
            continue
        tz = life.tz()
        blocks.append(((o.starts_at - BUFFER).astimezone(tz), (o.ends_at + BUFFER).astimezone(tz), o.item.title))
    return sorted(blocks, key=lambda b: b[0])


def _subtract(start: datetime, end: datetime, blocks: list[tuple[datetime, datetime, str]]) -> list[tuple[datetime, datetime]]:
    free = []
    cursor = start
    for b_start, b_end, _ in blocks:
        if b_end <= cursor:
            continue
        if b_start >= end:
            break
        if b_start > cursor:
            free.append((cursor, min(b_start, end)))
        cursor = max(cursor, b_end)
        if cursor >= end:
            break
    if cursor < end:
        free.append((cursor, end))
    return free


def _split_by_work(a: datetime, b: datetime, work: tuple[datetime, datetime] | None) -> list[tuple[datetime, datetime, str]]:
    if not work:
        return [(a, b, "free")]
    ws, we = work
    parts = []
    for s, e, ctx in ((a, min(b, ws), "free"), (max(a, ws), min(b, we), "work"), (max(a, we), b, "free")):
        if e > s:
            parts.append((s, e, ctx))
    return parts


def _round_up(dt: datetime, minutes: int = 5) -> datetime:
    dt = dt.replace(second=0, microsecond=0)
    extra = (-dt.minute) % minutes
    return dt + timedelta(minutes=extra)


def find_gaps(db: Session, day: date, now: datetime | None = None, prefs: dict | None = None,
              clip: bool = True) -> tuple[list[Gap], dict]:
    """Huecos del día. Con clip, solo desde ahora (lo que queda de hoy)."""
    prefs = prefs or plan_prefs(db)
    now = (now or datetime.now(UTC)).astimezone(life.tz())
    start, end = active_window(day, prefs)
    if clip and day == now.date():
        start = max(start, _round_up(now))
    if start >= end:
        return [], prefs
    blocks = busy_blocks(db, start, end)
    gaps = []
    work = work_window(day, prefs)
    for a, b in _subtract(start, end, blocks):
        for s, e, ctx in _split_by_work(a, b, work):
            if (e - s) >= timedelta(minutes=prefs["min_gap_minutes"]):
                gaps.append(Gap(s, e, ctx))
    return gaps, prefs


# ── Recomendaciones ───────────────────────────────────────────────────────


def _moment_fit(time_of_day: str | None, at: datetime) -> float:
    if not time_of_day:
        return 0.5
    lo, hi = MOMENTS[time_of_day]
    return 1.0 if lo <= at.hour < hi else 0.15


def _habit_candidates(db: Session, day: date) -> list[dict]:
    out = []
    for h in life.habits_for_day(db, day):
        if h["done"] or h["skipped"]:
            continue
        if h["per_week"]:
            left_days = 7 - day.weekday()
            behind = h["per_week"] - h["week_done"]
            if behind <= 0:
                continue
            urgency = min(1.0, behind / left_days)
        elif h["scheduled"]:
            urgency = 1.0
        else:
            continue
        if h["kind"] == "duration":
            need = max(10, int(h["target"] - h["value"]))
        elif h["kind"] == "count":
            continue  # beber agua no necesita hueco
        else:
            need = 60 if h["category"] == "social" else 30
        out.append({**h, "need": need, "urgency": urgency})
    return out


def _task_candidates(db: Session, day: date) -> list[Item]:
    return list(db.scalars(
        select(Item).join(Task, Task.item_id == Item.id).where(
            Task.done_at.is_(None), Task.due_date.is_not(None), Task.due_date <= day + timedelta(days=2),
        ).order_by(Task.due_date, Task.priority.desc()).limit(12)
    ))


def recommend(db: Session, gaps: list[Gap], day: date, now: datetime | None = None) -> list[Gap]:
    """Rellena las sugerencias de cada hueco. Una misma cosa no se sugiere como primera opción
    en dos huecos: el día se reparte."""
    habits = _habit_candidates(db, day)
    tasks = _task_candidates(db, day)
    used: set[str] = set()
    worked = _minutes_today(db, day, "trabajo") + _minutes_today(db, day, "aprendizaje")
    learn = _learning_candidates(db, day)

    for gap in gaps:
        options: list[Suggestion] = []
        mid = gap.start + (gap.end - gap.start) / 2
        for h in habits:
            minutes = min(h["need"], gap.minutes)
            if minutes < min(20, h["need"]):
                continue
            work_ok = h["category"] in ("aprendizaje", "trabajo")
            if gap.context == "work" and not work_ok:
                continue
            score = 50 + 30 * h["urgency"] + 20 * _moment_fit(h["time_of_day"], mid)
            if h["streak"] >= 3:
                score += 5  # no rompas la racha
            reason = (f"Racha de {h['streak']} días: no la rompas" if h["streak"] >= 3
                      else f"Te faltan {h['per_week'] - h['week_done']} esta semana" if h["per_week"]
                      else "Te falta hoy")
            options.append(Suggestion("habit", h["name"], minutes, reason, score, h["category"], habit_id=str(h["id"])))

        for item in tasks:
            t = item.task
            overdue = t.due_date < day
            score = 45 + 10 * t.priority + (20 if overdue else 10 if t.due_date == day else 0)
            if gap.context == "work":
                score += 10
            minutes = min(gap.minutes, 45)
            reason = "Vencida" if overdue else "Vence hoy" if t.due_date == day else "Vence pronto"
            options.append(Suggestion("task", item.title, minutes, reason, score, "trabajo" if gap.context == "work" else "casa",
                                      task_id=str(item.id)))

        if learn["due"] and gap.minutes >= 15:
            n = learn["due"]
            options.append(Suggestion("review", f"Repasar {n} {'concepto' if n == 1 else 'conceptos'}", min(gap.minutes, 5 + 2 * n, 25),
                                      "Repetición espaciada: hoy toca, y se olvida si no", 57, "aprendizaje"))
        if learn["topic"] is not None and gap.minutes >= 25:
            t = learn["topic"]
            options.append(Suggestion("study", f"Estudiar: {t.name}", min(gap.minutes, 45),
                                      f"Nivel {t.level} de {t.target_level}, prioridad {'alta' if t.priority == 3 else 'media'}",
                                      46 + 4 * t.priority + (6 if gap.context == "work" else 0), "aprendizaje",
                                      topic_id=str(t.id)))
        if gap.context == "work":
            for q in learn["questions"][:1]:
                options.append(Suggestion("question", f"Preguntar: {q.text[:80]}", 10, "Duda pendiente para el equipo", 49,
                                          "trabajo"))
        if gap.context == "work" and gap.minutes >= 60:
            options.append(Suggestion("focus", "Bloque de foco sin interrupciones", min(gap.minutes, 90),
                                      "Un hueco largo en horario de trabajo vale oro", 55, "trabajo"))
        if gap.context == "free" and gap.minutes >= 90 and mid.hour >= 17:
            options.append(Suggestion("social", "Quedar con alguien o llamar a un amigo", min(gap.minutes, 120),
                                      "Tarde libre: buen momento para la gente que te importa", 40, "social"))
        if worked >= 150 and gap.minutes <= 40:
            options.append(Suggestion("rest", "Pausa: estira, camina, agua", min(gap.minutes, 15),
                                      f"Llevas {worked // 60} h {worked % 60} min de trabajo hoy", 42, "descanso"))

        options.sort(key=lambda s: -s.score)
        # Lo que ya es primera opción en un hueco anterior baja en los siguientes.
        for s in options:
            key = s.habit_id or s.task_id or s.topic_id or s.kind
            if key in used:
                s.score -= 30
        options.sort(key=lambda s: -s.score)
        gap.suggestions = options[:3]
        if gap.suggestions:
            first = gap.suggestions[0]
            used.add(first.habit_id or first.task_id or first.topic_id or first.kind)
    return gaps


def _learning_candidates(db: Session, day: date) -> dict:
    from app.services import learning

    pending = [t for t in learning.topics(db) if t.level < t.target_level]
    pending.sort(key=lambda t: (-t.priority, t.level / max(1, t.target_level)))
    return {"due": len(learning.due_concepts(db, day)), "questions": learning.open_questions(db),
            "topic": pending[0] if pending else None}


def _minutes_today(db: Session, day: date, category: str) -> int:
    start = life.day_start(day)
    minutes = life.minutes_by_category_day(life.entries_between(db, start, start + timedelta(days=1)), day, day)
    return int(minutes.get((category, day), 0))


def gaps_with_suggestions(db: Session, day: date, now: datetime | None = None, wait: bool = False) -> dict:
    """Huecos con lo que Claude propone hacer en cada uno. Mientras Claude piensa (o sin clave), las
    propuestas son las de las reglas y `ai` lo dice: ready | pending | off | error."""
    from app.services import coach

    now_local = (now or datetime.now(UTC)).astimezone(life.tz())
    gaps, prefs = find_gaps(db, day, now_local, None)
    recommend(db, gaps, day, now_local)
    status, plan = coach.plan_for(db, gaps, day, now_local, wait=wait)
    if plan:
        coach.apply(gaps, plan)
    start, end = active_window(day, prefs)
    free = sum(g.minutes for g in gaps)
    return {
        "date": day, "window": {"start": start, "end": end}, "work": work_window(day, prefs),
        "free_minutes": free, "gaps": [g.out(now_local) for g in gaps], "prefs": prefs,
        "ai": status, "headline": plan["headline"] if plan else None,
    }
