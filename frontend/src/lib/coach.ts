// Jarvis coach: check-ins de mañana y noche, retos de 2027 y revisiones.
import { qs, request, send } from "./api";
import type { CategoryKey } from "./life";

export type CheckInKind = "morning" | "evening";
export type ReplyStatus = "pending" | "ready" | "off" | "error";

export type MorningReply = { focus: string; plan: { time: string; title: string; why: string }[]; message: string; watch_out: string | null };
export type EveningReply = { message: string; highlight: string; tweak: string; tomorrow: string[]; bedtime: string };

export type CheckIn = {
  id: string;
  day: string;
  kind: CheckInKind;
  energy: number | null;
  mood: number | null;
  answers: { priorities?: string[]; intention?: string; wins?: string; blockers?: string; gratitude?: string; tomorrow?: string };
  reply: MorningReply | EveningReply | null;
  reply_status: ReplyStatus;
  updated_at: string;
};

export type CheckInInput = {
  energy?: number | null;
  mood?: number | null;
  priorities?: string[];
  intention?: string | null;
  wins?: string | null;
  blockers?: string | null;
  gratitude?: string | null;
  tomorrow?: string | null;
};

export type GoalKind = "habit" | "hours" | "count" | "milestones";
export type GoalStatus = "done" | "upcoming" | "missed" | "starting" | "on_track" | "ahead" | "behind";
export type Milestone = { id: string; title: string; done_on: string | null };

export type Goal = {
  id: string;
  title: string;
  area: string | null;
  color: string;
  why: string;
  kind: GoalKind;
  target: number;
  unit: string | null;
  habit_id: string | null;
  habit_name: string | null;
  category: CategoryKey | null;
  milestones: Milestone[];
  starts_on: string;
  ends_on: string;
  archived: boolean;
  value: number;
  week_value: number | null;
  progress: number;
  expected: number;
  status: GoalStatus;
  days_left: number;
  remaining: number;
  per_week_needed: number;
  projection: number | null;
};

export type GoalInput = Partial<Pick<Goal, "title" | "area" | "color" | "why" | "target" | "unit" | "habit_id" | "category" | "starts_on" | "ends_on">> & {
  kind?: GoalKind;
  milestones?: { id?: string; title: string; done_on?: string | null }[];
  archived?: boolean;
};

export type Snapshot = {
  habits_done: number;
  habits_due: number;
  score: number | null;
  done: string[];
  missing: string[];
  minutes: Partial<Record<CategoryKey, number>>;
  sleep_minutes: number | null;
  bedtime: string | null;
  tasks_done: number;
  learned: number;
};

export type ReviewStats = {
  first: string;
  last: string;
  score: number | null;
  previous_score: number | null;
  perfect_days: number;
  tracked_days: number;
  best_streak: number;
  habits: { name: string; color: string; adherence: number | null; done: number; due: number; streak: number }[];
  categories: { category: CategoryKey; minutes: number; previous: number }[];
  sleep: { avg_minutes: number | null; avg_bedtime: string | null; avg_wake: string | null; bedtime_on_target: number | null; nights: number; previous_avg_minutes: number | null };
  goals: { id: string; title: string; kind: GoalKind; unit: string | null; color: string; value: number; target: number; progress: number; expected: number; status: GoalStatus; gained: number }[];
  energy: number | null;
  mood: number | null;
  checkins: number;
  learning: { til: number; questions: number; concepts: number };
  tasks_done: number;
};

export type ReviewAi = { title: string; summary: string; highlights: string[]; improve: string[]; focus_next: string[]; goals: { goal_id: string; note: string }[] };

export type Review = {
  id: string;
  period: "week" | "month";
  starts_on: string;
  ends_on: string;
  stats: ReviewStats;
  answers: { wins?: string; lessons?: string; focus?: string };
  ai: ReviewAi | null;
  status: ReplyStatus;
  updated_at: string;
  complete: boolean;
};

export type MoodDay = { date: string; energy: number | null; mood: number | null };

export type CoachToday = {
  date: string;
  morning: CheckIn | null;
  evening: CheckIn | null;
  moment: CheckInKind;
  snapshot: Snapshot;
  goals: Goal[];
  latest_review: Review | null;
  mood: MoodDay[];
  ai: boolean;
};

export const coachApi = {
  today: () => request<CoachToday>("/api/coach/today"),
  saveCheckIn: (day: string, kind: CheckInKind, body: CheckInInput) => request<CheckIn>(`/api/coach/checkins/${day}/${kind}`, send("PUT", body)),
  goals: (archived = false) => request<Goal[]>(`/api/coach/goals${qs({ archived: archived || undefined })}`),
  createGoal: (body: GoalInput & { title: string; kind: GoalKind }) => request<Goal>("/api/coach/goals", send("POST", body)),
  updateGoal: (id: string, body: GoalInput) => request<Goal>(`/api/coach/goals/${id}`, send("PATCH", body)),
  deleteGoal: (id: string) => request<void>(`/api/coach/goals/${id}`, send("DELETE")),
  progress: (id: string, delta: number, note?: string) => request<Goal>(`/api/coach/goals/${id}/progress`, send("POST", { delta, note })),
  milestone: (id: string, milestoneId: string, done: boolean) => request<Goal>(`/api/coach/goals/${id}/milestones/${milestoneId}`, send("PUT", { done })),
  reviews: (period?: "week" | "month") => request<Review[]>(`/api/coach/reviews${qs({ period })}`),
  review: (id: string) => request<Review>(`/api/coach/reviews/${id}`),
  openReview: (period: "week" | "month", day?: string) => request<Review>(`/api/coach/reviews/${period}${qs({ day })}`, send("POST")),
  reviewAnswers: (id: string, body: Review["answers"]) => request<Review>(`/api/coach/reviews/${id}/answers`, send("PUT", body)),
};

export const GOAL_KINDS: { value: GoalKind; label: string; hint: string }[] = [
  { value: "habit", label: "Hábito", hint: "Cuenta los días que cumples un hábito" },
  { value: "hours", label: "Horas", hint: "Suma las horas de una categoría de tu bitácora" },
  { value: "count", label: "Contador", hint: "Lo subes tú: libros, quedadas, kilos…" },
  { value: "milestones", label: "Hitos", hint: "Una lista de pasos hasta conseguirlo" },
];

export const STATUS: Record<GoalStatus, { label: string; tone: "success" | "accent" | "warning" | "danger" | "neutral" }> = {
  done: { label: "Conseguido", tone: "success" },
  ahead: { label: "Vas por delante", tone: "success" },
  on_track: { label: "Al día", tone: "accent" },
  starting: { label: "Arrancando", tone: "neutral" },
  behind: { label: "Por detrás", tone: "warning" },
  upcoming: { label: "Aún no empieza", tone: "neutral" },
  missed: { label: "No llegó", tone: "danger" },
};

export const SCALE = ["", "Muy baja", "Baja", "Normal", "Buena", "Muy buena"];

export function goalUnit(g: Pick<Goal, "kind" | "unit" | "target">, n = g.target) {
  if (g.kind === "habit") return n === 1 ? "día" : "días";
  if (g.kind === "hours") return "h";
  if (g.kind === "milestones") return n === 1 ? "hito" : "hitos";
  return g.unit || "";
}

export const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("es-ES", { maximumFractionDigits: 1 }));
