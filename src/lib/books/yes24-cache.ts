import "server-only";
import { createAdminClient } from "../supabase/admin";
import { normalizeIsbn } from "./extract";
import { yes24Enabled, yes24Item } from "./yes24";
import type { Yes24Book, Yes24Now } from "./yes24-book";

// 책 한 권의 yes24 정보는 books 표(ISBN 기본키)에 저장한다. 같은 책을 여러 멤버가 요청하거나 여러 화면이 보여 줘도
// 유지 기간 안에는 yes24에 한 번만 묻는다. 표지·상품 링크는 바뀌지 않아 계속 쓰고,
// 가격·판매 상태는 PRICE_TTL_MS가 지나면 다시 받는다 (약관: 변동 정보는 최신 유지)

export const PRICE_TTL_MS = 3_600_000;
/** yes24에 없는 책이라고 확인한 뒤 다시 묻기까지 */
const MISS_TTL_MS = 86_400_000;
/** 기본 키 초당 10건 제한 아래로 */
const PER_SECOND = 8;

export type Yes24Cached = Yes24Now & {
  isbn: string;
  itemId: number | null;
  cover: string | null;
  link: string | null;
};

type Row = {
  isbn: string;
  yes24_item_id: number | null;
  cover: string | null;
  yes24_link: string | null;
  yes24_price: number | null;
  item_status: string | null;
  yes24_checked_at: string | null;
};

const COLS = "isbn, yes24_item_id, cover, yes24_link, yes24_price, item_status, yes24_checked_at";

const toCached = (r: Row, stale = false): Yes24Cached => ({
  isbn: r.isbn,
  itemId: r.yes24_item_id,
  cover: r.cover,
  link: r.yes24_link,
  price: r.yes24_price,
  status: r.item_status,
  checkedAt: r.yes24_checked_at,
  stale,
});

function isFresh(r: Row | undefined, ttlMs: number): boolean {
  if (!r?.yes24_checked_at) return false;
  const age = Date.now() - Date.parse(r.yes24_checked_at);
  return age < (r.yes24_item_id ? ttlMs : MISS_TTL_MS);
}

/** yes24에서 받은 책을 저장한다 (books의 카카오 정보 칸은 건드리지 않는다) */
export async function saveYes24Book(book: Yes24Book, isbnHint?: string): Promise<void> {
  const isbn = book.isbn ?? normalizeIsbn(isbnHint);
  if (!isbn) return;
  const { error } = await createAdminClient().from("books").upsert({
    isbn,
    yes24_item_id: book.itemId,
    cover: book.cover,
    yes24_link: book.link,
    yes24_price: book.price,
    item_status: book.status,
    yes24_checked_at: new Date().toISOString(),
  });
  if (error) console.warn("[yes24] save failed", isbn, error.message);
}

async function saveMiss(isbn: string) {
  await createAdminClient().from("books").upsert({ isbn, yes24_item_id: null, yes24_price: null, item_status: null, yes24_checked_at: new Date().toISOString() });
}

/** 초당 PER_SECOND건씩 나눠서 부른다 */
async function throttled<T>(list: T[], fn: (x: T) => Promise<void>) {
  for (let i = 0; i < list.length; i += PER_SECOND) {
    const started = Date.now();
    await Promise.all(list.slice(i, i + PER_SECOND).map(fn));
    const wait = 1000 - (Date.now() - started);
    if (i + PER_SECOND < list.length && wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

/**
 * ISBN 여러 권의 yes24 정보. refresh가 있으면 저장된 값이 그보다 오래됐거나 없는 책만 yes24에 다시 묻는다
 * (ttlMs 0 = 모두 다시). 못 받아 오면 저장된 값을 stale로 돌려준다. refresh가 없으면 저장된 값만 읽는다
 */
export async function yes24ByIsbns(
  isbns: (string | null | undefined)[],
  refresh?: { ttlMs: number; max?: number },
): Promise<Map<string, Yes24Cached>> {
  const list = [...new Set(isbns.map((i) => normalizeIsbn(i)).filter((i): i is string => !!i))];
  const out = new Map<string, Yes24Cached>();
  if (!list.length) return out;
  const { data } = await createAdminClient().from("books").select(COLS).in("isbn", list);
  const rows = new Map(((data ?? []) as Row[]).map((r) => [r.isbn, r]));

  const due = refresh && yes24Enabled() ? list.filter((i) => !isFresh(rows.get(i), refresh.ttlMs)).slice(0, refresh.max ?? 60) : [];
  const failed = new Set<string>();
  await throttled(due, async (isbn) => {
    try {
      const book = await yes24Item({ isbn });
      if (book) {
        await saveYes24Book(book, isbn);
        rows.set(isbn, {
          isbn, yes24_item_id: book.itemId, cover: book.cover, yes24_link: book.link, yes24_price: book.price,
          item_status: book.status, yes24_checked_at: new Date().toISOString(),
        });
      } else {
        await saveMiss(isbn);
        rows.set(isbn, { isbn, yes24_item_id: null, cover: rows.get(isbn)?.cover ?? null, yes24_link: null, yes24_price: null, item_status: null, yes24_checked_at: new Date().toISOString() });
      }
    } catch (e) {
      failed.add(isbn);
      console.warn("[yes24] refresh failed", isbn, e instanceof Error ? e.message : e);
    }
  });

  for (const isbn of list) {
    const r = rows.get(isbn);
    if (r?.yes24_item_id) out.set(isbn, toCached(r, failed.has(isbn)));
  }
  return out;
}

/** 아직 yes24에 물어본 적 없는 책만 채운다 (모두의 일지 표지: 화면을 그린 뒤 after로) */
export async function fillMissingYes24(isbns: (string | null | undefined)[], max = 20): Promise<void> {
  if (!yes24Enabled()) return;
  await yes24ByIsbns(isbns, { ttlMs: Number.POSITIVE_INFINITY, max });
}
