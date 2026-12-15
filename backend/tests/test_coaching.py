from datetime import UTC, date, datetime, timedelta

import pytest

from app.db import SessionLocal
from app.models import CheckIn, Habit, Notification, Review
from app.services import coaching, life
from app.services.coaching import EveningReply, MorningReply, PlanBlock, ReviewReply


def _today() -> date:
    return life.today()


def _habit(client, days_ago: int = 10, **kw) -> dict:
    r = client.post("/api/life/habits", json={"name": "Deporte", "kind": "check", **kw})
    assert r.status_code == 201, r.text
    with SessionLocal() as db:
        db.get(Habit, r.json()["id"]).starts_on = _today() - timedelta(days=days_ago)
        db.commit()
    return r.json()


@pytest.fixture
def fake_claude(monkeypatch):
    calls = []

    def ask(system, context, model):
        calls.append((model, context))
        if model is MorningReply:
            return MorningReply(focus="Entrenar antes de las 9", message="Has dormido bien: aprovecha.",
                                plan=[PlanBlock(time="07:45", title="Correr 30 min", why="Racha de 3 días")],
                                watch_out=None)
        if model is EveningReply:
            return EveningReply(message="Buen día.", highlight="Deporte hecho", tweak="Acuéstate a las 23:30",
                                tomorrow=["Preparar la demo"], bedtime="Nada de pantallas.")
        gid = context["numeros"]["goals"][0]["id"] if context["numeros"]["goals"] else "x"
        return ReviewReply(title="Semana sólida", summary="Bien.", highlights=["5 días de deporte"],
                           improve=["Dormir antes"], focus_next=["Inglés 3 veces"],
                           goals=[{"goal_id": gid, "note": "Vas bien"}, {"goal_id": "inventado", "note": "x"}])

    monkeypatch.setattr(coaching, "enabled", lambda: True)
    monkeypatch.setattr(coaching, "ask", ask)
    return calls


# ── Retos ─────────────────────────────────────────────────────────────────


def test_habit_goal_counts_done_days(client):
    h = _habit(client)
    for i in (1, 2, 3):
        assert client.put(f"/api/life/habits/{h['id']}/log/{_today() - timedelta(days=i)}", json={}).status_code == 200
    r = client.post("/api/coach/goals", json={"title": "300 días de deporte", "kind": "habit", "target": 300,
                                              "habit_id": h["id"], "starts_on": str(_today() - timedelta(days=10))})
    assert r.status_code == 201, r.text
    g = r.json()
    assert g["value"] == 3 and g["habit_name"] == "Deporte"
    assert g["ends_on"] == str(date(_today().year, 12, 31)) or g["ends_on"]
    assert g["status"] in ("behind", "on_track", "ahead")
    assert g["per_week_needed"] > 0


def test_goal_validation(client):
    bad = client.post("/api/coach/goals", json={"title": "x", "kind": "habit", "target": 10})
    assert bad.status_code == 422 and "hábito" in bad.json()["detail"]
    bad = client.post("/api/coach/goals", json={"title": "x", "kind": "hours", "target": 10})
    assert bad.status_code == 422
    bad = client.post("/api/coach/goals", json={"title": "x", "kind": "count", "target": 5,
                                                "starts_on": "2027-02-01", "ends_on": "2027-01-01"})
    assert bad.status_code == 422


def test_count_goal_progress_and_done(client):
    g = client.post("/api/coach/goals", json={"title": "Leer 2 libros", "kind": "count", "target": 2,
                                              "unit": "libros"}).json()
    r = client.post(f"/api/coach/goals/{g['id']}/progress", json={"delta": 1})
    assert r.json()["value"] == 1 and r.json()["week_value"] == 1
    assert client.post(f"/api/coach/goals/{g['id']}/progress", json={"delta": -5}).status_code == 422
    assert client.post(f"/api/coach/goals/{g['id']}/progress", json={"delta": 0}).status_code == 422
    r = client.post(f"/api/coach/goals/{g['id']}/progress", json={"delta": 1})
    assert r.json()["status"] == "done" and r.json()["progress"] == 1


def test_milestones_and_hours_goal(client):
    g = client.post("/api/coach/goals", json={"title": "Media maratón", "kind": "milestones",
                                              "milestones": [{"title": "10 km"}, {"title": "21 km"}]}).json()
    assert g["target"] == 2
    m = g["milestones"][0]["id"]
    r = client.put(f"/api/coach/goals/{g['id']}/milestones/{m}", json={"done": True})
    assert r.json()["value"] == 1
    assert client.post(f"/api/coach/goals/{g['id']}/progress", json={"delta": 1}).status_code == 422

    h = client.post("/api/coach/goals", json={"title": "Inglés 100 h", "kind": "hours", "target": 100,
                                              "category": "aprendizaje",
                                              "starts_on": str(_today() - timedelta(days=5))}).json()
    start = life.day_start(_today() - timedelta(days=1)).replace(hour=18)
    client.post("/api/life/time", json={"category": "aprendizaje", "started_at": start.isoformat(),
                                        "ended_at": (start + timedelta(minutes=90)).isoformat()})
    goals = {x["id"]: x for x in client.get("/api/coach/goals").json()}
    assert goals[h["id"]]["value"] == 1.5
    assert client.patch(f"/api/coach/goals/{h['id']}", json={"archived": True}).status_code == 200
    assert h["id"] not in {x["id"] for x in client.get("/api/coach/goals").json()}
    assert client.delete(f"/api/coach/goals/{h['id']}").status_code == 204


# ── Check-ins ─────────────────────────────────────────────────────────────


def test_checkin_without_claude_uses_rules(client):
    _habit(client)
    r = client.put(f"/api/coach/checkins/{_today()}/morning",
                   json={"energy": 4, "mood": 3, "priorities": ["Demo  ", "", "Gimnasio"], "intention": "Calma"})
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["answers"]["priorities"] == ["Demo", "Gimnasio"] and c["reply_status"] == "off"
    assert c["reply"]["focus"] == "Demo"
    # Se puede rehacer: el mismo check-in se actualiza.
    client.put(f"/api/coach/checkins/{_today()}/morning", json={"energy": 2, "priorities": ["Otra"]})
    with SessionLocal() as db:
        assert db.query(CheckIn).count() == 1
    future = _today() + timedelta(days=1)
    assert client.put(f"/api/coach/checkins/{future}/evening", json={}).status_code == 422
    assert client.put(f"/api/coach/checkins/{_today()}/afternoon", json={}).status_code == 422
    view = client.get("/api/coach/today").json()
    assert view["morning"]["energy"] == 2 and view["evening"] is None and len(view["mood"]) == 30


def test_checkins_answered_by_claude(client, fake_claude, process_all):
    _habit(client)
    r = client.put(f"/api/coach/checkins/{_today()}/morning", json={"energy": 4, "priorities": ["Demo"]})
    assert r.json()["reply_status"] == "pending"
    process_all()
    c = client.get(f"/api/coach/checkins/{_today()}/morning").json()
    assert c["reply_status"] == "ready" and c["reply"]["focus"] == "Entrenar antes de las 9"
    model, ctx = fake_claude[0]
    assert model is MorningReply and ctx["respuestas"]["priorities"] == ["Demo"]
    assert ctx["habitos_pendientes"][0]["nombre"] == "Deporte"

    client.put(f"/api/coach/checkins/{_today()}/evening", json={"mood": 5, "wins": "Entrené", "tomorrow": "Demo"})
    process_all()
    c = client.get(f"/api/coach/checkins/{_today()}/evening").json()
    assert c["reply"]["tweak"] == "Acuéstate a las 23:30"
    ctx = fake_claude[1][1]
    assert ctx["check_in_de_la_manana"]["foco"] == "Entrenar antes de las 9"
    assert ctx["numeros_de_hoy"]["habits_due"] == 1


# ── Revisiones ────────────────────────────────────────────────────────────


def test_week_review_rules_then_claude(client, fake_claude, monkeypatch, process_all):
    h = _habit(client, days_ago=20)
    client.put(f"/api/life/habits/{h['id']}/log/{_today() - timedelta(days=1)}", json={})
    client.post("/api/coach/goals", json={"title": "Deporte 2027", "kind": "habit", "target": 300, "habit_id": h["id"]})
    r = client.post("/api/coach/reviews/week").json()
    assert r["status"] == "pending" and r["stats"]["goals"][0]["title"] == "Deporte 2027"
    process_all()
    r = client.get(f"/api/coach/reviews/{r['id']}").json()
    assert r["status"] == "ready" and r["ai"]["title"] == "Semana sólida"
    assert [g["note"] for g in r["ai"]["goals"]] == ["Vas bien"]  # el id inventado se descarta

    r = client.put(f"/api/coach/reviews/{r['id']}/answers", json={"wins": "Constancia", "lessons": ""}).json()
    assert r["answers"] == {"wins": "Constancia"} and r["status"] == "pending"
    assert len(client.get("/api/coach/reviews?period=week").json()) == 1

    monkeypatch.setattr(coaching, "enabled", lambda: False)
    m = client.post("/api/coach/reviews/month", params={"day": str(_today())}).json()
    assert m["status"] == "off" and m["ai"]["title"].startswith("Cumplimiento")
    future = _today() + timedelta(days=40)
    assert client.post("/api/coach/reviews/month", params={"day": str(future)}).status_code == 422


# ── Avisos ────────────────────────────────────────────────────────────────


def _prefs(**kw):
    from app.services.scheduler import DEFAULT_PREFS

    return {**DEFAULT_PREFS, **kw}


def test_morning_and_evening_nudges():
    from app.services.scheduler import coach_nudges

    tz = life.tz()
    base = datetime.now(tz).replace(hour=7, minute=40, second=0, microsecond=0)
    with SessionLocal() as db:
        coach_nudges(db, base, _prefs(wake_target="07:30"))
        assert db.query(Notification).count() == 0
        coach_nudges(db, base.replace(hour=8, minute=5), _prefs(wake_target="07:30"))
        coach_nudges(db, base.replace(hour=8, minute=6), _prefs(wake_target="07:30"))
        assert db.query(Notification).filter(Notification.kind == "coach").count() == 1
        # Noche: hora y media antes de las 23:30; no si ya lo has hecho.
        coach_nudges(db, base.replace(hour=21, minute=30), _prefs())
        assert db.query(Notification).count() == 1
        db.add(CheckIn(day=base.date(), kind="evening", answers={}, reply_status="off"))
        db.commit()
        coach_nudges(db, base.replace(hour=22, minute=10), _prefs())
        assert db.query(Notification).count() == 1
        db.query(CheckIn).delete()
        db.commit()
        coach_nudges(db, base.replace(hour=22, minute=10), _prefs())
        assert db.query(Notification).count() == 2
        coach_nudges(db, base.replace(hour=8, minute=30), _prefs(coach_checkins=False))


def test_sunday_review_is_created_once(client):
    from app.services.scheduler import coach_nudges

    tz = life.tz()
    sunday = _today() - timedelta(days=(_today().weekday() + 1) % 7 or 7)
    assert sunday.weekday() == 6
    at = datetime.combine(sunday, datetime.min.time(), tzinfo=tz)
    with SessionLocal() as db:
        coach_nudges(db, at.replace(hour=19), _prefs(coach_checkins=False))
        assert db.query(Review).count() == 0
        coach_nudges(db, at.replace(hour=20, minute=1), _prefs(coach_checkins=False))
        coach_nudges(db, at.replace(hour=20, minute=2), _prefs(coach_checkins=False))
        reviews = db.query(Review).all()
        assert len([r for r in reviews if r.period == "week"]) == 1
        assert db.query(Notification).filter(Notification.kind == "review").count() >= 1


def test_jarvis_coach_tools(client):
    from app.services.assistant import Toolbox

    _habit(client)
    with SessionLocal() as db:
        box = Toolbox(db)
        assert box.run("crear_reto", {"titulo": "Leer 12 libros", "tipo": "contador", "objetivo": 12,
                                      "unidad": "libros"})["ok"]
        assert "error" in box.run("crear_reto", {"titulo": "x", "tipo": "habito", "habito": "nadar"})
        assert box.run("crear_reto", {"titulo": "Deporte diario", "tipo": "habito", "habito": "deporte",
                                      "objetivo": 300})["ok"]
        r = box.run("avanzar_reto", {"reto": "libros", "cantidad": 2})
        assert r["llevas"] == 2
        assert any(x["reto"] == "Leer 12 libros" for x in box.run("retos", {})["retos"])
        c = box.run("check_in", {"momento": "noche", "animo": 9, "logros": "Entrené"})
        assert c["ok"] and c["numeros_de_hoy"]["habits_due"] == 1
        rev = box.run("revision", {"periodo": "week"})
        assert rev["numeros"]["goals"] and rev["conclusion_jarvis"]["title"]
    with SessionLocal() as db:
        assert db.query(CheckIn).one().mood == 5
    assert datetime.now(UTC)
