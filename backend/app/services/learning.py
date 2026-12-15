"""Aprendizaje del nuevo trabajo.

- Temas con nivel actual y objetivo, recursos y horas de estudio (las sesiones de la bitácora con
  categoría «aprendizaje» y ese tema).
- Entradas: lo aprendido hoy, dudas para preguntar al equipo y conceptos que se repasan con repetición
  espaciada (variante sencilla de SM-2: «otra vez» lo devuelve a mañana, «bien» multiplica el intervalo).
- Plan 30/60/90 desde el día que empiezas.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import LearningEntry, LearningGoal, LearningTopic, TimeEntry
from app.security import get_account
from app.services import life

GRADES = {0: "otra vez", 1: "difícil", 2: "bien", 3: "fácil"}


def job_start(db: Session) -> date | None:
    value = (get_account(db).prefs or {}).get("job_start_date")
    return date.fromisoformat(value) if value else None


def topics(db: Session, include_archived: bool = False) -> list[LearningTopic]:
    q = select(LearningTopic).order_by(LearningTopic.priority.desc(), LearningTopic.sort, LearningTopic.created_at)
    if not include_archived:
        q = q.where(LearningTopic.archived_at.is_(None))
    return list(db.scalars(q))


def study_minutes(db: Session, since: datetime | None = None) -> dict[uuid.UUID | None, float]:
    """Minutos de estudio por tema (None = sin tema)."""
    q = select(TimeEntry).where(TimeEntry.category == "aprendizaje")
    if since:
        q = q.where(TimeEntry.started_at >= since)
    out: dict[uuid.UUID | None, float] = defaultdict(float)
    now = datetime.now(UTC)
    for e in db.scalars(q):
        out[e.topic_id] += ((e.ended_at or now) - e.started_at).total_seconds() / 60
    return out


def topic_out(t: LearningTopic, minutes: float = 0, counts: dict | None = None) -> dict:
    counts = counts or {}
    resources = t.resources or []
    return {
        "id": t.id, "name": t.name, "area": t.area, "color": t.color, "level": t.level,
        "target_level": t.target_level, "priority": t.priority, "notes": t.notes, "resources": resources,
        "resources_done": sum(1 for r in resources if r.get("done")), "archived": t.archived_at is not None,
        "progress": round(min(1, t.level / t.target_level), 3) if t.target_level else 1,
        "minutes": round(minutes), "entries": counts.get("til", 0), "concepts": counts.get("concept", 0),
        "open_questions": counts.get("question", 0), "created_at": t.created_at,
    }


def entry_out(e: LearningEntry, topic_names: dict | None = None) -> dict:
    return {
        "id": e.id, "kind": e.kind, "day": e.day, "text": e.text, "answer": e.answer,
        "answered": e.answered_at is not None, "topic_id": e.topic_id,
        "topic": (topic_names or {}).get(e.topic_id), "due_on": e.due_on, "interval_days": e.interval_days,
        "reviews": e.reviews, "created_at": e.created_at,
    }


def add_entry(db: Session, kind: str, text: str, topic_id: uuid.UUID | None = None, answer: str | None = None,
              day: date | None = None) -> LearningEntry:
    if topic_id and db.get(LearningTopic, topic_id) is None:
        raise ValueError("Ese tema no existe")
    today = life.today()
    e = LearningEntry(kind=kind, text=text.strip(), topic_id=topic_id, day=day or today, answer=(answer or "").strip() or None)
    if kind == "concept":
        e.due_on = today + timedelta(days=1)
    if kind == "question" and e.answer:
        e.answered_at = datetime.now(UTC)
    db.add(e)
    db.commit()
    return e


def review(db: Session, entry: LearningEntry, grade: int) -> LearningEntry:
    """Repetición espaciada: 0 otra vez, 1 difícil, 2 bien, 3 fácil."""
    today = life.today()
    if grade == 0:
        entry.lapses += 1
        entry.interval_days = 1
        entry.ease = max(1.3, entry.ease - 0.2)
    else:
        if entry.interval_days <= 0:
            base = {1: 1, 2: 2, 3: 4}[grade]
        elif entry.interval_days == 1:
            base = {1: 2, 2: 4, 3: 6}[grade]
        else:
            factor = {1: 1.2, 2: entry.ease, 3: entry.ease * 1.3}[grade]
            base = max(entry.interval_days + 1, round(entry.interval_days * factor))
        entry.ease = max(1.3, min(3.0, entry.ease + {1: -0.15, 2: 0, 3: 0.15}[grade]))
        entry.interval_days = min(base, 365)
    entry.reviews += 1
    entry.due_on = today + timedelta(days=entry.interval_days)
    db.commit()
    return entry


def due_concepts(db: Session, day: date | None = None) -> list[LearningEntry]:
    day = day or life.today()
    return list(db.scalars(
        select(LearningEntry).where(LearningEntry.kind == "concept", LearningEntry.due_on <= day)
        .order_by(LearningEntry.due_on, LearningEntry.created_at)
    ))


def open_questions(db: Session) -> list[LearningEntry]:
    return list(db.scalars(
        select(LearningEntry).where(LearningEntry.kind == "question", LearningEntry.answered_at.is_(None))
        .order_by(LearningEntry.created_at)
    ))


def goal_out(g: LearningGoal, start: date | None) -> dict:
    due = start + timedelta(days=g.phase) if start else None
    return {"id": g.id, "title": g.title, "phase": g.phase, "topic_id": g.topic_id, "done": g.done_at is not None,
            "done_at": g.done_at, "due": due}


def til_streak(db: Session, today: date) -> int:
    """Días laborables seguidos (hasta hoy o ayer) con al menos una cosa aprendida apuntada."""
    days = set(db.scalars(select(LearningEntry.day).where(LearningEntry.day > today - timedelta(days=120)).distinct()))
    streak = 0
    d = today if today in days else today - timedelta(days=1)
    while True:
        if d.weekday() >= 5 and d not in days:
            d -= timedelta(days=1)
            continue
        if d not in days:
            break
        streak += 1
        d -= timedelta(days=1)
    return streak


def overview(db: Session) -> dict:
    today = life.today()
    start = job_start(db)
    ts = topics(db)
    names = {t.id: t.name for t in topics(db, include_archived=True)}
    minutes = study_minutes(db)
    week_minutes = study_minutes(db, life.day_start(life.week_start(today)))
    counts: dict[uuid.UUID, dict] = defaultdict(dict)
    for topic_id, kind, n in db.execute(
        select(LearningEntry.topic_id, LearningEntry.kind, func.count())
        .where((LearningEntry.kind != "question") | LearningEntry.answered_at.is_(None))
        .group_by(LearningEntry.topic_id, LearningEntry.kind)
    ):
        counts[topic_id][kind] = n
    recent = list(db.scalars(
        select(LearningEntry).where(LearningEntry.kind != "question").order_by(LearningEntry.day.desc(),
                                                                               LearningEntry.created_at.desc()).limit(40)
    ))
    goals = list(db.scalars(select(LearningGoal).order_by(LearningGoal.phase, LearningGoal.sort, LearningGoal.created_at)))
    return {
        "today": today,
        "job_start": start,
        "day_number": (today - start).days + 1 if start and today >= start else None,
        "days_to_start": (start - today).days if start and today < start else None,
        "topics": [topic_out(t, minutes.get(t.id, 0), counts.get(t.id)) for t in ts],
        "due": [entry_out(e, names) for e in due_concepts(db, today)],
        "questions": [entry_out(e, names) for e in open_questions(db)],
        "recent": [entry_out(e, names) for e in recent],
        "goals": [goal_out(g, start) for g in goals],
        "stats": {
            "week_minutes": round(sum(week_minutes.values())),
            "total_minutes": round(sum(minutes.values())),
            "mastered": sum(1 for t in ts if t.level >= t.target_level),
            "topics": len(ts),
            "til_streak": til_streak(db, today),
            "concepts": db.scalar(select(func.count()).select_from(LearningEntry).where(LearningEntry.kind == "concept")) or 0,
            "goals_done": sum(1 for g in goals if g.done_at),
            "goals": len(goals),
        },
    }


def find_topic(db: Session, name: str | None) -> LearningTopic | None:
    if not name:
        return None
    from app.services.when import fold

    wanted = fold(name)
    ts = topics(db)
    exact = [t for t in ts if fold(t.name) == wanted]
    if exact:
        return exact[0]
    partial = [t for t in ts if wanted in fold(t.name) or fold(t.name) in wanted]
    return partial[0] if len(partial) == 1 else None
