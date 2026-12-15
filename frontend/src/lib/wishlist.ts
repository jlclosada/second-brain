// Lista de deseos de productos.
import { request, send } from "./api";

export type WishStatus = "wanted" | "bought" | "dropped";

export type PricePoint = { at: string; price: number; source: "manual" | "tienda" };

export type Wish = {
  id: string;
  url: string | null;
  store: string | null;
  title: string;
  brand: string | null;
  description: string | null;
  category: string;
  color: string;
  subcategory: string | null;
  tags: string[];
  price: number | null;
  currency: string;
  target_price: number | null;
  price_history: PricePoint[];
  first_price: number | null;
  lowest_price: number | null;
  change: number | null;
  priority: 1 | 2 | 3;
  notes: string;
  image_url: string | null;
  status: WishStatus;
  enrich_status: "pending" | "ready" | "error";
  enrich_error: string | null;
  category_source: "ai" | "rules" | "manual";
  source: "app" | "jarvis";
  bought_at: string | null;
  bought_price: number | null;
  checked_at: string | null;
  created_at: string;
};

export type WishCategory = { name: string; color: string; count: number; total: number };

export type WishlistOverview = {
  items: Wish[];
  categories: WishCategory[];
  all_categories: { name: string; color: string }[];
  stats: {
    wanted: number;
    wanted_total: number;
    must_have_total: number;
    without_price: number;
    bought_year: number;
    bought_year_total: number;
    drops: number;
    year: number;
  };
};

export type WishInput = {
  url?: string | null;
  title?: string | null;
  price?: number | null;
  currency?: string;
  target_price?: number | null;
  priority?: 1 | 2 | 3;
  notes?: string;
  category?: string | null;
  subcategory?: string | null;
  tags?: string[];
  status?: WishStatus;
  bought_price?: number | null;
};

export const wishlistApi = {
  overview: () => request<WishlistOverview>("/api/wishlist"),
  create: (body: WishInput) => request<Wish>("/api/wishlist", send("POST", body)),
  update: (id: string, body: WishInput) => request<Wish>(`/api/wishlist/${id}`, send("PATCH", body)),
  refresh: (id: string) => request<Wish>(`/api/wishlist/${id}/refresh`, send("POST")),
  remove: (id: string) => request<void>(`/api/wishlist/${id}`, send("DELETE")),
};

export const PRIORITY: Record<1 | 2 | 3, string> = { 1: "Capricho", 2: "Me gustaría", 3: "Lo quiero ya" };

export function money(value: number | null | undefined, currency = "EUR", decimals?: boolean) {
  if (value === null || value === undefined) return "—";
  const whole = Number.isInteger(value);
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency,
    minimumFractionDigits: decimals === false || (decimals === undefined && whole) ? 0 : 2,
    maximumFractionDigits: decimals === false ? 0 : 2,
  }).format(value);
}

/** «1.299,90», «29,99 €», «45» → número. null si no es un precio. */
export function parsePrice(text: string): number | null {
  let t = text.trim().replace(/[^\d.,]/g, "");
  if (!t) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export const looksLikeUrl = (text: string) => /^(https?:\/\/|www\.)\S+$/i.test(text.trim()) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(text.trim());

export const asUrl = (text: string) => (/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
