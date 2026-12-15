"""Rutina: hábitos diarios y bitácora de horas (qué hiciste y cuándo: sueño, trabajo, deporte…)."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

# Categorías de la bitácora. La clave se guarda; nombre y color los pone la interfaz.
TIME_CATEGORIES = {
    "sueno": ("Sueño", "violet"),
    "trabajo": ("Trabajo", "cobalt"),
    "aprendizaje": ("Aprendizaje", "cyan"),
    "deporte": ("Deporte", "moss"),
    "social": ("Amigos y familia", "rose"),
    "hobby": ("Hobbies", "ochre"),
    "casa": ("Casa y recados", "slate"),
    "descanso": ("Descanso", "plum"),
    "desplazamiento": ("Desplazamiento", "teal"),
}


class Habit(Base):
    """Algo que quieres hacer con regularidad.

    - kind: "check" (hecho o no), "count" (veces, vasos de agua…) o "duration" (minutos).
    - Frecuencia: unos días de la semana (`days`, 0 = lunes) o N veces por semana (`per_week`).
    - category: si se da, el tiempo que apuntas en la bitácora con esa categoría cuenta para el
      hábito (30 min de deporte en la bitácora completan «Deporte 30 min»).
    """

    __tablename__ = "habits"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text)
    icon: Mapped[str] = mapped_column(String(40), default="sparkles")
    color: Mapped[str] = mapped_column(String(20), default="cobalt")
    area: Mapped[str | None] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(10), default="check")
    target: Mapped[float] = mapped_column(Float, default=1)
    unit: Mapped[str | None] = mapped_column(String(20))
    days: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger), default=lambda: [0, 1, 2, 3, 4, 5, 6])
    per_week: Mapped[int | None] = mapped_column(SmallInteger)
    category: Mapped[str | None] = mapped_column(String(20))
    # Momento preferido: morning | afternoon | evening. Sirve para ordenar y para sugerir huecos.
    time_of_day: Mapped[str | None] = mapped_column(String(10))
    why: Mapped[str | None] = mapped_column(Text)
    sort: Mapped[float] = mapped_column(Float, default=0)
    starts_on: Mapped[date | None] = mapped_column(Date)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    logs: Mapped[list["HabitLog"]] = relationship(back_populates="habit", cascade="all, delete-orphan",
                                                  passive_deletes=True)


class HabitLog(Base):
    __tablename__ = "habit_logs"
    __table_args__ = (UniqueConstraint("habit_id", "day"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    habit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("habits.id", ondelete="CASCADE"), index=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    value: Mapped[float] = mapped_column(Float, default=1)
    # Saltado a propósito (lesión, viaje…): no cuenta como fallo ni rompe la racha.
    skipped: Mapped[bool] = mapped_column(default=False, server_default="false")
    note: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    habit: Mapped[Habit] = relationship(back_populates="logs")


class TimeEntry(Base):
    """Un tramo de tu día: de tal hora a tal hora hiciste esto. Sin fin = está en marcha."""

    __tablename__ = "time_entries"
    __table_args__ = (Index("ix_time_entries_range", "started_at", "ended_at"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category: Mapped[str] = mapped_column(String(20), index=True)
    title: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    # 1-5: cómo te ha ido (energía, calidad del sueño, concentración).
    rating: Mapped[int | None] = mapped_column(SmallInteger)
    source: Mapped[str] = mapped_column(String(10), default="manual")  # manual | timer | jarvis
    # Sesión de estudio de un tema de Aprendizaje.
    topic_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"),
                                                       index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AiCache(Base):
    """Respuestas de Claude que se pueden reutilizar mientras la situación no cambie (p. ej. qué hacer en
    los huecos de hoy)."""

    __tablename__ = "ai_cache"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
