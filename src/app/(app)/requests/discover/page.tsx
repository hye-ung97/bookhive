import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DdayChip } from "@/components/badges";
import { BookCover } from "@/components/book-cover";
import { byline as clubByline, Who } from "@/components/club-best";
import { Icon } from "@/components/icon";
import { PendingMark } from "@/components/pending-mark";
import { ViewOnlyBar } from "@/components/view-only";
import { requireMe } from "@/lib/auth";
import { storeSearchUrl } from "@/lib/books/parse-store-url";
import { LIST_PAGE_SIZE, yes24Enabled, yes24List, yes24Search, type Yes24ListKind, type Yes24SearchSort } from "@/lib/books/yes24";
import { cardState, isListable, normalizeSearchQuery, shortAuthor, type CardState, type Yes24Book } from "@/lib/books/yes24-book";
import { PRICE_TTL_MS, yes24ByIsbns, type Yes24Cached } from "@/lib/books/yes24-cache";
import {
  boughtBefore, clubMarkOf, groupBooks, inPeriod, memberMap, MIN_COUNT, monthShort, othersOf, periods, periodStats, pickPeriod, rankBooks,
  recentBooks, requestMonths, type BookGroup, type ClubMark, type Period, type RankedBook,
} from "@/lib/club-best";
import { clubBestData, clubLookup, findByKey, listCycles, myBudgets, openCycles, requestsForCycle } from "@/lib/data";
import { addDays, kstToday, md, roundKey, roundLabel, won } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DiscoverRequests, RequestButton, type DialogBook, type DialogCycle } from "./request-dialog";
import { SearchButton } from "./search-button";

export const metadata: Metadata = { title: "뭐 읽지?" };

/** club: 우리 동아리 탭 (동아리 베스트와 같은 순위, yes24 목록 대신). 맨 앞에 두지만 처음 여는 탭은 지금처럼 베스트셀러. 모든 탭에 순위가 있다 */
type TabKind = "club" | "best" | "steady";
const TABS: { kind: TabKind; label: string; short: string; source: string }[] = [
  { kind: "club", label: "우리 동아리", short: "동아리", source: "" },
  { kind: "best", label: "베스트셀러", short: "베스트", source: "yes24 베스트셀러" },
  { kind: "steady", label: "스테디셀러", short: "스테디", source: "yes24 스테디셀러" },
];
const DEFAULT_TAB = TABS[1];
/** 베스트셀러 기간 (주소의 span, 종합은 뺀다). 처음 열면 종합 (Doan 캔버스 yes24-monthly-drafts) */
type SpanKey = "total" | "day" | "month";
const SPANS: { key: SpanKey; label: string; list: Yes24ListKind }[] = [
  { key: "total", label: "종합", list: "best" },
  { key: "day", label: "일간", list: "day" },
  { key: "month", label: "월간", list: "month" },
];
/** 우리 동아리 탭 한 쪽 (10권씩, 20위까지) */
const CLUB_PAGE = 10;
const SORTS: { sort: Yes24SearchSort; label: string }[] = [
  { sort: "accuracy", label: "정확도순" },
  { sort: "recent", label: "신간순" },
];
/** [더 보기]로 이어 보는 쪽 수 (한 쪽 20권) */
const MAX_PAGES = 5;

type Params = { tab?: string; span?: string; cat?: string; cycle?: string; more?: string; ok?: string; q?: string; sort?: string; period?: string };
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
  // 예전 주소 ?tab=new(주목할 신간)도 베스트셀러로 연다
  const tab = TABS.find((t) => t.kind === sp.tab) ?? DEFAULT_TAB;
  const span = SPANS.find((s) => s.key === sp.span) ?? SPANS[0];
  const listKind: Yes24ListKind = tab.kind === "steady" ? "steady" : span.list;
  const cat = categories.find((c) => c.category_id === sp.cat) ?? categories[0];
  const pages = Math.min(MAX_PAGES, Math.max(1, Number.parseInt(sp.more ?? "1", 10) || 1));
  // 검색어가 있으면 탭·분야 대신 yes24 국내도서 검색 결과 (탭·분야는 주소에 남겨 [추천 목록으로]가 그 자리로 돌아간다)
  const term = normalizeSearchQuery(sp.q);
  const sort = SORTS.find((s) => s.sort === sp.sort) ?? SORTS[0];
  // yes24 목록·검색 카드에 붙일 동아리 기록 (동아리 N명 · 내가 샀어요). 회차·yes24를 받는 동안 나란히 읽는다
  const listing = Boolean(cat) && yes24Enabled() && (Boolean(term) || tab.kind !== "club");
  const lookupP = listing ? clubLookup(me.id) : Promise.resolve(null);

  // 요청 받는 회차: 회차가 2개면 위에서 고른 회차, 아니면 참가자로 들어 있는 가장 빠른 회차
  const open = openCycles(cycles);
  const cycle = findByKey(open, sp.cycle) ?? open.find((c) => budgets.has(c.id)) ?? open[0];
  const budget = cycle ? budgets.get(cycle.id) : undefined;
  const canRequest = Boolean(budget) && !me.isViewer;

  // 내 요청 · 우리 동아리 탭 · yes24 목록(또는 검색) · 동아리 기록은 서로 기다릴 일이 없어 한꺼번에 받는다. yes24를 못 받으면 null
  const listP: Promise<{ books: Ranked[]; total: number } | null> = cat && listing
    ? loadBooks(term ? (p) => yes24Search(term, sort.sort, p) : (p) => yes24List(listKind, cat.category_id, p), pages).catch((e) => {
        console.warn(term ? "[discover] search failed" : "[discover] list failed", e instanceof Error ? e.message : e);
        return null;
      })
    : Promise.resolve({ books: [], total: 0 });
  const [mine, club, listed, lookup] = await Promise.all([
    cycle ? requestsForCycle(cycle.id, me.id) : Promise.resolve([]),
    tab.kind === "club" && !term && yes24Enabled() ? loadClub(me.id, sp.period, pages, cycle?.id ?? null) : Promise.resolve(null),
    listP,
    lookupP,
  ]);
  const requestedIsbns = new Set(mine.map((r) => r.isbn).filter((i): i is string => !!i));
  const failed = listed === null;
  const books = listed?.books ?? [];
  const total = listed?.total ?? 0;
  const marks = new Map<number, ClubMark>();
  if (lookup) for (const b of books) {
    const m = lookup(b);
    if (m) marks.set(b.itemId, m);
  }
  const clubHint = marks.size > 0 ? ` · 이 중 동아리가 고른 책 ${won(marks.size)}권` : "";

  // 탭·분야·회차·검색어를 바꿔도 나머지는 지키고, 완료 줄(ok)은 뗀다. 베스트셀러 기간도 다른 탭에 다녀와도 그대로
  const base = {
    tab: tab.kind,
    span: span !== SPANS[0] ? span.key : undefined,
    cat: cat?.category_id,
    period: club && club.period.key !== "all" ? club.period.key : undefined,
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
          <p className="page-sub">동아리가 고른 책이나 yes24 추천 목록에서 고르거나 제목·작가로 찾아 바로 요청해요. 표지를 누르면 yes24 상품 페이지가 열려요. 금액은 yes24 판매가예요.</p>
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
                <PendingMark />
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
      ) : !cat && !club ? (
        <div className="dc-fail">
          <strong>아직 추천 분야가 없어요</strong>
          <span>운영진이 설정에서 주문할 수 있는 분야를 고르면 여기에 나와요.</span>
          {me.isAdmin && <Link className="btn btn-sm" href="/admin/settings#discover">추천 분야 고르기</Link>}
        </div>
      ) : (
        <section className="block" aria-labelledby="dc-h">
          <SearchForm term={term} keep={{ tab: tab.kind, span: base.span, cat: cat?.category_id, period: base.period, cycle: base.cycle, sort: base.sort }} clearHref={clearHref} />
          {term ? (
            <div className="sr-head">
              <div>
                <h2 className="t-heading" id="dc-h">‘{term}’ 검색 결과{!failed && total > 0 && <small>{won(total)}권</small>}</h2>
                <p className="hint">yes24 국내도서에서 찾아요 · 품절·절판은 빼고 보여요 · 요청은 운영진이 정한 분야의 책만 돼요{clubHint}</p>
              </div>
              <div className="sr-tools">
                <div className="seg" role="group" aria-label="정렬">
                  {SORTS.map((s) => (
                    <Link key={s.sort} href={href({ sort: s === SORTS[0] ? undefined : s.sort })} aria-current={s === sort ? "true" : undefined} scroll={false}>{s.label}<PendingMark /></Link>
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
                    <Link key={t.kind} href={href({ tab: t.kind, more: undefined })} aria-current={t.kind === tab.kind ? "true" : undefined} scroll={false}>
                      <span className="only-desk">{t.label}</span><span className="only-mob">{t.short}</span>
                      <PendingMark />
                    </Link>
                  ))}
                </div>
                {club ? (
                  <span className="hint">
                    <span className="only-desk">시끌북적 멤버가 고른 책 {won(club.total)}권 · 지금 요청 받는 회차까지 · </span>
                    <span className="only-mob">멤버가 고른 책 {won(club.total)}권 · </span>
                    <Link className="link" href={club.period.key === "all" ? "/best" : `/best?period=${club.period.key}`}>동아리 베스트에서 모두 보기</Link>
                  </span>
                ) : (
                  <span className="hint">{tab.source} · 1시간마다 새로 받아요{clubHint}</span>
                )}
              </div>
              {tab.kind === "best" && (
                <div className="dc-span">
                  <div className="seg" role="group" aria-label="베스트셀러 기간">
                    {SPANS.map((s) => (
                      <Link key={s.key} href={href({ span: s === SPANS[0] ? undefined : s.key, more: undefined })} aria-current={s === span ? "true" : undefined} scroll={false}>
                        {s.label}
                        <PendingMark />
                      </Link>
                    ))}
                  </div>
                  <span className="hint">{spanNote(span.key, today)}</span>
                </div>
              )}
              {club ? (
                <nav className="dc-cats" aria-label="기간">
                  {club.periods.map((p) => (
                    <Link key={p.key} href={href({ period: p.key === "all" ? undefined : p.key, more: undefined })} aria-current={p.key === club.period.key ? "true" : undefined} scroll={false}>
                      {p.label}{p.key === "all" && club.first && <span className="only-desk">&nbsp;· {monthShort(club.first)}부터</span>}
                      <PendingMark />
                    </Link>
                  ))}
                </nav>
              ) : categories.length > 1 && cat && (
                <nav className="dc-cats" aria-label="분야">
                  {categories.map((c) => (
                    <Link key={c.category_id} href={href({ cat: c.category_id })} aria-current={c.category_id === cat.category_id ? "true" : undefined} scroll={false}>
                      {c.name}
                      <PendingMark />
                    </Link>
                  ))}
                </nav>
              )}
            </>
          )}

          {club ? (
            <ClubBooks club={club} ctx={ctx} cycle={dialogCycle} query={currentQuery} more={pages < 2 && club.more ? href({ more: "2" }) : null} titleHref={(q) => href({ q })} />
          ) : failed ? (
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
                {books.map((b) => {
                  const mark = marks.get(b.itemId) ?? null;
                  return (
                    <BookCard key={b.itemId} book={b} ranked={!term} showYear={Boolean(term)} state={cardState(b, ctx)}
                      club={mark} had={boughtBefore(mark, cycle?.id)} />
                  );
                })}
              </ol>
            </DiscoverRequests>
          )}
          {!club && !failed && total > 0 && pages < MAX_PAGES && pages * LIST_PAGE_SIZE < total && (
            <div className="dc-more">
              <Link className="btn" href={href({ more: String(pages + 1) })} scroll={false}>
                더 보기 · {pages * LIST_PAGE_SIZE + 1}–{(pages + 1) * LIST_PAGE_SIZE}{term ? "번째" : "위"}
                <PendingMark />
              </Link>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** 베스트셀러 기간 줄 옆 한 줄. yes24는 날짜를 안 받으면 일간은 어제, 월간은 어제가 속한 달 순위를 준다 (1일엔 지난달) */
function spanNote(span: SpanKey, today: string) {
  const yesterday = addDays(today, -1);
  if (span === "day") return <><b>어제 {md(yesterday)} 하루</b> 판매 순위예요</>;
  if (span === "month") return <><b>{Number(yesterday.slice(5, 7))}월</b> 판매 순위예요</>;
  return "yes24 종합 순위예요";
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

function BookCard({ book, ranked, showYear, state, club, had }: {
  book: Ranked;
  ranked: boolean;
  showYear: boolean;
  state: ReturnType<typeof cardState>;
  /** 동아리 기록 (못 읽었거나 아무도 안 고른 책이면 null) · 지난 회차에 내가 마지막으로 산 달 */
  club: ClubMark | null;
  had: string | null;
}) {
  const byline = [shortAuthor(book.author), book.publisher].filter(Boolean).join(" · ");
  // 검색 결과는 같은 제목의 판이 여럿이라 출간 연도까지
  const meta = [byline, showYear ? book.year : null].filter(Boolean).join(" · ");
  const dim = state.kind === "over" || state.kind === "over_limit" || state.kind === "off_category";
  return (
    <li className={`dc${dim ? " is-dim" : ""}`}>
      <a className="dc-cv" href={book.link} target="_blank" rel="noopener" aria-label={`${book.title} yes24 상품 페이지`}>
        <BookCover src={book.cover} />
        {ranked && (
          <span className="dc-rk">
            <span className="dc-rank">{book.rank}</span>
            {/* yes24가 준 순위 변동 그대로 (0이거나 없으면 배지만) */}
            {book.change ? <span className={`dc-chg${book.change < 0 ? " dn" : ""}`}>{book.change > 0 ? "▲" : "▼"}{Math.abs(book.change)}</span> : null}
          </span>
        )}
      </a>
      <h3 className="dc-t">{book.title}</h3>
      {meta && <p className="dc-a">{meta}</p>}
      {/* "동아리 1명"은 나라서, 나 말고 고른 사람이 있을 때만 */}
      {club && othersOf(club) > 0 && (
        <p className="dc-w"><span className="bt-who"><Icon name="users" />동아리 {won(club.people)}명</span></p>
      )}
      <p className="dc-p">
        <b>{won(book.price)}원</b>
        {book.listPrice > book.price && <s>{won(book.listPrice)}</s>}
        {book.status !== "판매중" && <span className="dc-st">{book.status}</span>}
      </p>
      <CardActs state={state} had={had} book={{ itemId: book.itemId, title: book.title, byline, cover: book.cover, price: book.price, isbn: book.isbn, link: book.link }} />
    </li>
  );
}

/** 지난 회차에 내가 산 책: 막지 않고(다시 사고 싶을 수도 있어서) 버튼 위에 한 줄 */
const Had = ({ month }: { month: string }) => <p className="dc-had">내가 샀어요 · {monthShort(month)}</p>;

/** 카드 아래쪽: 요청 버튼 또는 왜 요청할 수 없는지 (추천 목록·검색 결과·우리 동아리 탭 공용) */
function CardActs({ state, book, had = null }: { state: CardState; book: DialogBook; had?: string | null }) {
  return (
    <div className="dc-acts">
      {had && <Had month={had} />}
      {state.kind === "ok" ? (
        <RequestButton book={book} />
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
  );
}

// ───────── 우리 동아리 탭 (동아리 베스트와 같은 순위 · 같은 카드 · 같은 확인창) ─────────

type ClubItem = {
  book: Omit<RankedBook, "rank" | "change"> & { rank: number | null };
  /** yes24에 있는 책이면 표지·지금 판매가 (가격은 1시간마다 새로) */
  yes24: Yes24Cached | null;
  /** 이 회차에 내가 요청했나 · 지난 회차에 마지막으로 산 달 */
  mineNow: boolean;
  boughtOn: string | null;
};

type ClubView = {
  period: Period;
  periods: Period[];
  /** 기록이 시작된 회차 달 (전체 칩의 "25년 3월부터") */
  first: string | null;
  /** 이 기간에 고른 권수 */
  total: number;
  /** 2권 이상 고른 책 수. 3권 미만이면 순위 대신 최근에 고른 책 */
  ranked: number;
  items: ClubItem[];
  /** [더 보기]로 이어 볼 순위 */
  more: { from: number; to: number } | null;
};

async function loadClub(meId: string, periodKey: string | undefined, pages: number, cycleId: string | null): Promise<ClubView> {
  const { data } = await clubBestData();
  const members = memberMap(data.members);
  const groups = groupBooks(data);
  const months = requestMonths(data.requests);
  const list = periods(months);
  const period = pickPeriod(list, periodKey);
  const within = inPeriod(period.key, months);
  const stats = periodStats(groups, within);
  const all = rankBooks(groups, members, within);
  const shown = pages >= 2 ? all.length : CLUB_PAGE;
  const books: ClubItem["book"][] = all.length >= 3 ? all.slice(0, shown) : recentBooks(groups, members, within, CLUB_PAGE).map((b) => ({ ...b, rank: null }));
  const rest = all.length >= 3 ? all.slice(shown) : [];
  const cached = await yes24ByIsbns(books.map((b) => b.isbn), { ttlMs: PRICE_TTL_MS, max: 20 }).catch((e) => {
    console.warn("[discover] club prices failed", e instanceof Error ? e.message : e);
    return new Map<string, Yes24Cached>();
  });
  const byKey = new Map<string, BookGroup>(groups.map((g) => [g.key, g]));
  return {
    period,
    periods: list,
    first: months[0] ?? null,
    total: stats.count,
    ranked: stats.ranked,
    items: books.map((book) => {
      const g = byKey.get(book.key);
      const mark = g ? clubMarkOf(g, meId) : null;
      return {
        book,
        yes24: (book.isbn && cached.get(book.isbn)) || null,
        mineNow: cycleId !== null && Boolean(mark?.mine.some((m) => m.cycleId === cycleId)),
        boughtOn: boughtBefore(mark, cycleId),
      };
    }),
    more: rest.length ? { from: rest[0].rank, to: rest[rest.length - 1].rank } : null,
  };
}

function ClubBooks({ club, ctx, cycle, query, more, titleHref }: {
  club: ClubView;
  ctx: Parameters<typeof cardState>[1];
  cycle: DialogCycle | null;
  query: string;
  more: string | null;
  titleHref: (q: string) => string;
}) {
  if (!club.total) return <div className="empty"><strong>이 기간에 고른 책이 없어요</strong><p>다른 기간을 골라 보세요.</p></div>;
  return (
    <>
      {club.ranked < 3 && (
        <p className="note">
          <Icon name="info" />
          <span><b>아직 순위를 매길 만큼 겹친 책이 없어요.</b> 이 기간에 {MIN_COUNT}권 이상 고른 책이 {club.ranked}권이라 최근에 고른 책을 보여 줘요.</span>
        </p>
      )}
      <DiscoverRequests cycle={cycle} query={query}>
        <ol className="dc-grid">
          {club.items.map((it) => <ClubCard key={it.book.key} item={it} ctx={ctx} titleHref={titleHref} />)}
        </ol>
      </DiscoverRequests>
      {more && club.more && (
        <div className="dc-more">
          <Link className="btn" href={more} scroll={false}>더 보기 · {club.more.from === club.more.to ? `${club.more.from}위` : `${club.more.from}–${club.more.to}위`}<PendingMark /></Link>
        </div>
      )}
    </>
  );
}

function ClubCard({ item, ctx, titleHref }: { item: ClubItem; ctx: Parameters<typeof cardState>[1]; titleHref: (q: string) => string }) {
  const { book, yes24 } = item;
  const byline = clubByline(book);
  const price = yes24?.price ?? null;
  // 이번 회차 요청 → (yes24에 있으면) 뭐 읽지? 카드와 같은 기준. 검색 결과가 아니라 분야로 막지 않는다.
  // 지난 회차에 산 책은 막지 않고 버튼 위에 "내가 샀어요 · 25년 11월"만 (다시 사고 싶을 수도 있어서)
  const state: CardState | null = item.mineNow
    ? { kind: "mine" }
    : price !== null
      ? cardState({ isbn: book.isbn, price }, { ...ctx, allowedCategories: null })
      : null;
  const dim = state?.kind === "over" || state?.kind === "over_limit";
  const cover = (
    <>
      <BookCover src={yes24?.cover} />
      {book.rank !== null && <span className="dc-rank">{book.rank}</span>}
    </>
  );
  return (
    <li className={`dc${dim ? " is-dim" : ""}`}>
      {yes24?.link ? (
        <a className="dc-cv" href={yes24.link} target="_blank" rel="noopener" aria-label={`${book.title} yes24 상품 페이지`}>{cover}</a>
      ) : (
        <span className="dc-cv">{cover}</span>
      )}
      <h3 className="dc-t">{book.title}</h3>
      {byline && <p className="dc-a">{byline}</p>}
      <p className="dc-w"><Who b={book} /></p>
      {price !== null ? (
        <p className="dc-p">
          <b>{won(price)}원</b>
          {yes24?.status && yes24.status !== "판매중" && <span className="dc-st">{yes24.status}</span>}
        </p>
      ) : (
        <p className="dc-p"><span className="dc-st">yes24에서 못 찾았어요</span></p>
      )}
      {state && yes24?.itemId && yes24.link && price !== null ? (
        <CardActs state={state} had={item.boughtOn} book={{ itemId: yes24.itemId, title: book.title, byline, cover: yes24.cover, price, isbn: book.isbn, link: yes24.link }} />
      ) : state?.kind === "mine" ? (
        <CardActs state={state} had={item.boughtOn} book={{ itemId: 0, title: book.title, byline, cover: null, price: 0, isbn: book.isbn, link: "" }} />
      ) : (
        <div className="dc-acts">
          {item.boughtOn && <Had month={item.boughtOn} />}
          <Link className="btn btn-sm" href={titleHref(book.title)} scroll={false}><Icon name="search" />제목으로 찾기</Link>
        </div>
      )}
    </li>
  );
}
