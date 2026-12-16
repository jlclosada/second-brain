import { useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { applyTheme, panelApi, THEMES, type Theme } from "../../lib/panel";
import { cx, Sheet } from "../ui";

/** Ocho temas de serie; de cada uno se puede cambiar cada color, el cristal y las esquinas. */
export function ThemeSheet({ open, onClose, current }: { open: boolean; onClose: () => void; current: Theme | null }) {
  const qc = useQueryClient();
  const [t, setT] = useState<Theme>(current ?? THEMES[0]);
  const saved = useRef(current);
  useEffect(() => {
    if (open) {
      saved.current = current;
      setT(current ?? THEMES[0]);
    }
  }, [open, current]);
  // Vista previa en vivo: la app entera cambia mientras eliges.
  useEffect(() => {
    if (open) applyTheme(t);
  }, [open, t]);

  const close = () => {
    applyTheme(saved.current);
    onClose();
  };
  const save = async () => {
    try {
      await panelApi.theme(t);
      saved.current = t;
      await qc.invalidateQueries({ queryKey: ["me"] });
      toast.success("Tema guardado");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };
  const reset = async () => {
    try {
      await panelApi.resetTheme();
      saved.current = null;
      applyTheme(null);
      await qc.invalidateQueries({ queryKey: ["me"] });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };

  const color = (key: "accent" | "background" | "card" | "glow", label: string) => (
    <label className="flex items-center gap-3 rounded-xl border border-line bg-sunken px-3 py-2">
      <input type="color" value={t[key]} onChange={(e) => setT({ ...t, [key]: e.target.value, preset: "propio" })} className="size-8 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0" aria-label={label} />
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      <span className="font-mono text-xs text-faint uppercase">{t[key]}</span>
    </label>
  );

  return (
    <Sheet open={open} onClose={close} title="Colores" wide>
      <div className="flex flex-col gap-5 p-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {THEMES.map((p) => {
            const on = t.preset === p.preset;
            return (
              <button
                key={p.preset}
                type="button"
                onClick={() => setT({ preset: p.preset, accent: p.accent, background: p.background, card: p.card, glow: p.glow, glass: p.glass, radius: p.radius })}
                aria-pressed={on}
                className={cx("relative overflow-hidden rounded-xl border p-3 text-left transition", on ? "border-cobalt ring-2 ring-cobalt/30" : "border-line hover:border-line-strong")}
                style={{ background: `radial-gradient(120% 120% at 0% 0%, ${p.glow}66, transparent 60%), ${p.background}` }}
              >
                <span className="flex gap-1">
                  <span className="size-4 rounded-full" style={{ background: p.accent }} />
                  <span className="size-4 rounded-full border border-white/10" style={{ background: p.card }} />
                </span>
                <span className="mt-6 block text-sm font-semibold text-white">{p.label}</span>
                {on && <Check size={14} className="absolute top-3 right-3 text-white" />}
              </button>
            );
          })}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {color("accent", "Acento")}
          {color("glow", "Brillo de fondo")}
          {color("background", "Fondo")}
          {color("card", "Tarjetas")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2 text-sm">
            <span className="flex justify-between">
              Cristal <span className="text-faint tabular">{Math.round(t.glass * 100)} %</span>
            </span>
            <input type="range" min={0} max={1} step={0.05} value={t.glass} onChange={(e) => setT({ ...t, glass: Number(e.target.value), preset: t.preset === "propio" ? "propio" : t.preset })} className="accent-[var(--cobalt)]" />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            <span className="flex justify-between">
              Esquinas <span className="text-faint tabular">{t.radius} px</span>
            </span>
            <input type="range" min={0} max={36} step={1} value={t.radius} onChange={(e) => setT({ ...t, radius: Number(e.target.value) })} className="accent-[var(--cobalt)]" />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <RotateCcw size={14} /> Volver a los colores de Jarvis
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={close} className="h-10 rounded-full px-4 text-sm text-muted">
              Cancelar
            </button>
            <button type="button" onClick={save} className="panel-accent-btn h-10 rounded-full px-5 text-sm font-semibold">
              Guardar tema
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
