import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.life import TIME_CATEGORIES

COLORS = ("cobalt", "violet", "cyan", "ochre", "moss", "clay", "plum", "teal", "rose", "slate")
HabitKind = Literal["check", "count", "duration"]
TimeOfDay = Literal["morning", "afternoon", "evening"]
Category = Literal[tuple(TIME_CATEGORIES)]  # type: ignore[valid-type]


def _days(v: list[int] | None) -> list[int] | None:
    if v is None:
        return v
    days = sorted(set(v))
    if not days or any(d < 0 or d > 6 for d in days):
        raise ValueError("Elige al menos un día de la semana")
    return days


class HabitIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    icon: str = Field(default="sparkles", max_length=40, pattern=r"^[a-z0-9-]+$")
    color: Literal[COLORS] = "cobalt"  # type: ignore[valid-type]
    area: str | None = Field(default=None, max_length=40)
    kind: HabitKind = "check"
    target: float = Field(default=1, gt=0, le=10_000)
    unit: str | None = Field(default=None, max_length=20)
    days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    per_week: int | None = Field(default=None, ge=1, le=7)
    category: Category | None = None
    time_of_day: TimeOfDay | None = None
    why: str | None = Field(default=None, max_length=500)
    starts_on: date | None = None

    _v_days = field_validator("days")(_days)

    @model_validator(mode="after")
    def _check(self):
        if self.kind == "check":
            self.target = 1
        return self


class HabitUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    icon: str | None = Field(default=None, max_length=40, pattern=r"^[a-z0-9-]+$")
    color: Literal[COLORS] | None = None  # type: ignore[valid-type]
    area: str | None = Field(default=None, max_length=40)
    kind: HabitKind | None = None
    target: float | None = Field(default=None, gt=0, le=10_000)
    unit: str | None = Field(default=None, max_length=20)
    days: list[int] | None = None
    per_week: int | None = Field(default=None, ge=1, le=7)
    category: Category | None = None
    time_of_day: TimeOfDay | None = None
    why: str | None = Field(default=None, max_length=500)
    sort: float | None = None
    starts_on: date | None = None
    archived: bool | None = None

    _v_days = field_validator("days")(_days)


class HabitLogIn(BaseModel):
    # Con add=true se suma al valor del día (negativo para quitar).
    value: float | None = Field(default=None, ge=-100_000, le=100_000)
    add: bool = False
    skipped: bool = False
    note: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _check(self):
        if not self.add and self.value is not None and self.value < 0:
            raise ValueError("El valor no puede ser negativo")
        return self


class TimeEntryIn(BaseModel):
    category: Category
    title: str | None = Field(default=None, max_length=200)
    started_at: datetime
    ended_at: datetime | None = None
    note: str | None = Field(default=None, max_length=2000)
    rating: int | None = Field(default=None, ge=1, le=5)
    topic_id: uuid.UUID | None = None

    @field_validator("started_at", "ended_at")
    @classmethod
    def _aware(cls, v: datetime | None):
        if v is not None and v.tzinfo is None:
            raise ValueError("La hora tiene que llevar zona horaria")
        return v


class TimeEntryUpdate(BaseModel):
    category: Category | None = None
    title: str | None = Field(default=None, max_length=200)
    started_at: datetime | None = None
    ended_at: datetime | None = None
    note: str | None = Field(default=None, max_length=2000)
    rating: int | None = Field(default=None, ge=1, le=5)
    topic_id: uuid.UUID | None = None


class TimerStart(BaseModel):
    category: Category
    title: str | None = Field(default=None, max_length=200)
    # Si empezaste hace un rato y se te olvidó darle: «empecé hace 20 minutos».
    minutes_ago: int = Field(default=0, ge=0, le=12 * 60)
    topic_id: uuid.UUID | None = None


class TimerStop(BaseModel):
    rating: int | None = Field(default=None, ge=1, le=5)
    note: str | None = Field(default=None, max_length=2000)
    minutes_ago: int = Field(default=0, ge=0, le=12 * 60)


class TimeEntryOut(BaseModel):
    id: uuid.UUID
    category: str
    title: str | None
    started_at: datetime
    ended_at: datetime | None
    minutes: int
    note: str | None
    rating: int | None
    source: str
    running: bool
    topic_id: uuid.UUID | None = None
