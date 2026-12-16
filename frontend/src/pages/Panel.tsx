import condensedFont from "@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wdth-normal.woff2?url";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, Palette, SlidersHorizontal, Sun, Target } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Board, type CardDef, type Slot } from "../components/panel/Board";
import { CalendarBoard } from "../components/panel/CalendarBoard";
import { JarvisCard } from "../components/panel/JarvisCard";
import { DumpCard, HabitsCard, LineCard, ListCard, MailCard, MoveCard, PlanCard, QuitsCard, ReadingCard, SleepCard, Top3Card, TodayHero, WaterCard } from "../components/panel/TodayCards";
import { ThemeSheet } from "../components/panel/ThemeSheet";
import { GoalsCard, planYear, PlanYearSheet, RateCard, WheelCard, WordCard, YearDays } from "../components/panel/YearCards";
import { cx, Loading } from "../components/ui";
import { api } from "../lib/api";
import { capitalize, fmt } from "../lib/dates";
import { Page } from "../lib/nav";
import { PANEL_KEY, panelApi, type PanelToday, type Theme } from "../lib/panel";

// Titulares estrechos (Bricolage con el eje de anchura): solo se descargan al abrir el panel.
let fontLoaded = false;
function useCondensedFont() {
  useEffect(() => {
    if (fontLoaded || typeof FontFace === "undefined") return;
    fontLoaded = true;
    new FontFace("Panel Display", `url(${condensedFont})`, { weight: "200 800", stretch: "75% 100%" })
      .load()
      .then((f) => document.fonts.add(f))
      .catch(() => {});
  }, []);
}

type Tab = "hoy" | "agenda" | "ano";

export default function PanelPage() {
  useCondensedFont();
  const [params, setParams] = useSearchParams();
  const tab = ((params.get("vista") === "semana" ? "agenda" : params.get("vista")) as Tab) || "hoy";
  const [editing, setEditing] = useState(false);
  const setTab = (t: Tab) => setParams(t === "hoy" ? {} : { vista: t }, { replace: true });
  const [themeOpen, setThemeOpen] = useState(false);
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, staleTime: 60_000 });
  const prefs = me.data?.prefs as Record<string, unknown> | undefined;
  const theme = (prefs?.theme as Theme | undefined) ?? null;
  const layout = prefs?.panel_layout as Partial<Record<"hoy" | "ano", Slot[]>> | undefined;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const tabs: { key: Tab; label: string; icon: typeof Sun }[] = [
    { key: "hoy", label: "Hoy", icon: Sun },
    { key: "agenda", label: "Agenda", icon: CalendarDays },
    { key: "ano", label: String(planYear()), icon: Target },
  ];

  return (
    <Page>
      <div className="panel-glow" aria-hidden />
      <header className="mb-5 flex items-center gap-3">
        <nav aria-label="Vistas del panel" className="flex rounded-full border border-white/10 bg-black/30 p-1 backdrop-blur-md">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              aria-current={tab === key ? "page" : undefined}
              className={cx("relative inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium sm:px-4 transition-colors", tab === key ? "text-paper" : "text-muted hover:text-ink")}
            >
              {tab === key && <motion.span layoutId="panel-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
              <Icon size={15} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden text-right font-mono leading-tight sm:block">
            <p className="text-sm font-semibold tabular">{fmt(now, "HH:mm")}</p>
            <p className="text-xs text-faint">{capitalize(fmt(now, "EEE d MMM")).replace(/\./g, "")}</p>
          </div>
          {tab !== "agenda" && (
            <button
              type="button"
              onClick={() => setEditing(!editing)}
              aria-pressed={editing}
              title={editing ? "Terminar" : "Mover, ocultar o cambiar el tamaño de las tarjetas"}
              className={cx("inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm backdrop-blur-md", editing ? "panel-accent-btn border-transparent font-semibold" : "border-white/10 bg-black/30 text-muted hover:text-ink")}
            >
              {editing ? <Check size={16} /> : <SlidersHorizontal size={16} />}
              <span className="hidden sm:inline">{editing ? "Listo" : "Personalizar"}</span>
            </button>
          )}
          <button type="button" onClick={() => setThemeOpen(true)} aria-label="Colores del panel" title="Colores" className="flex size-10 items-center justify-center rounded-full border border-white/10 bg-black/30 text-muted backdrop-blur-md hover:text-ink">
            <Palette size={17} />
          </button>
        </div>
      </header>

      {editing && tab !== "agenda" && <p className="mb-3 text-sm text-muted">Arrastra las tarjetas para cambiar el orden. Con los botones de cada una la haces más ancha, más alta o la ocultas. Se guarda solo.</p>}
      {tab === "hoy" && <TodayTab saved={layout?.hoy} editing={editing} />}
      {tab === "agenda" && <CalendarBoard />}
      {tab === "ano" && <YearTab saved={layout?.ano} editing={editing} />}

      <ThemeSheet open={themeOpen} onClose={() => setThemeOpen(false)} current={theme} />
    </Page>
  );
}

const todayDefs = (v: PanelToday): CardDef[] => [
  { id: "hoy", label: "Hoy", span: 5, render: () => <TodayHero v={v} /> },
  { id: "jarvis", label: "Jarvis", span: 7, min: 4, render: () => <JarvisCard /> },
  { id: "cabeza", label: "Vacía la cabeza", span: 5, min: 3, render: () => <DumpCard v={v} /> },
  { id: "top3", label: "Tus 3 de hoy", span: 3, render: () => <Top3Card v={v} /> },
  { id: "plan", label: "Plan de hoy", span: 4, rows: 2, min: 3, render: () => <PlanCard v={v} /> },
  { id: "agua", label: "Agua", span: 2, render: () => <WaterCard v={v} /> },
  { id: "sueno", label: "Sueño", span: 3, render: () => <SleepCard v={v} /> },
  { id: "movimiento", label: "Movimiento", span: 3, render: () => <MoveCard v={v} /> },
  { id: "habitos", label: "Hábitos", span: 5, min: 3, render: () => <HabitsCard v={v} /> },
  { id: "lectura", label: "Lectura y ánimo", span: 3, render: () => <ReadingCard v={v} /> },
  { id: "lista", label: "La lista", span: 4, render: () => <ListCard v={v} /> },
  { id: "rachas", label: "Rachas", span: 4, render: () => <QuitsCard v={v} /> },
  { id: "linea", label: "Una línea al día", span: 4, render: () => <LineCard v={v} /> },
  { id: "correo", label: "Correo", span: 4, render: () => <MailCard /> },
];

function TodayTab({ saved, editing }: { saved: Slot[] | undefined; editing: boolean }) {
  const q = useQuery({ queryKey: PANEL_KEY, queryFn: panelApi.today, refetchInterval: 60_000 });
  const v = q.data;
  if (!v) return q.isError ? <p className="text-clay">No se pudo cargar el panel: {q.error.message}</p> : <Loading />;
  return <Board tab="hoy" defs={todayDefs(v)} saved={saved} editing={editing} />;
}

function YearTab({ saved, editing }: { saved: Slot[] | undefined; editing: boolean }) {
  const today = useQuery({ queryKey: PANEL_KEY, queryFn: panelApi.today });
  const wheel = useQuery({ queryKey: ["life", "panel", "wheel"], queryFn: panelApi.wheel });
  const [planning, setPlanning] = useState(false);
  if (!today.data || !wheel.data) return <Loading />;
  const prefs = today.data.prefs;
  const w = wheel.data;
  const defs: CardDef[] = [
    { id: "palabra", label: "Palabra del año", span: 7, min: 4, render: () => <WordCard prefs={prefs} wheel={w} onPlan={() => setPlanning(true)} /> },
    { id: "rueda", label: "Rueda de la vida", span: 5, rows: 2, min: 4, render: () => <WheelCard wheel={w} /> },
    { id: "areas", label: "Puntúa cada área", span: 7, min: 4, render: () => <RateCard wheel={w} /> },
    { id: "objetivos", label: "Objetivos", span: 12, min: 4, render: () => <GoalsCard /> },
    { id: "dias", label: "El año en días", span: 12, min: 6, render: () => <YearDays /> },
  ];
  return (
    <>
      <Board tab="ano" defs={defs} saved={saved} editing={editing} />
      <PlanYearSheet open={planning} onClose={() => setPlanning(false)} prefs={prefs} />
    </>
  );
}
