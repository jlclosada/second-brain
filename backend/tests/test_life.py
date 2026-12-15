from datetime import UTC, date, datetime, timedelta

from app.db import SessionLocal
from app.models import Habit, HabitLog, TimeEntry
from app.services import life


def _today() -> date:
    return life.today()


def _habit(client, **kw):
    body = {"name": "Deporte", "kind": "check", **kw}
    r = client.post("/api/life/habits", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _backdate(habit_id: str, days: int):
    with SessionLocal() as db:
        h = db.get(Habit, habit_id)
        h.starts_on = _today() - timedelta(days=days)
        db.commit()


def test_habit_check_and_streak(client):
    h = _habit(client)
    _backdate(h["id"], 5)
    today = _today()
    for i in (3, 2, 1):
        r = client.put(f"/api/life/habits/{h['id']}/log/{today - timedelta(days=i)}", json={})
        assert r.status_code == 200, r.text

    day = client.get("/api/life/day").json()
    row = day["habits"][0]
    # Hoy sin hacer todavía no rompe la racha.
    assert row["streak"] == 3 and not row["done"]
    assert [d["state"] for d in row["last7"]][-4:] == ["done", "done", "done", "pending"]
    assert day["due"] == 1 and day["done"] == 0

    client.put(f"/api/life/habits/{h['id']}/log/{today}", json={})
    day = client.get("/api/life/day").json()
    assert day["habits"][0]["streak"] == 4 and day["score"] == 1


def test_skipped_day_keeps_streak_and_future_rejected(client):
    h = _habit(client)
    _backdate(h["id"], 3)
    today = _today()
    client.put(f"/api/life/habits/{h['id']}/log/{today - timedelta(days=3)}", json={})
    client.put(f"/api/life/habits/{h['id']}/log/{today - timedelta(days=2)}", json={"skipped": True})
    client.put(f"/api/life/habits/{h['id']}/log/{today - timedelta(days=1)}", json={})
    assert client.get("/api/life/day").json()["habits"][0]["streak"] == 2
    r = client.put(f"/api/life/habits/{h['id']}/log/{today + timedelta(days=1)}", json={})
    assert r.status_code == 422


def test_duration_habit_counts_time_log(client):
    h = _habit(client, name="Entrenar", kind="duration", target=30, unit="min", category="deporte")
    now = datetime.now(UTC).replace(microsecond=0)
    start = now - timedelta(minutes=40)
    if start.astimezone(life.tz()).date() != _today():  # justo después de medianoche
        start = life.day_start(_today()).astimezone(UTC)
        now = start + timedelta(minutes=1)
    r = client.post("/api/life/time", json={"category": "deporte", "started_at": start.isoformat(),
                                            "ended_at": now.isoformat(), "title": "Gimnasio"})
    assert r.status_code == 201, r.text
    row = next(x for x in client.get("/api/life/day").json()["habits"] if x["id"] == h["id"])
    assert row["tracked_minutes"] > 0
    if (now - start) >= timedelta(minutes=30):
        assert row["done"]


def test_count_habit_adds(client):
    h = _habit(client, name="Agua", kind="count", target=8, unit="vasos")
    today = _today()
    for _ in range(3):
        r = client.put(f"/api/life/habits/{h['id']}/log/{today}", json={"value": 1, "add": True})
    assert r.json()["value"] == 3 and not r.json()["done"]
    r = client.put(f"/api/life/habits/{h['id']}/log/{today}", json={"value": 8})
    assert r.json()["done"]
    r = client.delete(f"/api/life/habits/{h['id']}/log/{today}")
    assert r.json()["value"] == 0


def test_weekly_habit_not_scheduled_daily(client):
    h = _habit(client, name="Quedar con amigos", per_week=2)
    day = client.get("/api/life/day").json()
    row = next(x for x in day["habits"] if x["id"] == h["id"])
    assert not row["scheduled"] and row["per_week"] == 2
    assert day["due"] == 0 and day["score"] is None


def test_timer_start_switch_stop(client):
    r = client.post("/api/life/timer/start", json={"category": "trabajo", "minutes_ago": 30})
    assert r.status_code == 200, r.text
    assert r.json()["stopped"] is None
    r = client.post("/api/life/timer/start", json={"category": "deporte", "title": "Correr", "minutes_ago": 10})
    assert r.json()["stopped"]["category"] == "trabajo"
    assert r.json()["stopped"]["minutes"] == 20
    assert client.get("/api/life/day").json()["running"]["title"] == "Correr"
    r = client.post("/api/life/timer/stop", json={"rating": 4})
    assert r.json()["stopped"]["rating"] == 4
    assert client.post("/api/life/timer/stop", json={}).status_code == 409


def test_overlap_and_future_rejected(client):
    now = datetime.now(UTC)
    a = {"category": "trabajo", "started_at": (now - timedelta(hours=3)).isoformat(),
         "ended_at": (now - timedelta(hours=2)).isoformat()}
    assert client.post("/api/life/time", json=a).status_code == 201
    b = {"category": "hobby", "started_at": (now - timedelta(hours=2, minutes=30)).isoformat(),
         "ended_at": (now - timedelta(hours=1)).isoformat()}
    r = client.post("/api/life/time", json=b)
    assert r.status_code == 422 and "solapa" in r.json()["detail"]
    c = {"category": "hobby", "started_at": now.isoformat(), "ended_at": (now + timedelta(hours=1)).isoformat()}
    assert client.post("/api/life/time", json=c).status_code == 422
    assert client.post("/api/life/time", json={**a, "category": "inventada"}).status_code == 422
    naive = {"category": "hobby", "started_at": "2026-01-01T10:00:00", "ended_at": "2026-01-01T11:00:00"}
    assert client.post("/api/life/time", json=naive).status_code == 422


def test_sleep_and_metrics(client):
    tz = life.tz()
    today = _today()
    with SessionLocal() as db:
        for i in range(1, 4):
            wake_day = today - timedelta(days=i)
            bed = datetime.combine(wake_day - timedelta(days=1), datetime.min.time(), tzinfo=tz).replace(hour=23, minute=30)
            db.add(TimeEntry(category="sueno", started_at=bed, ended_at=bed + timedelta(hours=7, minutes=30),
                             source="manual"))
        db.commit()
    h = _habit(client)
    _backdate(h["id"], 3)
    client.put(f"/api/life/habits/{h['id']}/log/{today - timedelta(days=1)}", json={})

    m = client.get(f"/api/life/metrics?start={today - timedelta(days=3)}&end={today}").json()
    assert m["sleep"]["nights"] == 3
    assert m["sleep"]["avg_minutes"] == 450
    assert m["sleep"]["avg_bedtime"] == "23:30" and m["sleep"]["avg_wake"] == "07:00"
    assert m["sleep"]["bedtime_on_target"] == 1
    row = m["habits"][0]
    # 3 días pasados que tocaban (hoy aún no cuenta), 1 hecho.
    assert row["due"] == 3 and row["done"] == 1
    assert m["categories"][0]["category"] == "sueno"
    night = next(d for d in m["days"] if d["date"] == str(today - timedelta(days=1)))
    assert night["sleep_minutes"] == 450 and night["bedtime"] == "23:30"

    assert client.get("/api/life/metrics?range=month").status_code == 200
    assert client.get("/api/life/metrics?range=year").status_code == 200
    y = client.get(f"/api/life/year/{today.year}").json()
    assert len(y["days"]) in (365, 366)


def test_archive_and_delete_habit(client):
    h = _habit(client)
    r = client.patch(f"/api/life/habits/{h['id']}", json={"archived": True})
    assert r.json()["archived"]
    assert client.get("/api/life/habits").json() == []
    assert len(client.get("/api/life/habits?archived=true").json()) == 1
    client.put(f"/api/life/habits/{h['id']}/log/{_today()}", json={})
    assert client.delete(f"/api/life/habits/{h['id']}").status_code == 204
    with SessionLocal() as db:
        assert db.query(HabitLog).count() == 0


def test_requires_login():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as anon:
        assert anon.get("/api/life/day").status_code == 401


def test_prefs_validation(client):
    assert client.patch("/api/auth/prefs", json={"bedtime_target": "25:00"}).status_code == 422
    r = client.patch("/api/auth/prefs", json={"bedtime_target": "23:00", "sleep_hours_target": 8})
    assert r.status_code == 200
    assert client.get("/api/life/meta").json()["prefs"]["bedtime_target"] == "23:00"


def test_jarvis_routine_tools(client):
    from app.services.assistant import Toolbox

    with SessionLocal() as db:
        box = Toolbox(db)
        assert box.run("crear_habito", {"nombre": "Leer", "tipo": "duration", "objetivo": 20, "unidad": "min"})["ok"]
        r = box.run("marcar_habito", {"habito": "leer", "valor": 25})
        assert r["hecho"] and r["valor"] == 25
        assert "error" in box.run("marcar_habito", {"habito": "nadar"})
        box.run("empezar_actividad", {"categoria": "sueno", "hace_minutos": 5})
        assert box.run("rutina_de_hoy", {})["en_marcha"]["categoria"] == "Sueño"
        assert box.run("parar_actividad", {"valoracion": 4})["categoria"] == "sueno"
        m = box.run("metricas", {"rango": "week"})
        assert m["habitos"][0]["nombre"] == "Leer"
        assert [a.tool for a in box.actions][:2] == ["crear_habito", "marcar_habito"]


def test_bedtime_nudge():
    from app.models import Notification
    from app.services.scheduler import bedtime_nudge

    tz = life.tz()
    base = datetime.now(tz).replace(hour=23, minute=5, second=0, microsecond=0)
    with SessionLocal() as db:
        bedtime_nudge(db, base.replace(hour=20), {"bedtime_target": "23:30"})
        assert db.query(Notification).count() == 0
        bedtime_nudge(db, base, {"bedtime_target": "23:30"})
        bedtime_nudge(db, base + timedelta(minutes=5), {"bedtime_target": "23:30"})
        assert db.query(Notification).count() == 1
        # Pasada la medianoche con objetivo 00:15, el aviso es el de las 23:45 del día anterior.
        bedtime_nudge(db, base.replace(hour=23, minute=50), {"bedtime_target": "00:15"})
        assert db.query(Notification).count() == 2


def test_sleep_habit_counts_whole_night(client):
    h = _habit(client, name="Dormir", kind="duration", target=420, category="sueno")
    _backdate(h["id"], 2)
    tz = life.tz()
    yesterday = _today() - timedelta(days=1)
    bed = datetime.combine(yesterday - timedelta(days=1), datetime.min.time(), tzinfo=tz).replace(hour=23)
    with SessionLocal() as db:
        db.add(TimeEntry(category="sueno", started_at=bed, ended_at=bed + timedelta(hours=7, minutes=30), source="manual"))
        db.commit()
    m = client.get(f"/api/life/metrics?start={yesterday - timedelta(days=1)}&end={yesterday}").json()
    states = {d["date"]: d["state"] for d in m["habits"][0]["series"]}
    assert states[str(yesterday)] == "done"
    assert states[str(yesterday - timedelta(days=1))] == "missed"


def test_count_habit_subtract_floors_at_zero(client):
    h = _habit(client, name="Agua", kind="count", target=8)
    today = _today()
    client.put(f"/api/life/habits/{h['id']}/log/{today}", json={"value": 2, "add": True})
    r = client.put(f"/api/life/habits/{h['id']}/log/{today}", json={"value": -5, "add": True})
    assert r.json()["value"] == 0
    assert client.put(f"/api/life/habits/{h['id']}/log/{today}", json={"value": -1}).status_code == 422
