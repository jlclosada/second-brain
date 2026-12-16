from datetime import timedelta

import pytest

from app.services import coaching, life, panel
from app.services.capture import CaptureParse


def _today():
    return life.today()


def test_today_empty_has_ring_and_targets(client):
    r = client.get("/api/panel/today")
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["progress"] == 0
    assert v["water"] == {"value": 0, "target": 8}
    assert v["move"]["target"] == 30
    assert len(v["sleep"]["nights"]) == 7
    assert v["days_left_year"] >= 1
    assert v["list"]["count"] == 0


def test_water_move_pages_line_fill_the_ring(client):
    day = _today().isoformat()
    client.put("/api/panel/settings", json={"reading_book": "Hábitos atómicos", "reading_target": 10})
    r = client.patch(f"/api/panel/day/{day}", json={"water_delta": 1})
    r = client.patch(f"/api/panel/day/{day}", json={"water_delta": 3, "move_minutes_delta": 15, "pages": 10,
                                                    "line": "  Buen día  "})
    v = r.json()
    assert v["water"]["value"] == 4
    assert v["move"]["value"] == 15
    assert v["reading"] == {"book": "Hábitos atómicos", "pages": 10, "target": 10, "streak": 1}
    assert v["line"] == "Buen día"
    # agua 4/8, movimiento 15/30, lectura 10/10 → (0.5 + 0.5 + 1) / 3
    assert v["progress"] == pytest.approx(0.667, abs=0.001)
    # Restar nunca baja de cero.
    assert client.patch(f"/api/panel/day/{day}", json={"water_delta": -9}).json()["water"]["value"] == 0
    future = (_today() + timedelta(days=1)).isoformat()
    assert client.patch(f"/api/panel/day/{future}", json={"water": 1}).status_code == 422


def test_top3_uses_morning_checkin(client):
    day = _today().isoformat()
    v = client.put(f"/api/panel/day/{day}/top3", json={"priorities": ["Propuesta", " ", "Llamar al banco"]}).json()
    assert v["top3"] == {"items": ["Propuesta", "Llamar al banco"], "done": []}
    v = client.patch(f"/api/panel/day/{day}", json={"top_done": [0]}).json()
    assert v["top3"]["done"] == [0]
    assert v["parts"]["top3"] == 0.5
    c = client.get(f"/api/coach/checkins/{day}/morning").json()
    assert c["answers"]["priorities"] == ["Propuesta", "Llamar al banco"]
    # El check rápido conserva las prioridades.
    v = client.put(f"/api/panel/day/{day}/check", json={"energy": 4, "mood": 5}).json()
    assert v["checkin"]["energy"] == 4 and v["checkin"]["mood"] == 5
    assert v["top3"]["items"] == ["Propuesta", "Llamar al banco"]


def test_sleep_logs_night_and_updates_it(client):
    day = (_today() - timedelta(days=1)).isoformat()
    v = client.put(f"/api/panel/day/{day}/sleep", json={"hours": 7.5}).json()
    assert v["sleep"]["nights"][-1]["hours"] == 7.5
    v = client.put(f"/api/panel/day/{day}/sleep", json={"hours": 6}).json()
    assert v["sleep"]["nights"][-1]["hours"] == 6
    assert v["sleep"]["average"] == 6


def test_quit_streaks(client):
    since = (_today() - timedelta(days=12)).isoformat()
    q = client.post("/api/panel/quits", json={"name": "Tabaco", "since": since}).json()
    assert q["days"] == 12
    q = client.post(f"/api/panel/quits/{q['id']}/reset").json()
    assert q["days"] == 0 and q["best_days"] == 12 and q["resets"] == 1
    assert client.get("/api/panel/today").json()["quits"][0]["name"] == "Tabaco"
    assert client.patch(f"/api/panel/quits/{q['id']}", json={"archived": True}).json()["archived"]
    assert client.get("/api/panel/quits").json() == []


def test_wheel_rating_and_rules_advice(client):
    w = client.put("/api/panel/wheel", json={"scores": {"cuerpo": 6, "ocio": 4, "trabajo": 8}}).json()
    assert w["lowest"] == "ocio"
    assert w["average"] == 6
    assert client.put("/api/panel/wheel", json={"scores": {"nada": 3}}).status_code == 422
    advice = client.post("/api/panel/wheel/advice").json()
    assert advice["area"] == "ocio" and advice["by"] == "reglas" and len(advice["actions"]) == 3


def test_dump_without_claude_sorts_by_rules(client):
    r = client.post("/api/panel/dump", json={"text": "dentista el martes a las 16\ncomprar flores\nnota: idea viaje"})
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    kinds = [(i["kind"], i["bucket"]) for i in items]
    assert kinds[0] == ("event", "semana") or kinds[0] == ("event", "hoy")
    assert kinds[1] == ("task", "lista")
    assert kinds[2] == ("note", "notas")
    v = client.get("/api/panel/today").json()
    assert v["list"]["count"] == 1


def test_dump_with_claude(client, monkeypatch):
    today = _today()

    def fake(text, now):
        return panel.DumpParse(items=[
            CaptureParse(kind="task", title="Llamar al banco", date=today.isoformat()),
            CaptureParse(kind="task", title="Comprar regalo"),
        ])

    monkeypatch.setattr(coaching, "enabled", lambda: True)
    monkeypatch.setattr(panel, "_ask_dump", fake)
    out = client.post("/api/panel/dump", json={"text": "llamar al banco hoy y comprar regalo"}).json()
    assert out["parsed_by"] == "claude"
    assert [i["bucket"] for i in out["items"]] == ["hoy", "lista"]
    plan = client.get("/api/panel/today").json()["plan"]
    assert any(p["title"] == "Llamar al banco" for p in plan)


def test_week_and_year(client):
    day = _today().isoformat()
    client.patch(f"/api/panel/day/{day}", json={"water": 8})
    w = client.get("/api/panel/week").json()
    assert len(w["days"]) == 7
    y = client.get(f"/api/panel/year/{_today().year}").json()
    assert y["logged"] == 1
    assert next(d for d in y["days"] if d["date"] == day)["score"] == 1


def test_theme_and_settings_in_prefs(client):
    theme = {"preset": "brasa", "accent": "#ff5a1f", "background": "#0b0807", "card": "#1a1310", "glow": "#ff5a1f",
             "glass": 0.6, "radius": 22}
    assert client.put("/api/panel/theme", json=theme).status_code == 200
    assert client.get("/api/auth/me").json()["prefs"]["theme"]["accent"] == "#ff5a1f"
    assert client.put("/api/panel/theme", json={**theme, "accent": "red"}).status_code == 422
    assert client.delete("/api/panel/theme").status_code == 204
    assert "theme" not in client.get("/api/auth/me").json()["prefs"]
    s = client.put("/api/panel/settings", json={"word": "  Constancia   diaria ", "water_target": 10}).json()
    assert s["word"] == "Constancia diaria" and s["water_target"] == 10


def test_claude_steps_and_year_plan(client, monkeypatch):
    goal = client.post("/api/coach/goals", json={"title": "Media maratón", "kind": "milestones",
                                                 "milestones": [{"title": "10 km"}]}).json()
    assert client.post(f"/api/panel/goals/{goal['id']}/steps").status_code == 409

    def fake(system, context, model):
        if model is panel.StepPlan:
            assert context["objetivo"]["titulo"] == "Media maratón"
            return panel.StepPlan(steps=["Correr 5 km", "Correr 10 km", "Correr 15 km", "Carrera"])
        return panel.YearPlan(word="Constancia", message="Poco a poco.", goals=[
            panel.GoalIdea(title="Leer 12 libros", area="Crecimiento", why="Aprender", steps=["Elegir lista"])])

    monkeypatch.setattr(coaching, "enabled", lambda: True)
    monkeypatch.setattr(panel, "_ask", fake)
    steps = client.post(f"/api/panel/goals/{goal['id']}/steps").json()["steps"]
    assert steps[0] == "Correr 5 km"
    plan = client.post("/api/panel/plan-year").json()
    assert plan["goals"][0]["area"] == "crecimiento"


def test_rules_understand_abbreviated_weekdays():
    from datetime import datetime

    from app.services.when import parse

    now = datetime(2026, 12, 16, 21, 0)  # miércoles
    w = parse("dentista mar 16h", now)
    assert (w.day.isoformat(), w.at.hour, w.rest) == ("2026-12-22", 16, "dentista")
    w = parse("gimnasio lun mié vie 7h", now)
    assert (w.day.isoformat(), w.rest) == ("2026-12-21", "gimnasio")
    # Sin hora, «mar» no es martes.
    assert parse("comprar mar", now).day is None


def test_range_and_layout(client):
    today = _today()
    r = client.get(f"/api/panel/range?start={today.isoformat()}&end={(today + timedelta(days=41)).isoformat()}")
    assert r.status_code == 200 and len(r.json()["days"]) == 42
    assert client.get(f"/api/panel/range?start={today.isoformat()}&end={(today + timedelta(days=60)).isoformat()}").status_code == 422
    cards = [{"id": "jarvis", "span": 8, "rows": 1}, {"id": "agua", "span": 2, "hidden": True}]
    assert client.put("/api/panel/layout/hoy", json={"cards": cards}).status_code == 200
    saved = client.get("/api/auth/me").json()["prefs"]["panel_layout"]["hoy"]
    assert saved[1] == {"id": "agua", "span": 2, "rows": 1, "hidden": True}
    assert client.put("/api/panel/layout/hoy", json={"cards": [{"id": "x", "span": 20}]}).status_code == 422
    assert client.put("/api/panel/layout/otra", json={"cards": []}).status_code == 422
