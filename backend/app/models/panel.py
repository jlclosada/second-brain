"""Panel del día: lo que se apunta con un toque (agua, movimiento, páginas, una línea), las rachas de lo
que has dejado y la rueda de la vida."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Integer, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Las ocho áreas de la rueda de la vida: clave guardada → nombre.
WHEEL_AREAS = {
    "cuerpo": "Cuerpo",
    "mente": "Mente",
    "trabajo": "Trabajo",
    "dinero": "Dinero",
    "pareja": "Amor",
    "familia": "Familia",
    "ocio": "Ocio",
    "crecimiento": "Crecimiento",
}


class DayLog(Base):
    """Lo que apuntas con un toque en el panel para un día."""

    __tablename__ = "day_logs"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    water: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")
    move_minutes: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    pages: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Una línea al día: lo que quieres recordar de hoy.
    line: Mapped[str | None] = mapped_column(Text)
    # Índices de las 3 prioridades del check-in de la mañana que ya están hechas.
    top_done: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class QuitStreak(Base):
    """Algo que has dejado (tabaco, azúcar, redes…): cuenta los días desde `since`."""

    __tablename__ = "quit_streaks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text)
    since: Mapped[date] = mapped_column(Date)
    # Mejor racha hasta ahora y cuántas veces has vuelto a empezar.
    best_days: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    resets: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    color: Mapped[str] = mapped_column(String(20), default="ochre")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WheelRating(Base):
    """Cómo puntúas las ocho áreas de tu vida (1-10) un día. Se guarda el historial para ver cómo cambia."""

    __tablename__ = "wheel_ratings"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    scores: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
