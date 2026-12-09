import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icon";
import { PendingMark } from "@/components/pending-mark";
import { requireMe } from "@/lib/auth";
import { yes24Enabled } from "@/lib/books/yes24";
import { yes24CoversWithin, type Yes24Cached } from "@/lib/books/yes24-cache";
import {
  buyersByMonth,
  groupBooks,
  inPeriod,
  memberMap,
  monthShort,
  MIN_COUNT,
  periods,
  periodStats,
  pickPeriod,
  quoteJournal,
  quoteLine,
  rankAuthors,
  rankWithChanges,
  recapSeason,
  recapYears,
  recentBooks,
  requestMonths,
  type BestMember,
  type PeriodKey,
  type RankedBook,
} from "@/lib/club-best";
import { clubBestData, journalBodies, myBudgets, openCycles } from "@/lib/data";
import { kstToday, roundKey, roundLabel, won } from "@/lib/format";
import type { Budget, Cycle } from "@/lib/types";
import { byline, ChangeMark, changeClass, Names, Who } from "@/components/club-best";

export const metadata: Metadata = { title: "동아리 베스트" };

type Params = { view?: string; period?: string; more?: string };

/** 처음에 보이는 4위 아래 줄 수 (데스크톱 4–11위, 모바일 4–7위). 나머지는 [더 보기] */
const DESK_ROWS = 8;
const MOB_ROWS = 4;

/** 펼친 줄의 요청 버튼: 뭐 읽지? 검색으로 이 책을 찾아 그 자리에서 요청한다 (확인창·한도 계산은 뭐 읽지?와 같음) */
type RequestCtx = { cycle: Cycle; budget: Budget; label: string; multi: boolean } | null;

export default async function BestPage({ searchParams }: { searchParams: Promise<Params> }) {
  const me = await requireMe();
  const sp = await searchParams;
  const today = kstToday();
  const [{ cycles, data }, budgets] = await Promise.all([clubBestData(), myBudgets(me.id)]);
  const members = memberMap(data.members);
  const groups = groupBooks(data);
  const months = requestMonths(data.requests);
  const list = periods(months);
  const period = pickPeriod(list, sp.period);
  const within = inPeriod(period.key, months);
  const view = sp.view === "author" ? "author" : "book";
  const more = sp.more === "1";
  const stats = periodStats(groups, within);

  const ranked = view === "book" ? rankWithChanges(groups, members, within, months) : [];
  const authors = view === "author" ? rankAuthors(groups, within) : [];
  const fallback = view === "book" && ranked.length < 3 ? recentBooks(groups, members, within) : [];
  const showChange = ranked.some((b) => b.change);
  const podium = ranked.length >= 3 ? ranked.slice(0, 3) : [];
  const rows = ranked.length >= 3 ? ranked.slice(3) : [];

  // 표지·가격: 저장해 둔 yes24 정보, 처음 보는 책은 그 자리에서 받아 오고 못 받은 건 응답 뒤에 마저 (모두의 일지와 같은 방식)
  let covers = new Map<string, Yes24Cached>();
  if (yes24Enabled()) {
    const got = await yes24CoversWithin([...ranked, ...fallback].map((b) => b.isbn), undefined, 30);
    covers = got.covers;
    if (got.rest) {
      const rest = got.rest;
      after(() => rest);
    }
  }
  // 펼친 줄의 '일지에서 한 줄': 책마다 가장 최근 일지
  const quoted = new Map(rows.flatMap((b) => {
    const j = quoteJournal(b.journals);
    return j ? [[b.key, j] as const] : [];
  }));
  const bodies = await journalBodies([...quoted.values()].map((j) => j.id));

  // 요청 버튼: 지금 요청 받는 회차 중 내가 참가하는 회차 (보기 전용·yes24 꺼짐이면 없음)
  const open = openCycles(cycles);
  const reqCycle = open.find((c) => budgets.has(c.id));
  const req: RequestCtx =
    reqCycle && !me.isViewer && yes24Enabled()
      ? { cycle: reqCycle, budget: budgets.get(reqCycle.id)!, label: roundLabel(reqCycle.month, today), multi: open.length > 1 }
      : null;

  // 결산: 12월 ~ 1월엔 머리에 [올해 결산 보기], 그 밖엔 '지난 결산' 링크 (해마다 쌓인다)
  const years = recapYears(months, today);
  const season = recapSeason(today);
  const seasonYear = season !== null && years.includes(season) ? season : null;
  const archive = years.filter((y) => y !== seasonYear);

  const href = (patch: { view?: string; period?: PeriodKey; more?: string }) => {
    const q = new URLSearchParams();
    const next = { view: view === "author" ? "author" : undefined, period: period.key === "all" ? undefined : period.key, ...patch };
    if (next.view && next.view !== "book") q.set("view", next.view);
    if (next.period && next.period !== "all") q.set("period", next.period);
    if (next.more) q.set("more", next.more);
    const s = q.toString();
    return s ? `/best?${s}` : "/best";
  };
  const openInPeriod = open.filter((c) => within(c.month));

  return (
    <>
      <div className="page-head">
        <div>
          <Link className="dc-back only-mob" href="/requests/discover?tab=club"><Icon name="chevL" />뭐 읽지?</Link>
          <h1 className="t-title">동아리 베스트</h1>
          <p className="page-sub">시끌북적이 그동안 고른 책을 모아, 많이 고른 순서로 보여 줘요. 지금 요청 받는 회차까지 세요.</p>
        </div>
        {seasonYear !== null ? (
          <Link className="btn btn-primary" href={`/best/${seasonYear}`}>{seasonYear} 결산 보기<Icon name="chevR" /></Link>
        ) : archive.length > 0 ? (
          <p className="bt-arch">
            지난 결산
            {archive.map((y) => <Link key={y} className="link" href={`/best/${y}`}>{y}</Link>)}
          </p>
        ) : null}
      </div>

      <section className="block" aria-labelledby="bt-h">
        <h2 className="sr-only" id="bt-h">순위</h2>
        <div className="bt-ctrl">
          <div className="seg" role="group" aria-label="무엇의 순위">
            <Link href={href({ view: "book", more: undefined })} aria-current={view === "book" ? "true" : undefined} scroll={false}>책<PendingMark /></Link>
            <Link href={href({ view: "author", more: undefined })} aria-current={view === "author" ? "true" : undefined} scroll={false}>작가<PendingMark /></Link>
          </div>
          <div className="seg only-desk" role="group" aria-label="기간">
            {list.map((p) => (
              <Link key={p.key} href={href({ period: p.key, more: undefined })} aria-current={p.key === period.key ? "true" : undefined} scroll={false}>{p.label}<PendingMark /></Link>
            ))}
          </div>
        </div>
        <nav className="dc-cats only-mob" aria-label="기간">
          {list.map((p) => (
            <Link key={p.key} href={href({ period: p.key, more: undefined })} aria-current={p.key === period.key ? "true" : undefined} scroll={false}>{p.label}<PendingMark /></Link>
          ))}
        </nav>

        <div className="bt-stats">
          <div className="bt-stat">
            <span>고른 책</span><b>{won(stats.count)}<small>권</small></b>
            {stats.first && stats.last && <em className="only-desk">{stats.first === stats.last ? monthShort(stats.first) : `${monthShort(stats.first)} ~ ${monthShort(stats.last)}`}</em>}
          </div>
          <div className="bt-stat"><span>서로 다른 책</span><b>{won(stats.kinds)}<small>종</small></b><em className="only-desk">ISBN·제목으로 묶어서</em></div>
          <div className="bt-stat"><span>{MIN_COUNT}권 이상 고른 책</span><b>{won(stats.ranked)}<small>종</small></b><em className="only-desk">순위에 드는 책</em></div>
          <div className="bt-stat">
            <span>회차</span><b>{stats.cycles}<small>번</small></b>
            {openInPeriod.length > 0 && <em className="only-desk">{roundLabel(openInPeriod[0].month, today)}는 요청 받는 중</em>}
          </div>
        </div>

        {view === "author" ? (
          authors.length ? (
            <ol className="yr-au bt-au">
              {authors.map((a) => (
                <li key={a.name}>
                  <span className="r">{a.rank}</span>
                  <span><b>{a.name}</b><span className="bt-names">{a.titles.slice(0, 3).join(" · ")}{a.titles.length > 3 ? ` 외 ${a.titles.length - 3}권` : ""}</span></span>
                  <span className="n">{a.count}권 · {a.books}종</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty"><strong>아직 순위를 매길 만큼 겹친 작가가 없어요</strong><p>이 기간에 같은 작가 책을 {MIN_COUNT}권 이상 고르면 순위가 생겨요.</p></div>
          )
        ) : stats.count === 0 ? (
          <div className="empty"><strong>이 기간에 고른 책이 없어요</strong><p>다른 기간을 골라 보세요.</p></div>
        ) : ranked.length < 3 ? (
          <>
            <div className="empty">
              <strong>아직 순위를 매길 만큼 겹친 책이 없어요</strong>
              <p>이 기간에 {MIN_COUNT}권 이상 고른 책이 {ranked.length}권이에요. 아래는 최근에 고른 책이에요.</p>
            </div>
            <div className="bt-list no-chg">
              {fallback.map((b) => (
                <div key={b.key} className="bt-item">
                  <div className="bt-row is-plain">
                    <span className="bt-rk" aria-hidden="true">·</span>
                    <BookCover src={covers.get(b.isbn ?? "")?.cover} size="M" />
                    <span className="bt-b">
                      <span className="bt-t">{b.title}</span>
                      {byline(b) && <span className="dc-a">{byline(b)}</span>}
                      <span className="only-mob"><Who b={b} icon={false} /></span>
                    </span>
                    <span className="bt-b only-desk">
                      <Who b={b} icon={false} journals={false} />
                      <Names buyers={b.buyers} members={members} />
                    </span>
                    <span className="bt-jn only-desk">{b.journals.length}</span>
                    <span className="bt-last only-desk">{monthShort(b.lastMonth)}</span>
                    <span className="only-desk" />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <ol className="bt-pod">
              {podium.map((b, i) => (
                <li key={b.key} className={`bt-p${i === 0 ? " first" : ""}`}>
                  <BookCover src={covers.get(b.isbn ?? "")?.cover} />
                  <span className="no">{b.rank}{showChange && <small><ChangeMark change={b.change} /></small>}</span>
                  <h3>{b.title}</h3>
                  {byline(b) && <p className="dc-a">{byline(b)}</p>}
                  <p className="bt-pw"><Who b={b} /></p>
                  <p className="bt-pn"><Names buyers={b.buyers} members={members} bold /></p>
                </li>
              ))}
            </ol>

            {rows.length > 0 && (
              <div className={`bt-list${showChange ? "" : " no-chg"}`}>
                <div className="bt-lh only-desk" aria-hidden="true">
                  <span>순위</span>{showChange && <span>변동</span>}<span></span><span>책</span><span>고른 사람</span><span>일지</span><span>마지막으로 고른</span><span></span>
                </div>
                {rows.map((b, i) => (
                  <details key={b.key} className={`bt-item${!more && i >= DESK_ROWS ? " is-more" : ""}${!more && i >= MOB_ROWS ? " m-more" : ""}`}>
                    <summary className="bt-row">
                      <span className="bt-rk">{b.rank}</span>
                      {showChange && <span className={`bt-chg${changeClass(b.change)}`}><ChangeMark change={b.change} /></span>}
                      <BookCover src={covers.get(b.isbn ?? "")?.cover} size="M" />
                      <span className="bt-b">
                        <span className="bt-t">{b.title}</span>
                        {byline(b) && <span className="dc-a">{byline(b)}</span>}
                        <span className="only-mob"><Who b={b} icon={false} /></span>
                      </span>
                      <span className="bt-b only-desk">
                        <Who b={b} icon={false} journals={false} />
                        <Names buyers={b.buyers} members={members} />
                      </span>
                      <span className="bt-jn only-desk">{b.journals.length}</span>
                      <span className="bt-last only-desk">{monthShort(b.lastMonth)}</span>
                      <span className="bt-chev only-desk" aria-hidden="true"><Icon name="chevD" /></span>
                    </summary>
                    <Detail b={b} members={members} quote={quoted.get(b.key)} body={bodies} cover={covers.get(b.isbn ?? "")} req={req} meId={me.id} />
                  </details>
                ))}
              </div>
            )}
            {!more && rows.length > MOB_ROWS && (
              <div className="bt-more">
                {rows.length > DESK_ROWS && (
                  <Link className="btn only-desk" href={href({ more: "1" })} scroll={false}>더 보기 · {rankRange(rows.slice(DESK_ROWS))}<PendingMark /></Link>
                )}
                <Link className="btn only-mob" href={href({ more: "1" })} scroll={false}>더 보기 · {rankRange(rows.slice(MOB_ROWS))}<PendingMark /></Link>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

const rankRange = (list: RankedBook[]) => {
  const [a, b] = [list[0].rank, list[list.length - 1].rank];
  return a === b ? `${a}위` : `${a}–${b}위`;
};

/** 펼친 줄: 회차별로 고른 사람 · 일지에서 한 줄 · 이 책 요청하기 */
function Detail({ b, members, quote, body, cover, req, meId }: {
  b: RankedBook;
  members: Map<string, BestMember>;
  quote: RankedBook["journals"][number] | undefined;
  body: Map<string, string>;
  cover: Yes24Cached | undefined;
  req: RequestCtx;
  meId: string;
}) {
  const text = quote ? body.get(quote.id) : undefined;
  const mineNow = req ? b.buyers.some((x) => x.memberId === meId && x.month === req.cycle.month) : false;
  const search = (q: string) => `/requests/discover?${new URLSearchParams({ q, ...(req?.multi ? { cycle: roundKey(req.cycle.month) } : {}) })}`;
  return (
    <div className="bt-detail">
      <div>
        <h4>회차별로 고른 사람</h4>
        <ul className="bt-cyc">
          {buyersByMonth(b.buyers).map((m) => (
            <li key={m.month}><b>{monthShort(m.month)}</b><span>{m.names.join(" · ")}</span></li>
          ))}
        </ul>
      </div>
      <div>
        <h4>일지에서 한 줄</h4>
        {quote && text ? (
          <>
            <p className="bt-quote">“{quoteLine(text)}”<cite>{members.get(quote.memberId)?.left ? "지난 멤버" : members.get(quote.memberId)?.name ?? "?"} · {monthShort(quote.month)} 일지</cite></p>
            <Link className="link" href={`/journals?round=${roundKey(quote.month)}`}>{monthShort(quote.month)} 모두의 일지 보기</Link>
          </>
        ) : (
          <p className="hint">아직 이 책 일지가 없어요.</p>
        )}
      </div>
      {req && (
        <div className="acts">
          {mineNow ? (
            <div className="dc-done"><span className="mark ok">이미 요청했어요</span><Link className="link" href="/requests">내 요청</Link></div>
          ) : b.isbn && cover ? (
            <>
              <Link className="btn btn-sm btn-primary" href={search(b.isbn)}>이 책 요청하기{cover.price ? ` · ${won(cover.price)}원` : ""}</Link>
              <p className="hint">{req.label} · 남은 {won(req.budget.remaining)}원</p>
            </>
          ) : (
            <>
              <p className="hint">yes24에서 못 찾았어요</p>
              <Link className="btn btn-sm" href={search(b.title)}>제목으로 찾기</Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}
