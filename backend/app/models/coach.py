"""Jarvis como coach: retos de 2027, check-ins de mañana y noche y revisiones semanales y mensuales."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Cómo se mide un reto:
#   habit       días que cumples un hábito («300 días de deporte»)
#   hours       horas de una categoría de la bitácora («150 h de inglés»)
#   count       un contador que subes tú («leer 24 libros», «10 quedadas»)
#   milestones  una lista de hitos («correr una media maratón»: 10 km, 15 km, 21 km)
GOAL_KINDS = ("habit", "hours", "count", "milestones")


class Goal(Base):
    """Un reto u objetivo con fecha: lo que quieres conseguir en 2027."""

    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint("ends_on >= starts_on", name="ck_goals_dates"),
        CheckConstraint("kind IN ('habit', 'hours', 'count', 'milestones')", name="ck_goals_kind"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text)
    area: Mapped[str | None] = mapped_column(String(40))
    color: Mapped[str] = mapped_column(String(20), default="cobalt")
    why: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(12))
    target: Mapped[float] = mapped_column(Float, default=1)
    unit: Mapped[str | None] = mapped_column(String(30))
    habit_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("habits.id", ondelete="SET NULL"))
    category: Mapped[str | None] = mapped_column(String(20))
    # [{"id", "title", "done_on": "YYYY-MM-DD" | null}]
    milestones: Mapped[list] = mapped_column(JSONB, default=list)
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)
    sort: Mapped[float] = mapped_column(Float, default=0)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class GoalProgress(Base):
    """Cada vez que sumas a un reto de tipo contador (con su día, para ver el ritmo)."""

    __tablename__ = "goal_progress"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    goal_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("goals.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date)
    delta: Mapped[float] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CheckIn(Base):
    """Check-in de la mañana (cómo llegas y qué es lo importante hoy) o de la noche (cómo ha ido)."""

    __tablename__ = "checkins"
    __table_args__ = (
        UniqueConstraint("day", "kind", name="uq_checkins_day_kind"),
        CheckConstraint("kind IN ('morning', 'evening')", name="ck_checkins_kind"),
        CheckConstraint("energy BETWEEN 1 AND 5 AND mood BETWEEN 1 AND 5", name="ck_checkins_scale"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    day: Mapped[date] = mapped_column(Date, index=True)
    kind: Mapped[str] = mapped_column(String(10))
    energy: Mapped[int | None] = mapped_column(SmallInteger)
    mood: Mapped[int | None] = mapped_column(SmallInteger)
    # Mañana: priorities (hasta 3), intention. Noche: wins, blockers, gratitude, tomorrow.
    answers: Mapped[dict] = mapped_column(JSONB, default=dict)
    # Lo que contesta Jarvis y en qué estado está (pending, ready, off, error).
    reply: Mapped[dict | None] = mapped_column(JSONB)
    reply_status: Mapped[str] = mapped_column(String(10), default="off")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Review(Base):
    """Revisión semanal o mensual: tus números, tus respuestas y lo que concluye Jarvis."""

    __tablename__ = "reviews"
    __table_args__ = (
        UniqueConstraint("period", "starts_on", name="uq_reviews_period_start"),
        CheckConstraint("period IN ('week', 'month')", name="ck_reviews_period"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    period: Mapped[str] = mapped_column(String(10))
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict)
    # wins, lessons, focus: lo que contestas tú.
    answers: Mapped[dict] = mapped_column(JSONB, default=dict)
    ai: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(10), default="off")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
