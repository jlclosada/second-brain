"""Lista de deseos.

Apuntas un producto con su enlace y su precio (o se lo dices a Jarvis) y:
- Si falta el nombre o el precio, se leen de la propia página (título, precio de las etiquetas de producto).
- Claude Haiku le pone una categoría; sin clave de API, unas reglas sencillas por palabras.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import re
import socket
import uuid
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from html import unescape
from html.parser import HTMLParser
from typing import Literal
from urllib.parse import urljoin, urlparse

import anthropic
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import WISH_CATEGORIES, WishItem
from app.services.classify import normalize

log = logging.getLogger(__name__)

WishCategory = Literal[
    "Tecnología", "Hogar", "Moda", "Deporte", "Libros", "Ocio y juegos", "Belleza y cuidado",
    "Cocina", "Viajes y experiencias", "Motor", "Otros",
]
assert set(WishCategory.__args__) == set(WISH_CATEGORIES)  # noqa: S101  las dos listas deben coincidir

FETCH_TIMEOUT = 6
FETCH_MAX_BYTES = 1_500_000
MAX_REDIRECTS = 4
# En los tests se sustituye por un httpx.MockTransport.
transport: httpx.BaseTransport | None = None


# ── Leer la página del producto ──


class PageInfo(BaseModel):
    title: str | None = None
    price: Decimal | None = None
    currency: str | None = None
    description: str | None = None


class _MetaParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self.ld: list[str] = []
        self._in_title = False
        self._in_ld = False

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if key and "content" in a:
                self.meta.setdefault(key, a["content"].strip())
        elif tag == "title":
            self._in_title = True
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in_ld = True
            self.ld.append("")

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "script":
            self._in_ld = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif self._in_ld:
            self.ld[-1] += data


def parse_price(value: str | float | int | Decimal | None) -> Decimal | None:
    """«1.299,99 €», «1,299.99», «49.9» o 49.9 → Decimal. None si no es un precio."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float, Decimal)):
        d = Decimal(str(value))
    else:
        s = re.sub(r"[^\d.,]", "", str(value)).strip(".,")
        if not s:
            return None
        if "." in s and "," in s:
            dec = "," if s.rfind(",") > s.rfind(".") else "."
            s = s.replace("." if dec == "," else ",", "").replace(dec, ".")
        else:
            sep = "." if "." in s else "," if "," in s else None
            if sep:
                head, _, tail = s.rpartition(sep)
                # Una sola vez y con 1 o 2 cifras detrás: decimales. Si no («1.299», «1,000,000»): miles.
                s = f"{head}.{tail}" if s.count(sep) == 1 and len(tail) in (1, 2) else s.replace(sep, "")
        try:
            d = Decimal(s)
        except InvalidOperation:
            return None
    if not d.is_finite() or d < 0 or d > Decimal("9999999999"):
        return None
    return d.quantize(Decimal("0.01"))


def _ld_product(blobs: list[str]) -> dict:
    def walk(node):
        if isinstance(node, list):
            for n in node:
                if (found := walk(n)) is not None:
                    return found
        elif isinstance(node, dict):
            kind = node.get("@type")
            kinds = kind if isinstance(kind, list) else [kind]
            if "Product" in kinds:
                return node
            for key in ("@graph", "mainEntity", "itemListElement"):
                if key in node and (found := walk(node[key])) is not None:
                    return found
        return None

    for blob in blobs:
        try:
            if (found := walk(json.loads(blob))) is not None:
                return found
        except (ValueError, RecursionError):
            continue
    return {}


def page_info(html: str) -> PageInfo:
    p = _MetaParser()
    try:
        p.feed(html)
    except Exception:  # noqa: BLE001  HTML roto: se usa lo que se haya leído
        pass
    m = p.meta
    product = _ld_product(p.ld)
    offers = product.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    title = product.get("name") or m.get("og:title") or m.get("twitter:title") or p.title
    price = (offers.get("price") or offers.get("lowPrice") or m.get("product:price:amount")
             or m.get("og:price:amount") or m.get("price"))
    currency = (offers.get("priceCurrency") or m.get("product:price:currency") or m.get("og:price:currency")
                or m.get("pricecurrency"))
    description = product.get("description") or m.get("og:description") or m.get("description")
    clean = lambda v: " ".join(unescape(str(v)).split())[:300] if v else None  # noqa: E731
    return PageInfo(title=clean(title), price=parse_price(price) if not isinstance(price, dict) else None,
                    currency=(str(currency).upper()[:3] if currency else None), description=clean(description))


def _public_host(host: str) -> bool:
    """Solo se visitan direcciones públicas: nada de localhost, la red de casa ni los servicios internos."""
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:
            return False
    return bool(infos)


def fetch_page(url: str) -> PageInfo:
    """Lee la página del producto. Si no se puede (bloqueo, tiempo, red), devuelve lo que haya: nada."""
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; Jarvis-SegundoCerebro/1.0)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "es-ES,es;q=0.9",
    }
    try:
        with httpx.Client(timeout=FETCH_TIMEOUT, follow_redirects=False, headers=headers, transport=transport) as client:
            for _ in range(MAX_REDIRECTS + 1):
                parts = urlparse(url)
                if parts.scheme not in ("http", "https") or not parts.hostname:
                    return PageInfo()
                if transport is None and not _public_host(parts.hostname):
                    return PageInfo()
                with client.stream("GET", url) as r:
                    if r.is_redirect and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if r.status_code >= 400 or "html" not in r.headers.get("content-type", "html"):
                        return PageInfo()
                    body = b""
                    for chunk in r.iter_bytes():
                        body += chunk
                        if len(body) >= FETCH_MAX_BYTES:
                            break
                    return page_info(body.decode(r.encoding or "utf-8", errors="replace"))
    except httpx.HTTPError as exc:
        log.info("No se pudo leer %s: %s", url, exc)
    return PageInfo()


def store_of(url: str | None) -> str | None:
    if not url:
        return None
    host = (urlparse(url).hostname or "").lower()
    return host.removeprefix("www.").removeprefix("m.") or None


# ── Categoría ──


class WishInfo(BaseModel):
    category: WishCategory
    title: str = Field(description="Nombre corto y claro del producto, sin la tienda ni frases de marketing. "
                                   "Máximo 8 palabras.")


SYSTEM_PROMPT = f"""Ordenas la lista de deseos de una persona: productos que le gustan o quiere comprarse.
Recibes lo que se sabe del producto (nombre, tienda, enlace, notas) y eliges su categoría entre:
{", ".join(WISH_CATEGORIES)}.
- Tecnología: móviles, ordenadores, gadgets, audio, consolas y accesorios electrónicos.
- Ocio y juegos: juegos de mesa, miniaturas, videojuegos, juguetes, música, cine, coleccionables.
- Viajes y experiencias: viajes, hoteles, entradas, cursos presenciales, restaurantes, regalos de experiencia.
- Cocina: utensilios, electrodomésticos de cocina, cafeteras, comida y bebida.
- Hogar: muebles, decoración, jardín, bricolaje y el resto de electrodomésticos.
Si no encaja en ninguna, Otros. El título: el producto tal cual, en su idioma, sin inventar nada."""

_RULES: dict[str, list[str]] = {
    "Tecnología": ["iphone", "movil", "smartphone", "portatil", "laptop", "macbook", "ipad", "tablet", "auricular",
                   "airpods", "monitor", "teclado", "raton", "camara", "smartwatch", "apple watch", "altavoz",
                   "ssd", "router", "televisor", "tv", "nintendo switch", "playstation", "xbox", "kindle", "dron",
                   "sony", "samsung", "apple", "xiaomi", "logitech", "bose", "garmin", "gopro", "anker"],
    # En un empate gana la primera: unas zapatillas de running son Deporte antes que Moda.
    "Deporte": ["running", "bicicleta", "gimnasio", "pesas", "mancuernas", "yoga", "padel", "tenis", "futbol",
                "esqui", "surf", "deportiv"],
    "Moda": ["camiseta", "camisa", "pantalon", "vaqueros", "chaqueta", "abrigo", "zapatillas", "zapatos", "botas",
             "vestido", "sudadera", "jersey", "gorra", "reloj", "gafas de sol", "mochila", "bolso", "cinturon"],
    "Libros": ["libro", "novela", "ebook", "comic", "manga", "tapa blanda", "tapa dura", "isbn"],
    "Ocio y juegos": ["juego de mesa", "warhammer", "lego", "videojuego", "puzzle", "miniatura", "funko",
                      "vinilo", "coleccion"],
    "Belleza y cuidado": ["perfume", "colonia", "crema", "serum", "champu", "afeitadora", "maquillaje", "cosmetic"],
    "Cocina": ["cafetera", "sarten", "olla", "cuchillo", "freidora", "batidora", "thermomix", "vino", "cafe"],
    "Hogar": ["sofa", "silla", "mesa", "lampara", "estanteria", "colchon", "almohada", "alfombra", "aspiradora",
              "roomba", "planta", "ikea", "decoracion", "cortina", "taladro"],
    "Viajes y experiencias": ["viaje", "vuelo", "hotel", "escapada", "entradas", "concierto", "experiencia",
                              "maleta", "booking", "airbnb"],
    "Motor": ["coche", "moto", "casco", "neumatic", "llantas", "dashcam", "salpicadero"],
}


def classify_with_rules(text: str) -> str:
    norm = normalize(text)
    scores = {cat: sum(1 for k in kws if re.search(rf"\b{re.escape(k)}", norm)) for cat, kws in _RULES.items()}
    best = max(scores, key=scores.get)
    return best if scores[best] else "Otros"


def classify(title: str, url: str | None, notes: str = "", description: str | None = None) -> tuple[str, str | None, str]:
    """(categoría, título propuesto por Claude o None, origen: ai | rules)."""
    text = "\n".join(x for x in (title, store_of(url), url, description, notes) if x)
    settings = get_settings()
    if settings.anthropic_api_key:
        try:
            client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
            response = client.messages.parse(
                model=settings.classify_model,
                max_tokens=400,
                system=SYSTEM_PROMPT,
                messages=[{"role": "user", "content": f"<producto>\n{text[:3000]}\n</producto>"}],
                output_format=WishInfo,
            )
            if response.parsed_output is not None:
                return response.parsed_output.category, response.parsed_output.title.strip() or None, "ai"
        except anthropic.APIError as exc:
            log.warning("Categoría del deseo con Claude fallida, se usan reglas: %s", exc)
    return classify_with_rules(text), None, "rules"


# ── Altas, cambios y lectura ──


def _title_from_url(url: str) -> str:
    path = urlparse(url).path.strip("/").split("/")
    slug = max(path, key=len) if path and any(path) else ""
    words = re.sub(r"[-_+]+", " ", re.sub(r"\.\w{2,5}$", "", slug)).strip()
    if len(re.sub(r"[\W\d]", "", words)) > 4:
        return words[:120].capitalize()
    return store_of(url) or "Producto"


def add(db: Session, *, url: str | None = None, title: str | None = None, price: Decimal | float | str | None = None,
        currency: str | None = None, notes: str = "", priority: int = 2, category: str | None = None,
        fetch: bool = True) -> WishItem:
    url = (url or "").strip() or None
    title = (title or "").strip() or None
    if not url and not title:
        raise ValueError("Pon al menos el enlace o el nombre del producto")
    price = parse_price(price) if price is not None else None
    page = fetch_page(url) if url and fetch and (not title or price is None) else PageInfo()
    if price is None:
        price = page.price
    guessed_title = title or page.title or (_title_from_url(url) if url else "Producto")
    source = "manual"
    if category not in WISH_CATEGORIES:
        category, ai_title, source = classify(guessed_title, url, notes, page.description)
        # Claude limpia el título de la página («Comprar X | Tienda»), nunca el que has escrito tú.
        if ai_title and not title:
            guessed_title = ai_title
    item = WishItem(
        title=guessed_title[:300], url=url, store=store_of(url), price=price,
        currency=(currency or page.currency or "EUR").upper()[:3], category=category, category_source=source,
        priority=max(1, min(3, int(priority or 2))), notes=(notes or "").strip(),
    )
    db.add(item)
    db.commit()
    return item


def reclassify(db: Session, item: WishItem) -> WishItem:
    item.category, _, item.category_source = classify(item.title, item.url, item.notes)
    db.commit()
    return item


def now() -> datetime:
    return datetime.now(UTC)


def set_purchased(db: Session, item: WishItem, purchased: bool) -> WishItem:
    item.purchased_at = (item.purchased_at or now()) if purchased else None
    db.commit()
    return item


def item_out(i: WishItem) -> dict:
    return {
        "id": i.id, "title": i.title, "url": i.url, "store": i.store,
        "price": float(i.price) if i.price is not None else None, "currency": i.currency,
        "category": i.category, "category_source": i.category_source, "priority": i.priority, "notes": i.notes,
        "purchased": i.purchased_at is not None, "purchased_at": i.purchased_at, "created_at": i.created_at,
    }


def items(db: Session) -> list[WishItem]:
    return list(db.scalars(select(WishItem).order_by(WishItem.created_at.desc())))


def overview(db: Session) -> dict:
    rows = items(db)
    pending = [i for i in rows if i.purchased_at is None]
    by_cat: dict[str, dict] = {}
    for i in pending:
        c = by_cat.setdefault(i.category, {"category": i.category, "count": 0, "total": 0.0})
        c["count"] += 1
        c["total"] += float(i.price or 0)
    return {
        "categories": list(WISH_CATEGORIES),
        "items": [item_out(i) for i in rows],
        # Primero donde más dinero se te va.
        "by_category": sorted(by_cat.values(), key=lambda c: (-c["total"], -c["count"], c["category"])),
        "pending": len(pending),
        "pending_total": round(sum(float(i.price or 0) for i in pending), 2),
        "purchased": len(rows) - len(pending),
    }


def find(db: Session, text: str) -> WishItem | None:
    """Un deseo por su id o por (parte de) su nombre; el pendiente más reciente si hay varios."""
    try:
        return db.get(WishItem, uuid.UUID(text))
    except ValueError:
        pass
    needle = normalize(text.strip())
    rows = sorted(items(db), key=lambda i: (i.purchased_at is not None, -i.created_at.timestamp()))
    return next((i for i in rows if needle and needle in normalize(i.title)), None)
