import { ArrowUp, Maximize2, Mic, MicOff, Paperclip, Plus, Square, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";

import { useGo } from "../../lib/nav";
import { useVoice } from "../../lib/voice";
import { Bubble, SUGGESTIONS, useJarvisChat } from "../JarvisChat";
import Orb from "../Orb";
import { cx } from "../ui";
import { Card } from "./Card";

/** Jarvis en el panel: le escribes o le hablas sin salir de la portada; «ampliar» abre la misma conversación entera. */
export function JarvisCard({ i }: { i?: number }) {
  const chat = useJarvisChat();
  const { messages, text, setText, files, setFiles, attach, ask, busy, abort, input, aiEnabled } = chat;
  const voice = useVoice({ onFinal: (t) => ask(t, true) });
  chat.speak.current = voice.speak;
  const go = useGo();
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const talking = messages.length > 0;

  // Otras pantallas mandan preguntas con /?q=… («Pregúntale a Jarvis sobre este correo»).
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const q = params.get("q");
    if (q && chat.ready) {
      setParams({}, { replace: true });
      ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, chat.ready]);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(text);
  };

  return (
    <Card title="Jarvis" icon={<span className="block size-3.5 rounded-full" style={{ background: "radial-gradient(circle at 35% 35%, #fff, var(--cobalt) 55%, var(--glow))" }} />} meta={busy ? "pensando…" : voice.listening ? "escuchando" : aiEnabled ? "en línea" : "modo básico"} i={i}>
      <div className="-mt-1 flex min-h-0 flex-1 flex-col gap-3">
        {talking ? (
          <div ref={list} className="scrollbar-thin -mr-2 flex max-h-[22rem] min-h-24 flex-1 flex-col gap-4 overflow-y-auto pr-2" aria-live="polite">
            {messages.slice(-12).map((m) => (
              <Bubble key={m.id} m={m} />
            ))}
          </div>
        ) : (
          <div className="flex flex-1 items-center gap-4">
            <button type="button" onClick={() => (voice.listening ? voice.stop() : voice.supported ? voice.start() : input.current?.focus())} aria-label={voice.listening ? "Dejar de escuchar" : "Hablar con Jarvis"} className="shrink-0 rounded-full">
              <Orb state={voice.listening ? "listening" : busy ? "thinking" : "idle"} level={voice.level} size={76} />
            </button>
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold">¿En qué te ayudo?</p>
              <p className="text-sm text-muted">Pregúntale por tu día, pídele que apunte algo o que te organice la semana.</p>
            </div>
          </div>
        )}

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((f) => (
              <span key={f.preview} className="relative">
                {f.file.type.startsWith("image/") ? (
                  <img src={f.preview} alt={f.file.name} className={cx("size-12 rounded-lg object-cover ring-1 ring-line", f.uploading && "opacity-50")} />
                ) : (
                  <span className="flex h-12 max-w-32 items-center gap-1 rounded-lg bg-white/5 px-2 text-xs text-muted">
                    <Paperclip size={12} /> <span className="truncate">{f.file.name}</span>
                  </span>
                )}
                <button type="button" onClick={() => setFiles((fs) => fs.filter((x) => x.preview !== f.preview))} aria-label={`Quitar ${f.file.name}`} className="absolute -top-1.5 -right-1.5 flex size-4.5 items-center justify-center rounded-full bg-ink text-paper">
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <form
          onSubmit={submit}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            attach([...e.dataTransfer.files]);
          }}
          className="flex items-end gap-1 rounded-2xl border border-white/10 bg-black/25 p-1.5 focus-within:border-cobalt/50"
        >
          <input ref={picker} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => attach([...(e.target.files ?? [])])} />
          <button type="button" onClick={() => picker.current?.click()} aria-label="Adjuntar imagen o PDF" className="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-white/5 hover:text-ink">
            <Paperclip size={17} />
          </button>
          <textarea
            ref={input}
            rows={1}
            value={voice.listening ? voice.interim : text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const pasted = [...e.clipboardData.files];
              if (pasted.length) {
                e.preventDefault();
                attach(pasted);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(text);
              }
            }}
            aria-label="Pregunta o pide algo a Jarvis"
            placeholder={voice.listening ? "Te escucho…" : aiEnabled ? "Pregúntame o pídeme algo…" : "Dime qué apunto: «dentista el martes a las 10»"}
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-sm placeholder:text-faint focus:outline-none"
            style={{ fieldSizing: "content" } as React.CSSProperties}
          />
          {voice.supported && (
            <button type="button" onClick={() => (voice.listening ? voice.stop() : voice.start())} aria-label={voice.listening ? "Dejar de escuchar" : "Hablar"} className={cx("flex size-9 shrink-0 items-center justify-center rounded-xl", voice.listening ? "bg-cyan text-paper" : "text-muted hover:bg-white/5 hover:text-ink")}>
              {voice.listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
          )}
          {busy ? (
            <button type="button" onClick={() => abort.current?.abort()} aria-label="Detener" className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-ink text-paper">
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" disabled={(!text.trim() && !files.length) || files.some((f) => f.uploading)} aria-label="Enviar" className="panel-accent-btn flex size-9 shrink-0 items-center justify-center rounded-xl disabled:opacity-30">
              <ArrowUp size={18} />
            </button>
          )}
        </form>

        <div className="flex items-center gap-1.5">
          <div className="scrollbar-none flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
            {talking ? (
              <button type="button" onClick={() => { voice.silence(); chat.newConversation(); }} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-faint hover:text-ink">
                <Plus size={12} /> Nueva conversación
              </button>
            ) : (
              SUGGESTIONS.map((s, k) => (
                <motion.button key={s} type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 + k * 0.05 }} onClick={() => ask(s)} className="h-7 shrink-0 rounded-full border border-white/10 px-2.5 text-xs whitespace-nowrap text-muted hover:text-ink">
                  {s}
                </motion.button>
              ))
            )}
          </div>
          <button type="button" onClick={() => go("/jarvis", "nav-forward")} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-muted hover:text-ink" title="Abrir la conversación a pantalla completa">
            <Maximize2 size={12} /> Ampliar
          </button>
        </div>
      </div>
    </Card>
  );
}
