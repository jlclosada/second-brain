// La conversación con Jarvis: la usan la pantalla completa (/jarvis) y la tarjeta del panel.
// Las dos guardan la misma conversación en la sesión, así que puedes empezar en una y seguir en la otra.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Send, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";

import { api, streamChat, type ChatAction } from "../lib/api";
import { GoLink } from "../lib/nav";
import { readAloudPref } from "../lib/voice";
import { describeCapture } from "./Capture";
import { cx } from "./ui";

export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  actions: ChatAction[];
  working?: string | null;
  streaming?: boolean;
  error?: boolean;
  // Miniaturas de lo adjuntado (solo durante esta visita)
  images?: string[];
};
export type Pending = { file: File; preview: string; id?: string; uploading: boolean };


const TOOL_LABEL: Record<string, string> = {
  buscar: "Buscando en tu memoria",
  leer_nota: "Leyendo una nota",
  ver_elemento: "Abriendo un documento",
  agenda: "Mirando tu agenda",
  correo_pendiente: "Revisando tu correo",
  tareas_pendientes: "Repasando tus tareas",
  crear_tarea: "Creando la tarea",
  completar_tarea: "Marcando la tarea",
  crear_evento: "Añadiendo a tu calendario",
  crear_nota: "Guardando en tu vault",
  crear_recordatorio: "Programando el aviso",
  leer_correo: "Leyendo el correo",
  cambiar_evento: "Cambiando el evento",
  cancelar_evento: "Cancelando el evento",
  borrar_tarea: "Borrando la tarea",
  redactar_respuesta: "Redactando la respuesta",
  escribir_en_diario: "Escribiendo en tu diario",
  ficha_persona: "Repasando su ficha",
  listar_personas: "Repasando tus personas",
  apuntar_sobre_persona: "Apuntándolo en su ficha",
};

export const SUGGESTIONS = ["¿Qué tengo hoy?", "¿Cómo voy esta semana con mis hábitos?", "Resume los correos que debo contestar", "Ponme el dentista el jueves a las 10"];

const STORE = "jarvis:conversacion";
const load = (): { id?: string; messages: Message[] } => {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) || "") as { id?: string; messages: Message[] };
  } catch {
    return { messages: [] };
  }
};

// --- La conversación ----------------------------------------------------------------------

function ActionChip({ action, i }: { action: ChatAction; i: number }) {
  const body = (
    <>
      <Sparkles size={12} className="shrink-0 text-cobalt" />
      <span className="truncate">{action.summary}</span>
      {action.link && <ChevronRight size={12} className="shrink-0 opacity-60" />}
    </>
  );
  const cls = "glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-[0.8rem] text-muted transition-colors hover:text-ink";
  const external = action.link && /^(https?:|obsidian:)/.test(action.link);
  return (
    <motion.span initial={{ opacity: 0, y: 6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: i * 0.05 }}>
      {action.link && external ? (
        <a href={action.link} target={action.link.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={cls}>
          {body}
        </a>
      ) : action.link ? (
        <GoLink to={action.link} className={cls}>
          {body}
        </GoLink>
      ) : (
        <span className={cls}>{body}</span>
      )}
    </motion.span>
  );
}

/** La respuesta que redactó Jarvis: la revisas, la cambias si quieres y la envías tú. */
function DraftCard({ data }: { data: Record<string, string> }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState(data.body ?? "");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const send = async () => {
    setState("sending");
    try {
      await api.sendDraft(data.draft_id, { email_id: data.email_id, body: body !== data.body ? body : undefined });
      setState("sent");
      toast.success(`Enviado a ${data.to}`);
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      queryClient.invalidateQueries({ queryKey: ["today"] });
    } catch (e) {
      setState("idle");
      toast.error((e as Error).message);
    }
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass mt-3 overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line px-4 py-2.5 text-sm">
        <span className="eyebrow">Borrador</span>
        <span className="text-muted">
          Para <span className="text-ink">{data.to}</span>
        </span>
        <span className="min-w-0 truncate text-muted">{data.subject}</span>
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        disabled={state !== "idle"}
        aria-label="Texto de la respuesta"
        className="block w-full resize-none bg-transparent px-4 py-3 leading-relaxed focus:outline-none focus-visible:outline-none disabled:opacity-70"
        style={{ fieldSizing: "content", minHeight: "6rem" } as React.CSSProperties}
      />
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
        <a href="https://mail.google.com/mail/#drafts" target="_blank" rel="noreferrer" className="px-1 text-xs text-faint hover:text-ink">
          También está en tus borradores de Gmail
        </a>
        {state === "sent" ? (
          <span className="inline-flex items-center gap-1.5 px-2 text-sm text-moss">
            <Check size={15} /> Enviado
          </span>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={state === "sending" || !body.trim()}
            className="inline-flex items-center gap-1.5 rounded-full bg-cobalt px-4 py-1.5 text-sm font-medium text-paper disabled:opacity-50"
          >
            <Send size={14} /> {state === "sending" ? "Enviando…" : "Enviar"}
          </button>
        )}
      </div>
    </motion.div>
  );
}

export function Bubble({ m }: { m: Message }) {
  if (m.role === "user")
    return (
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-end gap-1.5">
        {!!m.images?.length && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {m.images.map((src) => (
              <img key={src} src={src} alt="" className="size-24 rounded-xl object-cover ring-1 ring-line" />
            ))}
          </div>
        )}
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-cobalt-soft px-4 py-2.5 whitespace-pre-wrap text-ink">{m.text}</p>
      </motion.div>
    );
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3">
      <span
        aria-hidden
        className="mt-1.5 size-3 shrink-0 rounded-full shadow-[0_0_14px_rgba(122,167,255,0.9)]"
        style={{ background: "radial-gradient(circle at 35% 35%, #dfe8ff, #7aa7ff 45%, #8b5cf6)" }}
      />
      <div className="min-w-0 flex-1">
        {m.text ? (
          <div className={cx("prose-brain text-[1.02rem]", m.streaming && "caret", m.error && "text-clay")}>
            <Markdown remarkPlugins={[remarkGfm]}>{m.text}</Markdown>
          </div>
        ) : (
          m.streaming && (
            <p className="flex items-center gap-2 text-muted">
              <span className="pulse-dot size-1.5 rounded-full bg-cobalt text-cobalt" />
              {m.working ?? "Pensando…"}
            </p>
          )
        )}
        {m.text && m.streaming && m.working && <p className="mt-1 text-sm text-faint">{m.working}…</p>}
        {m.actions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.actions.map((a, i) => (
              <ActionChip key={i} action={a} i={i} />
            ))}
          </div>
        )}
        {m.actions
          .filter((a) => a.tool === "redactar_respuesta" && a.data?.draft_id)
          .map((a) => (
            <DraftCard key={a.data!.draft_id} data={a.data!} />
          ))}
      </div>
    </motion.div>
  );
}

// --- Las tarjetas del día ----------------------------------------------------------------------

export function useJarvisChat() {
  const queryClient = useQueryClient();
  const memory = useQuery({ queryKey: ["memory-status"], queryFn: api.memoryStatus, refetchInterval: 20_000 });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const initial = useMemo(load, []);
  const [messages, setMessages] = useState<Message[]>(initial.messages.map((m) => ({ ...m, streaming: false, working: null, images: undefined })));
  const [convId, setConvId] = useState<string | undefined>(initial.id);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [aloud, setAloud] = useState(readAloudPref);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const speak = useRef<(text: string) => void>(() => {});
  const end = useRef<HTMLDivElement>(null);
  const aiEnabled = memory.data?.ai_enabled ?? me.data?.ai_enabled ?? false;

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify({ id: convId, messages: messages.slice(-30) }));
    } catch {
      /* sin almacenamiento */
    }
  }, [messages, convId]);

  const ask = useCallback(
    async (raw: string, spoken = false) => {
      const ready = files.filter((f) => f.id);
      const question = raw.trim() || (ready.length ? "Mira esto." : "");
      if (!question || busy || files.some((f) => f.uploading)) return;
      setText("");
      setFiles([]);
      const attachmentIds = ready.map((f) => f.id!);
      const userMsg: Message = {
        id: crypto.randomUUID(),
        role: "user",
        text: question,
        actions: [],
        images: ready.filter((f) => f.file.type.startsWith("image/")).map((f) => f.preview),
      };
      const replyId = crypto.randomUUID();
      setMessages((ms) => [...ms, userMsg, { id: replyId, role: "assistant", text: "", actions: [], streaming: true, working: null }]);
      requestAnimationFrame(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
      const patch = (fn: (m: Message) => Message) => setMessages((ms) => ms.map((m) => (m.id === replyId ? fn(m) : m)));

      if (!aiEnabled) {
        // Sin clave de Claude, Jarvis al menos apunta lo que le dices.
        try {
          const r = await api.capture(question);
          patch((m) => ({
            ...m,
            streaming: false,
            text: `Apuntado como **${r.kind === "event" ? "evento" : r.kind === "reminder" ? "aviso" : r.kind === "note" ? "nota en tu vault" : "tarea"}**: ${r.title || question} (${describeCapture(r)}).\n\nPara conversar conmigo de verdad, añade tu clave de Claude en \`.env\`.`,
          }));
          queryClient.invalidateQueries();
        } catch (e) {
          patch((m) => ({ ...m, streaming: false, error: true, text: (e as Error).message }));
        }
        return;
      }

      setBusy(true);
      abort.current = new AbortController();
      let stepHadTools = false;
      let finalText = "";
      try {
        await streamChat(
          question,
          convId,
          (e) => {
            if (e.type === "start") setConvId(e.conversation_id);
            else if (e.type === "step") {
              // El texto de un paso que acabó usando herramientas era «pensar en voz alta»: se sustituye.
              if (stepHadTools) patch((m) => ({ ...m, text: "" }));
              stepHadTools = false;
            } else if (e.type === "text") patch((m) => ({ ...m, text: m.text + e.delta, working: null }));
            else if (e.type === "tool") {
              stepHadTools = true;
              patch((m) => ({ ...m, working: TOOL_LABEL[e.tool] ?? "Trabajando" }));
            } else if (e.type === "action") {
              patch((m) => ({ ...m, actions: [...m.actions, e.action] }));
            } else if (e.type === "done") {
              finalText = e.reply.text;
              patch((m) => ({ ...m, text: e.reply.text, actions: e.reply.actions, streaming: false, working: null }));
              if (e.reply.actions.some((a) => /^(crear|completar|cambiar|cancelar|borrar)/.test(a.tool) || a.tool === "escribir_en_diario"))
                queryClient.invalidateQueries();
            } else if (e.type === "error") {
              patch((m) => ({ ...m, text: e.message, error: true, streaming: false, working: null }));
            }
          },
          abort.current.signal,
          attachmentIds,
        );
        if (finalText && (aloud || spoken)) speak.current(finalText);
      } catch (e) {
        if ((e as Error).name !== "AbortError") patch((m) => ({ ...m, text: (e as Error).message, error: true, streaming: false }));
        else patch((m) => ({ ...m, streaming: false, working: null, text: m.text || "_Interrumpido._" }));
      } finally {
        setBusy(false);
        abort.current = null;
        requestAnimationFrame(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, convId, aiEnabled, aloud, queryClient, files],
  );

  const attach = async (picked: File[]) => {
    const valid = picked.filter((f) => f.type.startsWith("image/") || f.type === "application/pdf").slice(0, 8 - files.length);
    if (!valid.length) return;
    const pending: Pending[] = valid.map((file) => ({ file, preview: URL.createObjectURL(file), uploading: true }));
    setFiles((fs) => [...fs, ...pending]);
    try {
      const uploaded = await api.chatAttach(valid);
      setFiles((fs) =>
        fs.map((f) => {
          const i = pending.findIndex((p) => p.preview === f.preview);
          return i === -1 ? f : { ...f, id: uploaded[i]?.id, uploading: false };
        }),
      );
    } catch (e) {
      toast.error((e as Error).message);
      setFiles((fs) => fs.filter((f) => !pending.some((p) => p.preview === f.preview)));
    }
    input.current?.focus();
  };


  const newConversation = () => {
    abort.current?.abort();
    setMessages([]);
    setConvId(undefined);
    input.current?.focus();
  };

  return { messages, text, setText, files, setFiles, attach, ask, busy, abort, input, end, aiEnabled, aloud, setAloud, speak, newConversation, ready: !memory.isPending };
}
