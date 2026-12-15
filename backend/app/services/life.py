"""Rutina: hábitos, bitácora de horas y métricas de cumplimiento.

Todo se cuenta por días en tu zona horaria. Un tramo de la bitácora que cruza la medianoche (el
sueño, casi siempre) se reparte entre los dos días; el sueño, en cambio, se asigna entero a la
noche que termina ese día («anoche dormí 7 h 20»).
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from statistics import mean, pstdev

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import TIME_CATEGORIES, Habit, HabitLog, TimeEntry
from app.security import get_account

DEFAULT_LIFE_PREFS = {"bedtime_target": "23:30", "wake_target": "07:30", "sleep_hours_target": 7.5}
ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]


class LifeError(ValueError):
    pass


def tz():
    return get_settings().tz


def now_local() -> datetime:
    return datetime.now(tz())


def today() -> date:
    return now_local().date()


def life_prefs(db: Session) -> dict:
    prefs = get_account(db).prefs or {}
    return {k: prefs.get(k, v) for k, v in DEFAULT_LIFE_PREFS.items()}


def day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=tz())


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _hm(value: str) -> int:
    h, m = value.split(":")
    return int(h) * 60 + int(m)


# ── Hábitos ───────────────────────────────────────────────────────────────


def active_habits(db: Session, include_archived: bool = False) -> list[Habit]:
    q = select(Habit).order_by(Habit.sort, Habit.created_at)
    if not include_archived:
        q = q.where(Habit.archived_at.is_(None))
    return list(db.scalars(q))


def habit_starts(habit: Habit) -> date:
    if habit.starts_on:
        return habit.starts_on
    return habit.created_at.astimezone(tz()).date() if habit.created_at else today()


def is_scheduled(habit: Habit, day: date) -> bool:
    """¿Toca ese día? Los hábitos de «N veces por semana» no tocan ningún día concreto."""
    if day < habit_starts(habit):
        return False
    if habit.archived_at and day > habit.archived_at.astimezone(tz()).date():
        return False
    if habit.per_week:
        return False
    return day.weekday() in (habit.days or ALL_DAYS)


def is_active_on(habit: Habit, day: date) -> bool:
    if day < habit_starts(habit):
        return False
    return not (habit.archived_at and day > habit.archived_at.astimezone(tz()).date())


@dataclass
class DayValue:
    value: float = 0
    logged: float | None = None
    tracked: float = 0
    skipped: bool = False
    note: str | None = None


@dataclass
class HabitData:
    """Valores de cada hábito por día en un rango, ya combinando registro manual y bitácora."""

    values: dict[tuple[uuid.UUID, date], DayValue] = field(default_factory=dict)

    def get(self, habit_id: uuid.UUID, day: date) -> DayValue:
        return self.values.get((habit_id, day)) or DayValue()


def is_done(habit: Habit, v: DayValue) -> bool:
    return not v.skipped and v.value >= (habit.target or 1) - 1e-9


def load_habit_data(db: Session, habits: list[Habit], first: date, last: date,
                    minutes: dict[tuple[str, date], float] | None = None) -> HabitData:
    data = HabitData()
    if not habits:
        return data
    ids = [h.id for h in habits]
    for log in db.scalars(select(HabitLog).where(HabitLog.habit_id.in_(ids), HabitLog.day.between(first, last))):
        data.values[(log.habit_id, log.day)] = DayValue(value=log.value, logged=log.value, skipped=log.skipped,
                                                        note=log.note)
    linked = [h for h in habits if h.category]
    if linked:
        if minutes is None:
            minutes = minutes_by_category_day(entries_between(db, day_start(first), day_start(last + timedelta(days=1))),
                                              first, last)
        if any(h.category == "sueno" for h in linked):
            # El sueño cuenta entero para el día en que te despiertas, no partido en la medianoche.
            minutes = {k: v for k, v in minutes.items() if k[0] != "sueno"}
            minutes.update({("sueno", d): n["minutes"] for d, n in nights(db, first, last).items()})
        for h in linked:
            for (cat, day), mins in minutes.items():
                if cat != h.category or mins <= 0:
                    continue
                v = data.values.setdefault((h.id, day), DayValue())
                v.tracked = mins
                tracked_value = mins if h.kind == "duration" else (1 if h.kind == "check" else 0)
                v.value = max(v.logged or 0, tracked_value)
    return data


def streaks(habit: Habit, data: HabitData, until: date) -> tuple[int, int]:
    """(racha actual, mejor racha) hasta `until`. Hoy sin hacer todavía no rompe la racha."""
    start = habit_starts(habit)
    if habit.per_week:
        weeks: list[bool] = []
        w = week_start(start)
        while w <= until:
            done = sum(1 for i in range(7) if w + timedelta(days=i) <= until
                       and is_done(habit, data.get(habit.id, w + timedelta(days=i))))
            weeks.append(done >= habit.per_week)
            w += timedelta(weeks=1)
        current_week_open = bool(weeks) and not weeks[-1]
        seq = weeks[:-1] if current_week_open else weeks
        return _runs(seq)
    seq: list[bool] = []
    day = start
    while day <= until:
        if is_scheduled(habit, day):
            v = data.get(habit.id, day)
            if v.skipped:
                day += timedelta(days=1)
                continue
            done = is_done(habit, v)
            if day == until and not done:
                break
            seq.append(done)
        day += timedelta(days=1)
    return _runs(seq)


def _runs(seq: list[bool]) -> tuple[int, int]:
    best = run = 0
    for ok in seq:
        run = run + 1 if ok else 0
        best = max(best, run)
    current = 0
    for ok in reversed(seq):
        if not ok:
            break
        current += 1
    return current, best


def habit_out(habit: Habit) -> dict:
    return {
        "id": habit.id, "name": habit.name, "icon": habit.icon, "color": habit.color, "area": habit.area,
        "kind": habit.kind, "target": habit.target, "unit": habit.unit, "days": list(habit.days or ALL_DAYS),
        "per_week": habit.per_week, "category": habit.category, "time_of_day": habit.time_of_day,
        "why": habit.why, "sort": habit.sort, "starts_on": habit.starts_on,
        "archived": habit.archived_at is not None, "created_at": habit.created_at,
    }


def habits_for_day(db: Session, day: date) -> list[dict]:
    """Los hábitos de un día con su estado, racha y los últimos 7 días."""
    habits = [h for h in active_habits(db) if is_active_on(h, day)]
    if not habits:
        return []
    first = min(habit_starts(h) for h in habits)
    first = min(first, week_start(day), day - timedelta(days=6))
    data = load_habit_data(db, habits, first, day)
    out = []
    for h in habits:
        v = data.get(h.id, day)
        current, best = streaks(h, data, day)
        week = [week_start(day) + timedelta(days=i) for i in range(7)]
        out.append({
            **habit_out(h),
            "value": v.value, "logged": v.logged, "tracked_minutes": v.tracked, "skipped": v.skipped,
            "note": v.note, "done": is_done(h, v), "scheduled": is_scheduled(h, day),
            "streak": current, "best_streak": best,
            "week_done": sum(1 for d in week if d <= day and is_done(h, data.get(h.id, d))),
            "last7": [
                {"date": d, "state": _state(h, data.get(h.id, d), d)}
                for d in (day - timedelta(days=i) for i in range(6, -1, -1))
            ],
        })
    order = {"morning": 0, "afternoon": 1, "evening": 2, None: 3}
    out.sort(key=lambda x: (not x["scheduled"] and not x["per_week"], x["done"], order.get(x["time_of_day"], 3),
                            x["sort"]))
    return out


def _state(habit: Habit, v: DayValue, day: date) -> str:
    if day < habit_starts(habit):
        return "none"
    if v.skipped:
        return "skipped"
    if is_done(habit, v):
        return "done"
    if v.value > 0:
        return "partial"
    if habit.per_week or not is_scheduled(habit, day):
        return "rest"
    return "missed" if day < today() else "pending"


def log_habit(db: Session, habit: Habit, day: date, value: float | None = None, *, skipped: bool = False,
              note: str | None = None, add: bool = False) -> HabitLog:
    if day > today():
        raise LifeError("No se puede marcar un día que aún no ha llegado")
    log = db.scalar(select(HabitLog).where(HabitLog.habit_id == habit.id, HabitLog.day == day))
    if log is None:
        log = HabitLog(habit_id=habit.id, day=day, value=0)
        db.add(log)
    if value is None:
        value = habit.target or 1
    log.value = max(0.0, (log.value or 0) + value if add else value)
    log.skipped = skipped
    if note is not None:
        log.note = note.strip() or None
    db.commit()
    return log


def clear_habit(db: Session, habit: Habit, day: date) -> None:
    log = db.scalar(select(HabitLog).where(HabitLog.habit_id == habit.id, HabitLog.day == day))
    if log:
        db.delete(log)
        db.commit()


def find_habit(db: Session, name: str) -> Habit | None:
    """Por nombre, sin importar mayúsculas ni tildes ni si es parte del nombre."""
    from app.services.when import fold

    wanted = fold(name)
    habits = active_habits(db)
    exact = [h for h in habits if fold(h.name) == wanted]
    if exact:
        return exact[0]
    partial = [h for h in habits if wanted in fold(h.name) or fold(h.name) in wanted]
    return partial[0] if len(partial) == 1 else None


# ── Bitácora ──────────────────────────────────────────────────────────────


def entries_between(db: Session, start: datetime, end: datetime) -> list[TimeEntry]:
    return list(db.scalars(
        select(TimeEntry).where(
            TimeEntry.started_at < end,
            or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start),
        ).order_by(TimeEntry.started_at)
    ))


def running(db: Session) -> TimeEntry | None:
    return db.scalar(select(TimeEntry).where(TimeEntry.ended_at.is_(None)))


def _check_category(category: str) -> None:
    if category not in TIME_CATEGORIES:
        raise LifeError(f"Categoría desconocida: {category}")


def _overlaps(db: Session, start: datetime, end: datetime | None, exclude: uuid.UUID | None = None) -> TimeEntry | None:
    end = end or datetime.max.replace(tzinfo=UTC)
    q = select(TimeEntry).where(
        TimeEntry.started_at < end,
        or_(TimeEntry.ended_at.is_(None), TimeEntry.ended_at > start),
    )
    if exclude:
        q = q.where(TimeEntry.id != exclude)
    return db.scalar(q.limit(1))


def add_entry(db: Session, *, category: str, started_at: datetime, ended_at: datetime | None,
              title: str | None = None, note: str | None = None, rating: int | None = None,
              source: str = "manual", entry: TimeEntry | None = None,
              topic_id: uuid.UUID | None = None) -> TimeEntry:
    _check_category(category)
    now = datetime.now(UTC)
    if started_at > now + timedelta(minutes=1):
        raise LifeError("La bitácora es de lo que ya ha pasado: el inicio no puede ser futuro")
    if ended_at is not None and ended_at <= started_at:
        raise LifeError("El final tiene que ser posterior al inicio")
    if ended_at is not None and ended_at > now + timedelta(minutes=1):
        raise LifeError("El final no puede ser futuro: deja el tramo en marcha y páralo al terminar")
    if ended_at is not None and ended_at - started_at > timedelta(hours=24):
        raise LifeError("Un tramo no puede durar más de 24 horas")
    clash = _overlaps(db, started_at, ended_at, exclude=entry.id if entry else None)
    if clash:
        raise LifeError(_clash_message(clash))
    if entry is None:
        entry = TimeEntry(source=source)
        db.add(entry)
    entry.category = category
    entry.title = (title or "").strip() or None
    entry.started_at = started_at
    entry.ended_at = ended_at
    entry.note = (note or "").strip() or None
    entry.rating = rating
    entry.topic_id = topic_id if category == "aprendizaje" else None
    db.commit()
    return entry


def _clash_message(other: TimeEntry) -> str:
    label = other.title or TIME_CATEGORIES[other.category][0]
    start = other.started_at.astimezone(tz()).strftime("%H:%M")
    end = other.ended_at.astimezone(tz()).strftime("%H:%M") if other.ended_at else "ahora"
    return f"Se solapa con «{label}» ({start}–{end})"


def start_timer(db: Session, category: str, title: str | None = None, at: datetime | None = None,
                source: str = "timer", topic_id: uuid.UUID | None = None) -> tuple[TimeEntry, TimeEntry | None]:
    """Empieza algo nuevo y para lo que estuviera en marcha. Devuelve (nuevo, parado)."""
    _check_category(category)
    at = at or datetime.now(UTC)
    stopped = running(db)
    if stopped:
        if at <= stopped.started_at:
            raise LifeError("Lo nuevo tiene que empezar después de lo que está en marcha")
        stopped.ended_at = at
        db.flush()
    elif last := db.scalar(select(TimeEntry).where(TimeEntry.ended_at > at).limit(1)):
        raise LifeError(_clash_message(last))
    entry = TimeEntry(category=category, title=(title or "").strip() or None, started_at=at, ended_at=None,
                      source=source, topic_id=topic_id if category == "aprendizaje" else None)
    db.add(entry)
    db.commit()
    return entry, stopped


def stop_timer(db: Session, at: datetime | None = None, rating: int | None = None,
               note: str | None = None) -> TimeEntry | None:
    entry = running(db)
    if entry is None:
        return None
    at = at or datetime.now(UTC)
    if at <= entry.started_at:
        at = entry.started_at + timedelta(minutes=1)
    entry.ended_at = at
    if rating is not None:
        entry.rating = rating
    if note:
        entry.note = note.strip()
    db.commit()
    return entry


def entry_out(entry: TimeEntry) -> dict:
    end = entry.ended_at or datetime.now(UTC)
    return {
        "id": entry.id, "category": entry.category, "title": entry.title, "started_at": entry.started_at,
        "ended_at": entry.ended_at, "minutes": round((end - entry.started_at).total_seconds() / 60),
        "note": entry.note, "rating": entry.rating, "source": entry.source, "running": entry.ended_at is None,
        "topic_id": entry.topic_id,
    }


def minutes_by_category_day(entries: list[TimeEntry], first: date, last: date) -> dict[tuple[str, date], float]:
    """Minutos de cada categoría por día local, partiendo los tramos en la medianoche."""
    out: dict[tuple[str, date], float] = defaultdict(float)
    now = datetime.now(UTC)
    for e in entries:
        s = e.started_at.astimezone(tz())
        end = (e.ended_at or now).astimezone(tz())
        while s < end:
            next_midnight = day_start(s.date() + timedelta(days=1))
            chunk_end = min(end, next_midnight)
            if first <= s.date() <= last:
                out[(e.category, s.date())] += (chunk_end - s).total_seconds() / 60
            s = chunk_end
    return out


# ── Sueño ─────────────────────────────────────────────────────────────────


def nights(db: Session, first: date, last: date) -> dict[date, dict]:
    """El sueño de cada noche, asignado al día en que te despiertas."""
    out: dict[date, dict] = {}
    q = select(TimeEntry).where(
        TimeEntry.category == "sueno", TimeEntry.ended_at.is_not(None),
        and_(TimeEntry.ended_at >= day_start(first), TimeEntry.ended_at < day_start(last + timedelta(days=1))),
    ).order_by(TimeEntry.started_at)
    for e in db.scalars(q):
        wake = e.ended_at.astimezone(tz())
        bed = e.started_at.astimezone(tz())
        minutes = (e.ended_at - e.started_at).total_seconds() / 60
        if minutes < 150:  # una siesta no es la noche
            continue
        night = out.get(wake.date())
        if night is None or minutes > night["minutes"]:
            out[wake.date()] = {"date": wake.date(), "bedtime": bed, "wake": wake, "minutes": minutes,
                                "rating": e.rating}
    return out


def _clock_minutes(dt: datetime, pivot: int = 12 * 60) -> int:
    """Minutos desde las 12:00 (para promediar horas de acostarse que cruzan la medianoche)."""
    m = dt.hour * 60 + dt.minute
    return (m - pivot) % (24 * 60)


def _from_clock(value: float, pivot: int = 12 * 60) -> str:
    m = int(round(value + pivot)) % (24 * 60)
    return f"{m // 60:02d}:{m % 60:02d}"


def sleep_summary(db: Session, first: date, last: date, prefs: dict | None = None) -> dict:
    prefs = prefs or life_prefs(db)
    ns = list(nights(db, first, last).values())
    if not ns:
        return {"nights": 0, "avg_minutes": None, "avg_bedtime": None, "avg_wake": None,
                "bedtime_on_target": None, "consistency_minutes": None, "target_hours": prefs["sleep_hours_target"],
                "bedtime_target": prefs["bedtime_target"], "wake_target": prefs["wake_target"]}
    beds = [_clock_minutes(n["bedtime"]) for n in ns]
    wakes = [n["wake"].hour * 60 + n["wake"].minute for n in ns]
    target_bed = _clock_minutes(datetime.combine(first, time(*map(int, prefs["bedtime_target"].split(":")))))
    return {
        "nights": len(ns),
        "avg_minutes": round(mean(n["minutes"] for n in ns)),
        "avg_bedtime": _from_clock(mean(beds)),
        "avg_wake": _from_clock(mean(wakes), pivot=0),
        "bedtime_on_target": round(sum(1 for b in beds if b <= target_bed + 15) / len(beds), 3),
        "consistency_minutes": round(pstdev(beds)) if len(beds) > 1 else 0,
        "target_hours": prefs["sleep_hours_target"],
        "bedtime_target": prefs["bedtime_target"],
        "wake_target": prefs["wake_target"],
    }


# ── Métricas ──────────────────────────────────────────────────────────────


def day_scores(habits: list[Habit], data: HabitData, first: date, last: date) -> dict[date, dict]:
    """Cumplimiento de cada día: hábitos hechos / hábitos que tocaban (saltados no cuentan)."""
    out = {}
    day = first
    limit = min(last, today())
    while day <= last:
        due = done = 0
        for h in habits:
            if not is_scheduled(h, day):
                continue
            v = data.get(h.id, day)
            if v.skipped:
                continue
            due += 1
            done += is_done(h, v)
        future = day > limit
        out[day] = {"date": day, "due": due, "done": done,
                    "score": None if future or not due else round(done / due, 3)}
        day += timedelta(days=1)
    return out


def metrics(db: Session, first: date, last: date) -> dict:
    if last < first:
        raise LifeError("El rango de fechas está al revés")
    if (last - first).days > 400:
        raise LifeError("Como mucho, un año de métricas de una vez")
    prefs = life_prefs(db)
    habits = [h for h in active_habits(db, include_archived=True)
              if habit_starts(h) <= last and (not h.archived_at or h.archived_at.astimezone(tz()).date() >= first)]
    entries = entries_between(db, day_start(first), day_start(last + timedelta(days=1)))
    minutes = minutes_by_category_day(entries, first, last)
    hist_first = min([first, *(habit_starts(h) for h in habits)]) if habits else first
    data = load_habit_data(db, habits, hist_first, last,
                           minutes_by_category_day(entries_between(db, day_start(hist_first),
                                                                   day_start(last + timedelta(days=1))),
                                                   hist_first, last) if hist_first < first else minutes)
    scores = day_scores(habits, data, first, last)
    ns = nights(db, first, last)

    days = []
    for d, s in scores.items():
        cats = {c: round(minutes.get((c, d), 0)) for c in TIME_CATEGORIES if minutes.get((c, d))}
        night = ns.get(d)
        days.append({**s, "minutes": cats,
                     "sleep_minutes": round(night["minutes"]) if night else None,
                     "bedtime": night["bedtime"].strftime("%H:%M") if night else None,
                     "wake": night["wake"].strftime("%H:%M") if night else None})

    end_for_stats = min(last, today())
    habit_rows = []
    for h in habits:
        if h.per_week:
            weeks = []
            w = week_start(max(first, habit_starts(h)))
            while w <= end_for_stats:
                got = sum(1 for i in range(7) if first <= w + timedelta(days=i) <= end_for_stats
                          and is_done(h, data.get(h.id, w + timedelta(days=i))))
                weeks.append(min(got, h.per_week) / h.per_week)
                w += timedelta(weeks=1)
            adherence = round(mean(weeks), 3) if weeks else None
            due = len(weeks) * h.per_week
            done = sum(1 for d in scores if d <= end_for_stats and is_done(h, data.get(h.id, d)))
        else:
            due_days = [d for d in scores if d <= end_for_stats and is_scheduled(h, d) and not data.get(h.id, d).skipped]
            # Hoy aún sin hacer no cuenta como fallo.
            due_days = [d for d in due_days if d < today() or is_done(h, data.get(h.id, d))]
            due = len(due_days)
            done = sum(1 for d in due_days if is_done(h, data.get(h.id, d)))
            adherence = round(done / due, 3) if due else None
        current, best = streaks(h, data, end_for_stats)
        total = sum(data.get(h.id, d).value for d in scores if d <= end_for_stats)
        habit_rows.append({**habit_out(h), "adherence": adherence, "done": done, "due": due,
                           "streak": current, "best_streak": best, "total": round(total, 1),
                           "series": [{"date": d, "state": _state(h, data.get(h.id, d), d)} for d in scores]})

    totals = defaultdict(float)
    for (c, _d), m in minutes.items():
        totals[c] += m
    elapsed = max(1, (end_for_stats - first).days + 1) if end_for_stats >= first else 1
    scored = [s["score"] for s in scores.values() if s["score"] is not None]

    span = (last - first).days + 1
    prev_first, prev_last = first - timedelta(days=span), first - timedelta(days=1)
    prev_scores = day_scores(habits, load_habit_data(db, habits, prev_first, prev_last), prev_first, prev_last)
    prev = [s["score"] for s in prev_scores.values() if s["score"] is not None]

    return {
        "first": first, "last": last,
        "summary": {
            "score": round(mean(scored), 3) if scored else None,
            "previous_score": round(mean(prev), 3) if prev else None,
            "perfect_days": sum(1 for s in scored if s >= 1),
            "tracked_days": len(scored),
            "logged_minutes": round(sum(totals.values())),
            "best_streak": max((r["best_streak"] for r in habit_rows), default=0),
        },
        "days": days,
        "habits": habit_rows,
        "categories": [
            {"category": c, "minutes": round(m), "per_day": round(m / elapsed)}
            for c, m in sorted(totals.items(), key=lambda kv: -kv[1])
        ],
        "sleep": sleep_summary(db, first, last, prefs),
    }


def year_heatmap(db: Session, year: int) -> list[dict]:
    first, last = date(year, 1, 1), date(year, 12, 31)
    habits = [h for h in active_habits(db, include_archived=True) if habit_starts(h) <= last]
    data = load_habit_data(db, habits, first, last)
    return [{"date": d, "score": s["score"], "done": s["done"], "due": s["due"]}
            for d, s in day_scores(habits, data, first, last).items()]
