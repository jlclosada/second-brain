import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Gift, Heart, Pencil, Plus, RotateCcw, ShoppingBag, Sparkles, Trash2, Wallet } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Badge, Button, colorVar, cx, Dot, Empty, Field, IconButton, Input, Loading, PageHeader, Segmented, Select, Sheet, Stat, Textarea } from "../components/ui";
import { Page } from "../lib/nav";
import { CATEGORY_COLOR, money, parsePrice, PRIORITY_LABEL, wishApi, type Wish, type WishCategory } from "../lib/wishlist";

type Sort = "recent" | "price-asc" | "price-desc" | "priority";

const SOURCE_HINT: Record<Wish["category_source"], string> = {
  ai: "Categoría puesta por Claude",
  rules: "Categoría por palabras clave (sin clave de Claude)",
  manual: "Categoría elegida por ti",
};

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["wishlist"] });
}

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

function QuickAdd() {
  const refresh = useRefresh();
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setBusy(true);
    try {
      const item = await wishApi.create({
        url: isUrl(value) ? value : null,
        title: isUrl(value) ? null : value,
        price: price.trim() ? parsePrice(price) : null,
      });
      setText("");
      setPrice("");
      refresh();
      toast(`Apuntado en ${item.category}`, { description: `${item.title}${item.price !== null ? ` · ${money(item.price, item.currency)}` : ""}` });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass mb-6 flex flex-col gap-2 rounded-xl p-3 sm:flex-row">
      <Input
        aria-label="Enlace o nombre del producto"
        placeholder="Pega el enlace del producto (o escribe qué es)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="sm:flex-1"
        autoComplete="off"
      />
      <Input aria-label="Precio" placeholder="Precio €" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="sm:w-32" />
      <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
        {busy ? <Sparkles size={17} className="animate-pulse" /> : <Plus size={17} />}
        {busy ? "Clasificando…" : "Añadir"}
      </Button>
    </form>
  );
}

function WishSheet({ wish, categories, onClose }: { wish?: Wish; categories: WishCategory[]; onClose: () => void }) {
  const refresh = useRefresh();
  const [form, setForm] = useState({
    title: wish?.title ?? "",
    url: wish?.url ?? "",
    price: wish?.price !== null && wish?.price !== undefined ? String(wish.price).replace(".", ",") : "",
    category: (wish?.category ?? "") as WishCategory | "",
    priority: wish?.priority ?? 2,
    notes: wish?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      title: form.title.trim() || null,
      url: form.url.trim() || null,
      price: form.price.trim() ? parsePrice(form.price) : null,
      category: form.category || null,
      priority: form.priority as 1 | 2 | 3,
      notes: form.notes,
    };
    try {
      if (wish) await wishApi.update(wish.id, body);
      else await wishApi.create(body);
      refresh();
      onClose();
      toast(wish ? "Guardado" : "Apuntado en tu lista");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reclassify = async () => {
    if (!wish) return;
    setBusy(true);
    try {
      const item = await wishApi.reclassify(wish.id);
      setForm((f) => ({ ...f, category: item.category }));
      refresh();
      toast(`Categoría: ${item.category}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title={wish ? "Editar deseo" : "Nuevo deseo"}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label="Enlace">{(id) => <Input id={id} type="url" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />}</Field>
        <Field label="Producto" hint={wish ? undefined : "Si lo dejas vacío, se saca de la página del enlace."}>
          {(id) => <Input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Precio (€)">{(id) => <Input id={id} inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />}</Field>
          <Field label="Categoría" hint={wish ? SOURCE_HINT[wish.category_source] : "Vacía: la elige Claude."}>
            {(id) => (
              <Select id={id} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as WishCategory | "" })}>
                {!wish && <option value="">Automática</option>}
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label="Prioridad">
          {() => (
            <Segmented
              label="Prioridad"
              value={String(form.priority)}
              onChange={(v) => setForm({ ...form, priority: Number(v) as 1 | 2 | 3 })}
              options={([1, 2, 3] as const).map((p) => ({ value: String(p), label: PRIORITY_LABEL[p] }))}
            />
          )}
        </Field>
        <Field label="Notas">{(id) => <Textarea id={id} rows={3} placeholder="Talla, color, para cuándo…" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />}</Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {wish ? (
            <Button variant="ghost" onClick={reclassify} disabled={busy}>
              <Sparkles size={16} /> Recategorizar con IA
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" variant="primary" disabled={busy || (!form.title.trim() && !form.url.trim())}>
            {wish ? "Guardar" : "Añadir"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function WishCard({ wish, onEdit }: { wish: Wish; onEdit: () => void }) {
  const refresh = useRefresh();
  const color = CATEGORY_COLOR[wish.category];

  const toggle = async () => {
    try {
      await wishApi.update(wish.id, { purchased: !wish.purchased });
      refresh();
      toast(wish.purchased ? "De vuelta a la lista" : "¡Comprado! Disfrútalo");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const remove = async () => {
    if (!confirm(`¿Quitar «${wish.title}» de la lista?`)) return;
    try {
      await wishApi.remove(wish.id);
      refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <li className={cx("glass glass-hover flex flex-col gap-3 rounded-xl p-4", wish.purchased && "opacity-70")}>
      <div className="flex items-center justify-between gap-2">
        <Badge className="gap-1.5">
          <Dot color={color} className="size-2" />
          {wish.category}
          {wish.category_source === "ai" && <Sparkles size={11} aria-label="Puesta por Claude" />}
        </Badge>
        {wish.priority === 3 && !wish.purchased && <Badge tone="danger">Lo quiero ya</Badge>}
        {wish.priority === 1 && !wish.purchased && <Badge>Algún día</Badge>}
        {wish.purchased && <Badge tone="success">Comprado</Badge>}
      </div>
      <div className="min-w-0">
        {wish.url ? (
          <a href={wish.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-start gap-1.5 font-medium hover:text-cobalt">
            <span className="line-clamp-2">{wish.title}</span>
            <ExternalLink size={14} className="mt-1 shrink-0 text-faint group-hover:text-cobalt" />
          </a>
        ) : (
          <p className="line-clamp-2 font-medium">{wish.title}</p>
        )}
        <p className="mt-0.5 truncate text-xs text-faint">
          {[wish.store, new Date(wish.created_at).toLocaleDateString("es-ES", { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}
        </p>
      </div>
      {wish.notes && <p className="line-clamp-3 text-sm text-muted">{wish.notes}</p>}
      <div className="mt-auto flex items-end justify-between gap-2">
        <span className="text-xl font-semibold tabular" style={{ color: wish.price !== null ? colorVar(color) : undefined }}>
          {money(wish.price, wish.currency)}
        </span>
        <div className="flex items-center">
          <IconButton label={wish.purchased ? "Devolver a pendientes" : "Marcar como comprado"} onClick={toggle}>
            {wish.purchased ? <RotateCcw size={17} /> : <Check size={17} />}
          </IconButton>
          <IconButton label="Editar" onClick={onEdit}>
            <Pencil size={16} />
          </IconButton>
          <IconButton label="Quitar" onClick={remove} className="hover:text-clay">
            <Trash2 size={16} />
          </IconButton>
        </div>
      </div>
    </li>
  );
}

export default function WishlistPage() {
  const q = useQuery({ queryKey: ["wishlist"], queryFn: wishApi.overview });
  const [view, setView] = useState<"pending" | "purchased">("pending");
  const [category, setCategory] = useState<WishCategory | "all">("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [editing, setEditing] = useState<Wish | "new" | null>(null);

  const data = q.data;
  const shown = useMemo(() => {
    if (!data) return [];
    const list = data.items.filter((i) => (view === "purchased" ? i.purchased : !i.purchased) && (category === "all" || i.category === category));
    const price = (i: Wish) => i.price ?? Number.POSITIVE_INFINITY;
    if (sort === "price-asc") list.sort((a, b) => price(a) - price(b));
    if (sort === "price-desc") list.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sort === "priority") list.sort((a, b) => b.priority - a.priority);
    return list;
  }, [data, view, category, sort]);

  const counts = useMemo(() => {
    const c: Partial<Record<WishCategory, number>> = {};
    for (const i of data?.items ?? []) if ((view === "purchased") === i.purchased) c[i.category] = (c[i.category] ?? 0) + 1;
    return c;
  }, [data, view]);

  const shownTotal = shown.reduce((s, i) => s + (i.price ?? 0), 0);
  const topCategory = data?.by_category[0];

  return (
    <Page>
      <PageHeader title="Lista de deseos" sub="Pega el enlace y el precio de lo que te gusta: Claude le pone la categoría. También se lo puedes decir a Jarvis.">
        <Button variant="quiet" onClick={() => setEditing("new")}>
          <Plus size={17} /> Con detalles
        </Button>
      </PageHeader>

      <QuickAdd />

      {q.isPending ? (
        <Loading />
      ) : !data ? null : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="En la lista" value={data.pending} icon={<Heart size={15} />} tone="accent" />
            <Stat label="Suma pendiente" value={money(data.pending_total)} icon={<Wallet size={15} />} tone="warning" />
            <Stat
              label="Donde más se va"
              value={topCategory ? topCategory.category : "—"}
              hint={topCategory ? `${topCategory.count} ${topCategory.count === 1 ? "cosa" : "cosas"} · ${money(topCategory.total)}` : undefined}
              icon={<Gift size={15} />}
            />
            <Stat label="Comprados" value={data.purchased} icon={<ShoppingBag size={15} />} tone="success" />
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented
              label="Estado"
              value={view}
              onChange={(v) => {
                setView(v);
                setCategory("all");
              }}
              options={[
                { value: "pending", label: `Pendientes · ${data.pending}` },
                { value: "purchased", label: `Comprados · ${data.purchased}` },
              ]}
            />
            <Select aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="max-w-48">
              <option value="recent">Más recientes</option>
              <option value="priority">Prioridad</option>
              <option value="price-asc">Más baratos</option>
              <option value="price-desc">Más caros</option>
            </Select>
          </div>

          <div role="radiogroup" aria-label="Categoría" className="scrollbar-none -mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1">
            {(["all", ...data.categories.filter((c) => counts[c])] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => setCategory(c)}
                className={cx(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
                  category === c ? "border-transparent bg-ink text-paper" : "border-line text-muted hover:text-ink",
                )}
              >
                {c !== "all" && <Dot color={CATEGORY_COLOR[c]} className="size-2" />}
                {c === "all" ? "Todas" : c}
                <span className="tabular opacity-70">{c === "all" ? Object.values(counts).reduce((a, b) => a + (b ?? 0), 0) : counts[c]}</span>
              </button>
            ))}
          </div>

          {!shown.length ? (
            <Empty icon={<Heart size={20} />} title={view === "pending" ? "Tu lista está vacía" : "Aún no has comprado nada de la lista"}>
              {view === "pending" ? "Pega arriba el enlace de algo que te guste, o dile a Jarvis «apúntame estas zapatillas, cuestan 120 €»." : "Cuando compres algo, márcalo con ✓."}
            </Empty>
          ) : (
            <>
              {category !== "all" && (
                <p className="mb-3 text-sm text-muted">
                  {shown.length} en {category} · {money(shownTotal)}
                </p>
              )}
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {shown.map((w) => (
                  <WishCard key={w.id} wish={w} onEdit={() => setEditing(w)} />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {editing && data && <WishSheet wish={editing === "new" ? undefined : editing} categories={data.categories} onClose={() => setEditing(null)} />}
    </Page>
  );
}
