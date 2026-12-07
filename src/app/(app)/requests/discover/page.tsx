import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DdayChip } from "@/components/badges";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icon";
import { ViewOnlyBar } from "@/components/view-only";
import { requireMe } from "@/lib/auth";
import { storeSearchUrl } from "@/lib/books/parse-store-url";
import { LIST_PAGE_SIZE, yes24Enabled, yes24List, yes24Search, type Yes24ListKind, type Yes24SearchSort } from "@/lib/books/yes24";
import { cardState, isListable, normalizeSearchQuery, shortAuthor, type Yes24Book } from "@/lib/books/yes24-book";
import { findByKey, listCycles, myBudgets, openCycles, requestsForCycle } from "@/lib/data";
import { kstToday, md, roundKey, roundLabel, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DiscoverRequests, RequestButton, type DialogCycle } from "./request-dialog";
import { SearchButton } from "./search-button";

export const metadata: Metadata = { title: "뭐 읽지?" };

const TABS: { kind: Yes24ListKind; label: string; source: string; ranked: boolean }[] = [
  { kind: "best", label: "베스트셀러", source: "yes24 종합 베스트셀러", ranked: true },
  { kind: "steady", label: "스테디셀러", source: "yes24 스테디셀러", ranked: true },
  { kind: "new", label: "주목할 신간", source: "yes24가 고른 주목할 신상품", ranked: false },
];
const SORTS: { sort: Yes24SearchSort; label: string }[] = [
  { sort: "accuracy", label: "정확도순" },
  { sort: "recent", label: "신간순" },
];
/** [더 보기]로 이어 보는 쪽 수 (한 쪽 20권) */
const MAX_PAGES = 5;

type Params = { tab?: string; cat?: string; cycle?: string; more?: string; ok?: string; q?: string; sort?: string };
type Ranked = Yes24Book & { rank: number };
type Page = { items: Yes24Book[]; total: number };

/** 추천 목록·검색 결과 쪽들을 받아 순번을 매기고(걸러 내기 전 순서), 겹친 책과 품절·절판·성인 도서를 뺀다 */
async function loadBooks(load: (page: number) => Promise<Page>, pages: number): Promise<{ books: Ranked[]; total: number }> {
  const results = await Promise.all(Array.from({ length: pages }, (_, i) => load(i + 1)));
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
  // 검색어가 있으면 탭·분야 대신 yes24 국내도서 검색 결과 (탭·분야는 주소에 남겨 [추천 목록으로]가 그 자리로 돌아간다)
  const term = normalizeSearchQuery(sp.q);
  const sort = SORTS.find((s) => s.sort === sp.sort) ?? SORTS[0];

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
      ({ books, total } = await loadBooks(
        term ? (p) => yes24Search(term, sort.sort, p) : (p) => yes24List(tab.kind, cat.category_id, p),
        pages,
      ));
    } catch (e) {
      console.warn(term ? "[discover] search failed" : "[discover] list failed", e instanceof Error ? e.message : e);
      failed = true;
    }
  }

  // 탭·분야·회차·검색어를 바꿔도 나머지는 지키고, 완료 줄(ok)은 뗀다
  const base = {
    tab: tab.kind,
    cat: cat?.category_id,
    cycle: cycle && open.length > 1 ? roundKey(cycle.month) : undefined,
    q: term || undefined,
    sort: term && sort !== SORTS[0] ? sort.sort : undefined,
  };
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
    // 검색 결과는 분야가 섞여 나온다: 운영진이 고른 분야 밖의 책은 요청 버튼을 잠근다 (추천 목록은 이미 분야별)
    allowedCategories: term ? new Set(categories.map((c) => c.name.trim())) : null,
  };
  const clearHref = href({ q: undefined, sort: undefined });

  return (
    <>
      <div className="page-head">
        <div>
          <Link className="dc-back" href="/requests"><Icon name="chevL" />책 요청</Link>
          <h1 className="t-title">뭐 읽지?</h1>
          <p className="page-sub">yes24 추천 목록에서 고르거나 제목·작가로 찾아 바로 요청해요. 표지를 누르면 yes24 상품 페이지가 열려요. 금액은 yes24 판매가예요.</p>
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
          <SearchForm term={term} keep={{ tab: tab.kind, cat: cat.category_id, cycle: base.cycle, sort: base.sort }} clearHref={clearHref} />
          {term ? (
            <div className="sr-head">
              <div>
                <h2 className="t-heading" id="dc-h">‘{term}’ 검색 결과{!failed && total > 0 && <small>{won(total)}권</small>}</h2>
                <p className="hint">yes24 국내도서에서 찾아요 · 품절·절판은 빼고 보여요 · 요청은 운영진이 정한 분야의 책만 돼요</p>
              </div>
              <div className="sr-tools">
                <div className="seg" role="group" aria-label="정렬">
                  {SORTS.map((s) => (
                    <Link key={s.sort} href={href({ sort: s === SORTS[0] ? undefined : s.sort })} aria-current={s === sort ? "true" : undefined} scroll={false}>{s.label}</Link>
                  ))}
                </div>
                <Link className="link" href={clearHref} scroll={false}>추천 목록으로</Link>
              </div>
            </div>
          ) : (
            <>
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
            </>
          )}

          {failed ? (
            <div className="dc-fail">
              <strong>{term ? "지금 yes24 검색이 안 돼요" : "지금 추천을 불러올 수 없어요"}</strong>
              <span>{term ? "잠시 뒤 다시 찾거나, 책 링크를 붙여 요청해 주세요." : "잠시 뒤 다시 열어 주세요. 링크를 붙여서 요청할 수도 있어요."}</span>
              <Link className="btn btn-sm" href="/requests">책 요청으로</Link>
            </div>
          ) : !books.length ? (
            term ? (
              <div className="dc-fail">
                <strong>{total > 0 ? "찾은 책이 모두 품절·절판이라 요청할 수 없어요" : `‘${term}’에 맞는 책이 없어요`}</strong>
                <span>띄어쓰기를 바꾸거나 제목·작가 중 하나만 넣어 보세요.</span>
                <span className="acts">
                  <Link className="btn btn-sm" href="/requests">링크로 요청하기</Link>
                  <a className="link" href={storeSearchUrl("yes24", term)} target="_blank" rel="noopener">yes24에서 직접 찾기</a>
                  <a className="link" href={storeSearchUrl("kyobo", term)} target="_blank" rel="noopener">교보문고에서 찾기</a>
                </span>
              </div>
            ) : (
              <div className="empty"><strong>이 분야에 보여 줄 책이 없어요</strong><p>다른 분야나 목록을 골라 보세요.</p></div>
            )
          ) : (
            <DiscoverRequests cycle={dialogCycle} query={currentQuery}>
              <ol className="dc-grid">
                {books.map((b) => (
                  <BookCard key={b.itemId} book={b} ranked={!term && tab.ranked} showYear={Boolean(term)} state={cardState(b, ctx)} />
                ))}
              </ol>
            </DiscoverRequests>
          )}
          {!failed && total > 0 && pages < MAX_PAGES && pages * LIST_PAGE_SIZE < total && (
            <div className="dc-more">
              <Link className="btn" href={href({ more: String(pages + 1) })} scroll={false}>
                더 보기{term ? ` · ${pages * LIST_PAGE_SIZE + 1}–${(pages + 1) * LIST_PAGE_SIZE}번째` : tab.ranked ? ` · ${pages * LIST_PAGE_SIZE + 1}–${(pages + 1) * LIST_PAGE_SIZE}위` : ""}
              </Link>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/**
 * 검색 칸: 주소의 q로 보내는 GET 폼 (next/form이라 화면을 다시 받지 않고 이동). 탭·분야·회차·정렬은 숨은 칸으로 지킨다.
 * 빈 칸은 보내지 않고(required), 공백만 보내면 서버가 검색어 없음(추천 목록)으로 본다
 */
function SearchForm({ term, keep, clearHref }: { term: string; keep: Record<string, string | undefined>; clearHref: string }) {
  return (
    <Form action="/requests/discover" className="sx" role="search" scroll={false}>
      {Object.entries(keep).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
      <div className="sx-box">
        <Icon name="search" />
        {/* key: [추천 목록으로]·[지우기]로 검색어가 바뀌면 칸도 다시 채운다 (입력 값은 브라우저가 들고 있다) */}
        <input key={term} className="input" type="search" name="q" defaultValue={term} required maxLength={100}
          placeholder="제목·작가·출판사·ISBN으로 찾기" aria-label="책 찾기" autoComplete="off" enterKeyHint="search" />
        {term && <Link className="icon-btn" href={clearHref} aria-label="검색어 지우기" scroll={false}><Icon name="x" /></Link>}
      </div>
      <SearchButton />
    </Form>
  );
}

function BookCard({ book, ranked, showYear, state }: { book: Ranked; ranked: boolean; showYear: boolean; state: ReturnType<typeof cardState> }) {
  const byline = [shortAuthor(book.author), book.publisher].filter(Boolean).join(" · ");
  // 검색 결과는 같은 제목의 판이 여럿이라 출간 연도까지
  const meta = [byline, showYear ? book.year : null].filter(Boolean).join(" · ");
  const dim = state.kind === "over" || state.kind === "over_limit" || state.kind === "off_category";
  return (
    <li className={`dc${dim ? " is-dim" : ""}`}>
      <a className="dc-cv" href={book.link} target="_blank" rel="noopener" aria-label={`${book.title} yes24 상품 페이지`}>
        <BookCover src={book.cover} />
        {ranked && <span className="dc-rank">{book.rank}</span>}
      </a>
      <h3 className="dc-t">{book.title}</h3>
      {meta && <p className="dc-a">{meta}</p>}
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
        ) : state.kind === "off_category" ? (
          <><p className="dc-over">{state.category} 분야는 요청할 수 없어요</p><button className="btn btn-sm" type="button" disabled>이 책 요청하기</button></>
        ) : state.kind === "no_cycle" ? (
          <button className="btn btn-sm" type="button" disabled>요청 받는 회차가 없어요</button>
        ) : (
          <button className="btn btn-sm" type="button" disabled><Icon name="lock" />요청할 수 없어요</button>
        )}
      </div>
    </li>
  );
}
