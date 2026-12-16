"""Lista de deseos de productos."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import WISH_CATEGORIES, WishlistItem
from app.security import require_user
from app.services import jobs, wishlist

router = APIRouter(prefix="/api/wishlist", tags=["wishlist"], dependencies=[Depends(require_user)])

Price = Decimal | None


class WishIn(BaseModel):
    url: str | None = Field(default=None, max_length=2000)
    title: str | None = Field(default=None, max_length=300)
    price: Price = Field(default=None, ge=0, lt=10_000_000, decimal_places=2)
    currency: str = Field(default="EUR", pattern=r"^[A-Za-z]{3}$")
    target_price: Price = Field(default=None, ge=0, lt=10_000_000, decimal_places=2)
    priority: int = Field(default=2, ge=1, le=3)
    notes: str = Field(default="", max_length=4000)
    category: str | None = Field(default=None, max_length=40)


class WishUpdate(BaseModel):
    url: str | None = Field(default=None, max_length=2000)
    title: str | None = Field(default=None, min_length=1, max_length=300)
    price: Price = Field(default=None, ge=0, lt=10_000_000, decimal_places=2)
    currency: str | None = Field(default=None, pattern=r"^[A-Za-z]{3}$")
    target_price: Price = Field(default=None, ge=0, lt=10_000_000, decimal_places=2)
    priority: int | None = Field(default=None, ge=1, le=3)
    notes: str | None = Field(default=None, max_length=4000)
    category: str | None = Field(default=None, max_length=40)
    subcategory: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=10)
    status: Literal["wanted", "bought", "dropped"] | None = None
    bought_price: Price = Field(default=None, ge=0, lt=10_000_000, decimal_places=2)


def _get(db: Session, item_id: uuid.UUID) -> WishlistItem:
    item = db.get(WishlistItem, item_id)
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ese deseo no existe")
    return item


def _unprocessable(msg: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, msg)


@router.get("")
def overview(db: Session = Depends(get_db)):
    return wishlist.overview(db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create(body: WishIn, db: Session = Depends(get_db)):
    url = (body.url or "").strip() or None
    if body.category and body.category not in WISH_CATEGORIES:
        raise _unprocessable("Esa categoría no existe")
    if url:
        try:
            wishlist.check_url(url)
        except wishlist.FetchError as exc:
            raise _unprocessable(str(exc)) from exc
        if dup := wishlist.find_duplicate(db, wishlist.clean_url(url)):
            raise HTTPException(status.HTTP_409_CONFLICT, {"message": "Ya lo tenías en la lista", "id": str(dup.id)})
    try:
        item = wishlist.create(db, url=url, title=body.title, price=body.price, currency=body.currency,
                               priority=body.priority, notes=body.notes, target_price=body.target_price,
                               category=body.category)
    except (ValueError, wishlist.FetchError) as exc:
        raise _unprocessable(str(exc)) from exc
    return wishlist.item_out(item)


@router.get("/{item_id}")
def get(item_id: uuid.UUID, db: Session = Depends(get_db)):
    return wishlist.item_out(_get(db, item_id))


@router.patch("/{item_id}")
def update(item_id: uuid.UUID, body: WishUpdate, db: Session = Depends(get_db)):
    item = _get(db, item_id)
    data = body.model_dump(exclude_unset=True)
    if "url" in data:
        url = (data.pop("url") or "").strip() or None
        if url:
            try:
                wishlist.check_url(url)
            except wishlist.FetchError as exc:
                raise _unprocessable(str(exc)) from exc
            url = wishlist.clean_url(url)
        if url != item.url:
            item.url, item.store = url, wishlist.store_of(url)
            if url:
                item.enrich_status = "pending"
                jobs.enqueue(db, "wishlist_enrich", {"id": str(item.id), "keep_title": True})
    if "category" in data:
        cat = data.pop("category")
        if cat not in WISH_CATEGORIES:
            raise _unprocessable("Esa categoría no existe")
        item.category, item.category_source = cat, "manual"
    if "price" in data:
        item.price = data.pop("price")
        wishlist.record_price(item, item.price, "manual")
    if "tags" in data:
        item.tags = [t.strip().lower()[:30] for t in (data.pop("tags") or []) if t.strip()]
    if "status" in data:
        new = data.pop("status")
        if new == "bought" and item.status != "bought":
            item.bought_at, item.bought_price = datetime.now(UTC), item.price
        elif new != "bought":
            item.bought_at = item.bought_price = None
        item.status = new
    if "bought_price" in data:
        bought_price = data.pop("bought_price")
        if item.status == "bought":
            item.bought_price = bought_price
    for key, value in data.items():
        if isinstance(value, str):
            value = value.strip().upper() if key == "currency" else value.strip()
        if value is not None or key in ("target_price", "subcategory"):
            setattr(item, key, value or None if key == "subcategory" else value)
    db.commit()
    return wishlist.item_out(item)


@router.post("/{item_id}/refresh")
def refresh(item_id: uuid.UUID, db: Session = Depends(get_db)):
    """Vuelve a leer la tienda y a clasificar (no pisa lo que hayas cambiado tú)."""
    item = _get(db, item_id)
    item.enrich_status = "pending"
    item.enrich_error = None
    jobs.enqueue(db, "wishlist_enrich", {"id": str(item.id), "keep_title": True}, dedupe=True)
    db.commit()
    return wishlist.item_out(item)


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(item_id: uuid.UUID, db: Session = Depends(get_db)):
    item = _get(db, item_id)
    path = wishlist.image_file(item)
    db.delete(item)
    db.commit()
    if path:
        path.unlink(missing_ok=True)


@router.get("/{item_id}/image")
def image(item_id: uuid.UUID, db: Session = Depends(get_db)):
    path = wishlist.image_file(_get(db, item_id))
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sin foto")
    media = {v: k for k, v in wishlist.IMAGE_TYPES.items()}.get(path.suffix, "application/octet-stream")
    # La respuesta es de la API (no-store por defecto); la URL lleva versión, así que se puede cachear.
    return FileResponse(path, media_type=media, headers={"Cache-Control": "private, max-age=604800, immutable",
                                                         "Content-Security-Policy": "default-src 'none'; sandbox"})
