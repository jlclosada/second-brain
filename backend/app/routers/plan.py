"""Huecos libres del día y bloquearlos en el calendario."""

import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Habit, Item
from app.schemas import EventIn
from app.security import require_user
from app.services import brain, life, planner

router = APIRouter(prefix="/api/plan", tags=["plan"], dependencies=[Depends(require_user)])


@router.get("/gaps")
def gaps(day: date | None = None, db: Session = Depends(get_db)):
    """Lo que te queda libre (hoy, desde ahora) con qué hacer en cada hueco."""
    day = day or life.today()
    if day < life.today():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Los huecos son para hoy o días futuros")
    return planner.gaps_with_suggestions(db, day)


class BlockIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    starts_at: datetime
    ends_at: datetime
    habit_id: uuid.UUID | None = None
    task_id: uuid.UUID | None = None

    @field_validator("starts_at", "ends_at")
    @classmethod
    def _aware(cls, v: datetime):
        if v.tzinfo is None:
            raise ValueError("La hora tiene que llevar zona horaria")
        return v


@router.post("/block", status_code=status.HTTP_201_CREATED)
def block(body: BlockIn, db: Session = Depends(get_db)):
    """Reserva el rato en tu calendario (en Google si está conectado), con aviso al empezar."""
    if body.ends_at <= body.starts_at:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El final tiene que ser posterior al inicio")
    if (body.ends_at - body.starts_at).total_seconds() > 8 * 3600:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Un bloque no puede durar más de 8 horas")
    description = "Reservado por Jarvis en un hueco libre."
    if body.habit_id:
        habit = db.get(Habit, body.habit_id)
        if habit is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Hábito no encontrado")
        if habit.why:
            description += f"\n\nPor qué: {habit.why}"
    if body.task_id:
        item = db.get(Item, body.task_id)
        if item is None or item.kind != "task":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Tarea no encontrada")
    item = brain.create_event(db, EventIn(title=body.title, starts_at=body.starts_at, ends_at=body.ends_at,
                                          description=description, remind_minutes=0, tags=["jarvis"]))
    return brain.event_out(next(iter(_occurrence(db, item))))


def _occurrence(db: Session, item: Item):
    from app.services.calendar import events_between

    return [o for o in events_between(db, item.event.starts_at, item.event.ends_at) if o.item.id == item.id]
