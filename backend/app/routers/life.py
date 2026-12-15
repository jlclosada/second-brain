"""Rutina: hábitos, bitácora de horas y métricas."""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import TIME_CATEGORIES, Habit, TimeEntry
from app.schemas import (
    HabitIn,
    HabitLogIn,
    HabitUpdate,
    TimeEntryIn,
    TimeEntryOut,
    TimeEntryUpdate,
    TimerStart,
    TimerStop,
)
from app.security import require_user
from app.services import life
from app.services.calendar import events_between
from app.services.life import LifeError

router = APIRouter(prefix="/api/life", tags=["life"], dependencies=[Depends(require_user)])


def _bad(e: LifeError) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


def _habit(db: Session, habit_id: uuid.UUID) -> Habit:
    habit = db.get(Habit, habit_id)
    if habit is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Hábito no encontrado")
    return habit


def _entry(db: Session, entry_id: uuid.UUID) -> TimeEntry:
    entry = db.get(TimeEntry, entry_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Tramo no encontrado")
    return entry


@router.get("/meta")
def meta(db: Session = Depends(get_db)):
    return {
        "categories": [{"key": k, "label": label, "color": color} for k, (label, color) in TIME_CATEGORIES.items()],
        "prefs": life.life_prefs(db),
    }


# ── Día ───────────────────────────────────────────────────────────────────


@router.get("/day")
def day_view(day: date | None = None, db: Session = Depends(get_db)):
    """Todo lo de un día: hábitos, bitácora, agenda, sueño de la noche anterior y cumplimiento."""
    day = day or life.today()
    start, end = life.day_start(day), life.day_start(day + timedelta(days=1))
    habits = life.habits_for_day(db, day)
    due = [h for h in habits if h["scheduled"] and not h["skipped"]]
    night = life.nights(db, day, day).get(day)
    current = life.running(db)
    return {
        "date": day,
        "is_today": day == life.today(),
        "habits": habits,
        "score": round(sum(h["done"] for h in due) / len(due), 3) if due else None,
        "done": sum(h["done"] for h in due),
        "due": len(due),
        "entries": [life.entry_out(e) for e in life.entries_between(db, start, end)],
        "events": [
            {"id": o.item.id, "title": o.item.title, "starts_at": o.starts_at, "ends_at": o.ends_at,
             "all_day": o.event.all_day, "color": o.calendar.color}
            for o in events_between(db, start.astimezone(UTC), end.astimezone(UTC))
        ],
        "running": life.entry_out(current) if current else None,
        "night": {"bedtime": night["bedtime"], "wake": night["wake"], "minutes": round(night["minutes"]),
                  "rating": night["rating"]} if night else None,
        "prefs": life.life_prefs(db),
    }


# ── Hábitos ───────────────────────────────────────────────────────────────


@router.get("/habits")
def list_habits(archived: bool = False, db: Session = Depends(get_db)):
    return [life.habit_out(h) for h in life.active_habits(db, include_archived=archived)
            if archived or h.archived_at is None]


@router.post("/habits", status_code=status.HTTP_201_CREATED)
def create_habit(body: HabitIn, db: Session = Depends(get_db)):
    habits = life.active_habits(db)
    habit = Habit(**body.model_dump(), sort=(max((h.sort for h in habits), default=0) + 1))
    habit.starts_on = body.starts_on or life.today()
    db.add(habit)
    db.commit()
    return life.habit_out(habit)


@router.patch("/habits/{habit_id}")
def update_habit(habit_id: uuid.UUID, body: HabitUpdate, db: Session = Depends(get_db)):
    habit = _habit(db, habit_id)
    data = body.model_dump(exclude_unset=True)
    if "archived" in data:
        habit.archived_at = datetime.now(UTC) if data.pop("archived") else None
    for key, value in data.items():
        if key in ("name", "icon", "color", "kind", "target", "days", "sort") and value is None:
            continue
        setattr(habit, key, value)
    if habit.kind == "check":
        habit.target = 1
    db.commit()
    return life.habit_out(habit)


@router.delete("/habits/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_habit(habit_id: uuid.UUID, db: Session = Depends(get_db)):
    """Borra el hábito y todo su historial. Para dejarlo sin perder métricas, archívalo."""
    db.delete(_habit(db, habit_id))
    db.commit()


@router.put("/habits/{habit_id}/log/{day}")
def log_habit(habit_id: uuid.UUID, day: date, body: HabitLogIn, db: Session = Depends(get_db)):
    habit = _habit(db, habit_id)
    try:
        life.log_habit(db, habit, day, body.value, skipped=body.skipped, note=body.note, add=body.add)
    except LifeError as e:
        raise _bad(e) from e
    return next((h for h in life.habits_for_day(db, day) if h["id"] == habit.id), None)


@router.delete("/habits/{habit_id}/log/{day}")
def clear_habit(habit_id: uuid.UUID, day: date, db: Session = Depends(get_db)):
    habit = _habit(db, habit_id)
    life.clear_habit(db, habit, day)
    return next((h for h in life.habits_for_day(db, day) if h["id"] == habit.id), None)


# ── Bitácora ──────────────────────────────────────────────────────────────


@router.get("/time", response_model=list[TimeEntryOut])
def list_time(start: date, end: date, db: Session = Depends(get_db)):
    if end < start or (end - start).days > 62:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Rango de fechas no válido")
    entries = life.entries_between(db, life.day_start(start), life.day_start(end + timedelta(days=1)))
    return [life.entry_out(e) for e in entries]


@router.post("/time", response_model=TimeEntryOut, status_code=status.HTTP_201_CREATED)
def create_time(body: TimeEntryIn, db: Session = Depends(get_db)):
    try:
        entry = life.add_entry(db, **body.model_dump())
    except LifeError as e:
        raise _bad(e) from e
    return life.entry_out(entry)


@router.patch("/time/{entry_id}", response_model=TimeEntryOut)
def update_time(entry_id: uuid.UUID, body: TimeEntryUpdate, db: Session = Depends(get_db)):
    entry = _entry(db, entry_id)
    data = {"category": entry.category, "title": entry.title, "started_at": entry.started_at,
            "ended_at": entry.ended_at, "note": entry.note, "rating": entry.rating, "topic_id": entry.topic_id,
            **body.model_dump(exclude_unset=True)}
    if data["category"] is None or data["started_at"] is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Falta la categoría o el inicio")
    try:
        entry = life.add_entry(db, entry=entry, **data)
    except LifeError as e:
        db.rollback()
        raise _bad(e) from e
    return life.entry_out(entry)


@router.delete("/time/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_time(entry_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_entry(db, entry_id))
    db.commit()


@router.post("/timer/start")
def timer_start(body: TimerStart, db: Session = Depends(get_db)):
    at = datetime.now(UTC) - timedelta(minutes=body.minutes_ago)
    try:
        entry, stopped = life.start_timer(db, body.category, body.title, at, topic_id=body.topic_id)
    except LifeError as e:
        db.rollback()
        raise _bad(e) from e
    return {"running": life.entry_out(entry), "stopped": life.entry_out(stopped) if stopped else None}


@router.post("/timer/stop")
def timer_stop(body: TimerStop, db: Session = Depends(get_db)):
    entry = life.stop_timer(db, datetime.now(UTC) - timedelta(minutes=body.minutes_ago), body.rating, body.note)
    if entry is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "No hay nada en marcha")
    return {"stopped": life.entry_out(entry)}


# ── Métricas ──────────────────────────────────────────────────────────────

Range = Literal["week", "month", "quarter", "year"]


@router.get("/metrics")
def metrics(range: Range = "week", end: date | None = None, start: date | None = None,
            db: Session = Depends(get_db)):
    """Semana (lunes-domingo), mes natural, trimestre o año natural que contiene `end`."""
    end = end or life.today()
    if start is None:
        if range == "week":
            start = life.week_start(end)
            end = start + timedelta(days=6)
        elif range == "month":
            start = end.replace(day=1)
            end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        elif range == "quarter":
            q = (end.month - 1) // 3
            start = date(end.year, q * 3 + 1, 1)
            end = (date(end.year + (q == 3), (q * 3 + 3) % 12 + 1, 1)) - timedelta(days=1)
        else:
            start, end = date(end.year, 1, 1), date(end.year, 12, 31)
    try:
        return life.metrics(db, start, end)
    except LifeError as e:
        raise _bad(e) from e


@router.get("/year/{year}")
def year(year: int, db: Session = Depends(get_db)):
    if not 2000 <= year <= 2100:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Año no válido")
    return {"year": year, "days": life.year_heatmap(db, year)}
