import json
import logging
import uuid

import anthropic
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Conversation
from app.schemas import ChatIn, ChatMessage, ChatOut, ConversationDetail, ConversationOut
from app.security import require_user
from app.services import attachments
from app.services.assistant import AssistantUnavailable, chat, chat_events

router = APIRouter(prefix="/api/assistant", tags=["assistant"], dependencies=[Depends(require_user)])


@router.post("/chat", response_model=ChatOut)
def send(body: ChatIn, db: Session = Depends(get_db)):
    try:
        conv, reply = chat(db, body.message, body.conversation_id, body.attachments)
    except AssistantUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from None
    except anthropic.RateLimitError:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Claude está saturado; prueba en un minuto.") from None
    except (anthropic.APIStatusError, anthropic.APIConnectionError) as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, _friendly(exc)) from None
    return ChatOut(conversation_id=conv.id, reply=reply)


log = logging.getLogger(__name__)


def _friendly(exc: Exception) -> str:
    if isinstance(exc, AssistantUnavailable):
        return str(exc)
    if isinstance(exc, anthropic.APIError):
        log.warning("Claude devolvió un error: %r", exc)
    if isinstance(exc, anthropic.AuthenticationError):
        return ("La clave de la API de Anthropic no es válida o está revocada. Crea una nueva en "
                "console.anthropic.com, ponla en ANTHROPIC_API_KEY (.env) y reinicia: docker compose up -d app worker.")
    if isinstance(exc, anthropic.PermissionDeniedError):
        return "La clave de la API de Anthropic no tiene permiso para este modelo o la cuenta no tiene saldo."
    if isinstance(exc, anthropic.NotFoundError):
        return "El modelo configurado en CHAT_MODEL no existe. Revisa .env."
    if isinstance(exc, anthropic.RateLimitError):
        return "Claude está saturado; prueba en un minuto."
    if isinstance(exc, anthropic.APIStatusError):
        return f"Claude respondió con un error ({exc.status_code}): {getattr(exc, 'message', '')}".strip()
    if isinstance(exc, anthropic.APIConnectionError):
        return "No hay conexión con Claude."
    log.exception("Fallo en el asistente")
    return "Algo ha fallado. Prueba otra vez."


@router.post("/stream")
def stream(body: ChatIn, db: Session = Depends(get_db)):
    """Lo mismo que /chat, pero en directo (Server-Sent Events)."""
    def events():
        try:
            for event in chat_events(db, body.message, body.conversation_id, body.attachments):
                yield f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"
        except Exception as exc:  # noqa: BLE001  todo fallo se le cuenta a la interfaz
            yield f"data: {json.dumps({'type': 'error', 'message': _friendly(exc)}, ensure_ascii=False)}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.post("/attachments", status_code=status.HTTP_201_CREATED)
async def upload_attachments(files: list[UploadFile] = File(...)):
    """Adjuntos para el próximo mensaje a Jarvis."""
    out = []
    for f in files[:8]:
        try:
            out.append(attachments.save(f.filename or "", await f.read()))
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    return out


@router.get("/conversations", response_model=list[ConversationOut])
def conversations(db: Session = Depends(get_db)):
    rows = db.scalars(select(Conversation).order_by(Conversation.updated_at.desc()).limit(50))
    return [ConversationOut(id=c.id, title=c.title, updated_at=c.updated_at) for c in rows]


@router.get("/conversations/{conv_id}", response_model=ConversationDetail)
def conversation(conv_id: uuid.UUID, db: Session = Depends(get_db)):
    c = db.get(Conversation, conv_id)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversación no encontrada")
    return ConversationDetail(id=c.id, title=c.title, updated_at=c.updated_at,
                              messages=[ChatMessage.model_validate(m) for m in c.messages])


@router.delete("/conversations/{conv_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conv_id: uuid.UUID, db: Session = Depends(get_db)):
    c = db.get(Conversation, conv_id)
    if c is not None:
        db.delete(c)
        db.commit()
