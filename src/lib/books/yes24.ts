import "server-only";
import { toYes24Book, type Yes24Book, type Yes24RawItem } from "./yes24-book";

// yes24 Open API (https://developers.yes24.com/docs). 키는 서버 환경변수에만 두고 브라우저로 보내지 않는다.
// 기본 키 한도: 하루 20,000건 · 초당 10건. 추천 목록은 Next 데이터 캐시로 1시간, 검색 결과는 10분(우리 DB에 쌓지 않는다: 약관의 대량 수집 금지),
// 책 한 권은 books 표에 저장해 같은 책을 다시 묻지 않는다 (yes24-cache.ts)

const BASE = "https://apis.yes24.com/v1";
/** 추천 목록 캐시 (초) */
export const LIST_REVALIDATE = 3600;
/** 검색 결과 캐시 (초). 같은 검색어를 여러 사람이 찾거나 [더 보기]로 이어 볼 때 다시 묻지 않는다 */
const SEARCH_REVALIDATE = 600;
/** 분야 목록 캐시 (초). 분야는 거의 바뀌지 않는다 */
const CATEGORY_REVALIDATE = 86400;

/** 결과가 없다는 뜻의 오류 코드 (상품 없음·ISBN 없음·베스트셀러 목록 비어 있음·검색 결과 없음) */
const EMPTY_CODES = new Set(["GOODS_001", "GOODS_002", "BEST_001", "SEARCH_001"]);

export class Yes24Error extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
    this.name = "Yes24Error";
  }
}

export const yes24Enabled = () => Boolean(process.env.YES24_API_KEY);

type Envelope<T> = { success: boolean; errorCode: string | null; message: string; data: T | null };

async function call<T>(path: string, params: Record<string, string | number>, revalidate?: number): Promise<T | null> {
  const key = process.env.YES24_API_KEY;
  if (!key) throw new Yes24Error("NOT_CONFIGURED", "YES24_API_KEY가 없어요");
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${BASE}${path}?${qs}`, {
    headers: { "X-Api-Key": key, Accept: "application/json" },
    signal: AbortSignal.timeout(5000),
    ...(revalidate ? { cache: "force-cache" as const, next: { revalidate } } : { cache: "no-store" as const }),
  });
  // 점검 중에는 JSON이 아닌 HTML 503이 온다
  if (!(res.headers.get("content-type") ?? "").includes("json")) {
    throw new Yes24Error(res.status === 429 ? "RATE_LIMIT" : "UNAVAILABLE", `yes24 ${res.status}`);
  }
  const body = (await res.json()) as Envelope<T>;
  if (body.success) return body.data;
  if (body.errorCode && EMPTY_CODES.has(body.errorCode)) return null;
  throw new Yes24Error(body.errorCode ?? `HTTP_${res.status}`, body.message);
}

/** 뭐 읽지? 추천 목록: 베스트셀러 종합(best) · 일간(day) · 월간(month), 스테디셀러(steady) */
export type Yes24ListKind = "best" | "day" | "month" | "steady";

// 일간·월간은 날짜(date)를 보내지 않는다: 일간은 어제, 월간은 어제가 속한 달 순위가 온다.
// 월간 date는 달만 고른다 (2026-12-09 실제 응답: 11/1·11/15·11/30이 같은 목록)
const LIST_PATH: Record<Yes24ListKind, string> = {
  best: "/category/bestseller",
  day: "/category/bestsellerDaily",
  month: "/category/bestsellerMonthly",
  steady: "/category/bestsellerSteady",
};

export const LIST_PAGE_SIZE = 20;

/** 뭐 읽지? 추천 목록 한 쪽 (20권). 걸러 내기 전 그대로 */
export async function yes24List(kind: Yes24ListKind, categoryId: string, page: number): Promise<{ items: Yes24Book[]; total: number }> {
  const data = await call<{ items: Yes24RawItem[]; totalCount: number }>(
    LIST_PATH[kind],
    { categoryId, page, pageSize: LIST_PAGE_SIZE, detail: "N" },
    LIST_REVALIDATE,
  );
  return { items: (data?.items ?? []).map(toYes24Book), total: data?.totalCount ?? 0 };
}

export type Yes24SearchSort = "accuracy" | "recent";

/** 실제 응답으로 고른 정렬 (2026-12-07): DEFAULT가 정확도순, RECENT가 출간일 최신순. RELATION은 세트·특별판이 먼저 나와 쓰지 않는다 */
const SEARCH_SORT: Record<Yes24SearchSort, string> = { accuracy: "DEFAULT", recent: "RECENT" };

/**
 * 뭐 읽지? 검색 한 쪽 (20권). 국내도서(BOOK)에서 제목·작가·출판사·ISBN을 한 칸으로 찾는다. 걸러 내기 전 그대로.
 * 결과가 없으면 빈 목록. yes24가 검색어를 고쳐서 찾아도 응답에 표시가 없다
 */
export async function yes24Search(query: string, sort: Yes24SearchSort, page: number): Promise<{ items: Yes24Book[]; total: number }> {
  const data = await call<{ items: Yes24RawItem[]; totalCount: number }>(
    "/goods/itemList",
    { query, category: "BOOK", sort: SEARCH_SORT[sort], page, pageSize: LIST_PAGE_SIZE, detail: "N" },
    SEARCH_REVALIDATE,
  );
  return { items: (data?.items ?? []).map(toYes24Book), total: data?.totalCount ?? 0 };
}

/** 책 한 권 (캐시 없이 지금 값). 없으면 null */
export async function yes24Item(by: { itemId: number } | { isbn: string }): Promise<Yes24Book | null> {
  const params = "itemId" in by ? { searchType: "ItemId", query: by.itemId } : { searchType: "ISBN13", query: by.isbn };
  const data = await call<{ items: Yes24RawItem[] }>("/goods/itemDetail", { ...params, detail: "N" });
  const raw = data?.items?.[0];
  return raw ? toYes24Book(raw) : null;
}

export type Yes24Category = { id: string; name: string };

/** 국내도서 바로 아래 분야 (소설/시/희곡, 에세이, 인문 …). yes24 목록 순서 그대로 */
export async function yes24Categories(): Promise<Yes24Category[]> {
  const data = await call<{ data: { categoryId: string; categoryName: string }[] }>("/category/list", {}, CATEGORY_REVALIDATE);
  return (data?.data ?? [])
    .filter((c) => /^001001\d{3}$/.test(c.categoryId))
    .map((c) => ({ id: c.categoryId, name: c.categoryName.trim() }));
}
