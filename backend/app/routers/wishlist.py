"""Lista de deseos."""

import uuid
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, BeforeValidator, Field, HttpUrl
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import WishItem
from app.security import require_user
from app.services import wishlist
from app.services.wishlist import WishCategory


def _price(value):
    """Acepta 49.9, «49,90 €» o «1.299»; None lo deja vacío."""
    if value is None or value == "":
        return None
    parsed = wishlist.parse_price(value)
    if parsed is None:
        raise ValueError("Ese precio no es válido")
    return parsed


Price = Annotated[Decimal | None, BeforeValidator(_price)]

router = APIRouter(prefix="/api/wishlist", tags=["wishlist"], dependencies=[Depends(require_user)])


class WishIn(BaseModel):
    url: HttpUrl | None = None
    title: str | None = Field(default=None, max_length=300)
    price: Price = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    notes: str = Field(default="", max_length=4000)
    priority: Literal[1, 2, 3] = 2
    category: WishCategory | None = None


class WishUpdate(BaseModel):
    url: HttpUrl | None = None
    title: str | None = Field(default=None, min_length=1, max_length=300)
    price: Price = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    notes: str | None = Field(default=None, max_length=4000)
    priority: Literal[1, 2, 3] | None = None
    category: WishCategory | None = None
    purchased: bool | None = None


def _get(db: Session, item_id: uuid.UUID) -> WishItem:
    item = db.get(WishItem, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Deseo no encontrado")
    return item


@router.get("")
def overview(db: Session = Depends(get_db)):
    return wishlist.overview(db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create(body: WishIn, db: Session = Depends(get_db)):
    try:
        item = wishlist.add(db, url=str(body.url) if body.url else None, title=body.title, price=body.price,
                            currency=body.currency, notes=body.notes, priority=body.priority, category=body.category)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return wishlist.item_out(item)


@router.patch("/{item_id}")
def update(item_id: uuid.UUID, body: WishUpdate, db: Session = Depends(get_db)):
    item = _get(db, item_id)
    data = body.model_dump(exclude_unset=True)
    if "purchased" in data:
        item.purchased_at = None if not data.pop("purchased") else (item.purchased_at or wishlist.now())
    if "url" in data:
        item.url = str(data.pop("url")) if body.url else None
        item.store = wishlist.store_of(item.url)
    if "category" in data:
        category = data.pop("category")
        if category:
            item.category, item.category_source = category, "manual"
    if "currency" in data and data["currency"]:
        data["currency"] = data["currency"].upper()
    for k, v in data.items():
        if v is not None or k == "price":
            setattr(item, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return wishlist.item_out(item)


@router.post("/{item_id}/reclassify")
def reclassify(item_id: uuid.UUID, db: Session = Depends(get_db)):
    return wishlist.item_out(wishlist.reclassify(db, _get(db, item_id)))


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(item_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_get(db, item_id))
    db.commit()
