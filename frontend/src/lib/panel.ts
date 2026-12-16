// Panel del día: Hoy, Semana y el año en tarjetas, más los temas de color.
import { qs, request, send, type Task } from "./api";
import type { HabitToday } from "./life";

export type PlanItem = {
  kind: "event" | "task";
  id: string;
  title: string;
  time: string | null;
  minutes: number | null;
  part: "morning" | "afternoon" | "evening" | "anytime";
  done: boolean;
  repeats: boolean;
  color?: string;
  overdue?: boolean;
  priority?: number;
  /** Se puede arrastrar: su calendario admite cambios y no se repite. */
  movable: boolean;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  due_date?: string | null;
};

export type Quit = { id: string; name: string; since: string; days: number; best_days: number; resets: number; color: string; archived: boolean };

export type PanelPrefs = { water_target: number; move_target: number; reading_book: string; reading_target: number; word: string; word_line: string };

export type PanelToday = {
  date: string;
  is_today: boolean;
  now: string;
  name: string;
  greeting: string;
  progress: number;
  parts: Partial<Record<"habits" | "tasks" | "top3" | "water" | "move" | "reading", number>>;
  next_up: PlanItem | null;
  days_left_year: number;
  year_progress: number;
  plan: PlanItem[];
  top3: { items: string[]; done: number[] };
  habits: HabitToday[];
  water: { value: number; target: number };
  move: { value: number; manual: number; tracked: number; target: number };
  sleep: { nights: { date: string; hours: number | null }[]; last: number | null; average: number | null; target: number };
  reading: { book: string; pages: number; target: number; streak: number };
  checkin: { energy: number | null; mood: number | null; reply_status: string | null };
  line: string | null;
  quits: Quit[];
  list: { count: number; items: Task[] };
  prefs: PanelPrefs;
  ai: boolean;
};

export type DumpItem = {
  kind: "task" | "event" | "note" | "reminder";
  title: string;
  due_date: string | null;
  due_time: string | null;
  starts_at: string | null;
  remind_at: string | null;
  body: string | null;
  bucket: "hoy" | "semana" | "lista" | "notas";
  created_id: string | null;
};

export type WeekView = { start: string; end: string; today: string; days: { date: string; items: PlanItem[] }[] };

export type WheelArea = { key: string; label: string; score: number | null; previous: number | null };
export type Wheel = { areas: WheelArea[]; average: number | null; lowest: string | null; rated_on: string | null; history: { day: string; average: number | null }[] };
export type WheelAdvice = { area: string; message: string; actions: string[]; habit: string | null; by: "claude" | "reglas" };
export type YearPlan = { word: string | null; message: string; goals: { title: string; area: string | null; why: string; steps: string[] }[] };

export type DayPatch = Partial<{
  water: number;
  water_delta: number;
  move_minutes: number;
  move_minutes_delta: number;
  pages: number;
  pages_delta: number;
  line: string;
  top_done: number[];
}>;

// Bajo «life»: al marcar un hábito o apuntar en la bitácora desde otra pantalla, el panel se refresca solo.
export const PANEL_KEY = ["life", "panel", "today"];

export const panelApi = {
  today: () => request<PanelToday>("/api/panel/today"),
  day: (day: string, body: DayPatch) => request<PanelToday>(`/api/panel/day/${day}`, send("PATCH", body)),
  top3: (day: string, priorities: string[]) => request<PanelToday>(`/api/panel/day/${day}/top3`, send("PUT", { priorities })),
  check: (day: string, body: { energy?: number | null; mood?: number | null }) => request<PanelToday>(`/api/panel/day/${day}/check`, send("PUT", body)),
  sleep: (day: string, hours: number) => request<PanelToday>(`/api/panel/day/${day}/sleep`, send("PUT", { hours })),
  dump: (text: string) => request<{ parsed_by: "claude" | "reglas"; items: DumpItem[] }>("/api/panel/dump", send("POST", { text })),
  week: (start?: string) => request<WeekView>(`/api/panel/week${qs({ start })}`),
  range: (start: string, end: string) => request<WeekView>(`/api/panel/range${qs({ start, end })}`),
  layout: (tab: "hoy" | "ano", cards: { id: string; span: number; rows: number; hidden: boolean }[]) => request<unknown>(`/api/panel/layout/${tab}`, send("PUT", { cards })),
  year: (year: number) => request<{ year: number; logged: number; days: { date: string; score: number | null; line: string | null }[] }>(`/api/panel/year/${year}`),
  settings: (body: Partial<PanelPrefs>) => request<PanelPrefs>("/api/panel/settings", send("PUT", body)),
  theme: (body: Theme) => request<Theme>("/api/panel/theme", send("PUT", body)),
  resetTheme: () => request<void>("/api/panel/theme", send("DELETE")),
  createQuit: (body: { name: string; since?: string }) => request<Quit>("/api/panel/quits", send("POST", body)),
  updateQuit: (id: string, body: Partial<Pick<Quit, "name" | "since" | "color" | "archived">>) => request<Quit>(`/api/panel/quits/${id}`, send("PATCH", body)),
  resetQuit: (id: string) => request<Quit>(`/api/panel/quits/${id}/reset`, send("POST")),
  wheel: () => request<Wheel>("/api/panel/wheel"),
  rate: (scores: Record<string, number>) => request<Wheel>("/api/panel/wheel", send("PUT", { scores })),
  advice: (refresh = false) => request<WheelAdvice>(`/api/panel/wheel/advice${qs({ refresh: refresh || undefined })}`, send("POST")),
  planYear: () => request<YearPlan>("/api/panel/plan-year", send("POST")),
  steps: (goalId: string) => request<{ steps: string[] }>(`/api/panel/goals/${goalId}/steps`, send("POST")),
};

// ── Temas ─────────────────────────────────────────────────────────────────

export type Theme = { preset: string; accent: string; background: string; card: string; glow: string; glass: number; radius: number };

export const THEMES: (Theme & { label: string })[] = [
  { preset: "jarvis", label: "Jarvis", accent: "#6f9cff", background: "#0a0c11", card: "#11141b", glow: "#4f7dff", glass: 0.45, radius: 20 },
  { preset: "brasa", label: "Brasa", accent: "#ff6a2b", background: "#0b0705", card: "#1a110c", glow: "#ff4a10", glass: 0.6, radius: 22 },
  { preset: "bosque", label: "Bosque", accent: "#3ddc97", background: "#060c09", card: "#0f1a14", glow: "#16a065", glass: 0.5, radius: 18 },
  { preset: "oceano", label: "Océano", accent: "#38bdf8", background: "#050a11", card: "#0c1622", glow: "#0b84d8", glass: 0.55, radius: 20 },
  { preset: "lavanda", label: "Lavanda", accent: "#a78bfa", background: "#0a0812", card: "#15111f", glow: "#7a55ff", glass: 0.6, radius: 26 },
  { preset: "coral", label: "Coral", accent: "#ff7ab6", background: "#0e070b", card: "#1b0f16", glow: "#f0428c", glass: 0.55, radius: 24 },
  { preset: "arena", label: "Arena", accent: "#f5b14c", background: "#0d0b07", card: "#1a1610", glow: "#c97f12", glass: 0.4, radius: 14 },
  { preset: "grafito", label: "Grafito", accent: "#e7e9ee", background: "#09090b", card: "#141417", glow: "#5b5f6b", glass: 0.25, radius: 10 },
];

const THEME_VARS = ["--cobalt", "--cobalt-soft", "--paper", "--night", "--surface", "--raised", "--sunken", "--glass", "--line", "--line-strong", "--glow", "--panel-alpha", "--panel-blur", "--panel-radius"];

/** Pinta el tema en las variables CSS de toda la app (sin tema: los colores de Jarvis de siempre). */
export function applyTheme(t: Theme | null | undefined) {
  const root = document.documentElement.style;
  if (!t) {
    THEME_VARS.forEach((k) => root.removeProperty(k));
    return;
  }
  const set = (k: string, v: string) => root.setProperty(k, v);
  set("--cobalt", t.accent);
  set("--cobalt-soft", `color-mix(in srgb, ${t.accent} 15%, transparent)`);
  set("--paper", t.background);
  set("--night", t.background);
  set("--surface", t.card);
  set("--glass", t.card);
  set("--raised", `color-mix(in srgb, ${t.card} 90%, white)`);
  set("--sunken", `color-mix(in srgb, ${t.card} 60%, ${t.background})`);
  set("--line", `color-mix(in srgb, ${t.card} 84%, white)`);
  set("--line-strong", `color-mix(in srgb, ${t.card} 74%, white)`);
  set("--glow", t.glow);
  set("--panel-alpha", `${Math.round(100 - t.glass * 55)}%`);
  set("--panel-blur", `${Math.round(t.glass * 28)}px`);
  set("--panel-radius", `${t.radius}px`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.background);
}

export const MOOD_LABELS = ["Fatal", "Flojo", "Normal", "Bien", "Genial"];
export const ENERGY_LABELS = ["Sin pilas", "Baja", "Media", "Alta", "A tope"];
