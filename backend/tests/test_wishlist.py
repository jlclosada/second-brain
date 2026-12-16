from decimal import Decimal

import httpx
import pytest

from app.db import SessionLocal
from app.services import wishlist
from app.services.assistant import Toolbox

PRODUCT_PAGE = """<html><head><title>Comprar Auriculares Sony WH-1000XM6 | Tienda</title>
<meta property="og:title" content="Sony WH-1000XM6 auriculares inalámbricos">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product",
"name":"Sony WH-1000XM6","offers":{"@type":"Offer","price":"399.00","priceCurrency":"EUR"}}]}</script>
</head><body></body></html>"""


@pytest.fixture
def fake_web(monkeypatch):
    seen = []

    def handler(request: httpx.Request):
        seen.append(str(request.url))
        if request.url.path == "/redir":
            return httpx.Response(302, headers={"location": "/producto"})
        if request.url.path == "/producto":
            return httpx.Response(200, text=PRODUCT_PAGE, headers={"content-type": "text/html; charset=utf-8"})
        return httpx.Response(404)

    monkeypatch.setattr(wishlist, "transport", httpx.MockTransport(handler))
    return seen


@pytest.mark.parametrize("raw, expected", [
    ("1.299,99 €", "1299.99"), ("1,299.99", "1299.99"), ("49,9", "49.90"), ("1.299", "1299.00"),
    ("399.00", "399.00"), (25, "25.00"), ("gratis", None), ("", None), (float("nan"), None),
])
def test_parse_price(raw, expected):
    got = wishlist.parse_price(raw)
    assert (str(got) if got is not None else None) == expected


def test_page_info_reads_product_and_price():
    info = wishlist.page_info(PRODUCT_PAGE)
    assert info.title == "Sony WH-1000XM6"
    assert info.price == Decimal("399.00") and info.currency == "EUR"


def test_rules_category():
    assert wishlist.classify_with_rules("Zapatillas de running Nike") == "Deporte"
    assert wishlist.classify_with_rules("Chaqueta vaquera") == "Moda"
    assert wishlist.classify_with_rules("Cafetera espresso De'Longhi") == "Cocina"
    assert wishlist.classify_with_rules("Libro Dune tapa dura") == "Libros"
    assert wishlist.classify_with_rules("Algo rarísimo") == "Otros"


def test_link_and_price_fill_the_rest(client, fake_web):
    r = client.post("/api/wishlist", json={"url": "https://tienda.example.com/redir"})
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["title"] == "Sony WH-1000XM6"
    assert item["price"] == 399.0 and item["currency"] == "EUR"
    assert item["store"] == "tienda.example.com"
    assert item["category"] == "Tecnología" and item["category_source"] == "rules"
    assert fake_web == ["https://tienda.example.com/redir", "https://tienda.example.com/producto"]


def test_my_title_and_price_win(client, fake_web):
    item = client.post("/api/wishlist", json={"url": "https://tienda.example.com/producto", "title": "Cascos Sony",
                                              "price": "350"}).json()
    assert item["title"] == "Cascos Sony" and item["price"] == 350.0
    assert fake_web == []  # con nombre y precio no hace falta leer la página


def test_claude_picks_category(client, monkeypatch):
    monkeypatch.setattr(wishlist, "classify", lambda *a, **k: ("Ocio y juegos", "Caja de inicio Warhammer", "ai"))
    item = client.post("/api/wishlist", json={"title": "warhammer starter", "price": 120}).json()
    assert item["category"] == "Ocio y juegos" and item["category_source"] == "ai"
    assert item["title"] == "warhammer starter"  # lo que escribes tú no se toca


def test_crud_and_overview(client):
    a = client.post("/api/wishlist", json={"title": "Sofá cama", "price": 600, "priority": 3}).json()
    b = client.post("/api/wishlist", json={"title": "Novela Dune", "price": 12.5}).json()
    assert client.post("/api/wishlist", json={}).status_code == 422

    r = client.patch(f"/api/wishlist/{b['id']}", json={"category": "Ocio y juegos", "price": None})
    assert r.json()["category"] == "Ocio y juegos" and r.json()["category_source"] == "manual" and r.json()["price"] is None
    assert client.patch(f"/api/wishlist/{a['id']}", json={"purchased": True}).json()["purchased"] is True

    o = client.get("/api/wishlist").json()
    assert o["pending"] == 1 and o["purchased"] == 1 and o["pending_total"] == 0
    assert o["by_category"] == [{"category": "Ocio y juegos", "count": 1, "total": 0.0}]
    assert client.delete(f"/api/wishlist/{a['id']}").status_code == 204
    assert len(client.get("/api/wishlist").json()["items"]) == 1


def test_private_addresses_are_not_fetched(monkeypatch):
    monkeypatch.setattr(wishlist, "transport", None)
    assert wishlist.fetch_page("http://127.0.0.1:8000/api/health") == wishlist.PageInfo()
    assert wishlist.fetch_page("http://localhost/") == wishlist.PageInfo()
    assert wishlist.fetch_page("file:///etc/passwd") == wishlist.PageInfo()


def test_jarvis_tools(client, fake_web):
    with SessionLocal() as db:
        tools = Toolbox(db)
        out = tools.run("apuntar_deseo", {"url": "https://tienda.example.com/producto", "prioridad": 3})
        assert out["ok"] and out["precio"] == 399.0 and out["categoria"] == "Tecnología"
        lista = tools.run("lista_deseos", {})
        assert lista["total_pendiente"] == 399.0 and lista["pendientes"][0]["prioridad"] == 3
        assert tools.run("marcar_deseo_comprado", {"deseo": "sony"})["ok"]
        assert tools.run("lista_deseos", {})["pendientes"] == []
        assert "error" in tools.run("marcar_deseo_comprado", {"deseo": "nada parecido"})
        assert "error" in tools.run("apuntar_deseo", {})


def test_price_as_text(client):
    assert client.post("/api/wishlist", json={"title": "Zapatillas", "price": "129,99 €"}).json()["price"] == 129.99
    assert client.post("/api/wishlist", json={"title": "Zapatillas", "price": "gratis"}).status_code == 422
