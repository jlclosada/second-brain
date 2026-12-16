// Lista de deseos: productos que te gustan, con enlace, precio y una categoría que pone Claude.
import { request, send } from "./api";

export type WishCategory =
  | "Tecnología"
  | "Hogar"
  | "Moda"
  | "Deporte"
  | "Libros"
  | "Ocio y juegos"
  | "Belleza y cuidado"
  | "Cocina"
  | "Viajes y experiencias"
  | "Motor"
  | "Otros";

export type Wish = {
  id: string;
  title: string;
  url: string | null;
  store: string | null;
  price: number | null;
  currency: string;
  category: WishCategory;
  category_source: "ai" | "rules" | "manual";
  priority: 1 | 2 | 3;
  notes: string;
  purchased: boolean;
  purchased_at: string | null;
  created_at: string;
};

export type WishOverview = {
  categories: WishCategory[];
  items: Wish[];
  by_category: { category: WishCategory; count: number; total: number }[];
  pending: number;
  pending_total: number;
  purchased: number;
};

export type WishInput = {
  url?: string | null;
  title?: string | null;
  price?: number | null;
  notes?: string;
  priority?: 1 | 2 | 3;
  category?: WishCategory | null;
  purchased?: boolean;
};

export const wishApi = {
  overview: () => request<WishOverview>("/api/wishlist"),
  create: (body: WishInput) => request<Wish>("/api/wishlist", send("POST", body)),
  update: (id: string, body: WishInput) => request<Wish>(`/api/wishlist/${id}`, send("PATCH", body)),
  reclassify: (id: string) => request<Wish>(`/api/wishlist/${id}/reclassify`, send("POST")),
  remove: (id: string) => request<void>(`/api/wishlist/${id}`, send("DELETE")),
};

export const CATEGORY_COLOR: Record<WishCategory, string> = {
  Tecnología: "cobalt",
  Hogar: "ochre",
  Moda: "rose",
  Deporte: "moss",
  Libros: "violet",
  "Ocio y juegos": "plum",
  "Belleza y cuidado": "teal",
  Cocina: "clay",
  "Viajes y experiencias": "cyan",
  Motor: "slate",
  Otros: "slate",
};

export const PRIORITY_LABEL: Record<1 | 2 | 3, string> = { 1: "Algún día", 2: "Me gusta", 3: "Lo quiero ya" };

export function money(value: number | null, currency = "EUR") {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency, maximumFractionDigits: value % 1 ? 2 : 0 }).format(value);
}

/** «49,90», «1.299» o «1299.5» → número. */
export function parsePrice(raw: string): number | null {
  let s = raw.replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, "");
  if (!s) return null;
  if (s.includes(".") && s.includes(",")) {
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    s = s.replaceAll(dec === "," ? "." : ",", "").replace(dec, ".");
  } else {
    const sep = s.includes(".") ? "." : s.includes(",") ? "," : null;
    if (sep) {
      const tail = s.slice(s.lastIndexOf(sep) + 1);
      s = s.split(sep).length === 2 && tail.length <= 2 ? s.replace(sep, ".") : s.replaceAll(sep, "");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
