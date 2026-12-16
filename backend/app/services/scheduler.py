"""Tareas periódicas del worker: avisos, resumen del día, sincronizar calendarios
y limpieza. Solo un worker a la vez ejecuta el planificador (advisory lock)."""

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Calendar, Item, LoginAttempt, Reminder, Task
from app.security import get_account
from app.services import jobs
from app.services.calendar import events_between, local_day_bounds, schedule_sync
from app.services.notify import notify

log = logging.getLogger(__name__)

SCHEDULER_LOCK = 727275
# Un aviso que llega con más retraso que esto ya no se envía (p. ej. el PC estaba apagado).
LATE_LIMIT = timedelta(minutes=30)
DEFAULT_PREFS = {"default_event_reminder": 15, "briefing_hour": 8, "expiry_warning_days": [30, 7, 1, 0],
                 "bedtime_target": "23:30", "wake_target": "07:30", "sleep_hours_target": 7.5,
                 "work_days": [0, 1, 2, 3, 4], "work_start": "09:00", "work_end": "18:00", "gap_alerts": True,
                 "min_gap_minutes": 25, "coach_checkins": True, "review_hour": "20:00"}


def prefs(db: Session) -> dict:
    return {**DEFAULT_PREFS, **(get_account(db).prefs or {})}


def _fmt_time(dt: datetime) -> str:
    return dt.astimezone(get_settings().tz).strftime("%H:%M")


def due_reminders(db: Session, now: datetime) -> None:
    for r in db.scalars(
        select(Reminder).where(Reminder.remind_at <= now, Reminder.sent_at.is_(None), Reminder.dismissed_at.is_(None))
    ):
        if now - r.remind_at <= LATE_LIMIT:
            url = f"/i/{r.item_id}" if r.item_id else "/hoy"
            notify(db, kind="reminder", title=r.title, body="Recordatorio", url=url, key=f"reminder:{r.id}")
        r.sent_at = now
    db.commit()


def event_alerts(db: Session, now: datetime, default_minutes: int) -> None:
    for occ in events_between(db, now, now + timedelta(days=15)):
        if occ.event.all_day:
            continue
        minutes = occ.event.remind_minutes
        if minutes is None and occ.calendar.source in ("ics", "google", "icloud"):
            minutes = default_minutes
        if minutes is None:
            continue
        alert_at = occ.starts_at - timedelta(minutes=minutes)
        if alert_at <= now and now - alert_at <= LATE_LIMIT:
            when = "Ahora" if minutes == 0 else f"A las {_fmt_time(occ.starts_at)}"
            body = f"{when}{f', en {occ.event.location}' if occ.event.location else ''}"
            body += _people_hint(db, occ)
            notify(db, kind="event", title=occ.item.title, body=body, url=f"/calendario?evento={occ.item.id}",
                   key=f"event:{occ.item.id}:{occ.starts_at.isoformat()}:{minutes}")


def _people_hint(db: Session, occ) -> str:
    """«· Óscar: cerró el acuerdo con HP (2026-10-18)»: lo último de la ficha, para llegar preparado."""
    from app.services.people import for_event

    try:
        found = for_event(db, occ.item.title, occ.event.description, occ.event.location, occ.item.entities)
    except Exception:  # noqa: BLE001  un aviso nunca debe fallar por esto
        return ""
    hints = []
    for person in found[:2]:
        note = (person["ultimo"] or person["como_tratarle"] or [""])[0]
        if note:
            hints.append(f"{person['nombre']}: {note[:90]}")
    return (" · " + " · ".join(hints)) if hints else ""


def task_alerts(db: Session, now: datetime) -> None:
    tz = get_settings().tz
    today = now.astimezone(tz).date()
    rows = db.execute(
        select(Task, Item).join(Item, Item.id == Task.item_id).where(
            Task.done_at.is_(None), Task.remind.is_(True), Task.due_date == today, Task.due_time.is_not(None)
        )
    ).all()
    for task, item in rows:
        due = datetime.combine(today, task.due_time, tzinfo=tz)
        if due <= now and now - due <= LATE_LIMIT:
            notify(db, kind="task", title=item.title, body=f"Tarea para las {task.due_time.strftime('%H:%M')}",
                   url="/tareas", key=f"task:{item.id}:{today.isoformat()}")


def morning(db: Session, now: datetime, p: dict) -> None:
    """Resumen del día y vencimientos, a la hora elegida."""
    tz = get_settings().tz
    local = now.astimezone(tz)
    if local.hour < p["briefing_hour"]:
        return
    today = local.date()

    start, end = local_day_bounds(today)
    events = events_between(db, start, end)
    tasks = db.scalar(
        select(func.count()).select_from(Task).where(Task.done_at.is_(None), Task.due_date <= today)
    ) or 0
    if events or tasks:
        parts = []
        if events:
            first = next((o for o in events if not o.event.all_day), None)
            parts.append(f"{len(events)} {'evento' if len(events) == 1 else 'eventos'}"
                         + (f", el primero a las {_fmt_time(first.starts_at)}" if first else ""))
        if tasks:
            parts.append(f"{tasks} {'tarea pendiente' if tasks == 1 else 'tareas pendientes'}")
        notify(db, kind="briefing", title="Tu día", body=". ".join(parts) + ".", url="/hoy",
               key=f"briefing:{today.isoformat()}")

    for days in p["expiry_warning_days"]:
        target = today + timedelta(days=days)
        for item in db.scalars(select(Item).where(Item.kind == "document", Item.expires_on == target)):
            when = "hoy" if days == 0 else "mañana" if days == 1 else f"en {days} días"
            notify(db, kind="expiry", title=f"Vence {when}: {item.title}",
                   body=f"Fecha de vencimiento: {target.strftime('%d/%m/%Y')}", url=f"/documentos/{item.id}",
                   key=f"expiry:{item.id}:{target.isoformat()}")


def bedtime_nudge(db: Session, now: datetime, p: dict) -> None:
    """Media hora antes de tu hora de acostarte: un aviso para ir cerrando el día."""
    from app.models import TimeEntry

    tz = get_settings().tz
    local = now.astimezone(tz)
    h, m = map(int, str(p.get("bedtime_target", "23:30")).split(":"))
    bedtime = local.replace(hour=h, minute=m, second=0, microsecond=0)
    if bedtime - local > timedelta(hours=12):
        bedtime -= timedelta(days=1)
    elif local - bedtime > timedelta(hours=12):
        bedtime += timedelta(days=1)
    alert_at = bedtime - timedelta(minutes=30)
    if not (alert_at <= local <= alert_at + LATE_LIMIT):
        return
    asleep = db.scalar(select(TimeEntry).where(TimeEntry.ended_at.is_(None), TimeEntry.category == "sueno"))
    if asleep:
        return
    notify(db, kind="routine", title=f"A las {bedtime.strftime('%H:%M')}, a dormir",
           body="Ve cerrando el día. Cuando te acuestes, pulsa «Me voy a dormir» en Rutina.",
           url="/rutina", key=f"bedtime:{bedtime.date().isoformat()}")


def gap_alerts(db: Session, now: datetime, p: dict) -> None:
    """Cuando empieza un hueco libre de al menos media hora, Jarvis te dice qué hacer en él."""
    if not p.get("gap_alerts", True):
        return
    from app.services import life, planner

    if life.running(db) is not None:
        return  # estás con algo: no molestar
    local = now.astimezone(get_settings().tz)
    gaps, _ = planner.find_gaps(db, local.date(), now, clip=False)
    current = next((g for g in gaps if local - timedelta(minutes=10) <= g.start <= local + timedelta(minutes=2)
                    and (g.end - local) >= timedelta(minutes=30)), None)
    if current is None:
        return
    planner.recommend(db, gaps, local.date(), local)
    # Lo que proponer lo decide Claude (si hay clave); si no responde, las reglas.
    from app.services import coach

    live, _ = planner.find_gaps(db, local.date(), now)
    headline = None
    if live and live[0].end == current.end:
        live[0].suggestions = current.suggestions
        _, plan = coach.plan_for(db, live, local.date(), local, wait=True)
        if plan:
            coach.apply(live, plan)
            current.suggestions = live[0].suggestions
            headline = plan.get("headline")
    if not current.suggestions:
        return
    first = current.suggestions[0]
    others = ", ".join(s.title for s in current.suggestions[1:3])
    until = current.end.strftime("%H:%M")
    left = int((current.end - local).total_seconds() // 60)
    length = f"{left // 60} h {left % 60:02d}" if left >= 60 else f"{left} min"
    body = headline or (f"{first.title} ({first.minutes} min). {first.reason}." + (f" También: {others}." if others else ""))
    notify(db, kind="gap", title=f"Tienes {length} libres hasta las {until}", body=body, url="/rutina",
           key=f"gap:{current.start.isoformat()}")


def _at(local: datetime, hhmm: str) -> datetime:
    h, m = map(int, str(hhmm).split(":"))
    return local.replace(hour=h, minute=m, second=0, microsecond=0)


def coach_nudges(db: Session, now: datetime, p: dict) -> None:
    """Check-in de la mañana al levantarte, el de la noche antes de acostarte y las revisiones."""
    from app.models import TimeEntry
    from app.services import coaching

    local = now.astimezone(get_settings().tz)
    today = local.date()
    if p.get("coach_checkins", True):
        # Mañana: 30 min después de tu hora de levantarte, o 15 min después de parar «dormir», hasta las 12.
        woke = db.scalar(select(func.max(TimeEntry.ended_at)).where(TimeEntry.category == "sueno",
                                                                     TimeEntry.ended_at.is_not(None)))
        morning_at = _at(local, p["wake_target"]) + timedelta(minutes=30)
        if woke is not None and woke.astimezone(local.tzinfo).date() == today:
            morning_at = min(morning_at, woke.astimezone(local.tzinfo) + timedelta(minutes=15))
        if morning_at <= local < _at(local, "12:00") and coaching.get_checkin(db, today, "morning") is None:
            notify(db, kind="coach", title="Buenos días. ¿Qué es lo importante hoy?",
                   body="Dos minutos: cómo llegas y tus 3 prioridades. Jarvis te arma el plan del día.",
                   url="/coach", key=f"checkin:morning:{today.isoformat()}")

        # Noche: hora y media antes de acostarte (si aún no estás durmiendo).
        bedtime = _at(local, p["bedtime_target"])
        if bedtime - local > timedelta(hours=12):
            bedtime -= timedelta(days=1)
        elif local - bedtime > timedelta(hours=12):
            bedtime += timedelta(days=1)
        day = (bedtime - timedelta(hours=6)).date()  # si te acuestas pasada la medianoche, es el día anterior
        evening_at = bedtime - timedelta(minutes=90)
        if evening_at <= local < bedtime and coaching.get_checkin(db, day, "evening") is None:
            asleep = db.scalar(select(TimeEntry).where(TimeEntry.ended_at.is_(None), TimeEntry.category == "sueno"))
            if asleep is None:
                notify(db, kind="coach", title="¿Cómo ha ido hoy?",
                       body="Cierra el día con Jarvis: lo mejor, lo que se torció y lo primero de mañana.",
                       url="/coach", key=f"checkin:evening:{day.isoformat()}")

    # Revisiones: la semanal el domingo y la mensual el último día del mes, a tu hora.
    at = _at(local, p.get("review_hour", "20:00"))
    if local < at:
        return
    due = []
    if today.weekday() == 6:
        due.append("week")
    if (today + timedelta(days=1)).day == 1:
        due.append("month")
    for period in due:
        first, _ = coaching.period_range(period, today)
        r = coaching.get_review(db, period, first)
        if r is not None and r.updated_at >= at:
            continue
        r = coaching.ensure_review(db, period, today)
        if r.status != "pending":  # sin Claude: avisar ya
            label = "semanal" if period == "week" else "del mes"
            notify(db, kind="review", title=f"Tu revisión {label} está lista", body=(r.ai or {}).get("title"),
                   url=f"/coach?revision={r.id}", key=f"review:{period}:{first.isoformat()}")


def calendar_sync(db: Session, now: datetime) -> None:
    every = timedelta(minutes=get_settings().calendar_sync_minutes)
    for cal in db.scalars(select(Calendar).where(Calendar.source == "ics", Calendar.enabled.is_(True))):
        if cal.last_synced_at is None or now - cal.last_synced_at >= every:
            schedule_sync(db, cal)
    db.commit()


def memory_sync(db: Session, now: datetime) -> None:
    """Cada minuto: el vault al día y Descargas ordenada."""
    jobs.enqueue(db, "sync_vault", {}, dedupe=True, max_attempts=1)
    jobs.enqueue(db, "scan_downloads", {}, dedupe=True, max_attempts=1)
    db.commit()


def integrations_sync(db: Session, now: datetime) -> None:
    from app.services.github import schedule_github_sync
    from app.services.google import schedule_google_sync
    from app.services.icloud import schedule_icloud_sync

    schedule_google_sync(db, now)
    schedule_icloud_sync(db, now)
    schedule_github_sync(db, now)
    db.commit()


def wishlist_prices(db: Session, now: datetime) -> None:
    from app.services.wishlist import schedule_price_checks

    schedule_price_checks(db, now)


def housekeeping(db: Session, now: datetime) -> None:
    jobs.requeue_stale(db)
    jobs.purge_finished(db)
    db.execute(delete(LoginAttempt).where(LoginAttempt.at < now - timedelta(days=30)))
    db.commit()


def tick(db: Session, now: datetime | None = None) -> None:
    now = now or datetime.now(UTC)
    p = prefs(db)
    for step in (
        lambda: due_reminders(db, now),
        lambda: event_alerts(db, now, p["default_event_reminder"]),
        lambda: task_alerts(db, now),
        lambda: morning(db, now, p),
        lambda: bedtime_nudge(db, now, p),
        lambda: gap_alerts(db, now, p),
        lambda: coach_nudges(db, now, p),
        lambda: calendar_sync(db, now),
        lambda: integrations_sync(db, now),
        lambda: memory_sync(db, now),
        lambda: wishlist_prices(db, now),
    ):
        try:
            step()
        except Exception:
            db.rollback()
            log.exception("Fallo en el planificador")
    if now.minute == 0:
        housekeeping(db, now)
