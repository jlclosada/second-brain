from datetime import date, datetime, time, timedelta

import pytest

from app.db import SessionLocal
from app.models import AiCache, Habit
from app.services import coach, learning, life
from app.services.coach import AiPlan, AiSuggestion


def _monday() -> date:
    d = life.today() + timedelta(days=7)
    return d - timedelta(days=d.weekday())


@pytest.fixture
def fake_claude(monkeypatch):
    calls = []

    def ask(context):
        calls.append(context)
        habit = context["habitos_pendientes"][0]["id"] if context["habitos_pendientes"] else None
        return AiPlan(headline="Tienes la mañana libre: entrena antes de trabajar.", suggestions=[
            AiSuggestion(gap=0, title="Correr 40 min por el parque", minutes=40, reason="Racha en juego y objetivo de 2027",
                         kind="habit", category="deporte", ref_id=habit),
            AiSuggestion(gap=0, title="Llamar a mamá", minutes=15, reason="Familia, uno de tus retos", kind="idea",
                         category="social", ref_id="inventado"),
            AiSuggestion(gap=99, title="Fuera de rango", minutes=10, reason="x", kind="idea", category=None, ref_id=None),
        ])

    monkeypatch.setattr(coach, "enabled", lambda: True)
    monkeypatch.setattr(coach, "ask_claude", ask)
    return calls


def _habit(client):
    r = client.post("/api/life/habits", json={"name": "Deporte", "kind": "duration", "target": 30, "category": "deporte"})
    with SessionLocal() as db:
        db.get(Habit, r.json()["id"]).starts_on = _monday() - timedelta(days=1)
        db.commit()
    return r.json()


def test_gaps_pending_then_claude_decides(client, fake_claude, process_all):
    h = _habit(client)
    client.patch("/api/auth/prefs", json={"goals_text": "Correr una media maratón en octubre"})
    day = _monday()
    first = client.get(f"/api/plan/gaps?day={day}").json()
    assert first["ai"] == "pending" and first["gaps"][0]["suggestions"]  # mientras, las reglas
    process_all()
    assert fake_claude and fake_claude[0]["objetivos_y_retos"] == "Correr una media maratón en octubre"
    data = client.get(f"/api/plan/gaps?day={day}").json()
    assert data["ai"] == "ready"
    assert data["headline"].startswith("Tienes la mañana libre")
    s = data["gaps"][0]["suggestions"]
    assert s[0]["title"] == "Correr 40 min por el parque" and s[0]["habit_id"] == h["id"]
    # Un id que no es de la lista no se usa.
    assert s[1]["habit_id"] is None and s[1]["task_id"] is None
    # Misma situación: no se vuelve a preguntar.
    client.get(f"/api/plan/gaps?day={day}")
    process_all()
    assert len(fake_claude) == 1
    # Cambia la situación (hábito hecho): se pregunta de nuevo.
    with SessionLocal() as db:
        db.query(AiCache).delete()
        db.commit()
    client.get(f"/api/plan/gaps?day={day}")
    process_all()
    assert len(fake_claude) == 2


def test_without_key_rules_only(client):
    _habit(client)
    data = client.get(f"/api/plan/gaps?day={_monday()}").json()
    assert data["ai"] == "off" and data["headline"] is None
    assert data["gaps"][0]["suggestions"][0]["title"] == "Deporte"


def test_gap_alert_uses_claude_headline(client, fake_claude):
    from datetime import UTC

    from app.models import Notification
    from app.services.scheduler import gap_alerts

    _habit(client)
    day = _monday()
    with SessionLocal() as db:
        gap_alerts(db, datetime.combine(day, time(7, 31), tzinfo=life.tz()).astimezone(UTC), {"gap_alerts": True})
        n = db.query(Notification).one()
        assert n.body == "Tienes la mañana libre: entrena antes de trabajar."


# ── Aprendizaje ──


def test_learning_flow(client):
    client.patch("/api/auth/prefs", json={"job_start_date": str(life.today() - timedelta(days=4))})
    t = client.post("/api/learning/topics", json={"name": "Kubernetes", "area": "Tecnología", "level": 1, "target_level": 4,
                                                  "priority": 3, "resources": [{"title": "Docs", "url": "https://kubernetes.io"}]})
    assert t.status_code == 201, t.text
    tid = t.json()["id"]
    assert client.post("/api/learning/topics", json={"name": "x", "resources": [{"title": "a", "url": "javascript:alert(1)"}]}).status_code == 422

    client.post("/api/learning/entries", json={"kind": "til", "text": "Los pods se reprogramán solos", "topic_id": tid})
    q = client.post("/api/learning/entries", json={"kind": "question", "text": "¿Quién aprueba los despliegues?"}).json()
    c = client.post("/api/learning/entries", json={"kind": "concept", "text": "Ingress", "answer": "Entrada HTTP al clúster",
                                                   "topic_id": tid}).json()
    assert c["due_on"] == str(life.today() + timedelta(days=1))

    o = client.get("/api/learning").json()
    assert o["day_number"] == 5
    assert o["topics"][0]["entries"] == 1 and o["topics"][0]["concepts"] == 1
    assert [x["text"] for x in o["questions"]] == ["¿Quién aprueba los despliegues?"]
    assert o["stats"]["til_streak"] >= 1

    client.patch(f"/api/learning/entries/{q['id']}", json={"answer": "El tech lead", "answered": True})
    assert client.get("/api/learning").json()["questions"] == []

    # Estudiar con cronómetro: las horas cuentan para el tema.
    r = client.post("/api/life/timer/start", json={"category": "aprendizaje", "topic_id": tid, "minutes_ago": 30})
    assert r.json()["running"]["topic_id"] == tid
    client.post("/api/life/timer/stop", json={})
    assert client.get("/api/learning").json()["topics"][0]["minutes"] == 30

    g = client.post("/api/learning/goals", json={"title": "Desplegar un cambio a producción", "phase": 30}).json()
    assert g["due"] == str(life.today() - timedelta(days=4) + timedelta(days=30))
    client.patch(f"/api/learning/goals/{g['id']}", json={"done": True})
    assert client.get("/api/learning").json()["stats"]["goals_done"] == 1


def test_spaced_repetition():
    with SessionLocal() as db:
        e = learning.add_entry(db, "concept", "CAP", answer="Consistencia, disponibilidad, particiones")
        today = life.today()
        learning.review(db, e, 2)
        assert e.interval_days == 2 and e.due_on == today + timedelta(days=2)
        learning.review(db, e, 2)
        assert e.interval_days == 5
        learning.review(db, e, 3)
        assert e.interval_days > 10
        learning.review(db, e, 0)
        assert e.interval_days == 1 and e.lapses == 1 and e.ease < 2.5


def test_review_only_concepts_and_due_list(client):
    til = client.post("/api/learning/entries", json={"kind": "til", "text": "algo"}).json()
    assert client.post(f"/api/learning/entries/{til['id']}/review", json={"grade": 2}).status_code == 422
    c = client.post("/api/learning/entries", json={"kind": "concept", "text": "SLO", "answer": "Objetivo de nivel de servicio"}).json()
    assert client.get("/api/learning").json()["due"] == []
    with SessionLocal() as db:
        from app.models import LearningEntry
        db.get(LearningEntry, c["id"]).due_on = life.today()
        db.commit()
    assert [x["text"] for x in client.get("/api/learning").json()["due"]] == ["SLO"]
    r = client.post(f"/api/learning/entries/{c['id']}/review", json={"grade": 2})
    assert r.json()["interval_days"] == 2


def test_learning_suggestions_in_gaps(client):
    client.post("/api/learning/topics", json={"name": "Producto", "level": 0, "target_level": 4, "priority": 3})
    client.post("/api/learning/entries", json={"kind": "question", "text": "¿Cómo se pide acceso a producción?"})
    data = client.get(f"/api/plan/gaps?day={_monday()}").json()
    work = next(g for g in data["gaps"] if g["context"] == "work")
    titles = [s["title"] for s in work["suggestions"]]
    assert any(t.startswith("Estudiar: Producto") or t.startswith("Preguntar:") for t in titles)


def test_jarvis_learning_tools(client):
    from app.services.assistant import Toolbox

    with SessionLocal() as db:
        box = Toolbox(db)
        box.run("crear_tema", {"nombre": "Arquitectura", "prioridad": 3})
        r = box.run("apuntar_aprendizaje", {"tipo": "concepto", "texto": "BFF", "respuesta": "Backend for frontend",
                                            "tema": "arquitectura"})
        assert r["tema"] == "Arquitectura"
        q = box.run("apuntar_aprendizaje", {"tipo": "pregunta", "texto": "¿Qué cola usamos?"})
        assert box.run("aprendizaje", {})["dudas_abiertas"][0]["id"] == q["id"]
        box.run("responder_duda", {"id": q["id"], "respuesta": "Kafka"})
        assert box.run("aprendizaje", {})["dudas_abiertas"] == []
        box.run("empezar_actividad", {"categoria": "aprendizaje", "tema": "Arquitectura"})
        assert life.running(db).topic_id is not None


def test_job_start_validation(client):
    assert client.patch("/api/auth/prefs", json={"job_start_date": "2027-13-40"}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"job_start_date": "2027-01-11"}).status_code == 200
    assert client.patch("/api/auth/prefs", json={"job_start_date": ""}).json()["prefs"].get("job_start_date") is None
