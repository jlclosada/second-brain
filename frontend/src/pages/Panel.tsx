import condensedFont from "@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wdth-normal.woff2?url";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Palette, Sun, Target } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { DumpCard, HabitsCard, LineCard, ListCard, MoveCard, PlanCard, QuitsCard, ReadingCard, SleepCard, Top3Card, TodayHero, WaterCard } from "../components/panel/TodayCards";
import { ThemeSheet } from "../components/panel/ThemeSheet";
import { WeekBoard } from "../components/panel/WeekBoard";
import { GoalsCard, planYear, PlanYearSheet, RateCard, WheelCard, WordCard, YearDays } from "../components/panel/YearCards";
import { cx, Loading } from "../components/ui";
import { api } from "../lib/api";
import { capitalize, fmt } from "../lib/dates";
import { Page } from "../lib/nav";
import { PANEL_KEY, panelApi, type Theme } from "../lib/panel";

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

type Tab = "hoy" | "semana" | "ano";

export default function PanelPage() {
  useCondensedFont();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("vista") as Tab) || "hoy";
  const setTab = (t: Tab) => setParams(t === "hoy" ? {} : { vista: t }, { replace: true });
  const [themeOpen, setThemeOpen] = useState(false);
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, staleTime: 60_000 });
  const theme = ((me.data?.prefs as Record<string, unknown> | undefined)?.theme as Theme | undefined) ?? null;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const tabs: { key: Tab; label: string; icon: typeof Sun }[] = [
    { key: "hoy", label: "Hoy", icon: Sun },
    { key: "semana", label: "Semana", icon: CalendarDays },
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
          <button type="button" onClick={() => setThemeOpen(true)} aria-label="Colores del panel" title="Colores" className="flex size-10 items-center justify-center rounded-full border border-white/10 bg-black/30 text-muted backdrop-blur-md hover:text-ink">
            <Palette size={17} />
          </button>
        </div>
      </header>

      {tab === "hoy" && <TodayTab />}
      {tab === "semana" && <WeekBoard />}
      {tab === "ano" && <YearTab />}

      <ThemeSheet open={themeOpen} onClose={() => setThemeOpen(false)} current={theme} />
    </Page>
  );
}

function TodayTab() {
  const q = useQuery({ queryKey: PANEL_KEY, queryFn: panelApi.today, refetchInterval: 60_000 });
  const v = q.data;
  if (!v) return q.isError ? <p className="text-clay">No se pudo cargar el panel: {q.error.message}</p> : <Loading />;
  return (
    <div className="grid auto-rows-min gap-4 sm:grid-cols-2 lg:grid-cols-12">
      <TodayHero v={v} i={0} />
      <DumpCard v={v} i={1} />
      <Top3Card v={v} i={2} />
      <PlanCard v={v} i={3} />
      <WaterCard v={v} i={4} />
      <SleepCard v={v} i={5} />
      <MoveCard v={v} i={6} />
      <HabitsCard v={v} i={7} />
      <ReadingCard v={v} i={8} />
      <ListCard v={v} i={9} />
      <QuitsCard v={v} i={10} />
      <LineCard v={v} i={11} />
    </div>
  );
}

function YearTab() {
  const today = useQuery({ queryKey: PANEL_KEY, queryFn: panelApi.today });
  const wheel = useQuery({ queryKey: ["life", "panel", "wheel"], queryFn: panelApi.wheel });
  const [planning, setPlanning] = useState(false);
  if (!today.data || !wheel.data) return <Loading />;
  return (
    <div className="grid auto-rows-min gap-4 lg:grid-cols-12">
      <WordCard prefs={today.data.prefs} wheel={wheel.data} onPlan={() => setPlanning(true)} />
      <WheelCard wheel={wheel.data} />
      <RateCard wheel={wheel.data} />
      <GoalsCard />
      <YearDays />
      <PlanYearSheet open={planning} onClose={() => setPlanning(false)} prefs={today.data.prefs} />
    </div>
  );
}
