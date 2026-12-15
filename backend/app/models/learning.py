"""Aprendizaje (nuevo trabajo): temas, lo aprendido cada día, dudas, conceptos a repasar y plan 30/60/90."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class LearningTopic(Base):
    """Algo que tienes que dominar: el producto, una tecnología, un proceso, el equipo…"""

    __tablename__ = "learning_topics"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text)
    area: Mapped[str | None] = mapped_column(String(40))
    color: Mapped[str] = mapped_column(String(20), default="cyan")
    # Nivel de 0 (ni idea) a 5 (lo domino), el actual y el que quieres alcanzar.
    level: Mapped[int] = mapped_column(SmallInteger, default=0)
    target_level: Mapped[int] = mapped_column(SmallInteger, default=4)
    priority: Mapped[int] = mapped_column(SmallInteger, default=2)  # 1 baja, 2 media, 3 alta
    notes: Mapped[str] = mapped_column(Text, default="")
    # [{"id", "title", "url", "kind": doc|curso|video|libro|persona|repo, "done": bool}]
    resources: Mapped[list] = mapped_column(JSONB, default=list)
    sort: Mapped[float] = mapped_column(Float, default=0)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LearningEntry(Base):
    """Una cosa aprendida (til), una duda para preguntar (question) o un concepto a repasar (concept).

    Los conceptos se repasan con repetición espaciada: cada repaso bien hecho alarga el intervalo.
    """

    __tablename__ = "learning_entries"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    topic_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"), index=True)
    kind: Mapped[str] = mapped_column(String(10), index=True)  # til | question | concept
    day: Mapped[date] = mapped_column(Date, index=True)
    text: Mapped[str] = mapped_column(Text)
    # Respuesta a la duda, o el reverso del concepto.
    answer: Mapped[str | None] = mapped_column(Text)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Repetición espaciada (conceptos).
    due_on: Mapped[date | None] = mapped_column(Date, index=True)
    interval_days: Mapped[int] = mapped_column(Integer, default=0)
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    reviews: Mapped[int] = mapped_column(Integer, default=0)
    lapses: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LearningGoal(Base):
    """Hito del plan de incorporación: qué quieres tener dominado a los 30, 60 y 90 días."""

    __tablename__ = "learning_goals"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text)
    phase: Mapped[int] = mapped_column(SmallInteger, default=30)  # 30 | 60 | 90
    topic_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("learning_topics.id", ondelete="SET NULL"))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sort: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
