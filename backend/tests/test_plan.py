from datetime import UTC, date, datetime, time, timedelta

from app.db import SessionLocal
from app.models import Notification
from app.services import life, planner


def _monday() -> date:
    d = life.today() + timedelta(days=7)
    return d - timedelta(days=d.weekday())


def _at(day: date, h: int, m: int = 0) -> datetime:
    return datetime.combine(day, time(h, m), tzinfo=life.tz())


def _event(client, title, start, end):
    r = client.post("/api/events", json={"title": title, "starts_at": start.isoformat(), "ends_at": end.isoformat()})
    assert r.status_code == 201, r.text


def test_gaps_split_by_events_and_work(client):
    day = _monday()
    _event(client, "Reunión", _at(day, 10), _at(day, 11))
    _event(client, "Comida", _at(day, 14), _at(day, 15))
    data = client.get(f"/api/plan/gaps?day={day}").json()
    spans = [(g["start"][11:16], g["end"][11:16], g["context"]) for g in data["gaps"]]
    assert spans == [
        ("07:30", "09:00", "free"),
        ("09:00", "09:55", "work"),
        ("11:05", "13:55", "work"),
        ("15:05", "18:00", "work"),
        ("18:00", "23:30", "free"),
    ]
    assert data["free_minutes"] == sum(g["minutes"] for g in data["gaps"])


def test_suggestions_prefer_pending_habit_at_its_moment(client):
    day = _monday()
    r = client.post("/api/life/habits", json={"name": "Deporte", "kind": "duration", "target": 45, "category": "deporte",
                                               "time_of_day": "morning"})
    habit = r.json()
    client.post("/api/life/habits", json={"name": "Estudiar", "kind": "duration", "target": 30, "category": "aprendizaje"})
    with SessionLocal() as db:
        from app.models import Habit
        for h in db.query(Habit):
            h.starts_on = day - timedelta(days=1)
        db.commit()
    data = client.get(f"/api/plan/gaps?day={day}").json()
    morning = data["gaps"][0]
    assert morning["context"] == "free"
    assert morning["suggestions"][0]["title"] == "Deporte"
    assert morning["suggestions"][0]["minutes"] == 45
    assert morning["suggestions"][0]["habit_id"] == habit["id"]
    work = data["gaps"][1]
    # En horario de trabajo no se propone deporte, sí estudiar.
    assert all(s["title"] != "Deporte" for s in work["suggestions"])
    assert any(s["title"] == "Estudiar" for s in work["suggestions"])


def test_overdue_task_suggested(client):
    day = _monday()
    client.post("/api/tasks", json={"title": "Enviar informe", "due_date": str(life.today() - timedelta(days=1)), "priority": 3})
    data = client.get(f"/api/plan/gaps?day={day}").json()
    assert any(s["title"] == "Enviar informe" and s["reason"] == "Vencida" for g in data["gaps"] for s in g["suggestions"])


def test_past_day_rejected_and_block_creates_event(client):
    assert client.get(f"/api/plan/gaps?day={life.today() - timedelta(days=1)}").status_code == 422
    day = _monday()
    r = client.post("/api/plan/block", json={"title": "Deporte", "starts_at": _at(day, 7, 30).isoformat(),
                                             "ends_at": _at(day, 8, 15).isoformat()})
    assert r.status_code == 201, r.text
    data = client.get(f"/api/plan/gaps?day={day}").json()
    assert data["gaps"][0]["start"][11:16] == "08:20"
    bad = {"title": "x", "starts_at": _at(day, 9).isoformat(), "ends_at": _at(day, 8).isoformat()}
    assert client.post("/api/plan/block", json=bad).status_code == 422


def test_gap_alert_once_when_gap_starts(client):
    from app.services.scheduler import gap_alerts

    day = _monday()
    _event(client, "Reunión", _at(day, 18), _at(day, 19))
    client.post("/api/life/habits", json={"name": "Leer", "kind": "duration", "target": 20})
    with SessionLocal() as db:
        from app.models import Habit
        for h in db.query(Habit):
            h.starts_on = day - timedelta(days=1)
        db.commit()
        p = {**planner.DEFAULT_PLAN_PREFS}
        # 19:06: acaba de empezar el hueco de después de la reunión (19:05).
        gap_alerts(db, _at(day, 19, 6).astimezone(UTC), p)
        gap_alerts(db, _at(day, 19, 8).astimezone(UTC), p)
        notes = db.query(Notification).all()
        assert len(notes) == 1
        assert "hasta las 23:30" in notes[0].title and "Leer" in notes[0].body
        # A mitad de un hueco no se avisa.
        gap_alerts(db, _at(day, 12, 0).astimezone(UTC), p)
        assert db.query(Notification).count() == 1
        gap_alerts(db, _at(day, 19, 6).astimezone(UTC), {**p, "gap_alerts": False})
        assert db.query(Notification).count() == 1


def test_jarvis_gaps_tool(client):
    from app.services.assistant import Toolbox

    with SessionLocal() as db:
        out = Toolbox(db).run("huecos_libres", {"fecha": str(_monday())})
        assert out["huecos"] and "desde" in out["huecos"][0]


def test_work_prefs_validation(client):
    assert client.patch("/api/auth/prefs", json={"work_days": [7]}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"work_start": "8:00"}).status_code == 422
    r = client.patch("/api/auth/prefs", json={"work_days": [0, 1, 2, 3], "work_start": "08:00", "min_gap_minutes": 30})
    assert r.status_code == 200 and r.json()["prefs"]["work_days"] == [0, 1, 2, 3]
