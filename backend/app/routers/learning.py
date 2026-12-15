"""Aprendizaje del nuevo trabajo."""

import uuid
from datetime import UTC, date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import LearningEntry, LearningGoal, LearningTopic
from app.security import require_user
from app.services import learning

router = APIRouter(prefix="/api/learning", tags=["learning"], dependencies=[Depends(require_user)])

COLORS = Literal["cobalt", "violet", "cyan", "ochre", "moss", "clay", "plum", "teal", "rose", "slate"]


class Resource(BaseModel):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex[:10], max_length=20)
    title: str = Field(min_length=1, max_length=200)
    url: HttpUrl | None = None
    kind: Literal["doc", "curso", "video", "libro", "persona", "repo", "otro"] = "doc"
    done: bool = False


class TopicIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    area: str | None = Field(default=None, max_length=40)
    color: COLORS = "cyan"
    level: int = Field(default=0, ge=0, le=5)
    target_level: int = Field(default=4, ge=1, le=5)
    priority: int = Field(default=2, ge=1, le=3)
    notes: str = Field(default="", max_length=20_000)
    resources: list[Resource] = Field(default_factory=list, max_length=200)


class TopicUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    area: str | None = Field(default=None, max_length=40)
    color: COLORS | None = None
    level: int | None = Field(default=None, ge=0, le=5)
    target_level: int | None = Field(default=None, ge=1, le=5)
    priority: int | None = Field(default=None, ge=1, le=3)
    notes: str | None = Field(default=None, max_length=20_000)
    resources: list[Resource] | None = Field(default=None, max_length=200)
    archived: bool | None = None


class EntryIn(BaseModel):
    kind: Literal["til", "question", "concept"]
    text: str = Field(min_length=1, max_length=4000)
    answer: str | None = Field(default=None, max_length=8000)
    topic_id: uuid.UUID | None = None
    day: date | None = None


class EntryUpdate(BaseModel):
    text: str | None = Field(default=None, min_length=1, max_length=4000)
    answer: str | None = Field(default=None, max_length=8000)
    answered: bool | None = None
    topic_id: uuid.UUID | None = None


class ReviewIn(BaseModel):
    grade: int = Field(ge=0, le=3)


class GoalIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    phase: Literal[30, 60, 90] = 30
    topic_id: uuid.UUID | None = None


class GoalUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    phase: Literal[30, 60, 90] | None = None
    done: bool | None = None


def _get(db: Session, model, obj_id: uuid.UUID, what: str):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{what} no encontrado")
    return obj


def _resources(items: list[Resource]) -> list[dict]:
    return [{**r.model_dump(), "url": str(r.url) if r.url else None} for r in items]


@router.get("")
def overview(db: Session = Depends(get_db)):
    return learning.overview(db)


@router.post("/topics", status_code=status.HTTP_201_CREATED)
def create_topic(body: TopicIn, db: Session = Depends(get_db)):
    topic = LearningTopic(**body.model_dump(exclude={"resources"}), resources=_resources(body.resources),
                          sort=len(learning.topics(db)))
    db.add(topic)
    db.commit()
    return learning.topic_out(topic)


@router.patch("/topics/{topic_id}")
def update_topic(topic_id: uuid.UUID, body: TopicUpdate, db: Session = Depends(get_db)):
    topic = _get(db, LearningTopic, topic_id, "Tema")
    data = body.model_dump(exclude_unset=True)
    if "archived" in data:
        topic.archived_at = datetime.now(UTC) if data.pop("archived") else None
    if "resources" in data:
        topic.resources = _resources(body.resources or [])
        data.pop("resources")
    for k, v in data.items():
        if v is not None or k == "area":
            setattr(topic, k, v)
    db.commit()
    minutes = learning.study_minutes(db).get(topic.id, 0)
    return learning.topic_out(topic, minutes)


@router.delete("/topics/{topic_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_topic(topic_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_get(db, LearningTopic, topic_id, "Tema"))
    db.commit()


@router.get("/topics/{topic_id}/entries")
def topic_entries(topic_id: uuid.UUID, db: Session = Depends(get_db)):
    from sqlalchemy import select

    topic = _get(db, LearningTopic, topic_id, "Tema")
    rows = db.scalars(select(LearningEntry).where(LearningEntry.topic_id == topic.id)
                      .order_by(LearningEntry.day.desc(), LearningEntry.created_at.desc()).limit(300))
    return [learning.entry_out(e, {topic.id: topic.name}) for e in rows]


@router.post("/entries", status_code=status.HTTP_201_CREATED)
def create_entry(body: EntryIn, db: Session = Depends(get_db)):
    try:
        e = learning.add_entry(db, body.kind, body.text, body.topic_id, body.answer, body.day)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return learning.entry_out(e)


@router.patch("/entries/{entry_id}")
def update_entry(entry_id: uuid.UUID, body: EntryUpdate, db: Session = Depends(get_db)):
    e = _get(db, LearningEntry, entry_id, "Apunte")
    data = body.model_dump(exclude_unset=True)
    if "text" in data and data["text"]:
        e.text = data["text"].strip()
    if "answer" in data:
        e.answer = (data["answer"] or "").strip() or None
    if "topic_id" in data:
        if data["topic_id"] and db.get(LearningTopic, data["topic_id"]) is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Ese tema no existe")
        e.topic_id = data["topic_id"]
    if "answered" in data:
        e.answered_at = datetime.now(UTC) if data["answered"] else None
    db.commit()
    return learning.entry_out(e)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_get(db, LearningEntry, entry_id, "Apunte"))
    db.commit()


@router.post("/entries/{entry_id}/review")
def review(entry_id: uuid.UUID, body: ReviewIn, db: Session = Depends(get_db)):
    e = _get(db, LearningEntry, entry_id, "Concepto")
    if e.kind != "concept":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Solo se repasan los conceptos")
    return learning.entry_out(learning.review(db, e, body.grade))


@router.post("/goals", status_code=status.HTTP_201_CREATED)
def create_goal(body: GoalIn, db: Session = Depends(get_db)):
    if body.topic_id:
        _get(db, LearningTopic, body.topic_id, "Tema")
    g = LearningGoal(**body.model_dump())
    db.add(g)
    db.commit()
    return learning.goal_out(g, learning.job_start(db))


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: uuid.UUID, body: GoalUpdate, db: Session = Depends(get_db)):
    g = _get(db, LearningGoal, goal_id, "Hito")
    data = body.model_dump(exclude_unset=True)
    if "done" in data:
        g.done_at = datetime.now(UTC) if data.pop("done") else None
    for k, v in data.items():
        if v is not None:
            setattr(g, k, v)
    db.commit()
    return learning.goal_out(g, learning.job_start(db))


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: uuid.UUID, db: Session = Depends(get_db)):
    db.delete(_get(db, LearningGoal, goal_id, "Hito"))
    db.commit()
