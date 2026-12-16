"""Lista de deseos: productos que te gustan, con su enlace, su precio y una categoría que pone Claude."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, Numeric, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

WISH_CATEGORIES = (
    "Tecnología", "Hogar", "Moda", "Deporte", "Libros", "Ocio y juegos", "Belleza y cuidado",
    "Cocina", "Viajes y experiencias", "Motor", "Otros",
)


class WishItem(Base):
    __tablename__ = "wishlist_items"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    store: Mapped[str | None] = mapped_column(String(120))
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3), default="EUR")
    category: Mapped[str] = mapped_column(String(40), default="Otros", index=True)
    # Quién puso la categoría: "ai" (Claude), "rules" (sin clave) o "manual" (tú).
    category_source: Mapped[str] = mapped_column(String(10), default="rules")
    priority: Mapped[int] = mapped_column(SmallInteger, default=2)  # 1 algún día, 2 me gusta, 3 lo quiero ya
    notes: Mapped[str] = mapped_column(Text, default="")
    purchased_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
