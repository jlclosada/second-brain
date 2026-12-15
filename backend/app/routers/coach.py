"""Jarvis coach: check-ins, retos de 2027 y revisiones."""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import TIME_CATEGORIES, Goal, Review
from app.security import require_user
from app.services import coaching, goals, life
from app.services.coaching import CoachError
from app.services.goals import GoalError

router = APIRouter(prefix="/api/coach", tags=["coach"], dependencies=[Depends(require_user)])

COLORS = Literal["cobalt", "violet", "cyan", "ochre", "moss", "clay", "plum", "teal", "rose", "slate"]
Category = Literal[tuple(TIME_CATEGORIES)]  # type: ignore[valid-type]


def _text():
    return Field(default=None, max_length=2000)


def _bad(e: Exception) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


# ── Check-ins ─────────────────────────────────────────────────────────────


class CheckInIn(BaseModel):
    energy: int | None = Field(default=None, ge=1, le=5)
    mood: int | None = Field(default=None, ge=1, le=5)
    # Mañana
    priorities: list[str] = Field(default_factory=list, max_length=3)
    intention: str | None = _text()
    # Noche
    wins: str | None = _text()
    blockers: str | None = _text()
    gratitude: str | None = _text()
    tomorrow: str | None = Field(default=None, max_length=300)

    @field_validator("priorities")
    @classmethod
    def _prios(cls, v: list[str]) -> list[str]:
        out = [p.strip()[:200] for p in v if p and p.strip()]
        return out[:3]


@router.get("/today")
def today(db: Session = Depends(get_db)):
    return coaching.today_view(db)


@router.get("/checkins")
def list_checkins(start: date, end: date, db: Session = Depends(get_db)):
    if end < start or (end - start).days > 400:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Rango de fechas no válido")
    return {"checkins": [coaching.checkin_out(c) for c in coaching.checkins_between(db, start, end)],
            "mood": coaching.mood_series(db, start, end)}


@router.put("/checkins/{day}/{kind}")
def save_checkin(day: date, kind: Literal["morning", "evening"], data: CheckInIn, db: Session = Depends(get_db)):
    answers = (data.model_dump(include={"priorities", "intention"}) if kind == "morning"
               else data.model_dump(include={"wins", "blockers", "gratitude", "tomorrow"}))
    try:
        c = coaching.save_checkin(db, day, kind, energy=data.energy, mood=data.mood, answers=answers)
    except CoachError as e:
        raise _bad(e) from e
    return coaching.checkin_out(c)


@router.get("/checkins/{day}/{kind}")
def get_checkin(day: date, kind: Literal["morning", "evening"], db: Session = Depends(get_db)):
    c = coaching.get_checkin(db, day, kind)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aún no has hecho ese check-in")
    return coaching.checkin_out(c)


# ── Retos ─────────────────────────────────────────────────────────────────


class Milestone(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:10], max_length=20)
    title: str = Field(min_length=1, max_length=200)
    done_on: date | None = None


class GoalIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    area: str | None = Field(default=None, max_length=40)
    color: COLORS = "cobalt"
    why: str = Field(default="", max_length=4000)
    kind: Literal["habit", "hours", "count", "milestones"]
    target: float = Field(default=1, gt=0, le=1_000_000)
    unit: str | None = Field(default=None, max_length=30)
    habit_id: uuid.UUID | None = None
    category: Category | None = None
    milestones: list[Milestone] = Field(default_factory=list, max_length=100)
    starts_on: date | None = None
    ends_on: date | None = None

    @model_validator(mode="after")
    def _dates(self):
        if self.starts_on and self.ends_on and self.ends_on < self.starts_on:
            raise ValueError("La fecha final es anterior a la de inicio")
        return self


class GoalUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    area: str | None = Field(default=None, max_length=40)
    color: COLORS | None = None
    why: str | None = Field(default=None, max_length=4000)
    target: float | None = Field(default=None, gt=0, le=1_000_000)
    unit: str | None = Field(default=None, max_length=30)
    habit_id: uuid.UUID | None = None
    category: Category | None = None
    milestones: list[Milestone] | None = Field(default=None, max_length=100)
    starts_on: date | None = None
    ends_on: date | None = None
    archived: bool | None = None


class ProgressIn(BaseModel):
    delta: float = Field(ge=-100_000, le=100_000)
    day: date | None = None
    note: str | None = Field(default=None, max_length=500)

    @field_validator("delta")
    @classmethod
    def _not_zero(cls, v: float) -> float:
        if v == 0:
            raise ValueError("Suma o resta algo distinto de cero")
        return v


class MilestoneToggle(BaseModel):
    done: bool


def _goal(db: Session, goal_id: uuid.UUID) -> Goal:
    g = db.get(Goal, goal_id)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reto no encontrado")
    return g


def _one(db: Session, goal_id: uuid.UUID) -> dict:
    return next(g for g in goals.overview(db, include_archived=True) if g["id"] == goal_id)


def _milestones(items: list[Milestone]) -> list[dict]:
    return [{"id": m.id, "title": m.title.strip(), "done_on": m.done_on.isoformat() if m.done_on else None}
            for m in items]


@router.get("/goals")
def list_goals(archived: bool = False, db: Session = Depends(get_db)):
    return goals.overview(db, include_archived=archived)


@router.post("/goals", status_code=status.HTTP_201_CREATED)
def create_goal(data: GoalIn, db: Session = Depends(get_db)):
    today = life.today()
    starts = data.starts_on or today
    g = Goal(title=data.title.strip(), area=data.area, color=data.color, why=data.why.strip(), kind=data.kind,
             target=data.target, unit=data.unit, habit_id=data.habit_id, category=data.category,
             milestones=_milestones(data.milestones), starts_on=starts,
             ends_on=data.ends_on or date(starts.year, 12, 31), sort=datetime.now(UTC).timestamp())
    try:
        goals.validate(db, g)
    except GoalError as e:
        raise _bad(e) from e
    db.add(g)
    db.commit()
    return _one(db, g.id)


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: uuid.UUID, data: GoalUpdate, db: Session = Depends(get_db)):
    g = _goal(db, goal_id)
    fields = data.model_dump(exclude_unset=True)
    archived = fields.pop("archived", None)
    if "milestones" in fields:
        fields["milestones"] = _milestones(data.milestones or [])
    for k, v in fields.items():
        if k in ("title", "why") and isinstance(v, str):
            v = v.strip()
        setattr(g, k, v)
    if archived is not None:
        g.archived_at = datetime.now(UTC) if archived else None
    try:
        goals.validate(db, g)
    except GoalError as e:
        db.rollback()
        raise _bad(e) from e
    db.commit()
    return _one(db, g.id)


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_goal(db, goal_id))
    db.commit()


@router.post("/goals/{goal_id}/progress")
def add_progress(goal_id: uuid.UUID, data: ProgressIn, db: Session = Depends(get_db)):
    g = _goal(db, goal_id)
    try:
        goals.add_progress(db, g, data.delta, data.day, data.note)
    except GoalError as e:
        db.rollback()
        raise _bad(e) from e
    db.commit()
    return _one(db, g.id)


@router.put("/goals/{goal_id}/milestones/{milestone_id}")
def toggle_milestone(goal_id: uuid.UUID, milestone_id: str, data: MilestoneToggle, db: Session = Depends(get_db)):
    g = _goal(db, goal_id)
    try:
        goals.set_milestone(db, g, milestone_id, data.done)
    except GoalError as e:
        db.rollback()
        raise _bad(e) from e
    db.commit()
    return _one(db, g.id)


# ── Revisiones ────────────────────────────────────────────────────────────


class ReviewAnswers(BaseModel):
    wins: str | None = _text()
    lessons: str | None = _text()
    focus: str | None = _text()


def _review(db: Session, review_id: uuid.UUID) -> Review:
    r = db.get(Review, review_id)
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Revisión no encontrada")
    return r


@router.get("/reviews")
def list_reviews(period: Literal["week", "month"] | None = None, db: Session = Depends(get_db)):
    return [coaching.review_out(r) for r in coaching.reviews(db, period)]


@router.post("/reviews/{period}")
def open_review(period: Literal["week", "month"], day: date | None = None, db: Session = Depends(get_db)):
    """Abre (o actualiza) la revisión del periodo que contiene `day`; por defecto, el actual o, el lunes y el
    día 1, el que acaba de terminar."""
    today = life.today()
    if day is None:
        day = today - timedelta(days=1) if (period == "week" and today.weekday() == 0) or \
            (period == "month" and today.day == 1) else today
    try:
        r = coaching.ensure_review(db, period, day)
    except CoachError as e:
        raise _bad(e) from e
    return coaching.review_out(r)


@router.get("/reviews/{review_id}")
def get_review(review_id: uuid.UUID, db: Session = Depends(get_db)):
    return coaching.review_out(_review(db, review_id))


@router.put("/reviews/{review_id}/answers")
def review_answers(review_id: uuid.UUID, data: ReviewAnswers, db: Session = Depends(get_db)):
    r = coaching.save_answers(db, _review(db, review_id), data.model_dump())
    return coaching.review_out(r)


@router.delete("/reviews/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_review(review_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_review(db, review_id))
    db.commit()
