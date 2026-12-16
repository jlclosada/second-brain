"""Panel del día: todo tu día en una pantalla, con un anillo que se llena según avanzas.

Reúne lo que ya existe (hábitos y sueño de Rutina, check-in del Coach, tareas y agenda, retos de 2027) con lo
que se apunta con un toque (agua, movimiento, páginas, una línea al día, rachas de lo que has dejado y la rueda
de la vida). Claude ordena lo que vuelcas en «Vacía la cabeza», propone por dónde empezar según la rueda y
convierte tus objetivos de 2027 en pasos.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import UTC, date, datetime, time, timedelta

import anthropic
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    WHEEL_AREAS,
    CheckIn,
    DayLog,
    Goal,
    Item,
    QuitStreak,
    Task,
    TimeEntry,
    WheelRating,
)
from app.schemas import CaptureOut
from app.security import get_account
from app.services import brain, coach, coaching, goals, life
from app.services.calendar import events_between
from app.services.capture import CaptureParse, _rules, materialize

log = logging.getLogger(__name__)

DEFAULT_PANEL = {
    "water_target": 8,
    "move_target": 30,
    "reading_book": "",
    "reading_target": 20,
    "word": "",
    "word_line": "",
}
MAX_DUMP_LINES = 30


class PanelError(ValueError):
    pass


# ── Preferencias ──────────────────────────────────────────────────────────


def panel_prefs(db: Session) -> dict:
    saved = (get_account(db).prefs or {}).get("panel") or {}
    return {k: saved.get(k, v) for k, v in DEFAULT_PANEL.items()}


def save_panel_prefs(db: Session, changes: dict) -> dict:
    account = get_account(db)
    prefs = dict(account.prefs or {})
    prefs["panel"] = {**panel_prefs(db), **{k: v for k, v in changes.items() if k in DEFAULT_PANEL}}
    account.prefs = prefs
    db.commit()
    return prefs["panel"]


def save_theme(db: Session, theme: dict) -> dict:
    account = get_account(db)
    account.prefs = {**(account.prefs or {}), "theme": theme}
    db.commit()
    return theme


# ── Lo que se apunta con un toque ─────────────────────────────────────────


def day_log(db: Session, day: date, *, create: bool = False) -> DayLog | None:
    row = db.get(DayLog, day)
    if row is None and create:
        row = DayLog(day=day, water=0, move_minutes=0, pages=0, top_done=[])
        db.add(row)
        db.flush()
    return row


def update_day(db: Session, day: date, changes: dict) -> DayLog:
    if day > life.today():
        raise PanelError("Ese día aún no ha llegado")
    row = day_log(db, day, create=True)
    for field, top in (("water", 40), ("move_minutes", 24 * 60), ("pages", 5000)):
        if changes.get(field) is not None:
            setattr(row, field, max(0, min(top, int(changes[field]))))
        delta = changes.get(f"{field}_delta")
        if delta:
            setattr(row, field, max(0, min(top, getattr(row, field) + int(delta))))
    if "line" in changes:
        line = (changes["line"] or "").strip()
        row.line = line[:280] or None
    if changes.get("top_done") is not None:
        row.top_done = sorted({int(i) for i in changes["top_done"] if 0 <= int(i) < 3})
    db.commit()
    return row


def set_priorities(db: Session, day: date, priorities: list[str]) -> CheckIn:
    """Tus 3 de hoy son las prioridades del check-in de la mañana: se editan desde los dos sitios."""
    clean = [p.strip()[:200] for p in priorities if p and p.strip()][:3]
    c = coaching.get_checkin(db, day, "morning")
    if c is None:
        return coaching.save_checkin(db, day, "morning", energy=None, mood=None, answers={"priorities": clean})
    c.answers = {**(c.answers or {}), "priorities": clean}
    if not clean:
        c.answers.pop("priorities")
    row = day_log(db, day)
    if row is not None:
        row.top_done = [i for i in row.top_done if i < len(clean)]
    db.commit()
    return c


def quick_check(db: Session, day: date, energy: int | None, mood: int | None) -> CheckIn:
    """El check de diez segundos: ánimo y energía. Usa el check-in de la mañana, así Jarvis te contesta."""
    c = coaching.get_checkin(db, day, "morning")
    answers = dict(c.answers or {}) if c else {}
    return coaching.save_checkin(db, day, "morning", energy=energy, mood=mood, answers=answers)


def log_sleep(db: Session, day: date, hours: float):
    """Apunta la noche que termina `day` en la bitácora (categoría sueño): acabas a tu hora de levantarte."""
    if not 0.5 <= hours <= 16:
        raise PanelError("Apunta entre media hora y 16 horas")
    if day > life.today():
        raise PanelError("Esa noche aún no ha llegado")
    prefs = life.life_prefs(db)
    night = life.nights(db, day, day).get(day)
    wake_h, wake_m = map(int, str(prefs["wake_target"]).split(":"))
    if night:
        entry = db.scalars(select(TimeEntry).where(TimeEntry.category == "sueno",
                                                   TimeEntry.started_at == night["bedtime"])).first()
        if entry is not None:
            end = entry.ended_at
            return life.add_entry(db, entry=entry, category="sueno", title=entry.title,
                                  started_at=end - timedelta(hours=hours), ended_at=end, note=entry.note,
                                  rating=entry.rating, source=entry.source)
    end = datetime.combine(day, time(wake_h, wake_m), tzinfo=life.tz())
    if end > life.now_local():
        end = life.now_local().replace(second=0, microsecond=0)
    return life.add_entry(db, category="sueno", started_at=end - timedelta(hours=hours), ended_at=end)


# ── Rachas de lo que has dejado ───────────────────────────────────────────


def quit_out(q: QuitStreak, today: date | None = None) -> dict:
    today = today or life.today()
    days = max(0, (today - q.since).days)
    return {"id": q.id, "name": q.name, "since": q.since, "days": days, "best_days": max(q.best_days, days),
            "resets": q.resets, "color": q.color, "archived": q.archived_at is not None}


def quits(db: Session) -> list[QuitStreak]:
    return list(db.scalars(select(QuitStreak).where(QuitStreak.archived_at.is_(None)).order_by(QuitStreak.created_at)))


def reset_quit(db: Session, q: QuitStreak, day: date | None = None) -> QuitStreak:
    day = day or life.today()
    q.best_days = max(q.best_days, (day - q.since).days)
    q.since = day
    q.resets += 1
    db.commit()
    return q


# ── Rueda de la vida ──────────────────────────────────────────────────────


def wheel_history(db: Session, limit: int = 12) -> list[WheelRating]:
    return list(db.scalars(select(WheelRating).order_by(WheelRating.day.desc()).limit(limit)))


def wheel_out(db: Session) -> dict:
    history = wheel_history(db)
    latest = history[0] if history else None
    scores = {k: (latest.scores or {}).get(k) for k in WHEEL_AREAS} if latest else {k: None for k in WHEEL_AREAS}
    rated = {k: v for k, v in scores.items() if v is not None}
    lowest = min(rated, key=lambda k: (rated[k], list(WHEEL_AREAS).index(k))) if rated else None
    previous = history[1].scores if len(history) > 1 else None
    return {
        "areas": [{"key": k, "label": label, "score": scores[k],
                   "previous": (previous or {}).get(k) if previous else None} for k, label in WHEEL_AREAS.items()],
        "average": round(sum(rated.values()) / len(rated), 1) if rated else None,
        "lowest": lowest,
        "rated_on": latest.day if latest else None,
        "history": [{"day": r.day, "average": round(sum(r.scores.values()) / len(r.scores), 1) if r.scores else None}
                    for r in reversed(history)],
    }


def rate_wheel(db: Session, scores: dict[str, int]) -> dict:
    clean = {k: max(1, min(10, int(v))) for k, v in scores.items() if k in WHEEL_AREAS and v is not None}
    if not clean:
        raise PanelError("Puntúa al menos un área")
    day = life.today()
    row = db.get(WheelRating, day)
    if row is None:
        latest = next(iter(wheel_history(db, 1)), None)
        row = WheelRating(day=day, scores=dict(latest.scores) if latest else {})
        db.add(row)
    row.scores = {**(row.scores or {}), **clean}
    db.commit()
    return wheel_out(db)


# ── Hoy ───────────────────────────────────────────────────────────────────


def _part_of_day(t: time | None) -> str:
    if t is None:
        return "anytime"
    if t < time(13):
        return "morning"
    if t < time(19):
        return "afternoon"
    return "evening"


def plan_for(db: Session, day: date) -> list[dict]:
    """Agenda y tareas del día en una sola lista ordenada por hora (mañana, tarde, noche, sin hora)."""
    start, end = life.day_start(day), life.day_start(day + timedelta(days=1))
    now = datetime.now(UTC)
    out: list[dict] = []
    for o in events_between(db, start.astimezone(UTC), end.astimezone(UTC)):
        local = o.starts_at.astimezone(life.tz())
        all_day = o.event.all_day
        out.append({
            "kind": "event", "id": o.item.id, "title": o.item.title,
            "time": None if all_day else local.strftime("%H:%M"),
            "minutes": None if all_day else round((o.ends_at - o.starts_at).total_seconds() / 60),
            "part": "anytime" if all_day else _part_of_day(local.time()),
            "done": o.ends_at <= now, "repeats": bool(o.event.rrule), "color": o.calendar.color,
            "starts_at": o.starts_at, "ends_at": o.ends_at, "all_day": all_day,
            # Se puede arrastrar en el calendario si su calendario admite cambios y no se repite.
            "movable": brain._can_write(o.calendar) and not o.event.rrule,
        })
    tasks = db.scalars(
        select(Item).join(Task, Task.item_id == Item.id).where(
            Item.kind == "task",
            ((Task.due_date == day) | ((Task.due_date < day) & Task.done_at.is_(None) & (day == life.today()))
             | ((Task.done_at >= start) & (Task.done_at < end) & Task.due_date.is_not(None))),
        )
    ).all()
    for i in tasks:
        t = i.task
        out.append({
            "kind": "task", "id": i.id, "title": i.title,
            "time": t.due_time.strftime("%H:%M") if t.due_time else None, "minutes": None,
            "part": _part_of_day(t.due_time), "done": t.done_at is not None, "repeats": bool(t.rrule),
            "overdue": t.due_date is not None and t.due_date < day and t.done_at is None, "priority": t.priority,
            "due_date": t.due_date, "movable": not t.rrule,
        })
    out.sort(key=lambda x: (x["time"] is None, x["time"] or "", x["kind"] != "event", x["title"].lower()))
    return out


def _next_up(plan: list[dict], now: datetime) -> dict | None:
    hhmm = now.strftime("%H:%M")
    return next((p for p in plan if not p["done"] and p["time"] and p["time"] >= hhmm), None) or next(
        (p for p in plan if not p["done"] and p["kind"] == "task"), None)


def _reading_streak(db: Session, day: date) -> int:
    rows = {r.day: r.pages for r in db.scalars(
        select(DayLog).where(DayLog.day > day - timedelta(days=400), DayLog.day <= day, DayLog.pages > 0))}
    streak, d = 0, day if rows.get(day) else day - timedelta(days=1)
    while rows.get(d):
        streak += 1
        d -= timedelta(days=1)
    return streak


def _greeting(now: datetime) -> str:
    if now.hour < 6:
        return "Buenas noches"
    if now.hour < 14:
        return "Buenos días"
    if now.hour < 21:
        return "Buenas tardes"
    return "Buenas noches"


def today_view(db: Session, day: date | None = None) -> dict:
    day = day or life.today()
    now = life.now_local()
    prefs = panel_prefs(db)
    row = day_log(db, day)
    water, move_manual, pages = (row.water, row.move_minutes, row.pages) if row else (0, 0, 0)
    start, end = life.day_start(day), life.day_start(day + timedelta(days=1))
    entries = life.entries_between(db, start, end)
    tracked = life.minutes_by_category_day(entries, day, day)
    move_tracked = round(tracked.get(("deporte", day), 0))
    move = move_manual + move_tracked

    habits = life.habits_for_day(db, day)
    due = [h for h in habits if h["scheduled"] and not h["skipped"]]
    plan = plan_for(db, day)
    morning = coaching.get_checkin(db, day, "morning")
    priorities = list((morning.answers or {}).get("priorities", [])) if morning else []
    top_done = [i for i in (row.top_done if row else []) if i < len(priorities)]

    week_first = day - timedelta(days=6)
    night_map = life.nights(db, week_first, day)
    nights = [{"date": d, "hours": round(night_map[d]["minutes"] / 60, 1) if d in night_map else None}
              for d in (week_first + timedelta(days=i) for i in range(7))]
    logged_nights = [n["hours"] for n in nights if n["hours"] is not None]

    # El anillo: cada parte cuenta igual; solo entran las que tienen algo que hacer hoy.
    parts: dict[str, float] = {}
    if due:
        parts["habits"] = sum(h["done"] for h in due) / len(due)
    tasks_today = [p for p in plan if p["kind"] == "task"]
    if tasks_today:
        parts["tasks"] = sum(p["done"] for p in tasks_today) / len(tasks_today)
    if priorities:
        parts["top3"] = len(top_done) / len(priorities)
    parts["water"] = min(1, water / max(1, prefs["water_target"]))
    parts["move"] = min(1, move / max(1, prefs["move_target"]))
    if prefs["reading_book"]:
        parts["reading"] = min(1, pages / max(1, prefs["reading_target"]))
    progress = round(sum(parts.values()) / len(parts), 3) if parts else 0

    year_end = date(day.year, 12, 31)
    open_list = db.scalars(
        select(Item).join(Task, Task.item_id == Item.id)
        .where(Item.kind == "task", Task.done_at.is_(None), Task.due_date.is_(None))
        .order_by(Task.priority.desc(), Task.sort, Item.created_at.desc()).limit(50)
    ).all()
    account = get_account(db)
    return {
        "date": day,
        "is_today": day == life.today(),
        "now": now,
        "name": (account.prefs or {}).get("name") or "",
        "greeting": _greeting(now),
        "progress": progress,
        "parts": parts,
        "next_up": _next_up(plan, now) if day == life.today() else None,
        "days_left_year": (year_end - day).days + 1,
        "year_progress": round(day.timetuple().tm_yday / year_end.timetuple().tm_yday, 3),
        "plan": plan,
        "top3": {"items": priorities, "done": top_done},
        "habits": habits,
        "water": {"value": water, "target": prefs["water_target"]},
        "move": {"value": move, "manual": move_manual, "tracked": move_tracked, "target": prefs["move_target"]},
        "sleep": {"nights": nights, "last": nights[-1]["hours"],
                  "average": round(sum(logged_nights) / len(logged_nights), 1) if logged_nights else None,
                  "target": life.life_prefs(db)["sleep_hours_target"]},
        "reading": {"book": prefs["reading_book"], "pages": pages, "target": prefs["reading_target"],
                    "streak": _reading_streak(db, day)},
        "checkin": {"energy": morning.energy if morning else None, "mood": morning.mood if morning else None,
                    "reply_status": morning.reply_status if morning else None},
        "line": row.line if row else None,
        "quits": [quit_out(q, day) for q in quits(db)],
        "list": {"count": len(open_list), "items": [brain.task_out(i) for i in open_list[:8]]},
        "prefs": prefs,
        "ai": coaching.enabled(),
    }


# ── Semana ────────────────────────────────────────────────────────────────


def week_view(db: Session, first: date) -> dict:
    first = life.week_start(first)
    last = first + timedelta(days=6)
    days = []
    for i in range(7):
        d = first + timedelta(days=i)
        days.append({"date": d, "items": plan_for(db, d)})
    return {"start": first, "end": last, "today": life.today(), "days": days}


def range_view(db: Session, first: date, last: date) -> dict:
    if last < first or (last - first).days > 42:
        raise PanelError("Rango de fechas no válido")
    days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
    return {"start": first, "end": last, "today": life.today(), "days": [{"date": d, "items": plan_for(db, d)} for d in days]}


# ── Disposición de las tarjetas ───────────────────────────────────────────


def save_layout(db: Session, tab: str, cards: list[dict]) -> dict:
    account = get_account(db)
    prefs = dict(account.prefs or {})
    layout = dict(prefs.get("panel_layout") or {})
    layout[tab] = cards
    prefs["panel_layout"] = layout
    account.prefs = prefs
    db.commit()
    return layout


# ── Tu año en días ────────────────────────────────────────────────────────


def year_days(db: Session, year: int) -> dict:
    """Un cuadrado por día. Cuanto más hiciste (hábitos, agua, movimiento, lectura, tareas, check-in), más brilla."""
    first, last = date(year, 1, 1), date(year, 12, 31)
    prefs = panel_prefs(db)
    habits = {d["date"]: d for d in life.year_heatmap(db, year)}
    logs = {r.day: r for r in db.scalars(select(DayLog).where(DayLog.day.between(first, last)))}
    checkins = {c.day for c in db.scalars(select(CheckIn).where(CheckIn.day.between(first, last)))}
    done_by_day: dict[date, int] = {}
    for done_at in db.scalars(select(Task.done_at).where(
            Task.done_at >= life.day_start(first), Task.done_at < life.day_start(last + timedelta(days=1)))):
        d = done_at.astimezone(life.tz()).date()
        done_by_day[d] = done_by_day.get(d, 0) + 1
    out = []
    logged = 0
    for i in range((last - first).days + 1):
        d = first + timedelta(days=i)
        signals: list[float] = []
        h = habits.get(d)
        if h and h["score"] is not None:
            signals.append(h["score"])
        r = logs.get(d)
        if r:
            if r.water:
                signals.append(min(1, r.water / max(1, prefs["water_target"])))
            if r.move_minutes:
                signals.append(min(1, r.move_minutes / max(1, prefs["move_target"])))
            if r.pages:
                signals.append(min(1, r.pages / max(1, prefs["reading_target"])))
            if r.line:
                signals.append(1)
        if done_by_day.get(d):
            signals.append(min(1, done_by_day[d] / 3))
        if d in checkins:
            signals.append(1)
        score = round(sum(signals) / len(signals), 3) if signals else None
        if score is not None:
            logged += 1
        out.append({"date": d, "score": score, "line": r.line if r else None})
    return {"year": year, "days": out, "logged": logged}


# ── Claude: vacía la cabeza ───────────────────────────────────────────────


class DumpParse(BaseModel):
    items: list[CaptureParse] = Field(description="Un elemento por cada cosa distinta que la persona ha escrito")


DUMP_PROMPT = """Ordenas lo que una persona vuelca de su cabeza en su agenda personal (en español).
Hoy es {today} ({weekday}) y son las {now} en {tz}. Interpreta las fechas relativas desde ahí ("el martes" es el
próximo martes, "mar 16h" es el martes a las 16:00). Devuelve un elemento por cada cosa distinta (normalmente una
por línea; si una línea tiene dos cosas, sepáralas). No inventes fechas ni horas que no se digan.
- event: tiene hora o es una cita a la que se va (médico, dentista, reunión, cena, llamada con alguien…).
- task: algo que hacer. Si dice "hoy" o tiene urgencia de hoy, pon la fecha de hoy; si no se dice cuándo, sin fecha
  (irá a la lista).
- reminder: pide que se le avise a una hora.
- note: una idea, pensamiento o dato para guardar.
Títulos breves y claros, sin la fecha ni la hora."""


def _ask_dump(text: str, now: datetime) -> DumpParse | None:
    settings = get_settings()
    client = anthropic.Anthropic(api_key=settings.anthropic_api_key)
    weekdays = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
    response = client.messages.parse(
        model=settings.classify_model,
        max_tokens=4000,
        system=DUMP_PROMPT.format(today=now.date().isoformat(), weekday=weekdays[now.weekday()],
                                  now=now.strftime("%H:%M"), tz=settings.timezone),
        messages=[{"role": "user", "content": text}],
        output_format=DumpParse,
    )
    if response.stop_reason == "refusal":
        return None
    return response.parsed_output


def _bucket(out: CaptureOut, today: date) -> str:
    if out.kind == "note":
        return "notas"
    if out.kind == "reminder":
        return "hoy" if out.remind_at and out.remind_at.astimezone(life.tz()).date() == today else "semana"
    when = out.starts_at.astimezone(life.tz()).date() if out.kind == "event" and out.starts_at else out.due_date
    if when is None:
        return "lista"
    return "hoy" if when <= today else "semana"


def dump(db: Session, text: str) -> dict:
    lines = [ln.strip(" -•*\t") for ln in text.splitlines()]
    lines = [ln for ln in lines if ln]
    if not lines:
        raise PanelError("Escribe algo primero")
    if len(lines) > MAX_DUMP_LINES:
        raise PanelError(f"Como mucho {MAX_DUMP_LINES} líneas de una vez")
    now = life.now_local().replace(tzinfo=None)
    parsed: list[CaptureParse] | None = None
    by = "reglas"
    if coaching.enabled():
        try:
            result = _ask_dump("\n".join(lines), now)
            if result is not None and result.items:
                parsed, by = result.items[:MAX_DUMP_LINES * 2], "claude"
        except anthropic.APIError as exc:
            log.warning("Vacía la cabeza con Claude fallido, se usan reglas: %s", exc)
    if parsed is None:
        parsed = [_rules(ln, now) for ln in lines]
    today = life.today()
    created = []
    for p, src in zip(parsed, lines + [""] * len(parsed), strict=False):
        out = materialize(db, p, by, src or p.title)
        created.append({**out.model_dump(mode="json"), "bucket": _bucket(out, today)})
    return {"parsed_by": by, "items": created}


# ── Claude: rueda de la vida, plan 2027 y pasos de un objetivo ────────────

AREA_TIPS = {
    "cuerpo": ["Camina 20 minutos después de comer", "Acuéstate a tu hora tres noches esta semana",
               "Bebe un vaso de agua al levantarte"],
    "mente": ["Diez minutos sin pantalla antes de dormir", "Escribe una línea del día cada noche",
              "Un paseo sin móvil esta semana"],
    "trabajo": ["Bloquea 90 minutos de trabajo profundo mañana", "Elige tu prioridad de la semana el lunes",
                "Cierra el día apuntando lo primero de mañana"],
    "dinero": ["Revisa tus suscripciones este fin de semana", "Apunta los gastos de tres días",
               "Programa una transferencia automática al ahorro"],
    "pareja": ["Planea una cita esta semana", "Una conversación sin móviles hoy",
               "Escribe algo que agradeces de esa persona"],
    "familia": ["Llama a alguien de tu familia esta semana", "Propón una comida el domingo",
                "Manda una foto o un mensaje sin motivo"],
    "ocio": ["Reserva dos horas para algo que te guste solo porque sí", "Apunta un plan divertido para el sábado",
             "Retoma un hobby 30 minutos"],
    "crecimiento": ["Lee 10 páginas al día", "Elige un tema y dedica una sesión de 45 minutos",
                    "Apúntate a algo que te dé un poco de miedo"],
}


class WheelAdvice(BaseModel):
    area: str = Field(description="Clave del área por la que empezar")
    message: str = Field(description="Dos frases como máximo, cercanas y concretas, en español, tuteando")
    actions: list[str] = Field(description="Tres acciones pequeñas y concretas para esta semana")
    habit: str | None = Field(default=None, description="Un hábito sencillo que podría ayudar, si tiene sentido")


WHEEL_PROMPT = """Eres Jarvis, el asistente personal de la persona. Te paso cómo puntúa (1-10) las ocho áreas de su
vida, sus retos de 2027, sus hábitos y sus objetivos. Elige el área por la que empezar (normalmente la más baja, pero
si otra baja tiene más palanca con sus retos, elige esa) y propón tres acciones pequeñas y concretas para esta
semana. Nada genérico: usa lo que sabes de la persona. Español de España, tuteando, sin adornos."""


def _ask(system: str, context: dict, model: type[BaseModel]) -> BaseModel | None:
    """Punto único para llamar a Claude desde el panel (los tests lo sustituyen)."""
    return coaching.ask(system, context, model)


def _person_context(db: Session) -> dict:
    account_prefs = get_account(db).prefs or {}
    return {
        "hoy": life.today().isoformat(),
        "palabra_del_año": panel_prefs(db)["word"] or None,
        "objetivos_y_retos": account_prefs.get("goals_text") or None,
        "retos": [{"titulo": g.title, "area": g.area, "por_que": g.why,
                   "pasos": [m["title"] for m in g.milestones or []]} for g in goals.active(db)],
        "habitos": [h.name for h in life.active_habits(db) if h.archived_at is None],
    }


def wheel_advice(db: Session, *, refresh: bool = False) -> dict:
    wheel = wheel_out(db)
    if wheel["lowest"] is None:
        raise PanelError("Puntúa primero las áreas de tu rueda")
    scores = {a["key"]: a["score"] for a in wheel["areas"] if a["score"] is not None}
    context = {**_person_context(db), "rueda": {WHEEL_AREAS[k]: v for k, v in scores.items()},
               "areas_validas": WHEEL_AREAS}
    key = "wheel:" + hashlib.sha256(json.dumps(context, sort_keys=True, default=str).encode()).hexdigest()[:40]
    if not refresh and (hit := coach.cached(db, key)):
        return hit
    lowest = wheel["lowest"]
    result: dict | None = None
    if coaching.enabled():
        try:
            reply = _ask(WHEEL_PROMPT, context, WheelAdvice)
            if reply is not None:
                data = reply.model_dump()
                if data["area"] not in WHEEL_AREAS:
                    data["area"] = next((k for k, v in WHEEL_AREAS.items() if v.lower() == data["area"].lower()), lowest)
                result = {**data, "by": "claude"}
        except anthropic.APIError as exc:
            log.warning("Consejo de la rueda con Claude fallido: %s", exc)
    if result is None:
        result = {"area": lowest, "message": f"{WHEEL_AREAS[lowest]} es tu área más baja ahora mismo. Empieza por ahí: "
                  "un paso pequeño esta semana mueve más que un plan perfecto.",
                  "actions": AREA_TIPS[lowest], "habit": None, "by": "reglas"}
    coach._store(db, key, result)
    return result


class StepPlan(BaseModel):
    steps: list[str] = Field(description="De 4 a 8 pasos concretos, en orden, cada uno se puede marcar como hecho")


class GoalIdea(BaseModel):
    title: str = Field(description="El objetivo, breve y medible si se puede")
    area: str = Field(description="Clave del área de la rueda a la que pertenece")
    why: str = Field(description="Por qué le importa, en una frase")
    steps: list[str] = Field(description="De 4 a 6 pasos concretos, en orden")


class YearPlan(BaseModel):
    word: str | None = Field(default=None, description="Una palabra para el año si la persona aún no tiene")
    message: str = Field(description="Dos o tres frases: el hilo que une el plan")
    goals: list[GoalIdea] = Field(description="De 3 a 5 objetivos para el año")


STEPS_PROMPT = """Eres Jarvis. Divide el objetivo de la persona en pasos concretos y ordenados que pueda ir marcando
como hechos a lo largo del año. Cada paso es una frase corta que empieza por un verbo. Español de España."""

YEAR_PROMPT = """Eres Jarvis, el asistente personal de la persona. Ayúdale a plantear su año: con su palabra del año,
su rueda de la vida, sus objetivos y retos actuales y sus hábitos, propón de 3 a 5 objetivos con sentido (priorizando
las áreas bajas de la rueda y lo que ya ha dicho que quiere), cada uno dividido en pasos. No repitas retos que ya
tiene. Concreto, realista y en español de España, tuteando."""


def goal_steps(db: Session, goal: Goal) -> dict:
    if not coaching.enabled():
        raise PanelError("Para dividir objetivos en pasos hace falta la clave de Anthropic")
    context = {**_person_context(db), "objetivo": {"titulo": goal.title, "por_que": goal.why, "area": goal.area,
                                                    "pasos_actuales": [m["title"] for m in goal.milestones or []],
                                                    "termina": goal.ends_on.isoformat()}}
    try:
        reply = _ask(STEPS_PROMPT, context, StepPlan)
    except anthropic.APIError as exc:
        raise PanelError("Claude no ha podido contestar ahora. Prueba en un momento.") from exc
    if reply is None:
        raise PanelError("Claude no ha devuelto pasos")
    return {"steps": [s.strip()[:200] for s in reply.steps if s.strip()][:10]}


def plan_year(db: Session) -> dict:
    if not coaching.enabled():
        raise PanelError("Para planear el año con Jarvis hace falta la clave de Anthropic")
    wheel = wheel_out(db)
    context = {**_person_context(db),
               "rueda": {a["label"]: a["score"] for a in wheel["areas"] if a["score"] is not None},
               "areas_validas": WHEEL_AREAS, "frase_del_año": panel_prefs(db)["word_line"] or None}
    try:
        reply = _ask(YEAR_PROMPT, context, YearPlan)
    except anthropic.APIError as exc:
        raise PanelError("Claude no ha podido contestar ahora. Prueba en un momento.") from exc
    if reply is None:
        raise PanelError("Claude no ha devuelto un plan")
    data = reply.model_dump()
    for g in data["goals"]:
        if g["area"] not in WHEEL_AREAS:
            g["area"] = next((k for k, v in WHEEL_AREAS.items() if v.lower() == g["area"].lower()), None)
    return data


def word_ok(value: str) -> str:
    value = re.sub(r"\s+", " ", value or "").strip()
    return value[:40]
