import type { Metadata } from "next";
import Link from "next/link";
import { DdayChip } from "@/components/badges";
import { BookCover, Yes24Credit } from "@/components/book-cover";
import { Icon } from "@/components/icon";
import { ViewOnlyBar } from "@/components/view-only";
import { requireMe } from "@/lib/auth";
import { LIST_PAGE_SIZE, yes24Enabled, yes24List, type Yes24ListKind } from "@/lib/books/yes24";
import { cardState, isListable, shortAuthor, type Yes24Book } from "@/lib/books/yes24-book";
import { findByKey, listCycles, myBudgets, openCycles, requestsForCycle } from "@/lib/data";
import { kstToday, md, roundKey, roundLabel, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DiscoverRequests, RequestButton, type DialogCycle } from "./request-dialog";

export const metadata: Metadata = { title: "뭐 읽지?" };

const TABS: { kind: Yes24ListKind; label: string; source: string; ranked: boolean }[] = [
  { kind: "best", label: "베스트셀러", source: "yes24 종합 베스트셀러", ranked: true },
  { kind: "steady", label: "스테디셀러", source: "yes24 스테디셀러", ranked: true },
  { kind: "new", label: "주목할 신간", source: "yes24가 고른 주목할 신상품", ranked: false },
];
/** [더 보기]로 이어 보는 쪽 수 (한 쪽 20권) */
const MAX_PAGES = 5;

type Params = { tab?: string; cat?: string; cycle?: string; more?: string; ok?: string };
type Ranked = Yes24Book & { rank: number };

/** 목록 쪽들을 받아 순위를 매기고(걸러 내기 전 순서), 품절·절판·성인 도서를 뺀다 */
async function loadBooks(kind: Yes24ListKind, categoryId: string, pages: number): Promise<{ books: Ranked[]; total: number }> {
  const results = await Promise.all(Array.from({ length: pages }, (_, i) => yes24List(kind, categoryId, i + 1)));
  const seen = new Set<number>();
  const books = results
    .flatMap((r, p) => r.items.map((b, i) => ({ ...b, rank: p * LIST_PAGE_SIZE + i + 1 })))
    .filter((b) => !seen.has(b.itemId) && seen.add(b.itemId) && isListable(b));
  return { books, total: results[0]?.total ?? 0 };
}

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireMe();
  const sp = await searchParams;
  const today = kstToday();
  const supabase = await createClient();
  const [cycles, budgets, { data: cats }] = await Promise.all([
    listCycles(),
    myBudgets(me.id),
    supabase.from("discover_categories").select("category_id, name").order("sort"),
  ]);
  const categories = (cats ?? []) as { category_id: string; name: string }[];
  const tab = TABS.find((t) => t.kind === sp.tab) ?? TABS[0];
  const cat = categories.find((c) => c.category_id === sp.cat) ?? categories[0];
  const pages = Math.min(MAX_PAGES, Math.max(1, Number.parseInt(sp.more ?? "1", 10) || 1));

  // 요청 받는 회차: 회차가 2개면 위에서 고른 회차, 아니면 참가자로 들어 있는 가장 빠른 회차
  const open = openCycles(cycles);
  const cycle = findByKey(open, sp.cycle) ?? open.find((c) => budgets.has(c.id)) ?? open[0];
  const budget = cycle ? budgets.get(cycle.id) : undefined;
  const canRequest = Boolean(budget) && !me.isViewer;
  const mine = cycle ? await requestsForCycle(cycle.id, me.id) : [];
  const requestedIsbns = new Set(mine.map((r) => r.isbn).filter((i): i is string => !!i));

  let books: Ranked[] = [];
  let total = 0;
  let failed = false;
  if (cat && yes24Enabled()) {
    try {
      ({ books, total } = await loadBooks(tab.kind, cat.category_id, pages));
    } catch (e) {
      console.warn("[discover] list failed", e instanceof Error ? e.message : e);
      failed = true;
    }
  }

  // 탭·분야·회차를 바꿔도 나머지는 지키고, 완료 줄(ok)은 뗀다
  const base = { tab: tab.kind, cat: cat?.category_id, cycle: cycle && open.length > 1 ? roundKey(cycle.month) : undefined };
  const query = (patch: Partial<Record<keyof Params, string | undefined>> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...base, ...patch })) if (v) q.set(k, v);
    return q.toString();
  };
  const href = (patch: Partial<Record<keyof Params, string | undefined>>) => `/requests/discover?${query(patch)}`;
  const currentQuery = query({ more: pages > 1 ? String(pages) : undefined });

  const dialogCycle: DialogCycle | null =
    cycle && budget && canRequest
      ? { id: cycle.id, label: roundLabel(cycle.month, today), deadline: cycle.request_deadline, budget: budget.budget, used: budget.used, reserved: budget.reserved, remaining: budget.remaining }
      : null;
  const ctx = {
    cycle: cycle ? { budget: budget?.budget ?? cycle.budget_per_person, remaining: budget?.remaining ?? 0 } : null,
    canRequest,
    requestedIsbns,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <Link className="dc-back" href="/requests"><Icon name="chevL" />책 요청</Link>
          <h1 className="t-title">뭐 읽지?</h1>
          <p className="page-sub">yes24 추천 목록에서 마음에 드는 책을 골라 바로 요청해요.</p>
        </div>
      </div>
      <ViewOnlyBar />

      {/* 확인창에서 요청한 직후 (주소의 ok는 내 요청 제목과 맞을 때만 믿는다) */}
      {sp.ok && budget && mine.some((r) => r.title === sp.ok) && (
        <p className="note note-ok" role="status">
          <Icon name="checkc" />
          <span>요청했어요: <b>{sp.ok}</b> · 남은 금액 {won(budget.remaining)}원. <Link className="link" href="/requests">내 요청 보기</Link></span>
        </p>
      )}

      {open.length > 1 && (
        <div className="seg dc-cycles" role="group" aria-label="요청할 회차">
          {open.map((c) => {
            const b = budgets.get(c.id);
            return (
              <Link key={c.id} href={href({ cycle: roundKey(c.month) })} aria-current={c.id === cycle?.id ? "true" : undefined} scroll={false}>
                {roundLabel(c.month, today).replace(/ 회차$/, "")}{b ? ` · 남은 ${won(b.remaining)}` : ""}
              </Link>
            );
          })}
        </div>
      )}

      {cycle && budget ? (
        <div className="dc-budget">
          <div className="dc-bud-k">
            <span>{roundLabel(cycle.month, today)}에 담을 수 있는 금액</span>
            <b>{won(budget.remaining)}<small>원</small></b>
          </div>
          <div className="dc-bud-g">
            <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={budget.budget} aria-valuenow={budget.used + budget.reserved}
              aria-valuetext={`한도 ${won(budget.budget)}원 중 ${won(budget.used + budget.reserved)}원`}>
              <span className="g-used" style={{ width: `${Math.min(100, (budget.used / budget.budget) * 100)}%` }} />
              <span className="g-cof" style={{ width: `${Math.min(100, (budget.reserved / budget.budget) * 100)}%` }} />
            </div>
            <div className="legend">
              <span><i className="sw-used" />요청 {budget.request_count}권 <b>{won(budget.used)}</b></span>
              {budget.reserved > 0 && <span><i className="sw-cof" />커피 예약 <b>{won(budget.reserved)}</b></span>}
              <span>남음 <b>{won(budget.remaining)}</b></span>
              <span>한도 {won(budget.budget)}</span>
            </div>
          </div>
          {cycle.request_deadline && (
            <div className="dc-bud-d">요청 마감 <b>{md(cycle.request_deadline)}</b><DdayChip date={cycle.request_deadline} today={today} /></div>
          )}
        </div>
      ) : cycle ? (
        !me.isViewer && (
          <p className="note"><Icon name="info" /><span>{roundLabel(cycle.month, today)} 참가자로 등록되어 있지 않아 추천만 볼 수 있어요. 총무에게 문의해 주세요.</span></p>
        )
      ) : (
        <p className="note"><Icon name="info" /><span>지금 요청을 받는 회차가 없어요. 추천은 볼 수 있고, 총무가 다음 회차를 열면 요청할 수 있어요.</span></p>
      )}

      {!yes24Enabled() ? (
        <div className="dc-fail">
          <strong>yes24 연결이 아직 설정되지 않았어요</strong>
          <span>링크를 붙여서 요청할 수 있어요.</span>
          <Link className="btn btn-sm" href="/requests">책 요청으로</Link>
        </div>
      ) : !cat ? (
        <div className="dc-fail">
          <strong>아직 추천 분야가 없어요</strong>
          <span>운영진이 설정에서 주문할 수 있는 분야를 고르면 여기에 나와요.</span>
          {me.isAdmin && <Link className="btn btn-sm" href="/admin/settings#discover">추천 분야 고르기</Link>}
        </div>
      ) : (
        <section className="block" aria-labelledby="dc-h">
          <h2 className="sr-only" id="dc-h">추천 목록</h2>
          <div className="dc-ctrl">
            <div className="seg" role="group" aria-label="추천 목록">
              {TABS.map((t) => (
                <Link key={t.kind} href={href({ tab: t.kind })} aria-current={t.kind === tab.kind ? "true" : undefined} scroll={false}>{t.label}</Link>
              ))}
            </div>
            <span className="hint">{tab.source} · 1시간마다 새로 받아요</span>
          </div>
          {categories.length > 1 && (
            <nav className="dc-cats" aria-label="분야">
              {categories.map((c) => (
                <Link key={c.category_id} href={href({ cat: c.category_id })} aria-current={c.category_id === cat.category_id ? "true" : undefined} scroll={false}>
                  {c.name}
                </Link>
              ))}
            </nav>
          )}

          {failed ? (
            <div className="dc-fail">
              <strong>지금 추천을 불러올 수 없어요</strong>
              <span>잠시 뒤 다시 열어 주세요. 링크를 붙여서 요청할 수도 있어요.</span>
              <Link className="btn btn-sm" href="/requests">책 요청으로</Link>
            </div>
          ) : !books.length ? (
            <div className="empty"><strong>이 분야에 보여 줄 책이 없어요</strong><p>다른 분야나 목록을 골라 보세요.</p></div>
          ) : (
            <DiscoverRequests cycle={dialogCycle} query={currentQuery}>
              <ol className="dc-grid">
                {books.map((b) => (
                  <BookCard key={b.itemId} book={b} ranked={tab.ranked} state={cardState(b, ctx)} />
                ))}
              </ol>
            </DiscoverRequests>
          )}
          {!failed && books.length > 0 && pages < MAX_PAGES && pages * LIST_PAGE_SIZE < total && (
            <div className="dc-more">
              <Link className="btn" href={href({ more: String(pages + 1) })} scroll={false}>
                더 보기{tab.ranked ? ` · ${pages * LIST_PAGE_SIZE + 1}–${(pages + 1) * LIST_PAGE_SIZE}위` : ""}
              </Link>
            </div>
          )}
        </section>
      )}

      <Yes24Credit>표지를 누르면 yes24 상품 페이지가 열려요. 금액은 yes24 판매가예요.</Yes24Credit>
    </>
  );
}

function BookCard({ book, ranked, state }: { book: Ranked; ranked: boolean; state: ReturnType<typeof cardState> }) {
  const byline = [shortAuthor(book.author), book.publisher].filter(Boolean).join(" · ");
  const dim = state.kind === "over" || state.kind === "over_limit";
  return (
    <li className={`dc${dim ? " is-dim" : ""}`}>
      <a className="dc-cv" href={book.link} target="_blank" rel="noopener" aria-label={`${book.title} yes24 상품 페이지`}>
        <BookCover src={book.cover} />
        {ranked && <span className="dc-rank">{book.rank}</span>}
      </a>
      <h3 className="dc-t">{book.title}</h3>
      {byline && <p className="dc-a">{byline}</p>}
      <p className="dc-p">
        <b>{won(book.price)}원</b>
        {book.listPrice > book.price && <s>{won(book.listPrice)}</s>}
        {book.status !== "판매중" && <span className="dc-st">{book.status}</span>}
      </p>
      <div className="dc-acts">
        {state.kind === "ok" ? (
          <RequestButton book={{ itemId: book.itemId, title: book.title, byline, cover: book.cover, price: book.price, isbn: book.isbn, link: book.link }} />
        ) : state.kind === "mine" ? (
          <div className="dc-done"><span className="mark ok">이미 요청했어요</span><Link className="link" href="/requests">내 요청</Link></div>
        ) : state.kind === "over" ? (
          <><p className="dc-over">남은 금액보다 {won(state.by)}원 비싸요</p><button className="btn btn-sm" type="button" disabled>이 책 요청하기</button></>
        ) : state.kind === "over_limit" ? (
          <><p className="dc-over">한 권 한도 {won(state.budget)}원을 넘어요</p><button className="btn btn-sm" type="button" disabled>이 책 요청하기</button></>
        ) : state.kind === "no_cycle" ? (
          <button className="btn btn-sm" type="button" disabled>요청 받는 회차가 없어요</button>
        ) : (
          <button className="btn btn-sm" type="button" disabled><Icon name="lock" />요청할 수 없어요</button>
        )}
      </div>
    </li>
  );
}
