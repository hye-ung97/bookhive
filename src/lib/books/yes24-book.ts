// yes24 Open API 응답을 화면에서 쓰는 모양으로 바꾸는 순수 함수 (클라이언트·서버·테스트 공용)
import type { ClubMark } from "../club-best";
import { won } from "../format";
import { normalizeIsbn } from "./extract";

/** yes24 상품 응답(goods·category API의 items[])에서 쓰는 필드만 */
export type Yes24RawItem = {
  itemId: number;
  title: string;
  author?: string | null;
  publisher?: string | null;
  isbn13?: string | null;
  shopPrice?: number | null;
  salePrice?: number | null;
  itemStatus?: string | null;
  adultYn?: string | null;
  cover?: string | null;
  link?: string | null;
  /** "20140519" */
  publishDate?: string | null;
  /** "국내도서-소설/시/희곡", "국내도서-IT 모바일-컴퓨터수험서" (상품 검색 응답에 온다) */
  goodsSortNm?: string | null;
  /** 순위 변동 (베스트셀러·스테디셀러 목록 응답에 온다). +면 오름 */
  upDown?: number | null;
};

export type Yes24Book = {
  itemId: number;
  title: string;
  /** "무라카미 하루키 저/홍은주 역" 그대로 */
  author: string;
  publisher: string;
  isbn: string | null;
  /** 정가 */
  listPrice: number;
  /** 판매가 (구매 요청 금액 기준) */
  price: number;
  /** 판매중 · 예약판매 · 품절 · 절판 … */
  status: string;
  adult: boolean;
  cover: string | null;
  link: string;
  /** 출간 연도 "2014" */
  year: string | null;
  /** 국내도서 바로 아래 분야 이름 ("소설/시/희곡"). 추천 분야(discover_categories.name)와 같은 이름이다 */
  category: string | null;
  /** yes24가 준 순위 변동 그대로 (+면 오름, 0이면 그대로). 목록이 아닌 검색·상품 상세 응답엔 없어 null */
  change: number | null;
};

export const yes24ProductUrl = (itemId: number | string) => `https://www.yes24.com/product/goods/${itemId}`;

export function toYes24Book(raw: Yes24RawItem): Yes24Book {
  const price = Number(raw.salePrice) || Number(raw.shopPrice) || 0;
  return {
    itemId: raw.itemId,
    title: (raw.title ?? "").trim(),
    author: (raw.author ?? "").trim(),
    publisher: (raw.publisher ?? "").trim(),
    isbn: normalizeIsbn(raw.isbn13) ?? null,
    listPrice: Number(raw.shopPrice) || price,
    price,
    status: (raw.itemStatus ?? "").trim(),
    adult: raw.adultYn === "Y",
    cover: raw.cover || null,
    link: raw.link || yes24ProductUrl(raw.itemId),
    year: /^\d{4}/.exec(raw.publishDate ?? "")?.[0] ?? null,
    category: raw.goodsSortNm?.split("-")[1]?.trim() || null,
    change: raw.upDown == null ? null : Number(raw.upDown) || 0,
  };
}

/** 책 요청 폼의 링크 칸 검색 목록 한 줄 (/api/books/search 응답). 고르면 link를 붙인 것처럼 채운다 */
export type SearchBook = {
  itemId: number;
  title: string;
  /** 줄인 저자 ("한강", "김채원 외") */
  author: string;
  /** "한강 · 창비" */
  byline: string;
  year: string | null;
  price: number;
  cover: string | null;
  isbn: string | null;
  link: string;
  category: string | null;
  /** 동아리 기록 (동아리 N명 · 내가 산 회차). 기록을 못 읽었거나 아무도 안 고른 책이면 null */
  club?: ClubMark | null;
};

/** /api/books/search 응답 */
export type BookSearchResponse = {
  /** yes24가 찾은 전체 권수 (걸러 내기 전) */
  total: number;
  items: SearchBook[];
  /** 요청할 수 있는 분야 이름 (뭐 읽지? 추천 분야). 아직 고르지 않았으면 null = 분야로 막지 않음 */
  allowed: string[] | null;
};

export function toSearchBook(b: Yes24Book): SearchBook {
  const author = shortAuthor(b.author);
  return {
    itemId: b.itemId,
    title: b.title,
    author,
    byline: [author, b.publisher].filter(Boolean).join(" · "),
    year: b.year,
    price: b.price,
    cover: b.cover,
    isbn: b.isbn,
    link: b.link,
    category: b.category,
  };
}

/** 검색어 다듬기: 앞뒤 공백·겹친 공백을 줄이고 100자까지. ISBN(하이픈·공백 섞인 10·13자리)은 숫자만 */
export function normalizeSearchQuery(raw: string | null | undefined): string {
  const q = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const digits = q.replace(/[-\s]/g, "");
  return /^(\d{9}[\dXx]|\d{13})$/.test(digits) ? digits.toUpperCase() : q;
}

/** 지금 살 수 있는 상태. 예약판매도 주문은 된다 (도착이 늦을 뿐) */
export const BUYABLE_STATUS = new Set(["판매중", "예약판매"]);

/** 뭐 읽지? 목록에 보여 줄 책: 성인 도서·품절·절판은 뺀다 */
export const isListable = (b: Pick<Yes24Book, "adult" | "status" | "price">) => !b.adult && BUYABLE_STATUS.has(b.status) && b.price > 0;

const ROLE = /\s*(저|지음|글|편|편저|엮음|원작|공저|외)\s*$/;

/** 카드·요청에 쓸 저자 한 줄: "무라카미 하루키 저/홍은주 역" → "무라카미 하루키", "김채원,남의현 저" → "김채원 외" */
export function shortAuthor(author: string | null | undefined): string {
  const first = (author ?? "").split("/")[0].replace(ROLE, "").trim();
  const names = first.split(",").map((s) => s.trim()).filter(Boolean);
  if (!names.length) return "";
  return names.length > 1 ? `${names[0]} 외` : names[0];
}

/** 작은 자리에 쓰는 표지: yes24 표지 주소의 크기(/L)를 /M으로 (다른 주소는 그대로) */
export const coverAt = (cover: string | null | undefined, size: "L" | "M") =>
  cover ? cover.replace(/(\/goods\/\d+)\/L$/, `$1/${size}`) : null;

export type CardState =
  | { kind: "ok" }
  | { kind: "mine" }
  | { kind: "over"; by: number }
  | { kind: "over_limit"; budget: number }
  | { kind: "off_category"; category: string }
  | { kind: "no_cycle" }
  | { kind: "locked" };

/**
 * 뭐 읽지? 카드 아래쪽: 구매 요청 폼·DB(create_request)와 같은 기준으로 지금 요청할 수 있는지.
 * - mine: 이 회차에 같은 ISBN으로 요청한 책 (취소 제외) — purchase_requests_no_dup_isbn과 같은 기준
 *   (지난 회차에 내가 산 책은 막지 않는다: 다시 사고 싶을 수도 있어 카드에 "내가 샀어요 · 25년 11월"만 곁들인다 — club-best boughtBefore)
 * - off_category: 검색 결과에서 운영진이 고른 분야(allowedCategories) 밖의 책. 분야를 모르면 막지 않는다 (링크 요청처럼)
 * - over_limit: 한 권이 1인 한도 자체를 넘음, over: 남은 금액(한도 − 요청 − 커피 예약)보다 비쌈
 */
export function cardState(
  book: { isbn: string | null; price: number; category?: string | null },
  ctx: {
    cycle: { budget: number; remaining: number } | null;
    canRequest: boolean;
    requestedIsbns: ReadonlySet<string>;
    /** 검색 결과일 때만. 추천 목록은 이미 분야별이라 null */
    allowedCategories?: ReadonlySet<string> | null;
  },
): CardState {
  if (book.isbn && ctx.requestedIsbns.has(book.isbn)) return { kind: "mine" };
  if (ctx.allowedCategories && book.category && !ctx.allowedCategories.has(book.category)) return { kind: "off_category", category: book.category };
  if (!ctx.cycle) return { kind: "no_cycle" };
  if (!ctx.canRequest) return { kind: "locked" };
  if (book.price > ctx.cycle.budget) return { kind: "over_limit", budget: ctx.cycle.budget };
  if (book.price > ctx.cycle.remaining) return { kind: "over", by: book.price - ctx.cycle.remaining };
  return { kind: "ok" };
}

export type Yes24Now = { price: number | null; status: string | null; checkedAt: string | null; stale: boolean };

export type PriceNote = { tone: "up" | "down" | "muted"; text: string };

const signed = (n: number) => `${n > 0 ? "+" : "−"}${won(Math.abs(n))}`;

/**
 * 주문·배송의 책 줄에 붙는 "지금 yes24 가격". 요청 금액과 같으면 표시하지 않는다.
 * 다른 서점 요청(cross)은 yes24에서 사는 값이라 같아도 보여 준다. 못 받아 온 값(stale)은 회색으로
 */
export function priceNote(requested: number, now: Yes24Now | null | undefined, cross = false): PriceNote | null {
  if (!now?.price) return null;
  const label = cross ? "yes24" : "지금";
  if (now.stale) return { tone: "muted", text: `가격 확인 못 함 · 마지막 값 ${won(now.price)}원` };
  const diff = now.price - requested;
  if (diff === 0) return cross ? { tone: "muted", text: `${label} ${won(now.price)}원 · 같아요` } : null;
  return { tone: diff > 0 ? "up" : "down", text: `${label} ${won(now.price)}원 (${signed(diff)})` };
}

/** 판매중이 아니면 줄에 띄울 경고 (예약판매도 도착이 늦어 알린다) */
export const statusWarning = (now: Yes24Now | null | undefined) =>
  now?.status && now.status !== "판매중" ? `yes24 ${now.status}` : null;
