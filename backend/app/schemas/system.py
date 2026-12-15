import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class LoginRequest(BaseModel):
    password: str = Field(max_length=500)
    totp: str | None = Field(default=None, max_length=10)


class MeOut(BaseModel):
    user: str
    totp_enabled: bool
    ai_enabled: bool
    timezone: str
    session_id: uuid.UUID
    prefs: dict[str, Any]


class PasswordChange(BaseModel):
    current: str = Field(max_length=500)
    new: str = Field(max_length=500)


class TotpSetupOut(BaseModel):
    secret: str
    uri: str
    qr_svg: str


class TotpCode(BaseModel):
    code: str = Field(min_length=6, max_length=10)
    password: str | None = Field(default=None, max_length=500)


class SessionOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_seen_at: datetime
    ip: str | None
    user_agent: str | None
    current: bool


class AuditOut(BaseModel):
    at: datetime
    action: str
    ip: str | None
    detail: dict


class PrefsUpdate(BaseModel):
    default_event_reminder: int | None = Field(default=None, ge=0, le=60 * 24)
    briefing_hour: int | None = Field(default=None, ge=0, le=23)
    expiry_warning_days: list[int] | None = None
    # Calendario donde se crean los eventos nuevos ("" = automático)
    default_calendar_id: str | None = Field(default=None, max_length=40)
    # Cómo te llama Jarvis
    name: str | None = Field(default=None, max_length=60)
    # Rutina: a qué hora quieres acostarte y levantarte, y cuántas horas dormir.
    bedtime_target: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    wake_target: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    sleep_hours_target: float | None = Field(default=None, ge=4, le=12)
    # Horario de trabajo (para clasificar los huecos) y avisos de huecos libres.
    work_days: list[int] | None = Field(default=None, max_length=7)
    work_start: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    work_end: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    gap_alerts: bool | None = None
    min_gap_minutes: int | None = Field(default=None, ge=15, le=240)
    # Día que empiezas en el nuevo trabajo (plan 30/60/90). "" para quitarlo.
    job_start_date: str | None = Field(default=None, pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    # Tus objetivos y retos (texto libre): Jarvis los usa para decidir qué proponerte.
    goals_text: str | None = Field(default=None, max_length=4000)
    # Coach: avisos de check-in (mañana y noche) y hora de las revisiones semanal y mensual.
    coach_checkins: bool | None = None
    review_hour: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")

    @field_validator("work_days")
    @classmethod
    def _days(cls, v: list[int] | None):
        if v is not None and any(d < 0 or d > 6 for d in v):
            raise ValueError("Días de la semana de 0 (lunes) a 6 (domingo)")
        return sorted(set(v)) if v is not None else v

    @field_validator("job_start_date")
    @classmethod
    def _job_start(cls, v: str | None):
        if v:
            from datetime import date

            date.fromisoformat(v)
        return v


class NotificationOut(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    body: str | None
    url: str | None
    created_at: datetime
    read_at: datetime | None


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    keys: dict[str, str]


class FeedOut(BaseModel):
    url_path: str


# --- Asistente ----------------------------------------------------------------

class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    conversation_id: uuid.UUID | None = None
    # Archivos subidos antes a /api/assistant/attachments (capturas, fotos, PDF)
    attachments: list[str] = Field(default_factory=list, max_length=8)


class ChatAction(BaseModel):
    """Algo que el asistente hizo o consultó, para enseñarlo en la interfaz."""

    tool: str
    summary: str
    link: str | None = None
    # Datos para que la interfaz pinte algo más (p. ej. un borrador de correo para revisar y enviar).
    data: dict | None = None


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    text: str
    actions: list[ChatAction] = Field(default_factory=list)


class ChatOut(BaseModel):
    conversation_id: uuid.UUID
    reply: ChatMessage


class ConversationOut(BaseModel):
    id: uuid.UUID
    title: str
    updated_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[ChatMessage]


# --- Conexiones ---------------------------------------------------------------

class IntegrationOut(BaseModel):
    provider: str
    configured: bool  # hay credenciales de app (solo Google)
    connected: bool
    account: str | None = None
    status: str = "ok"
    error: str | None = None
    connected_at: datetime | None = None
    state: dict[str, Any] = Field(default_factory=dict)
    redirect_uri: str | None = None
    client_from_env: bool = False


class IntegrationsOut(BaseModel):
    google: IntegrationOut
    github: IntegrationOut
    icloud: IntegrationOut


class GoogleClientIn(BaseModel):
    client_id: str = Field(min_length=10, max_length=300)
    client_secret: str = Field(min_length=6, max_length=300)


class GitHubTokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=300)


class EmailOut(BaseModel):
    id: uuid.UUID
    thread_id: str
    subject: str
    sender_name: str | None
    sender_email: str | None
    snippet: str
    received_at: datetime
    unread: bool
    starred: bool
    important: bool
    category: str
    message_count: int
    url: str
    task_id: uuid.UUID | None
    needs_attention: bool


class InboxOut(BaseModel):
    connected: bool
    account: str | None
    synced_at: datetime | None
    error: str | None
    counts: dict[str, int]
    emails: list[EmailOut]


class EmailToTask(BaseModel):
    due_date: datetime | None = None
    archive: bool = False
