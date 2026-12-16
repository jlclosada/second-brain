"""Panel del día: Hoy, Semana y el año en tarjetas."""

import uuid
from datetime import UTC, date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import WHEEL_AREAS, Goal, QuitStreak
from app.security import get_account, require_user
from app.services import coaching, life, panel
from app.services.coaching import CoachError
from app.services.life import LifeError
from app.services.panel import PanelError

router = APIRouter(prefix="/api/panel", tags=["panel"], dependencies=[Depends(require_user)])

HEX = r"^#[0-9a-fA-F]{6}$"
COLORS = r"^(cobalt|violet|cyan|ochre|moss|clay|plum|teal|rose|slate)$"


def _bad(e: Exception) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))


# ── Hoy ───────────────────────────────────────────────────────────────────


@router.get("/today")
def today(day: date | None = None, db: Session = Depends(get_db)):
    return panel.today_view(db, day)


class DayIn(BaseModel):
    water: int | None = Field(default=None, ge=0, le=40)
    water_delta: int | None = Field(default=None, ge=-40, le=40)
    move_minutes: int | None = Field(default=None, ge=0, le=1440)
    move_minutes_delta: int | None = Field(default=None, ge=-1440, le=1440)
    pages: int | None = Field(default=None, ge=0, le=5000)
    pages_delta: int | None = Field(default=None, ge=-5000, le=5000)
    line: str | None = Field(default=None, max_length=280)
    top_done: list[int] | None = Field(default=None, max_length=3)


@router.patch("/day/{day}")
def update_day(day: date, data: DayIn, db: Session = Depends(get_db)):
    try:
        panel.update_day(db, day, data.model_dump(exclude_unset=True))
    except PanelError as e:
        raise _bad(e) from e
    return panel.today_view(db, day)


class PrioritiesIn(BaseModel):
    priorities: list[str] = Field(max_length=3)

    @field_validator("priorities")
    @classmethod
    def _short(cls, v: list[str]) -> list[str]:
        return [p[:200] for p in v]


@router.put("/day/{day}/top3")
def set_top3(day: date, data: PrioritiesIn, db: Session = Depends(get_db)):
    try:
        panel.set_priorities(db, day, data.priorities)
    except CoachError as e:
        raise _bad(e) from e
    return panel.today_view(db, day)


class CheckIn(BaseModel):
    energy: int | None = Field(default=None, ge=1, le=5)
    mood: int | None = Field(default=None, ge=1, le=5)


@router.put("/day/{day}/check")
def quick_check(day: date, data: CheckIn, db: Session = Depends(get_db)):
    try:
        panel.quick_check(db, day, data.energy, data.mood)
    except CoachError as e:
        raise _bad(e) from e
    return panel.today_view(db, day)


class SleepIn(BaseModel):
    hours: float = Field(ge=0.5, le=16)


@router.put("/day/{day}/sleep")
def log_sleep(day: date, data: SleepIn, db: Session = Depends(get_db)):
    try:
        panel.log_sleep(db, day, data.hours)
    except (PanelError, LifeError) as e:
        db.rollback()
        raise _bad(e) from e
    return panel.today_view(db, day)


class DumpIn(BaseModel):
    text: str = Field(min_length=1, max_length=6000)


@router.post("/dump")
def dump(data: DumpIn, db: Session = Depends(get_db)):
    """Vacía la cabeza: cada cosa va a su sitio (hoy, la semana, la lista o tus notas)."""
    try:
        return panel.dump(db, data.text)
    except PanelError as e:
        raise _bad(e) from e


# ── Semana y año ──────────────────────────────────────────────────────────


@router.get("/week")
def week(start: date | None = None, db: Session = Depends(get_db)):
    return panel.week_view(db, start or life.today())


@router.get("/range")
def date_range(start: date, end: date, db: Session = Depends(get_db)):
    """Agenda y tareas día a día (hasta 6 semanas): para las vistas de día, semana y mes."""
    try:
        return panel.range_view(db, start, end)
    except PanelError as e:
        raise _bad(e) from e


@router.get("/year/{year}")
def year(year: int, db: Session = Depends(get_db)):
    if not 2000 <= year <= 2100:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Año no válido")
    return panel.year_days(db, year)


# ── Ajustes del panel y tema ──────────────────────────────────────────────


class SettingsIn(BaseModel):
    water_target: int | None = Field(default=None, ge=1, le=30)
    move_target: int | None = Field(default=None, ge=5, le=600)
    reading_book: str | None = Field(default=None, max_length=160)
    reading_target: int | None = Field(default=None, ge=1, le=500)
    word: str | None = Field(default=None, max_length=40)
    word_line: str | None = Field(default=None, max_length=160)


@router.put("/settings")
def save_settings(data: SettingsIn, db: Session = Depends(get_db)):
    changes = data.model_dump(exclude_none=True)
    if "word" in changes:
        changes["word"] = panel.word_ok(changes["word"])
    for k in ("reading_book", "word_line"):
        if k in changes:
            changes[k] = changes[k].strip()
    return panel.save_panel_prefs(db, changes)


class CardSlot(BaseModel):
    id: str = Field(max_length=40, pattern=r"^[a-z0-9-]+$")
    span: int = Field(ge=2, le=12)
    rows: int = Field(default=1, ge=1, le=3)
    hidden: bool = False


class LayoutIn(BaseModel):
    cards: list[CardSlot] = Field(max_length=40)


@router.put("/layout/{tab}")
def save_layout(tab: Literal["hoy", "ano"], data: LayoutIn, db: Session = Depends(get_db)):
    """Qué tarjetas ves, en qué orden y de qué tamaño. Sin tarjetas: vuelve a la disposición de serie."""
    return panel.save_layout(db, tab, [c.model_dump() for c in data.cards])


class ThemeIn(BaseModel):
    preset: str = Field(max_length=30, pattern=r"^[a-z0-9-]+$")
    accent: str = Field(pattern=HEX)
    background: str = Field(pattern=HEX)
    card: str = Field(pattern=HEX)
    glow: str = Field(pattern=HEX)
    glass: float = Field(ge=0, le=1)
    radius: int = Field(ge=0, le=36)


@router.put("/theme")
def save_theme(data: ThemeIn, db: Session = Depends(get_db)):
    return panel.save_theme(db, data.model_dump())


@router.delete("/theme", status_code=status.HTTP_204_NO_CONTENT)
def reset_theme(db: Session = Depends(get_db)):
    account = get_account(db)
    account.prefs = {k: v for k, v in (account.prefs or {}).items() if k != "theme"}
    db.commit()


# ── Rachas de lo que has dejado ───────────────────────────────────────────


class QuitIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    since: date | None = None
    color: str = Field(default="ochre", pattern=COLORS)


class QuitUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    since: date | None = None
    color: str | None = Field(default=None, pattern=COLORS)
    archived: bool | None = None


def _quit(db: Session, quit_id: uuid.UUID) -> QuitStreak:
    q = db.get(QuitStreak, quit_id)
    if q is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Racha no encontrada")
    return q


@router.get("/quits")
def list_quits(db: Session = Depends(get_db)):
    return [panel.quit_out(q) for q in panel.quits(db)]


@router.post("/quits", status_code=status.HTTP_201_CREATED)
def create_quit(data: QuitIn, db: Session = Depends(get_db)):
    since = data.since or life.today()
    if since > life.today():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fecha no puede ser futura")
    q = QuitStreak(name=data.name.strip(), since=since, color=data.color, best_days=0, resets=0)
    db.add(q)
    db.commit()
    return panel.quit_out(q)


@router.patch("/quits/{quit_id}")
def update_quit(quit_id: uuid.UUID, data: QuitUpdate, db: Session = Depends(get_db)):
    q = _quit(db, quit_id)
    fields = data.model_dump(exclude_unset=True)
    if (archived := fields.pop("archived", None)) is not None:
        q.archived_at = datetime.now(UTC) if archived else None
    if fields.get("since") and fields["since"] > life.today():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fecha no puede ser futura")
    for k, v in fields.items():
        if v is not None:
            setattr(q, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return panel.quit_out(q)


@router.post("/quits/{quit_id}/reset")
def reset_quit(quit_id: uuid.UUID, db: Session = Depends(get_db)):
    return panel.quit_out(panel.reset_quit(db, _quit(db, quit_id)))


@router.delete("/quits/{quit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quit(quit_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_quit(db, quit_id))
    db.commit()


# ── Rueda de la vida y plan del año ───────────────────────────────────────


@router.get("/wheel")
def wheel(db: Session = Depends(get_db)):
    return panel.wheel_out(db)


class WheelIn(BaseModel):
    scores: dict[str, int]

    @field_validator("scores")
    @classmethod
    def _areas(cls, v: dict[str, int]) -> dict[str, int]:
        for k, score in v.items():
            if k not in WHEEL_AREAS:
                raise ValueError(f"Área desconocida: {k}")
            if not 1 <= score <= 10:
                raise ValueError("Puntúa de 1 a 10")
        return v


@router.put("/wheel")
def rate_wheel(data: WheelIn, db: Session = Depends(get_db)):
    try:
        return panel.rate_wheel(db, data.scores)
    except PanelError as e:
        raise _bad(e) from e


@router.post("/wheel/advice")
def wheel_advice(refresh: bool = False, db: Session = Depends(get_db)):
    try:
        return panel.wheel_advice(db, refresh=refresh)
    except PanelError as e:
        raise _bad(e) from e


@router.post("/plan-year")
def plan_year(db: Session = Depends(get_db)):
    try:
        return panel.plan_year(db)
    except PanelError as e:
        raise HTTPException(status.HTTP_409_CONFLICT if not coaching.enabled() else 502, str(e)) from e


@router.post("/goals/{goal_id}/steps")
def goal_steps(goal_id: uuid.UUID, db: Session = Depends(get_db)):
    g = db.get(Goal, goal_id)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reto no encontrado")
    try:
        return panel.goal_steps(db, g)
    except PanelError as e:
        raise HTTPException(status.HTTP_409_CONFLICT if not coaching.enabled() else 502, str(e)) from e
