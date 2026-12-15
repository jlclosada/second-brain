"""Retos de 2027: cuánto llevas, a qué ritmo vas y cuánto te falta por semana.

El progreso no se apunta dos veces: un reto de hábito cuenta los días que cumples ese hábito, uno de horas
suma la bitácora de esa categoría. Solo los contadores y los hitos se marcan a mano.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import TIME_CATEGORIES, Goal, GoalProgress, Habit
from app.services import life
from app.services.when import fold


class GoalError(ValueError):
    pass


def active(db: Session, include_archived: bool = False) -> list[Goal]:
    q = select(Goal).order_by(Goal.sort, Goal.created_at)
    if not include_archived:
        q = q.where(Goal.archived_at.is_(None))
    return list(db.scalars(q))


def validate(db: Session, goal: Goal) -> None:
    if goal.ends_on < goal.starts_on:
        raise GoalError("La fecha final es anterior a la de inicio")
    if goal.kind == "habit":
        if not goal.habit_id or db.get(Habit, goal.habit_id) is None:
            raise GoalError("Elige el hábito que cuenta para este reto")
    else:
        goal.habit_id = None
    if goal.kind == "hours":
        if goal.category not in TIME_CATEGORIES:
            raise GoalError("Elige la categoría de la bitácora que cuenta para este reto")
    else:
        goal.category = None
    if goal.kind == "milestones":
        if not goal.milestones:
            raise GoalError("Añade al menos un hito")
        goal.target = len(goal.milestones)
    elif goal.target <= 0:
        raise GoalError("El objetivo tiene que ser mayor que cero")


def _amounts(db: Session, goals: list[Goal], until: date) -> dict[uuid.UUID, float]:
    """Lo conseguido en cada reto desde su inicio hasta `until` (incluido)."""
    out: dict[uuid.UUID, float] = {}
    if not goals:
        return out
    first = min(g.starts_on for g in goals)
    last = max(min(g.ends_on, until) for g in goals)
    if last < first:
        return {g.id: 0.0 for g in goals}

    habit_goals = [g for g in goals if g.kind == "habit" and g.habit_id]
    hour_goals = [g for g in goals if g.kind == "hours"]
    minutes = None
    if habit_goals or hour_goals:
        minutes = life.minutes_by_category_day(
            life.entries_between(db, life.day_start(first), life.day_start(last + timedelta(days=1))), first, last)
    if habit_goals:
        habits = list(db.scalars(select(Habit).where(Habit.id.in_({g.habit_id for g in habit_goals}))))
        by_id = {h.id: h for h in habits}
        data = life.load_habit_data(db, habits, first, last, minutes)
        for g in habit_goals:
            h = by_id.get(g.habit_id)
            end = min(g.ends_on, until)
            out[g.id] = float(sum(1 for i in range((end - g.starts_on).days + 1)
                                  if h and life.is_done(h, data.get(h.id, g.starts_on + timedelta(days=i)))))
    if hour_goals:
        sleep = None
        for g in hour_goals:
            end = min(g.ends_on, until)
            if g.category == "sueno":
                sleep = sleep or life.nights(db, first, last)
                mins = sum(n["minutes"] for d, n in sleep.items() if g.starts_on <= d <= end)
            else:
                mins = sum(m for (c, d), m in (minutes or {}).items() if c == g.category and g.starts_on <= d <= end)
            out[g.id] = round(mins / 60, 1)
    counters = [g.id for g in goals if g.kind == "count"]
    if counters:
        sums: dict[uuid.UUID, float] = defaultdict(float)
        for gid, day, delta in db.execute(select(GoalProgress.goal_id, GoalProgress.day, GoalProgress.delta)
                                          .where(GoalProgress.goal_id.in_(counters))):
            sums[gid] += delta if day <= until else 0
        for g in goals:
            if g.kind == "count":
                out[g.id] = round(sums.get(g.id, 0.0), 2)
    for g in goals:
        if g.kind == "milestones":
            out[g.id] = float(sum(1 for m in g.milestones or []
                                  if m.get("done_on") and date.fromisoformat(m["done_on"]) <= until))
        out.setdefault(g.id, 0.0)
    return out


def _pace(g: Goal, value: float, today: date) -> dict:
    total_days = (g.ends_on - g.starts_on).days + 1
    elapsed = max(0, min(total_days, (today - g.starts_on).days + 1))
    target = g.target or 1
    expected = target * elapsed / total_days
    progress = min(1.0, value / target)
    if value >= target - 1e-9:
        status = "done"
    elif today < g.starts_on:
        status = "upcoming"
    elif today > g.ends_on:
        status = "missed"
    elif elapsed <= 3 or expected <= 0:
        status = "on_track" if value > 0 else "starting"
    else:
        ratio = value / expected
        status = "ahead" if ratio >= 1.1 else "on_track" if ratio >= 0.9 else "behind"
    days_left = max(0, (g.ends_on - max(today, g.starts_on)).days + 1) if today <= g.ends_on else 0
    remaining = max(0.0, target - value)
    return {
        "progress": round(progress, 4),
        "expected": round(min(1.0, expected / target), 4),
        "status": status,
        "days_left": days_left,
        "remaining": round(remaining, 2),
        # Lo que tendrías que hacer cada semana desde hoy para llegar.
        "per_week_needed": round(remaining / max(1, days_left) * 7, 2) if days_left and remaining else 0,
        "projection": round(value / elapsed * total_days, 1) if elapsed else None,
    }


def goal_out(g: Goal, value: float, today: date, habit_names: dict | None = None,
             week_value: float | None = None) -> dict:
    return {
        "id": g.id, "title": g.title, "area": g.area, "color": g.color, "why": g.why, "kind": g.kind,
        "target": g.target, "unit": g.unit, "habit_id": g.habit_id,
        "habit_name": (habit_names or {}).get(g.habit_id), "category": g.category,
        "milestones": g.milestones or [], "starts_on": g.starts_on, "ends_on": g.ends_on,
        "archived": g.archived_at is not None, "value": value, "week_value": week_value,
        **_pace(g, value, today),
    }


def overview(db: Session, *, include_archived: bool = False, today: date | None = None) -> list[dict]:
    today = today or life.today()
    goals = active(db, include_archived)
    now_amounts = _amounts(db, goals, today)
    week_before = _amounts(db, goals, life.week_start(today) - timedelta(days=1))
    names = {h.id: h.name for h in db.scalars(select(Habit).where(Habit.id.in_({g.habit_id for g in goals if g.habit_id})))}
    return [goal_out(g, now_amounts[g.id], today, names,
                     round(now_amounts[g.id] - week_before.get(g.id, 0.0), 2)) for g in goals]


def add_progress(db: Session, goal: Goal, delta: float, day: date | None = None, note: str | None = None) -> None:
    if goal.kind == "count":
        day = day or life.today()
        if day > life.today():
            raise GoalError("No se puede apuntar en un día que aún no ha llegado")
        total = db.scalar(select(func.coalesce(func.sum(GoalProgress.delta), 0)).where(GoalProgress.goal_id == goal.id))
        if total + delta < 0:
            raise GoalError("El contador no puede quedar por debajo de cero")
        db.add(GoalProgress(goal_id=goal.id, day=day, delta=delta, note=note))
    else:
        raise GoalError("Este reto avanza solo: cuenta tus hábitos o tus horas de la bitácora")
    db.flush()
    _maybe_done(db, goal)


def set_milestone(db: Session, goal: Goal, milestone_id: str, done: bool) -> None:
    if goal.kind != "milestones":
        raise GoalError("Este reto no tiene hitos")
    ms = [dict(m) for m in goal.milestones or []]
    hit = next((m for m in ms if m.get("id") == milestone_id), None)
    if hit is None:
        raise GoalError("No encuentro ese hito")
    hit["done_on"] = life.today().isoformat() if done else None
    goal.milestones = ms
    db.flush()
    _maybe_done(db, goal)


def _maybe_done(db: Session, goal: Goal) -> None:
    value = _amounts(db, [goal], life.today())[goal.id]
    goal.done_at = goal.done_at or datetime.now(UTC) if value >= goal.target - 1e-9 else None


def find(db: Session, name: str) -> Goal | None:
    needle = fold(name)
    goals = active(db)
    exact = [g for g in goals if fold(g.title) == needle]
    partial = [g for g in goals if needle in fold(g.title) or fold(g.title) in needle]
    return exact[0] if exact else partial[0] if len(partial) == 1 else None


def for_context(db: Session, today: date | None = None) -> list[dict]:
    """Los retos resumidos para Claude."""
    return [{"id": str(g["id"]), "reto": g["title"], "por_que": g["why"] or None, "tipo": g["kind"],
             "llevas": g["value"], "objetivo": g["target"], "unidad": g["unit"], "estado": g["status"],
             "esperado_a_hoy_pct": round(g["expected"] * 100), "conseguido_pct": round(g["progress"] * 100),
             "esta_semana": g["week_value"], "por_semana_para_llegar": g["per_week_needed"],
             "termina": g["ends_on"].isoformat()}
            for g in overview(db, today=today) if g["status"] not in ("done", "upcoming")]
