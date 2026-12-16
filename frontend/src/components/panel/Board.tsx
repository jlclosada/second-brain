import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQueryClient } from "@tanstack/react-query";
import { EyeOff, GripVertical, Minus, MoveVertical, Plus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";

import { panelApi } from "../../lib/panel";
import { cx } from "../ui";

export type Slot = { id: string; span: number; rows: number; hidden: boolean };
export type CardDef = { id: string; label: string; span: number; rows?: number; hidden?: boolean; min?: number; render: () => ReactNode };

const WIDTHS = [2, 3, 4, 5, 6, 7, 8, 9, 12];

/** Une lo guardado con las tarjetas que existen: las nuevas aparecen al final y las que ya no existen se olvidan. */
export function mergeLayout(defs: CardDef[], saved: Slot[] | undefined): Slot[] {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const out: Slot[] = [];
  for (const s of saved ?? []) if (byId.has(s.id) && !out.some((o) => o.id === s.id)) out.push({ ...s, rows: s.rows ?? 1 });
  for (const d of defs) if (!out.some((o) => o.id === d.id)) out.push({ id: d.id, span: d.span, rows: d.rows ?? 1, hidden: !!d.hidden });
  return out;
}

/**
 * Rejilla de tarjetas que se puede personalizar: en modo edición se arrastran para cambiar el orden, se hacen más
 * anchas, estrechas o altas y se ocultan. Se guarda en tus preferencias.
 */
export function Board({ tab, defs, saved, editing }: { tab: "hoy" | "ano"; defs: CardDef[]; saved: Slot[] | undefined; editing: boolean }) {
  const qc = useQueryClient();
  const [slots, setSlots] = useState<Slot[]>(() => mergeLayout(defs, saved));
  const key = JSON.stringify(saved ?? null);
  useEffect(() => setSlots(mergeLayout(defs, saved)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const persist = async (next: Slot[]) => {
    setSlots(next);
    try {
      await panelApi.layout(tab, next);
      qc.invalidateQueries({ queryKey: ["me"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la disposición");
    }
  };
  const change = (id: string, fn: (s: Slot) => Slot) => persist(slots.map((s) => (s.id === id ? fn(s) : s)));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = slots.findIndex((s) => s.id === active.id);
    const to = slots.findIndex((s) => s.id === over.id);
    persist(arrayMove(slots, from, to));
  };

  const visible = slots.filter((s) => !s.hidden);
  const hidden = slots.filter((s) => s.hidden);

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={visible.map((s) => s.id)} strategy={rectSortingStrategy}>
          <div className="panel-board grid auto-rows-min gap-4 sm:grid-cols-2 lg:grid-cols-12" style={{ gridAutoFlow: "row dense" }}>
            {visible.map((s) => {
              const def = byId.get(s.id)!;
              return (
                <Tile key={s.id} slot={s} label={def.label} editing={editing} min={def.min ?? 2} onChange={(fn) => change(s.id, fn)}>
                  {def.render()}
                </Tile>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>
      <AnimatePresence>
        {editing && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="panel-card mt-4 flex flex-wrap items-center gap-2 p-4">
            <span className="panel-title mr-2">Tarjetas ocultas</span>
            {hidden.length === 0 && <span className="text-sm text-faint">Ninguna. Oculta una con el ojo y aparecerá aquí.</span>}
            {hidden.map((s) => (
              <button key={s.id} type="button" onClick={() => change(s.id, (x) => ({ ...x, hidden: false }))} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-white/20 px-3 text-sm text-muted hover:border-cobalt hover:text-ink">
                <Plus size={13} /> {byId.get(s.id)?.label}
              </button>
            ))}
            <button type="button" onClick={() => persist(mergeLayout(defs, []))} className="ml-auto text-sm text-muted hover:text-ink">
              Volver a la disposición de serie
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Tile({ slot, label, editing, min, onChange, children }: { slot: Slot; label: string; editing: boolean; min: number; onChange: (fn: (s: Slot) => Slot) => void; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: slot.id, disabled: !editing });
  const style = {
    "--span": slot.span,
    "--rows": slot.rows,
    "--sm-span": slot.span >= 6 ? 2 : 1,
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  } as CSSProperties;
  const widths = WIDTHS.filter((w) => w >= min);
  const step = (dir: 1 | -1) => {
    const i = widths.findIndex((w) => w >= slot.span);
    const next = widths[Math.max(0, Math.min(widths.length - 1, (i === -1 ? widths.length - 1 : i) + dir))];
    onChange((s) => ({ ...s, span: next }));
  };
  return (
    <div ref={setNodeRef} style={style} className={cx("panel-slot relative min-w-0", editing && "panel-editing", isDragging && "opacity-80")}>
      <div className={cx("h-full", editing && "pointer-events-none select-none")}>{children}</div>
      {editing && (
        <div className="absolute inset-0 rounded-[var(--panel-radius)] ring-2 ring-cobalt/40 ring-dashed">
          <button type="button" {...attributes} {...listeners} aria-label={`Mover ${label}`} className="absolute inset-0 cursor-grab rounded-[var(--panel-radius)] bg-black/25 active:cursor-grabbing" />
          <div className="absolute top-3 right-3 flex items-center gap-0.5 rounded-full border border-white/15 bg-black/70 p-1 backdrop-blur-md">
            <GripVertical size={15} className="mx-1 text-faint" aria-hidden />
            <ToolBtn label="Más estrecha" onClick={() => step(-1)} disabled={slot.span <= widths[0]}>
              <Minus size={14} />
            </ToolBtn>
            <span className="w-8 text-center font-mono text-xs text-muted tabular" title="Ancho en columnas (de 12)">
              {slot.span}/12
            </span>
            <ToolBtn label="Más ancha" onClick={() => step(1)} disabled={slot.span >= 12}>
              <Plus size={14} />
            </ToolBtn>
            <ToolBtn label={slot.rows > 1 ? "Altura normal" : "Más alta"} onClick={() => onChange((s) => ({ ...s, rows: s.rows > 1 ? 1 : 2 }))} active={slot.rows > 1}>
              <MoveVertical size={14} />
            </ToolBtn>
            <ToolBtn label={`Ocultar ${label}`} onClick={() => onChange((s) => ({ ...s, hidden: true }))}>
              <EyeOff size={14} />
            </ToolBtn>
          </div>
          <span className="absolute bottom-3 left-4 rounded-full bg-black/70 px-2.5 py-1 text-xs font-medium backdrop-blur-md">{label}</span>
        </div>
      )}
    </div>
  );
}

function ToolBtn({ label, onClick, children, disabled, active }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className={cx("relative z-10 flex size-7 items-center justify-center rounded-full disabled:opacity-30", active ? "bg-cobalt text-paper" : "text-ink hover:bg-white/10")}
    >
      {children}
    </button>
  );
}
