import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookMarked,
  Brain,
  CalendarCheck,
  Check,
  ExternalLink,
  Flame,
  GraduationCap,
  Lightbulb,
  MessageCircleQuestion,
  NotebookPen,
  Play,
  Plus,
  Repeat,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button, colorVar, cx, Empty, Field, Input, Loading, PageHeader, Segmented, Select, Sheet, Stat, Textarea } from "../components/ui";
import { api } from "../lib/api";
import { capitalize, fmt, relativeDay } from "../lib/dates";
import { KIND_LABEL, learningApi, LEVELS, RESOURCE_KINDS, type EntryKind, type Goal, type LearningEntry, type Resource, type Topic } from "../lib/learning";
import { duration, HABIT_COLORS, lifeApi } from "../lib/life";
import { Page } from "../lib/nav";

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["learning"] });
    qc.invalidateQueries({ queryKey: ["life"] });
  };
}

function Panel({ title, icon, action, children, className, i = 0 }: { title: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; i?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.04 * i, type: "spring", stiffness: 160, damping: 22 }}
      className={cx("glass min-w-0 rounded-2xl p-5", className)}
    >
      <header className="mb-3 flex items-center gap-2">
        {icon && <span className="text-faint">{icon}</span>}
        <h2 className="eyebrow flex-1">{title}</h2>
        {action}
      </header>
      {children}
    </motion.section>
  );
}

/** Nivel 0-5 como seis segmentos, con una marca en el objetivo. */
function LevelBar({ level, target, color, onChange }: { level: number; target: number; color: string; onChange?: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1" role={onChange ? "radiogroup" : undefined} aria-label={`Nivel ${level} de 5, objetivo ${target}`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const Tag = onChange ? "button" : "span";
        return (
          <Tag
            key={n}
            type={onChange ? "button" : undefined}
            role={onChange ? "radio" : undefined}
            aria-checked={onChange ? level === n : undefined}
            aria-label={onChange ? `${n}: ${LEVELS[n]}` : undefined}
            title={LEVELS[n]}
            onClick={onChange ? () => onChange(level === n ? n - 1 : n) : undefined}
            className={cx("relative h-2 flex-1 rounded-full", onChange && "h-3 cursor-pointer", n > level && "bg-white/[0.07]")}
            style={n <= level ? { background: colorVar(color) } : undefined}
          >
            {n === target && <span className="absolute -top-1 -right-0.5 h-[calc(100%+8px)] w-0.5 rounded-full bg-ink/70" aria-hidden />}
          </Tag>
        );
      })}
    </div>
  );
}

export default function LearningPage() {
  const data = useQuery({ queryKey: ["learning"], queryFn: learningApi.overview });
  const [topic, setTopic] = useState<Topic | null>(null);
  const [topicOpen, setTopicOpen] = useState(false);
  const o = data.data;

  const sub = !o
    ? undefined
    : o.day_number
      ? `Día ${o.day_number} en el nuevo trabajo. A tope.`
      : o.days_to_start !== null
        ? `Empiezas en ${o.days_to_start} ${o.days_to_start === 1 ? "día" : "días"}. Prepárate desde ya.`
        : "Todo lo que aprendes en el nuevo trabajo, para dominarlo cuanto antes.";

  return (
    <Page>
      <PageHeader title="Aprendizaje" sub={sub}>
        {o && <JobStart value={o.job_start} />}
      </PageHeader>
      {!o ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-4">
          <CaptureBox topics={o.topics} />

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Estudio esta semana" value={duration(o.stats.week_minutes)} hint={`${duration(o.stats.total_minutes)} en total`} tone="accent" icon={<Brain size={14} />} />
            <Stat label="Temas dominados" value={`${o.stats.mastered}/${o.stats.topics}`} hint="nivel objetivo alcanzado" tone="success" icon={<Target size={14} />} />
            <Stat label="Racha aprendiendo" value={o.stats.til_streak} hint="días laborables con algo apuntado" tone="warning" icon={<Flame size={14} />} />
            <Stat label="Repasos hoy" value={o.due.length} hint={`${o.stats.concepts} conceptos guardados`} icon={<Repeat size={14} />} />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <Panel
              title="Temas"
              icon={<GraduationCap size={15} />}
              i={1}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setTopic(null);
                    setTopicOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
                >
                  <Plus size={13} /> Nuevo tema
                </button>
              }
            >
              {o.topics.length ? (
                <ul className="flex flex-col gap-2">
                  {o.topics.map((t) => (
                    <TopicRow
                      key={t.id}
                      topic={t}
                      onOpen={() => {
                        setTopic(t);
                        setTopicOpen(true);
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <Empty icon={<GraduationCap size={20} />} title="Apunta lo que tienes que dominar">
                  El producto, el stack, los procesos, el equipo, el negocio… Para cada tema, tu nivel de hoy y el que quieres alcanzar.
                </Empty>
              )}
            </Panel>

            <div className="flex min-w-0 flex-col gap-4">
              <Panel title={o.due.length ? `Repasar hoy · ${o.due.length}` : "Repasar hoy"} icon={<Repeat size={15} />} i={2}>
                <ReviewDeck due={o.due} />
              </Panel>
              <Panel title={o.questions.length ? `Dudas para el equipo · ${o.questions.length}` : "Dudas para el equipo"} icon={<MessageCircleQuestion size={15} />} i={3}>
                <Questions items={o.questions} />
              </Panel>
            </div>
          </div>

          <Panel title="Plan 30 · 60 · 90" icon={<CalendarCheck size={15} />} i={4}>
            <GoalsPlan goals={o.goals} jobStart={o.job_start} />
          </Panel>

          <Panel title="Diario de aprendizaje" icon={<NotebookPen size={15} />} i={5}>
            <Journal entries={o.recent} />
          </Panel>
        </div>
      )}
      <TopicSheet topic={topic} open={topicOpen} onClose={() => setTopicOpen(false)} />
    </Page>
  );
}

// ── Captura ───────────────────────────────────────────────────────────────

function CaptureBox({ topics }: { topics: Topic[] }) {
  const refresh = useRefresh();
  const [kind, setKind] = useState<EntryKind>("til");
  const [text, setText] = useState("");
  const [answer, setAnswer] = useState("");
  const [topicId, setTopicId] = useState("");
  const add = useMutation({
    mutationFn: () => learningApi.addEntry({ kind, text, answer: kind === "concept" ? answer : undefined, topic_id: topicId || null }),
    onSuccess: () => {
      refresh();
      setText("");
      setAnswer("");
      toast.success(kind === "til" ? "Apuntado. Un día más aprendiendo." : kind === "question" ? "Duda guardada para preguntar" : "Concepto guardado: mañana te lo pregunto");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const placeholder = {
    til: "¿Qué has aprendido hoy? «Los despliegues pasan por staging y los aprueba el tech lead»",
    question: "¿Qué tienes que preguntar? «¿Quién lleva la relación con el cliente X?»",
    concept: "Término o idea a memorizar: «SLO», «Ingress», «MRR»…",
  }[kind];
  const submit = () => text.trim() && (kind !== "concept" || answer.trim()) && add.mutate();

  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented<EntryKind>
          label="Qué apuntas"
          value={kind}
          onChange={setKind}
          options={[
            { value: "til", label: "Lo que he aprendido" },
            { value: "question", label: "Duda" },
            { value: "concept", label: "Concepto" },
          ]}
        />
        <Select aria-label="Tema" value={topicId} onChange={(e) => setTopicId(e.target.value)} className="h-9 w-auto max-w-56 text-sm">
          <option value="">Sin tema</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-2"
      >
        <Textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={4000}
        />
        {kind === "concept" && <Textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Qué es, en tus palabras (el reverso de la tarjeta)" aria-label="Definición" maxLength={8000} />}
        <div className="flex items-center justify-between">
          <span className="text-xs text-faint">⌘↵ para guardar. También puedes contárselo a Jarvis.</span>
          <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || (kind === "concept" && !answer.trim()) || add.isPending}>
            Guardar
          </Button>
        </div>
      </form>
    </motion.section>
  );
}

// ── Temas ─────────────────────────────────────────────────────────────────

function TopicRow({ topic: t, onOpen }: { topic: Topic; onOpen: () => void }) {
  const refresh = useRefresh();
  const study = useMutation({
    mutationFn: () => lifeApi.start("aprendizaje", t.name, 0, t.id),
    onSuccess: () => {
      refresh();
      toast.success(`Estudiando «${t.name}». Para el cronómetro en Rutina o díselo a Jarvis.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <li className="group flex items-center gap-3 rounded-xl border border-line px-3.5 py-3 transition-colors hover:border-line-strong">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: colorVar(t.color) }} />
          <span className="truncate font-medium">{t.name}</span>
          {t.priority === 3 && <span className="rounded bg-clay-soft px-1.5 text-[0.65rem] font-semibold text-clay">PRIORIDAD</span>}
          {t.area && <span className="truncate text-xs text-faint">{t.area}</span>}
        </div>
        <div className="mt-2 max-w-72">
          <LevelBar level={t.level} target={t.target_level} color={t.color} />
        </div>
        <p className="mt-1.5 text-xs text-faint">
          {LEVELS[t.level]} → {LEVELS[t.target_level]} · {duration(t.minutes)} de estudio
          {t.entries ? ` · ${t.entries} ${t.entries === 1 ? "apunte" : "apuntes"}` : ""}
          {t.concepts ? ` · ${t.concepts} ${t.concepts === 1 ? "concepto" : "conceptos"}` : ""}
          {t.resources.length ? ` · recursos ${t.resources_done}/${t.resources.length}` : ""}
        </p>
      </button>
      <button type="button" onClick={() => study.mutate()} disabled={study.isPending} aria-label={`Estudiar ${t.name} ahora`} title="Estudiar ahora (cronómetro)" className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted hover:border-line-strong hover:text-ink">
        <Play size={15} />
      </button>
    </li>
  );
}

function TopicSheet({ topic, open, onClose }: { topic: Topic | null; open: boolean; onClose: () => void }) {
  const refresh = useRefresh();
  const [f, setF] = useState({ name: "", area: "", color: "cyan", level: 0, target_level: 4, priority: 2, notes: "" });
  const [resources, setResources] = useState<Resource[]>([]);
  const [res, setRes] = useState({ title: "", url: "", kind: "doc" as Resource["kind"] });
  const entries = useQuery({ queryKey: ["learning", "topic", topic?.id], queryFn: () => learningApi.topicEntries(topic!.id), enabled: open && !!topic });

  useEffect(() => {
    if (!open) return;
    setF(topic ? { name: topic.name, area: topic.area ?? "", color: topic.color, level: topic.level, target_level: topic.target_level, priority: topic.priority, notes: topic.notes } : { name: "", area: "", color: "cyan", level: 0, target_level: 4, priority: 2, notes: "" });
    setResources(topic?.resources ?? []);
    setRes({ title: "", url: "", kind: "doc" });
  }, [open, topic]);

  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, area: f.area || null, resources: resources.map((r) => ({ ...r, url: r.url || null })) };
      return topic ? learningApi.updateTopic(topic.id, body) : learningApi.createTopic(body);
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const archive = useMutation({
    mutationFn: () => learningApi.updateTopic(topic!.id, { archived: true }),
    onSuccess: () => {
      refresh();
      toast.success("Tema archivado");
      onClose();
    },
  });

  const addResource = () => {
    if (!res.title.trim()) return;
    let url = res.url.trim();
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    setResources((r) => [...r, { id: Math.random().toString(36).slice(2, 12), title: res.title.trim(), url: url || null, kind: res.kind, done: false }]);
    setRes({ title: "", url: "", kind: res.kind });
  };

  return (
    <Sheet open={open} onClose={onClose} title={topic ? topic.name : "Nuevo tema"} wide>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (f.name.trim()) save.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Field label="Tema">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Kubernetes, el producto, facturación…" autoFocus={!topic} maxLength={120} />}</Field>
          <Field label="Área">{(id) => <Input id={id} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="Tecnología, Negocio…" maxLength={40} />}</Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-sm font-medium text-muted">
              Nivel hoy: <span className="text-ink">{LEVELS[f.level]}</span>
            </p>
            <LevelBar level={f.level} target={f.target_level} color={f.color} onChange={(n) => setF({ ...f, level: n })} />
          </div>
          <Field label="Quiero llegar a">
            {(id) => (
              <Select id={id} value={f.target_level} onChange={(e) => setF({ ...f, target_level: Number(e.target.value) })}>
                {LEVELS.slice(1).map((l, i) => (
                  <option key={l} value={i + 1}>
                    {i + 1} · {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Prioridad">
            {(id) => (
              <Select id={id} value={f.priority} onChange={(e) => setF({ ...f, priority: Number(e.target.value) })} className="w-36">
                <option value={3}>Alta</option>
                <option value={2}>Media</option>
                <option value={1}>Baja</option>
              </Select>
            )}
          </Field>
          <div className="flex flex-wrap gap-2 pb-1.5">
            {HABIT_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={f.color === c} onClick={() => setF({ ...f, color: c })} className={cx("size-7 rounded-full ring-offset-2 ring-offset-surface", f.color === c && "ring-2 ring-ink")} style={{ background: colorVar(c) }} />
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium text-muted">Recursos</p>
          {resources.length > 0 && (
            <ul className="mb-2 divide-y divide-line rounded-xl border border-line">
              {resources.map((r) => (
                <li key={r.id} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                  <input type="checkbox" aria-label={`Hecho: ${r.title}`} checked={r.done} onChange={(e) => setResources((rs) => rs.map((x) => (x.id === r.id ? { ...x, done: e.target.checked } : x)))} className="accent-[var(--moss)]" />
                  <span className={cx("min-w-0 flex-1 truncate", r.done && "text-faint line-through")}>{r.title}</span>
                  <span className="text-xs text-faint">{r.kind}</span>
                  {r.url && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${r.title}`} className="text-muted hover:text-ink">
                      <ExternalLink size={14} />
                    </a>
                  )}
                  <button type="button" aria-label={`Quitar ${r.title}`} onClick={() => setResources((rs) => rs.filter((x) => x.id !== r.id))} className="text-faint hover:text-clay">
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_auto]">
            <Input aria-label="Título del recurso" placeholder="Curso, doc, persona…" value={res.title} onChange={(e) => setRes({ ...res, title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addResource())} />
            <Input aria-label="Enlace" placeholder="https://… (opcional)" value={res.url} onChange={(e) => setRes({ ...res, url: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addResource())} />
            <Select aria-label="Tipo" value={res.kind} onChange={(e) => setRes({ ...res, kind: e.target.value as Resource["kind"] })}>
              {RESOURCE_KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </Select>
            <Button onClick={addResource} disabled={!res.title.trim()}>
              <Plus size={15} />
            </Button>
          </div>
        </div>

        <Field label="Notas">{(id) => <Textarea id={id} rows={4} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Mapa mental, enlaces internos, quién sabe de esto…" />}</Field>

        {topic && entries.data && entries.data.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-medium text-muted">Lo apuntado en este tema</p>
            <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {entries.data.map((e) => (
                <li key={e.id} className="px-3 py-2 text-sm">
                  <span className="mr-2 text-xs text-faint">{KIND_LABEL[e.kind]} · {relativeDay(e.day)}</span>
                  {e.text}
                  {e.answer && <span className="text-muted"> — {e.answer}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          {topic ? (
            <Button variant="danger" onClick={() => archive.mutate()}>
              Archivar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={!f.name.trim() || save.isPending}>
              Guardar
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}

// ── Repaso espaciado ──────────────────────────────────────────────────────

const GRADES: { grade: 0 | 1 | 2 | 3; label: string; className: string }[] = [
  { grade: 0, label: "Otra vez", className: "border-clay/40 text-clay hover:bg-clay-soft" },
  { grade: 1, label: "Difícil", className: "border-ochre/40 text-ochre hover:bg-ochre-soft" },
  { grade: 2, label: "Bien", className: "border-cobalt/40 text-cobalt hover:bg-cobalt-soft" },
  { grade: 3, label: "Fácil", className: "border-moss/40 text-moss hover:bg-moss-soft" },
];

function ReviewDeck({ due }: { due: LearningEntry[] }) {
  const refresh = useRefresh();
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const card = due[index];
  useEffect(() => {
    setIndex(0);
    setShown(false);
  }, [due.length]);
  const grade = useMutation({
    mutationFn: (g: 0 | 1 | 2 | 3) => learningApi.review(card.id, g),
    onSuccess: () => {
      setDone((d) => d + 1);
      setShown(false);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!card) {
    return <p className="text-sm text-muted">{done ? `¡Repaso hecho! ${done} ${done === 1 ? "concepto" : "conceptos"} hoy.` : "Nada que repasar hoy. Guarda conceptos y Jarvis te los preguntará justo antes de que se te olviden."}</p>;
  }
  return (
    <div>
      <AnimatePresence mode="wait">
        <motion.button
          key={card.id + String(shown)}
          type="button"
          onClick={() => setShown(true)}
          initial={{ opacity: 0, rotateX: -12 }}
          animate={{ opacity: 1, rotateX: 0 }}
          exit={{ opacity: 0 }}
          className="block min-h-32 w-full rounded-2xl border border-line bg-sunken p-5 text-left"
        >
          <p className="eyebrow mb-2">{card.topic ?? "Concepto"} · repaso {card.reviews + 1}</p>
          <p className="font-display text-xl font-semibold">{card.text}</p>
          {shown ? <p className="mt-3 whitespace-pre-line text-muted">{card.answer}</p> : <p className="mt-3 text-sm text-faint">Piensa la respuesta y toca para verla.</p>}
        </motion.button>
      </AnimatePresence>
      {shown && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {GRADES.map((g) => (
            <button key={g.grade} type="button" disabled={grade.isPending} onClick={() => grade.mutate(g.grade)} className={cx("h-9 rounded-lg border text-sm font-medium transition-colors", g.className)}>
              {g.label}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-faint">{due.length - index} por repasar</p>
    </div>
  );
}

// ── Dudas ─────────────────────────────────────────────────────────────────

function Questions({ items }: { items: LearningEntry[] }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const resolve = useMutation({
    mutationFn: (id: string) => learningApi.updateEntry(id, { answer, answered: true }),
    onSuccess: () => {
      refresh();
      setOpen(null);
      setAnswer("");
      toast.success("Duda resuelta");
    },
  });
  if (!items.length) return <p className="text-sm text-muted">Sin dudas pendientes. Cuando te surja una, apúntala: Jarvis te la recordará en el próximo hueco en horario de trabajo.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((q) => (
        <li key={q.id} className="py-2.5">
          <div className="flex items-start gap-3">
            <MessageCircleQuestion size={16} className="mt-0.5 shrink-0 text-ochre" />
            <div className="min-w-0 flex-1">
              <p className="text-sm">{q.text}</p>
              <p className="text-xs text-faint">
                {q.topic ? `${q.topic} · ` : ""}desde {relativeDay(q.day)}
              </p>
            </div>
            {open !== q.id && (
              <button type="button" onClick={() => setOpen(q.id)} className="shrink-0 text-xs text-muted hover:text-ink">
                Resolver
              </button>
            )}
          </div>
          {open === q.id && (
            <form
              className="mt-2 flex gap-2 pl-7"
              onSubmit={(e) => {
                e.preventDefault();
                resolve.mutate(q.id);
              }}
            >
              <Input autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="La respuesta (opcional)" className="h-9" />
              <Button type="submit" size="sm" variant="primary">
                <Check size={15} />
              </Button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

// ── Plan 30/60/90 ─────────────────────────────────────────────────────────

const PHASES: { phase: 30 | 60 | 90; title: string; hint: string }[] = [
  { phase: 30, title: "Primeros 30 días", hint: "Entender: personas, producto, cómo se trabaja" },
  { phase: 60, title: "Hasta 60 días", hint: "Contribuir: primeras entregas con autonomía" },
  { phase: 90, title: "Hasta 90 días", hint: "Aportar: proponer mejoras y liderar algo" },
];

function GoalsPlan({ goals, jobStart }: { goals: Goal[]; jobStart: string | null }) {
  const refresh = useRefresh();
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const add = useMutation({
    mutationFn: (phase: 30 | 60 | 90) => learningApi.addGoal({ title: drafts[phase], phase }),
    onSuccess: (_, phase) => {
      setDrafts((d) => ({ ...d, [phase]: "" }));
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useMutation({ mutationFn: (g: Goal) => learningApi.updateGoal(g.id, { done: !g.done }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (g: Goal) => learningApi.deleteGoal(g.id), onSuccess: refresh });
  const today = fmt(new Date(), "yyyy-MM-dd");

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {PHASES.map(({ phase, title, hint }) => {
        const list = goals.filter((g) => g.phase === phase);
        const due = list[0]?.due ?? null;
        const doneCount = list.filter((g) => g.done).length;
        return (
          <div key={phase} className="rounded-xl border border-line p-4">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">{title}</h3>
              {list.length > 0 && <span className="text-xs text-faint tabular">{doneCount}/{list.length}</span>}
            </div>
            <p className="mb-3 text-xs text-faint">
              {hint}
              {jobStart && due && <> · hasta el {fmt(due, "d MMM")}{due < today && doneCount < list.length ? " (pasado)" : ""}</>}
            </p>
            <ul className="mb-2 flex flex-col gap-1">
              {list.map((g) => (
                <li key={g.id} className="group flex items-start gap-2 text-sm">
                  <button type="button" onClick={() => toggle.mutate(g)} aria-pressed={g.done} aria-label={g.done ? `Desmarcar ${g.title}` : `Marcar ${g.title}`} className={cx("mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded border", g.done ? "border-moss bg-moss text-paper" : "border-line-strong")}>
                    {g.done && <Check size={12} strokeWidth={3} />}
                  </button>
                  <span className={cx("flex-1", g.done && "text-faint line-through")}>{g.title}</span>
                  <button type="button" onClick={() => remove.mutate(g)} aria-label={`Borrar ${g.title}`} className="text-faint opacity-0 group-hover:opacity-100 hover:text-clay">
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (drafts[phase]?.trim()) add.mutate(phase);
              }}
            >
              <Input value={drafts[phase] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [phase]: e.target.value }))} placeholder="+ Añadir hito" className="h-9 text-sm" aria-label={`Añadir hito a ${title}`} />
            </form>
          </div>
        );
      })}
    </div>
  );
}

// ── Diario ────────────────────────────────────────────────────────────────

const KIND_ICON = { til: Lightbulb, concept: BookMarked, question: MessageCircleQuestion };

function Journal({ entries }: { entries: LearningEntry[] }) {
  const refresh = useRefresh();
  const remove = useMutation({ mutationFn: (id: string) => learningApi.deleteEntry(id), onSuccess: refresh });
  const groups = useMemo(() => {
    const out: { day: string; items: LearningEntry[] }[] = [];
    for (const e of entries) {
      const last = out.at(-1);
      if (last?.day === e.day) last.items.push(e);
      else out.push({ day: e.day, items: [e] });
    }
    return out;
  }, [entries]);
  if (!entries.length) return <p className="text-sm text-muted">Cada día, una cosa aprendida. En unas semanas tendrás aquí el mapa de todo lo que dominas.</p>;
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <div key={g.day}>
          <h3 className="eyebrow mb-1.5">{capitalize(relativeDay(g.day))}</h3>
          <ul className="flex flex-col gap-1">
            {g.items.map((e) => {
              const Icon = KIND_ICON[e.kind];
              return (
                <li key={e.id} className="group flex items-start gap-2.5 text-sm">
                  <Icon size={15} className={cx("mt-0.5 shrink-0", e.kind === "til" ? "text-ochre" : "text-cyan")} />
                  <span className="flex-1">
                    {e.text}
                    {e.kind === "concept" && e.answer && <span className="text-muted"> — {e.answer}</span>}
                    {e.topic && <span className="ml-2 text-xs text-faint">{e.topic}</span>}
                  </span>
                  <button type="button" onClick={() => remove.mutate(e.id)} aria-label="Borrar" className="text-faint opacity-0 group-hover:opacity-100 hover:text-clay">
                    <Trash2 size={13} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

// ── Día de incorporación ──────────────────────────────────────────────────

function JobStart({ value }: { value: string | null }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [day, setDay] = useState(value ?? "2027-01-11");
  const save = useMutation({
    mutationFn: () => api.prefs({ job_start_date: day }),
    onSuccess: (me) => {
      qc.setQueryData(["me"], me);
      qc.invalidateQueries({ queryKey: ["learning"] });
      setEditing(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!editing) {
    return (
      <Button size="sm" onClick={() => setEditing(true)}>
        <CalendarCheck size={15} /> {value ? `Empiezo el ${fmt(value, "d 'de' MMMM")}` : "¿Cuándo empiezas?"}
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-8 w-40" aria-label="Día que empiezas" />
      <Button type="submit" size="sm" variant="primary">
        Guardar
      </Button>
    </form>
  );
}

