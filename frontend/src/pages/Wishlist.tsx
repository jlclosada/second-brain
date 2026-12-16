import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  Baby,
  BookOpen,
  Car,
  Check,
  Coffee,
  Dumbbell,
  ExternalLink,
  Gamepad2,
  Gift,
  Hammer,
  Heart,
  Laptop,
  Package,
  PawPrint,
  Plane,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Shirt,
  Sofa,
  Sparkle,
  Sparkles,
  Trash2,
  TrendingDown,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import LibraryTabs from "../components/LibraryTabs";
import { Badge, Button, cx, Empty, Field, IconButton, Input, Loading, PageHeader, Segmented, Select, Sheet, Stat, Textarea } from "../components/ui";
import { ApiError } from "../lib/api";
import { ago, fmt } from "../lib/dates";
import { animate, Page } from "../lib/nav";
import { asUrl, looksLikeUrl, money, parsePrice, PRIORITY, wishlistApi, type Wish, type WishInput, type WishStatus } from "../lib/wishlist";

// Lista de deseos: pegas el enlace de algo que te gusta y su precio; Jarvis lee la tienda (nombre, marca, foto,
// precio) y Claude le pone la categoría. Una vez al día se vuelve a mirar el precio y, si baja, te avisa.

const ICONS: Record<string, LucideIcon> = {
  Tecnología: Laptop,
  Hogar: Sofa,
  Moda: Shirt,
  Deporte: Dumbbell,
  Libros: BookOpen,
  "Ocio y juegos": Gamepad2,
  "Belleza y cuidado": Sparkle,
  "Viajes y experiencias": Plane,
  Motor: Car,
  "Herramientas y bricolaje": Hammer,
  "Alimentación y bebida": Coffee,
  "Bebé y niños": Baby,
  Mascotas: PawPrint,
  Otros: Package,
};

const tint = (color: string, pct = 16) => `color-mix(in oklab, var(--${color}) ${pct}%, transparent)`;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

type Sort = "recent" | "priority" | "price-asc" | "price-desc";

function CategoryChip({ name, color, small }: { name: string; color: string; small?: boolean }) {
  const Icon = ICONS[name] ?? Package;
  return (
    <span
      className={cx("inline-flex items-center gap-1 rounded-md font-medium whitespace-nowrap ring-1 ring-inset", small ? "h-6 px-1.5 text-xs" : "h-7 px-2 text-sm")}
      style={{ color: `var(--${color})`, background: tint(color, 14), boxShadow: `inset 0 0 0 1px ${tint(color, 30)}` }}
    >
      <Icon size={small ? 12 : 14} /> {name}
    </span>
  );
}

function Hearts({ value, onChange, size = 15 }: { value: 1 | 2 | 3; onChange?: (v: 1 | 2 | 3) => void; size?: number }) {
  return (
    <span className="inline-flex items-center" role={onChange ? "radiogroup" : undefined} aria-label={`Prioridad: ${PRIORITY[value]}`} title={PRIORITY[value]}>
      {([1, 2, 3] as const).map((n) =>
        onChange ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={PRIORITY[n]}
            onClick={() => onChange(n)}
            className="rounded p-0.5 text-rose transition-transform hover:scale-110"
          >
            <Heart size={size} fill={n <= value ? "currentColor" : "none"} strokeWidth={2} className={n > value ? "opacity-40" : ""} />
          </button>
        ) : (
          <Heart key={n} size={size} fill={n <= value ? "currentColor" : "none"} className={cx("text-rose", n > value && "opacity-30")} />
        ),
      )}
    </span>
  );
}

function Thumb({ wish, className }: { wish: Wish; className?: string }) {
  const [broken, setBroken] = useState(false);
  const Icon = ICONS[wish.category] ?? Package;
  if (wish.image_url && !broken) {
    return (
      <div className={cx("flex items-center justify-center overflow-hidden bg-white", className)}>
        <img src={wish.image_url} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-contain p-3" />
      </div>
    );
  }
  return (
    <div className={cx("flex items-center justify-center", className)} style={{ background: tint(wish.color, 10), color: `var(--${wish.color})` }}>
      <Icon size={40} strokeWidth={1.4} className="opacity-80" />
    </div>
  );
}

function PriceLine({ wish }: { wish: Wish }) {
  const drop = wish.change !== null && wish.change < 0;
  const rise = wish.change !== null && wish.change > 0;
  const atTarget = wish.target_price !== null && wish.price !== null && wish.price <= wish.target_price;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="text-lg font-semibold tabular sm:text-xl">{wish.status === "bought" && wish.bought_price !== null ? money(wish.bought_price, wish.currency) : money(wish.price, wish.currency)}</span>
      {drop && (
        <span className="inline-flex items-center gap-0.5 text-sm font-medium text-moss tabular">
          <ArrowDownRight size={14} /> {money(Math.abs(wish.change!), wish.currency)}
        </span>
      )}
      {rise && (
        <span className="inline-flex items-center gap-0.5 text-sm text-clay tabular">
          <ArrowUpRight size={14} /> {money(wish.change!, wish.currency)}
        </span>
      )}
      {atTarget && wish.status === "wanted" && <Badge tone="success">¡En tu precio!</Badge>}
      {!atTarget && wish.target_price !== null && wish.status === "wanted" && <span className="text-xs text-faint">objetivo {money(wish.target_price, wish.currency)}</span>}
    </div>
  );
}

function WishCard({ wish, onOpen, onStatus }: { wish: Wish; onOpen: () => void; onStatus: (s: WishStatus) => void }) {
  const pending = wish.enrich_status === "pending";
  return (
    <article className={cx("glass glass-hover group relative flex min-w-0 flex-col overflow-hidden rounded-xl", wish.status !== "wanted" && "opacity-80")}>
      <button type="button" onClick={onOpen} className="flex flex-1 flex-col text-left" aria-label={`Abrir ${wish.title}`}>
        <div className="relative">
          <Thumb wish={wish} className={cx("aspect-square w-full sm:aspect-[4/3]", pending && "animate-pulse")} />
          <div className="absolute top-2.5 left-2.5">
            {pending ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-md bg-ink/80 px-2 text-xs font-medium text-paper backdrop-blur">
                <Sparkles size={12} className="animate-pulse" /> Clasificando…
              </span>
            ) : (
              <span className="rounded-md bg-surface/85 backdrop-blur">
                <CategoryChip name={wish.category} color={wish.color} small />
              </span>
            )}
          </div>
          {wish.status === "bought" && (
            <span className="absolute top-2.5 right-2.5 inline-flex h-6 items-center gap-1 rounded-md bg-moss px-2 text-xs font-semibold text-paper">
              <Check size={12} strokeWidth={3} /> Comprado
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
          <div className="min-w-0">
            <p className="line-clamp-2 text-[0.95rem] font-semibold leading-snug group-hover:text-cobalt sm:text-base">{wish.title}</p>
            <p className="mt-0.5 truncate text-sm text-muted">{[wish.subcategory, wish.store].filter(Boolean).join(" · ") || "Sin tienda"}</p>
          </div>
          <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-1">
            <PriceLine wish={wish} />
            <Hearts value={wish.priority} size={13} />
          </div>
        </div>
      </button>
      <div className="flex items-center gap-1 border-t border-line px-2 py-1.5">
        {wish.url && (
          <a href={wish.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Ver en ${wish.store ?? "la tienda"}`} className="inline-flex h-8 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm text-muted hover:bg-sunken hover:text-ink">
            <ExternalLink size={14} className="shrink-0" /> <span className="hidden truncate sm:inline">Ver en {wish.store?.split(".")[0] ?? "la tienda"}</span>
          </a>
        )}
        <span className="ml-auto flex items-center">
          {wish.status === "wanted" ? (
            <IconButton label="Me lo he comprado" onClick={() => onStatus("bought")} className="hover:text-moss">
              <ShoppingBag size={16} />
            </IconButton>
          ) : (
            <IconButton label="Volver a la lista" onClick={() => onStatus("wanted")}>
              <RotateCcw size={16} />
            </IconButton>
          )}
          {wish.status === "wanted" && (
            <IconButton label="Ya no lo quiero" onClick={() => onStatus("dropped")} className="hover:text-clay">
              <X size={16} />
            </IconButton>
          )}
        </span>
      </div>
    </article>
  );
}

function QuickAdd({ onDuplicate }: { onDuplicate: (id: string) => void }) {
  const queryClient = useQueryClient();
  const [link, setLink] = useState("");
  const [price, setPrice] = useState("");
  const [priority, setPriority] = useState<1 | 2 | 3>(2);
  const [saving, setSaving] = useState(false);
  const priceRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = link.trim();
    if (!text) return;
    const isUrl = looksLikeUrl(text);
    const p = price.trim() ? parsePrice(price) : null;
    if (price.trim() && p === null) {
      toast.error("Ese precio no lo entiendo: prueba con 129,90");
      return;
    }
    setSaving(true);
    try {
      const w = await wishlistApi.create({ url: isUrl ? asUrl(text) : null, title: isUrl ? null : text, price: p, priority });
      queryClient.invalidateQueries({ queryKey: ["wishlist"] });
      setLink("");
      setPrice("");
      setPriority(2);
      toast(isUrl ? `Guardado. Leyendo ${w.store ?? "la tienda"} y clasificando…` : "Guardado en tu lista");
    } catch (err) {
      const detail = err instanceof ApiError ? (err.detail as { id?: string } | undefined) : undefined;
      if (err instanceof ApiError && err.status === 409 && detail?.id) {
        toast(err.message, { action: { label: "Ver", onClick: () => onDuplicate(detail.id!) } });
      } else toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass mb-6 flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center">
      <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 focus-within:border-cobalt focus-within:ring-2 focus-within:ring-cobalt/20">
        <Gift size={17} className="shrink-0 text-rose" />
        <span className="sr-only">Enlace o nombre del producto</span>
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onPaste={(e) => {
            if (looksLikeUrl(e.clipboardData.getData("text"))) setTimeout(() => priceRef.current?.focus(), 0);
          }}
          placeholder="Pega el enlace del producto (o escribe su nombre)"
          className="h-full min-w-0 flex-1 bg-transparent placeholder:text-faint focus:outline-none"
          maxLength={2000}
          inputMode="url"
          autoComplete="off"
        />
      </label>
      <div className="flex items-center gap-3">
        <label className="flex h-11 w-36 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 focus-within:border-cobalt focus-within:ring-2 focus-within:ring-cobalt/20">
          <span className="sr-only">Precio</span>
          <input
            ref={priceRef}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Precio"
            inputMode="decimal"
            className="h-full min-w-0 flex-1 bg-transparent tabular placeholder:text-faint focus:outline-none"
            maxLength={14}
          />
          <span className="text-faint">€</span>
        </label>
        <Hearts value={priority} onChange={setPriority} size={17} />
        <Button type="submit" variant="primary" disabled={saving || !link.trim()} className="h-11 shrink-0 px-4">
          <Plus size={16} strokeWidth={2.4} /> Añadir
        </Button>
      </div>
    </form>
  );
}

function PriceHistory({ wish }: { wish: Wish }) {
  const history = [...wish.price_history].reverse().slice(0, 12);
  if (history.length === 0) return <p className="text-sm text-faint">Aún sin precios guardados.</p>;
  return (
    <ol className="divide-y divide-line rounded-lg border border-line">
      {history.map((h, i) => {
        const prev = history[i + 1];
        const diff = prev ? h.price - prev.price : 0;
        return (
          <li key={`${h.at}-${i}`} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="w-28 shrink-0 text-muted">{fmt(h.at, "d MMM yyyy")}</span>
            <span className="text-faint">{h.source === "tienda" ? "En la tienda" : "Lo apuntaste tú"}</span>
            <span className="ml-auto font-medium tabular">{money(h.price, wish.currency)}</span>
            <span className={cx("w-16 text-right text-xs tabular", diff < 0 ? "text-moss" : diff > 0 ? "text-clay" : "text-faint")}>
              {diff === 0 ? "" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff), wish.currency)}`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function WishSheet({ wish, categories, onClose }: { wish: Wish | null; categories: { name: string; color: string }[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ title: "", url: "", price: "", target: "", notes: "", subcategory: "" });

  useEffect(() => {
    if (!wish) return;
    setForm({
      title: wish.title,
      url: wish.url ?? "",
      price: wish.price !== null ? String(wish.price).replace(".", ",") : "",
      target: wish.target_price !== null ? String(wish.target_price).replace(".", ",") : "",
      notes: wish.notes,
      subcategory: wish.subcategory ?? "",
    });
  }, [wish?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: (body: WishInput) => wishlistApi.update(wish!.id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["wishlist"] }),
    onError: (err) => toast.error((err as Error).message),
  });

  if (!wish) return null;

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const blurSave = (k: keyof typeof form) => () => {
    const value = form[k].trim();
    if (k === "title" && value && value !== wish.title) save.mutate({ title: value });
    if (k === "notes" && value !== wish.notes) save.mutate({ notes: value });
    if (k === "subcategory" && value !== (wish.subcategory ?? "")) save.mutate({ subcategory: value || null });
    if (k === "url" && value !== (wish.url ?? "")) save.mutate({ url: value ? asUrl(value) : null });
    if (k === "price" || k === "target") {
      const n = value ? parsePrice(value) : null;
      if (value && n === null) return toast.error("Ese precio no lo entiendo");
      const current = k === "price" ? wish.price : wish.target_price;
      if (n !== current) save.mutate(k === "price" ? { price: n } : { target_price: n });
    }
  };

  const setStatus = (status: WishStatus) => {
    save.mutate({ status }, { onSuccess: () => toast(status === "bought" ? "¡Disfrútalo! Marcado como comprado" : status === "dropped" ? "Quitado de la lista" : "De vuelta en tu lista") });
  };

  const remove = async () => {
    await wishlistApi.remove(wish.id);
    queryClient.invalidateQueries({ queryKey: ["wishlist"] });
    toast("Borrado");
    onClose();
  };

  const refresh = async () => {
    await wishlistApi.refresh(wish.id);
    queryClient.invalidateQueries({ queryKey: ["wishlist"] });
    toast("Volviendo a leer la tienda…");
  };

  const sourceLabel = { ai: "La eligió Claude", rules: "Elegida por reglas (sin IA)", manual: "Elegida por ti" }[wish.category_source];

  return (
    <Sheet open onClose={onClose} title={wish.status === "bought" ? "Comprado" : "Deseo"} wide>
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <Thumb wish={wish} className="aspect-square w-full rounded-xl sm:w-44" />
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryChip name={wish.category} color={wish.color} />
              {wish.brand && <Badge>{wish.brand}</Badge>}
              {wish.source === "jarvis" && (
                <Badge tone="accent">
                  <Sparkles size={11} /> Vía Jarvis
                </Badge>
              )}
            </div>
            <PriceLine wish={wish} />
            {wish.description && <p className="line-clamp-3 text-sm text-muted">{wish.description}</p>}
            <p className="text-xs text-faint">
              Añadido {ago(wish.created_at)}
              {wish.checked_at && ` · precio mirado ${ago(wish.checked_at)}`}
              {wish.bought_at && ` · comprado el ${fmt(wish.bought_at, "d MMM yyyy")}`}
            </p>
            {wish.enrich_error && <p className="rounded-lg bg-ochre-soft px-2.5 py-1.5 text-xs text-ochre">{wish.enrich_error}</p>}
            {wish.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {wish.tags.map((t) => (
                  <span key={t} className="rounded-md bg-sunken px-1.5 py-0.5 text-xs text-muted">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <Field label="Nombre">{(id) => <Input id={id} value={form.title} onChange={set("title")} onBlur={blurSave("title")} maxLength={300} />}</Field>
        <Field label="Enlace" hint="Si lo cambias, se vuelve a leer la tienda.">
          {(id) => <Input id={id} value={form.url} onChange={set("url")} onBlur={blurSave("url")} placeholder="https://…" inputMode="url" maxLength={2000} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Precio">{(id) => <Input id={id} value={form.price} onChange={set("price")} onBlur={blurSave("price")} inputMode="decimal" placeholder="129,90" className="tabular" />}</Field>
          <Field label="Avísame si baja de" hint="Jarvis mira el precio cada día.">
            {(id) => <Input id={id} value={form.target} onChange={set("target")} onBlur={blurSave("target")} inputMode="decimal" placeholder="99" className="tabular" />}
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-muted">Prioridad</span>
            <div className="flex h-10 items-center gap-2">
              <Hearts value={wish.priority} onChange={(p) => save.mutate({ priority: p })} size={18} />
              <span className="text-sm text-muted">{PRIORITY[wish.priority]}</span>
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Categoría" hint={sourceLabel}>
            {(id) => (
              <Select id={id} value={wish.category} onChange={(e) => save.mutate({ category: e.target.value })}>
                {categories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Tipo de producto">
            {(id) => <Input id={id} value={form.subcategory} onChange={set("subcategory")} onBlur={blurSave("subcategory")} placeholder="Auriculares" maxLength={60} />}
          </Field>
        </div>
        <Field label="Notas">
          {(id) => <Textarea id={id} rows={2} value={form.notes} onChange={set("notes")} onBlur={blurSave("notes")} placeholder="Talla, color, para cuándo, regalo para…" maxLength={4000} />}
        </Field>

        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <TrendingDown size={15} className="text-moss" /> Historial de precio
            {wish.lowest_price !== null && <span className="font-normal text-faint">· mínimo {money(wish.lowest_price, wish.currency)}</span>}
          </h3>
          <PriceHistory wish={wish} />
        </section>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {wish.status === "wanted" ? (
            <>
              <Button variant="primary" onClick={() => setStatus("bought")}>
                <ShoppingBag size={16} /> Me lo he comprado
              </Button>
              <Button onClick={() => setStatus("dropped")}>
                <X size={16} /> Ya no lo quiero
              </Button>
            </>
          ) : (
            <Button onClick={() => setStatus("wanted")}>
              <RotateCcw size={16} /> Volver a la lista
            </Button>
          )}
          {wish.url && (
            <Button variant="ghost" onClick={refresh} disabled={wish.enrich_status === "pending"}>
              <RefreshCw size={15} className={wish.enrich_status === "pending" ? "animate-spin" : ""} /> Releer tienda
            </Button>
          )}
          <Button variant="danger" onClick={remove} className="ml-auto">
            <Trash2 size={15} /> Borrar
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export default function WishlistPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const data = useQuery({
    queryKey: ["wishlist"],
    queryFn: wishlistApi.overview,
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.enrich_status === "pending") ? 2000 : false),
  });
  const [status, setStatus] = useState<WishStatus>("wanted");
  const [category, setCategory] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [dropsOnly, setDropsOnly] = useState(false);

  const openId = params.get("d");
  const open = (id: string | null) => setParams(id ? { d: id } : {}, { replace: !id });

  const items = data.data?.items ?? [];
  const opened = items.find((i) => i.id === openId) ?? null;
  const stats = data.data?.stats;

  const counts = useMemo(() => {
    const out: Record<WishStatus, number> = { wanted: 0, bought: 0, dropped: 0 };
    for (const i of items) out[i.status] += 1;
    return out;
  }, [items]);

  const inStatus = useMemo(() => items.filter((i) => i.status === status), [items, status]);
  const chips = useMemo(() => {
    const map = new Map<string, { name: string; color: string; count: number }>();
    for (const i of inStatus) {
      const c = map.get(i.category) ?? { name: i.category, color: i.color, count: 0 };
      c.count += 1;
      map.set(i.category, c);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [inStatus]);

  const shown = useMemo(() => {
    const q = norm(text.trim());
    const list = inStatus
      .filter((i) => !category || i.category === category)
      .filter((i) => !dropsOnly || (i.change !== null && i.change < 0))
      .filter((i) => !q || norm([i.title, i.brand, i.store, i.subcategory, i.notes, ...i.tags].filter(Boolean).join(" ")).includes(q));
    const price = (w: Wish) => w.price ?? Number.POSITIVE_INFINITY;
    return [...list].sort((a, b) => {
      if (sort === "price-asc") return price(a) - price(b);
      if (sort === "price-desc") return (b.price ?? -1) - (a.price ?? -1);
      if (sort === "priority") return b.priority - a.priority || price(a) - price(b);
      return (status === "bought" ? (b.bought_at ?? "").localeCompare(a.bought_at ?? "") : 0) || b.created_at.localeCompare(a.created_at);
    });
  }, [inStatus, category, text, sort, dropsOnly, status]);

  const shownTotal = shown.reduce((s, w) => s + ((status === "bought" ? w.bought_price ?? w.price : w.price) ?? 0), 0);

  const changeStatus = async (w: Wish, s: WishStatus) => {
    try {
      await wishlistApi.update(w.id, { status: s });
      animate(() => {
        queryClient.invalidateQueries({ queryKey: ["wishlist"] });
      });
      toast(s === "bought" ? `¡Disfrútalo! «${w.title}» marcado como comprado` : s === "dropped" ? "Quitado de la lista" : "De vuelta en tu lista", {
        action: { label: "Deshacer", onClick: () => wishlistApi.update(w.id, { status: w.status }).then(() => queryClient.invalidateQueries({ queryKey: ["wishlist"] })) },
      });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <Page>
      <LibraryTabs />
      <PageHeader title="Lista de deseos" sub="Lo que te gusta, con su precio. Pega un enlace y Jarvis lo ordena por categorías y vigila si baja." />

      <QuickAdd onDuplicate={open} />

      {data.isPending ? (
        <Loading />
      ) : data.isError ? (
        <Empty title="No se pudo cargar tu lista">{(data.error as Error).message}</Empty>
      ) : (
        <>
          {stats && items.length > 0 && (
            <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="En la lista" value={stats.wanted} hint={stats.without_price ? `${stats.without_price} sin precio` : "Todo con precio"} icon={<Gift size={15} />} tone="accent" />
              <Stat label="Lo que suma" value={money(stats.wanted_total)} hint={`${money(stats.must_have_total)} en lo que quieres ya`} icon={<Heart size={15} />} tone="danger" />
              <Stat
                label="Han bajado"
                value={stats.drops}
                hint={stats.drops ? "Toca para verlos" : "Te aviso cuando bajen"}
                icon={<TrendingDown size={15} />}
                tone="success"
                onClick={stats.drops ? () => animate(() => { setStatus("wanted"); setDropsOnly((v) => !v); }) : undefined}
                active={dropsOnly}
              />
              <Stat label={`Comprado en ${stats.year}`} value={money(stats.bought_year_total)} hint={`${stats.bought_year} ${stats.bought_year === 1 ? "cosa" : "cosas"}`} icon={<ShoppingBag size={15} />} tone="warning" />
            </div>
          )}

          {items.length === 0 ? (
            <Empty icon={<Gift size={22} />} title="Tu lista de deseos está vacía">
              Pega arriba el enlace de algo que te guste y su precio, o díselo a Jarvis: «apúntame estas zapatillas, cuestan 120 €».
            </Empty>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <Segmented
                  label="Estado"
                  value={status}
                  onChange={(v) => animate(() => { setStatus(v); setCategory(null); setDropsOnly(false); })}
                  options={[
                    { value: "wanted", label: `Lo quiero · ${counts.wanted}` },
                    { value: "bought", label: `Comprado · ${counts.bought}` },
                    { value: "dropped", label: `Descartado · ${counts.dropped}` },
                  ]}
                />
                <label className="flex h-10 min-w-0 flex-1 basis-52 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 focus-within:border-cobalt">
                  <Search size={16} className="shrink-0 text-faint" />
                  <span className="sr-only">Filtrar</span>
                  <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre, marca, tienda…" className="h-full min-w-0 flex-1 bg-transparent placeholder:text-faint focus:outline-none" />
                </label>
                <div className="w-full sm:w-56">
                <Select aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="recent">Más recientes</option>
                  <option value="priority">Prioridad</option>
                  <option value="price-asc">Precio: de menos a más</option>
                  <option value="price-desc">Precio: de más a menos</option>
                </Select>
                </div>
              </div>

              {chips.length > 1 && (
                <div className="scrollbar-none -mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
                  <button
                    type="button"
                    onClick={() => animate(() => setCategory(null))}
                    aria-pressed={!category}
                    className={cx("h-8 shrink-0 rounded-full border px-3 text-sm transition-colors", !category ? "border-ink bg-ink text-paper" : "border-line text-muted hover:text-ink")}
                  >
                    Todas
                  </button>
                  {chips.map((c) => {
                    const Icon = ICONS[c.name] ?? Package;
                    const active = category === c.name;
                    return (
                      <button
                        key={c.name}
                        type="button"
                        aria-pressed={active}
                        onClick={() => animate(() => setCategory(active ? null : c.name))}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors"
                        style={
                          active
                            ? { color: `var(--${c.color})`, background: tint(c.color, 16), borderColor: tint(c.color, 45) }
                            : { borderColor: "var(--line)", color: "var(--muted)" }
                        }
                      >
                        <Icon size={14} style={{ color: `var(--${c.color})` }} /> {c.name}
                        <span className="tabular opacity-70">{c.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {shown.length === 0 ? (
                <p className="text-muted">{inStatus.length === 0 ? (status === "bought" ? "Aún no has marcado nada como comprado." : status === "dropped" ? "Nada descartado." : "Nada en la lista.") : "Nada encaja con ese filtro."}</p>
              ) : (
                <>
                  <p className="mb-3 text-sm text-muted">
                    {shown.length} {shown.length === 1 ? "producto" : "productos"} · <span className="font-medium text-ink tabular">{money(shownTotal, "EUR")}</span>
                    {category && <> en {category}</>}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4">
                    {shown.map((w) => (
                      <WishCard key={w.id} wish={w} onOpen={() => open(w.id)} onStatus={(s) => changeStatus(w, s)} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
      <WishSheet wish={opened} categories={data.data?.all_categories ?? []} onClose={() => open(null)} />
    </Page>
  );
}
