// Aprendizaje del nuevo trabajo.
import { request, send } from "./api";

export type Resource = { id: string; title: string; url: string | null; kind: "doc" | "curso" | "video" | "libro" | "persona" | "repo" | "otro"; done: boolean };

export type Topic = {
  id: string;
  name: string;
  area: string | null;
  color: string;
  level: number;
  target_level: number;
  priority: number;
  notes: string;
  resources: Resource[];
  resources_done: number;
  archived: boolean;
  progress: number;
  minutes: number;
  entries: number;
  concepts: number;
  open_questions: number;
  created_at: string;
};

export type EntryKind = "til" | "question" | "concept";

export type LearningEntry = {
  id: string;
  kind: EntryKind;
  day: string;
  text: string;
  answer: string | null;
  answered: boolean;
  topic_id: string | null;
  topic: string | null;
  due_on: string | null;
  interval_days: number;
  reviews: number;
  created_at: string;
};

export type Goal = { id: string; title: string; phase: 30 | 60 | 90; topic_id: string | null; done: boolean; done_at: string | null; due: string | null };

export type LearningOverview = {
  today: string;
  job_start: string | null;
  day_number: number | null;
  days_to_start: number | null;
  topics: Topic[];
  due: LearningEntry[];
  questions: LearningEntry[];
  recent: LearningEntry[];
  goals: Goal[];
  stats: { week_minutes: number; total_minutes: number; mastered: number; topics: number; til_streak: number; concepts: number; goals_done: number; goals: number };
};

export type TopicInput = Partial<Pick<Topic, "name" | "area" | "color" | "level" | "target_level" | "priority" | "notes">> & { resources?: Partial<Resource>[]; archived?: boolean };

export const learningApi = {
  overview: () => request<LearningOverview>("/api/learning"),
  createTopic: (body: TopicInput & { name: string }) => request<Topic>("/api/learning/topics", send("POST", body)),
  updateTopic: (id: string, body: TopicInput) => request<Topic>(`/api/learning/topics/${id}`, send("PATCH", body)),
  deleteTopic: (id: string) => request<void>(`/api/learning/topics/${id}`, send("DELETE")),
  topicEntries: (id: string) => request<LearningEntry[]>(`/api/learning/topics/${id}/entries`),
  addEntry: (body: { kind: EntryKind; text: string; answer?: string; topic_id?: string | null }) => request<LearningEntry>("/api/learning/entries", send("POST", body)),
  updateEntry: (id: string, body: { text?: string; answer?: string | null; answered?: boolean; topic_id?: string | null }) =>
    request<LearningEntry>(`/api/learning/entries/${id}`, send("PATCH", body)),
  deleteEntry: (id: string) => request<void>(`/api/learning/entries/${id}`, send("DELETE")),
  review: (id: string, grade: 0 | 1 | 2 | 3) => request<LearningEntry>(`/api/learning/entries/${id}/review`, send("POST", { grade })),
  addGoal: (body: { title: string; phase: 30 | 60 | 90; topic_id?: string | null }) => request<Goal>("/api/learning/goals", send("POST", body)),
  updateGoal: (id: string, body: { title?: string; done?: boolean; phase?: 30 | 60 | 90 }) => request<Goal>(`/api/learning/goals/${id}`, send("PATCH", body)),
  deleteGoal: (id: string) => request<void>(`/api/learning/goals/${id}`, send("DELETE")),
};

export const LEVELS = ["Ni idea", "Me suena", "Lo entiendo", "Me defiendo", "Lo domino", "Lo enseño"];
export const KIND_LABEL: Record<EntryKind, string> = { til: "Aprendido", question: "Duda", concept: "Concepto" };
export const RESOURCE_KINDS: Resource["kind"][] = ["doc", "curso", "video", "libro", "repo", "persona", "otro"];
