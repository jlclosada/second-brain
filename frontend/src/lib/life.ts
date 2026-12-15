// Rutina: hábitos, bitácora de horas y métricas.
import {
  Armchair,
  BedDouble,
  BookOpen,
  Brain,
  Briefcase,
  Car,
  Dumbbell,
  Footprints,
  GlassWater,
  Guitar,
  Heart,
  Home,
  Languages,
  Leaf,
  Moon,
  Music,
  Palette,
  PenLine,
  Sparkles,
  Sun,
  UsersRound,
  Utensils,
  type LucideIcon,
} from "lucide-react";

import { qs, request, send } from "./api";

export type CategoryKey = "trabajo" | "hobby" | "aprendizaje" | "casa" | "social" | "deporte" | "sueno" | "descanso" | "desplazamiento";

/**
 * Colores de las categorías en gráficos: ocho tonos validados para daltonismo sobre el fondo oscuro
 * (en este orden, que es también el de apilado). Desplazamiento va en gris: es «lo demás».
 */
export const CATEGORIES: { key: CategoryKey; label: string; short: string; color: string; icon: LucideIcon }[] = [
  { key: "trabajo", label: "Trabajo", short: "Trabajo", color: "#338ced", icon: Briefcase },
  { key: "hobby", label: "Hobbies", short: "Hobby", color: "#e76624", icon: Guitar },
  { key: "aprendizaje", label: "Aprendizaje", short: "Aprender", color: "#00a888", icon: Brain },
  { key: "casa", label: "Casa y recados", short: "Casa", color: "#d28e05", icon: Home },
  { key: "social", label: "Amigos y familia", short: "Amigos", color: "#e24d8b", icon: UsersRound },
  { key: "deporte", label: "Deporte", short: "Deporte", color: "#0aac23", icon: Dumbbell },
  { key: "sueno", label: "Sueño", short: "Dormir", color: "#9887ef", icon: BedDouble },
  { key: "descanso", label: "Descanso", short: "Descanso", color: "#eb6263", icon: Armchair },
  { key: "desplazamiento", label: "Desplazamiento", short: "Trayecto", color: "#6b7385", icon: Car },
];
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c])) as Record<CategoryKey, (typeof CATEGORIES)[number]>;

export const HABIT_ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  dumbbell: Dumbbell,
  footprints: Footprints,
  "book-open": BookOpen,
  brain: Brain,
  languages: Languages,
  "glass-water": GlassWater,
  moon: Moon,
  sun: Sun,
  leaf: Leaf,
  heart: Heart,
  users: UsersRound,
  guitar: Guitar,
  music: Music,
  palette: Palette,
  "pen-line": PenLine,
  utensils: Utensils,
  briefcase: Briefcase,
};
export const habitIcon = (name: string) => HABIT_ICONS[name] ?? Sparkles;

export const HABIT_COLORS = ["cobalt", "moss", "ochre", "rose", "violet", "cyan", "plum", "teal", "clay", "slate"] as const;

export type HabitKind = "check" | "count" | "duration";
export type TimeOfDay = "morning" | "afternoon" | "evening";
export type DayState = "done" | "partial" | "missed" | "pending" | "skipped" | "rest" | "none";

export type Habit = {
  id: string;
  name: string;
  icon: string;
  color: string;
  area: string | null;
  kind: HabitKind;
  target: number;
  unit: string | null;
  days: number[];
  per_week: number | null;
  category: CategoryKey | null;
  time_of_day: TimeOfDay | null;
  why: string | null;
  sort: number;
  starts_on: string | null;
  archived: boolean;
  created_at: string;
};

export type HabitToday = Habit & {
  value: number;
  logged: number | null;
  tracked_minutes: number;
  skipped: boolean;
  note: string | null;
  done: boolean;
  scheduled: boolean;
  streak: number;
  best_streak: number;
  week_done: number;
  last7: { date: string; state: DayState }[];
};

export type TimeEntry = {
  id: string;
  category: CategoryKey;
  title: string | null;
  started_at: string;
  ended_at: string | null;
  minutes: number;
  note: string | null;
  rating: number | null;
  source: "manual" | "timer" | "jarvis";
  running: boolean;
  topic_id: string | null;
};

export type LifePrefs = { bedtime_target: string; wake_target: string; sleep_hours_target: number };

export type DayView = {
  date: string;
  is_today: boolean;
  habits: HabitToday[];
  score: number | null;
  done: number;
  due: number;
  entries: TimeEntry[];
  events: { id: string; title: string; starts_at: string; ends_at: string; all_day: boolean; color: string }[];
  running: TimeEntry | null;
  night: { bedtime: string; wake: string; minutes: number; rating: number | null } | null;
  prefs: LifePrefs;
};

export type MetricsRange = "week" | "month" | "quarter" | "year";

export type Metrics = {
  first: string;
  last: string;
  summary: { score: number | null; previous_score: number | null; perfect_days: number; tracked_days: number; logged_minutes: number; best_streak: number };
  days: {
    date: string;
    due: number;
    done: number;
    score: number | null;
    minutes: Partial<Record<CategoryKey, number>>;
    sleep_minutes: number | null;
    bedtime: string | null;
    wake: string | null;
  }[];
  habits: (Habit & { adherence: number | null; done: number; due: number; streak: number; best_streak: number; total: number; series: { date: string; state: DayState }[] })[];
  categories: { category: CategoryKey; minutes: number; per_day: number }[];
  sleep: {
    nights: number;
    avg_minutes: number | null;
    avg_bedtime: string | null;
    avg_wake: string | null;
    bedtime_on_target: number | null;
    consistency_minutes: number | null;
    target_hours: number;
    bedtime_target: string;
    wake_target: string;
  };
};

export type HabitInput = Partial<Omit<Habit, "id" | "archived" | "created_at">> & { name?: string; archived?: boolean };

export const lifeApi = {
  day: (day?: string) => request<DayView>(`/api/life/day${qs({ day })}`),
  habits: (archived = false) => request<Habit[]>(`/api/life/habits${qs({ archived: archived || undefined })}`),
  createHabit: (body: HabitInput & { name: string }) => request<Habit>("/api/life/habits", send("POST", body)),
  updateHabit: (id: string, body: HabitInput) => request<Habit>(`/api/life/habits/${id}`, send("PATCH", body)),
  deleteHabit: (id: string) => request<void>(`/api/life/habits/${id}`, send("DELETE")),
  log: (id: string, day: string, body: { value?: number; add?: boolean; skipped?: boolean; note?: string } = {}) =>
    request<HabitToday>(`/api/life/habits/${id}/log/${day}`, send("PUT", body)),
  unlog: (id: string, day: string) => request<HabitToday>(`/api/life/habits/${id}/log/${day}`, send("DELETE")),
  createEntry: (body: { category: CategoryKey; title?: string; started_at: string; ended_at?: string | null; note?: string; rating?: number | null }) =>
    request<TimeEntry>("/api/life/time", send("POST", body)),
  updateEntry: (id: string, body: Partial<Pick<TimeEntry, "category" | "title" | "started_at" | "ended_at" | "note" | "rating">>) =>
    request<TimeEntry>(`/api/life/time/${id}`, send("PATCH", body)),
  deleteEntry: (id: string) => request<void>(`/api/life/time/${id}`, send("DELETE")),
  start: (category: CategoryKey, title?: string, minutes_ago = 0, topic_id?: string | null) =>
    request<{ running: TimeEntry; stopped: TimeEntry | null }>("/api/life/timer/start", send("POST", { category, title, minutes_ago, topic_id })),
  stop: (body: { rating?: number; note?: string; minutes_ago?: number } = {}) => request<{ stopped: TimeEntry }>("/api/life/timer/stop", send("POST", body)),
  metrics: (range: MetricsRange, end?: string) => request<Metrics>(`/api/life/metrics${qs({ range, end })}`),
  year: (year: number) => request<{ year: number; days: { date: string; score: number | null; done: number; due: number }[] }>(`/api/life/year/${year}`),
};

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)} %`);

export function duration(minutes: number) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest}` : `${h} h`;
}

export const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

export function frequencyLabel(h: Pick<Habit, "days" | "per_week">) {
  if (h.per_week) return `${h.per_week} ${h.per_week === 1 ? "vez" : "veces"} por semana`;
  if (h.days.length === 7) return "Cada día";
  if (h.days.join() === "0,1,2,3,4") return "Entre semana";
  if (h.days.join() === "5,6") return "Fines de semana";
  return h.days.map((d) => WEEKDAYS[d]).join(" · ");
}

export function targetLabel(h: Pick<Habit, "kind" | "target" | "unit">) {
  if (h.kind === "check") return null;
  if (h.kind === "duration") return duration(h.target);
  return `${h.target} ${h.unit ?? "veces"}`;
}

/** Plantillas para empezar 2027 con un toque. */
export const HABIT_TEMPLATES: (HabitInput & { name: string })[] = [
  { name: "Deporte", icon: "dumbbell", color: "moss", kind: "duration", target: 30, unit: "min", category: "deporte", time_of_day: "morning", area: "Salud", why: "Moverme cada día, sin excusas." },
  { name: "Aprender para el trabajo", icon: "brain", color: "cyan", kind: "duration", target: 30, unit: "min", category: "aprendizaje", days: [0, 1, 2, 3, 4], area: "Trabajo", why: "Estar a tope en el nuevo trabajo." },
  { name: "Leer", icon: "book-open", color: "ochre", kind: "duration", target: 20, unit: "min", time_of_day: "evening", area: "Crecimiento" },
  { name: "Dormir 7 h y media", icon: "moon", color: "violet", kind: "duration", target: 450, unit: "min", category: "sueno", area: "Salud" },
  { name: "Tiempo con amigos", icon: "users", color: "rose", kind: "check", per_week: 2, category: "social", area: "Relaciones" },
  { name: "Hobby", icon: "guitar", color: "plum", kind: "duration", target: 30, unit: "min", per_week: 3, category: "hobby", area: "Ocio" },
  { name: "Beber agua", icon: "glass-water", color: "teal", kind: "count", target: 8, unit: "vasos", area: "Salud" },
  { name: "Planificar el día", icon: "pen-line", color: "cobalt", kind: "check", time_of_day: "morning", area: "Organización" },
];

// ── Huecos libres ─────────────────────────────────────────────────────────

export type Suggestion = {
  kind: "habit" | "task" | "focus" | "rest" | "social" | "study" | "review" | "question" | "idea";
  title: string;
  minutes: number;
  reason: string;
  category: CategoryKey | null;
  habit_id: string | null;
  task_id: string | null;
  topic_id: string | null;
};

export type Gap = { start: string; end: string; minutes: number; context: "work" | "free"; now: boolean; suggestions: Suggestion[] };

export type GapsView = {
  date: string;
  window: { start: string; end: string };
  work: [string, string] | null;
  free_minutes: number;
  gaps: Gap[];
  prefs: LifePrefs & { work_days: number[]; work_start: string; work_end: string; gap_alerts: boolean; min_gap_minutes: number };
  /** Quién decide las propuestas: Claude (ready), Claude pensando (pending), reglas (off / error). */
  ai: "ready" | "pending" | "off" | "error";
  headline: string | null;
};

export const planApi = {
  gaps: (day?: string) => request<GapsView>(`/api/plan/gaps${qs({ day })}`),
  block: (body: { title: string; starts_at: string; ends_at: string; habit_id?: string | null; task_id?: string | null }) =>
    request<unknown>("/api/plan/block", send("POST", body)),
};
