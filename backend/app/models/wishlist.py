"""Lista de deseos: productos que te gustan, con su enlace, su precio y la categoría que les pone Claude."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, Numeric, SmallInteger, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Categorías de producto. Claude elige una; tú la puedes cambiar.
WISH_CATEGORIES: dict[str, str] = {
    # nombre: color de la interfaz
    "Tecnología": "cobalt",
    "Hogar": "ochre",
    "Moda": "rose",
    "Deporte": "moss",
    "Libros": "plum",
    "Ocio y juegos": "violet",
    "Belleza y cuidado": "teal",
    "Viajes y experiencias": "cyan",
    "Motor": "clay",
    "Herramientas y bricolaje": "slate",
    "Alimentación y bebida": "ochre",
    "Bebé y niños": "rose",
    "Mascotas": "moss",
    "Otros": "slate",
}

WISH_STATUSES = ("wanted", "bought", "dropped")


class WishlistItem(Base):
    __tablename__ = "wishlist_items"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    url: Mapped[str | None] = mapped_column(Text)
    # Tienda (dominio sin www): amazon.es, decathlon.es…
    store: Mapped[str | None] = mapped_column(String(120), index=True)
    title: Mapped[str] = mapped_column(Text)
    brand: Mapped[str | None] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(40), default="Otros", index=True)
    # Más concreta que la categoría y libre: «Auriculares», «Zapatillas de running».
    subcategory: Mapped[str | None] = mapped_column(String(60))
    tags: Mapped[list] = mapped_column(JSONB, default=list)
    # Precio actual (el que diste o el último que se leyó de la tienda) y moneda ISO.
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3), default="EUR")
    # Si baja de aquí, Jarvis te avisa.
    target_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    # [{"at": iso, "price": float, "source": "manual"|"tienda"}]
    price_history: Mapped[list] = mapped_column(JSONB, default=list)
    # 1 capricho, 2 me gustaría, 3 lo quiero ya
    priority: Mapped[int] = mapped_column(SmallInteger, default=2)
    notes: Mapped[str] = mapped_column(Text, default="")
    # Foto del producto guardada en tu disco (data/files/wishlist/…), no enlazada a la tienda.
    image_path: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="wanted", index=True)  # wanted | bought | dropped
    # pending: leyendo la página y clasificando · ready · error (se puede reintentar)
    enrich_status: Mapped[str] = mapped_column(String(10), default="pending")
    enrich_error: Mapped[str | None] = mapped_column(Text)
    # Quién puso la categoría: ai (Claude), rules (sin clave) o manual (tú).
    category_source: Mapped[str] = mapped_column(String(10), default="rules")
    source: Mapped[str] = mapped_column(String(10), default="app")  # app | jarvis
    bought_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    bought_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
