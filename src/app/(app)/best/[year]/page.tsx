import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icon";
import { requireMe } from "@/lib/auth";
import { yes24Enabled } from "@/lib/books/yes24";
import { yes24CoversWithin, type Yes24Cached } from "@/lib/books/yes24-cache";
import { groupBooks, memberMap, myYear, quoteJournal, quoteLine, recapYears, requestMonths, yearRecap, LEFT_NAME } from "@/lib/club-best";
import { clubBestData, journalBodies } from "@/lib/data";
import { kstToday, won } from "@/lib/format";
import { byline, Who } from "@/components/club-best";

export async function generateMetadata({ params }: PageProps<"/best/[year]">): Promise<Metadata> {
  const { year } = await params;
  return { title: `${year} 결산` };
}

const monthNo = (month: string) => `${Number(month.slice(5, 7))}월`;

/** 연말 결산: 동아리 베스트 아래 하위 페이지. 그해 1–12월 회차(읽는 달)를 동아리 베스트와 같은 계산으로 자른다 */
export default async function RecapPage({ params }: PageProps<"/best/[year]">) {
  const me = await requireMe();
  const { year: raw } = await params;
  const today = kstToday();
  const { cycles, data } = await clubBestData();
  const year = /^\d{4}$/.test(raw) ? Number(raw) : NaN;
  // 열 수 있는 해만: 기록이 있는 지난해까지, 올해는 12월부터
  if (!recapYears(requestMonths(data.requests), today).includes(year)) notFound();

  const members = memberMap(data.members);
  const groups = groupBooks(data);
  const recap = yearRecap(groups, members, year, cycles.map((c) => c.month));
  const mine = me.isViewer ? null : myYear(groups, recap, me.id);
  const top = recap.top[0];
  const quote = top ? quoteJournal(top.journals) : null;
  const [bodies, covers] = await Promise.all([
    journalBodies(quote ? [quote.id] : []),
    loadCovers([...recap.top, ...recap.months.flatMap((m) => m.books.slice(0, 1))].map((b) => b.isbn)),
  ]);
  const text = quote ? bodies.get(quote.id) : undefined;
  const cover = (isbn: string | null) => covers.get(isbn ?? "")?.cover;
  const nameOf = (id: string) => (members.get(id)?.left ? LEFT_NAME : members.get(id)?.name ?? "?");

  return (
    <>
      <Link className="dc-back yr-back" href="/best"><Icon name="chevL" />동아리 베스트</Link>
      <header className="yr-hero">
        <p className="yr-kick">시끌북적 {year} 결산</p>
        <h1>{year === Number(today.slice(0, 4)) ? "올해" : `${year}년`} 우리는 {won(recap.count)}권을 함께 읽었어요</h1>
        <p>{recap.cycles}번의 회차 · {recap.members}명이 함께했어요</p>
        <div className="yr-nums">
          <div className="yr-num"><b>{won(recap.count)}<small>권</small></b><span>고른 책</span></div>
          <div className="yr-num"><b>{won(recap.kinds)}<small>종</small></b><span>서로 다른 책</span></div>
          <div className="yr-num"><b>{won(recap.journals)}<small>편</small></b><span>쓴 일지</span></div>
          <div className="yr-num"><b>{recap.members}<small>명</small></b><span>함께한 멤버</span></div>
        </div>
      </header>

      <section className="block" aria-labelledby="yr-book-h">
        <div className="yr-sec-h"><h2 className="t-heading" id="yr-book-h">{year}의 책</h2><p className="only-desk">{year}년에 가장 많이 고른 책</p></div>
        {top ? (
          <div className="yr-book">
            <BookCover src={cover(top.isbn)} />
            <div className="yr-book-b">
              <span className="yr-label">{year} · {recap.top.length > 1 ? `공동 1위 ${recap.top.length}권` : "1위"}</span>
              <h3>{top.title}</h3>
              {byline(top) && <p className="dc-a">{byline(top)}</p>}
              <p className="yr-who">
                <Who b={top} suffix=" 골랐어요" />
                {recap.topPeak && <span className="bt-who only-desk"><span>· {monthNo(recap.topPeak)}에 가장 많이</span></span>}
              </p>
              {quote && text && <p className="bt-quote">“{quoteLine(text)}”<cite>{nameOf(quote.memberId)} · {monthNo(quote.month)} 일지</cite></p>}
              <div className="row-gap">
                <Link className="btn btn-sm" href={`/best?period=${year}`}>{year}년 순위 {recap.ranked}권 보기</Link>
                {recap.top.length > 1 && <span className="hint">같이 1위: {recap.top.slice(1).map((b) => b.title).join(" · ")}</span>}
              </div>
            </div>
          </div>
        ) : (
          <div className="empty"><strong>{year}년엔 두 번 이상 고른 책이 없어요</strong></div>
        )}
      </section>

      <section className="block" aria-labelledby="yr-months-h">
        <div className="yr-sec-h">
          <h2 className="t-heading" id="yr-months-h"><span className="only-desk">달마다 가장 많이 고른 책</span><span className="only-mob">달마다 1위</span></h2>
          <p className="only-desk">회차 하나에서 가장 많이 고른 책 · 같으면 둘 다</p>
        </div>
        <ol className="yr-months">
          {recap.months.map((m) => {
            const [first, ...ties] = m.books;
            return first ? (
              <li key={m.month} className={`yr-m${ties.length ? " is-tie" : ""}`}>
                <span className="mo">{monthNo(m.month)}</span>
                <BookCover src={cover(first.isbn)} size="M" />
                <p className="dc-t">{first.title}</p>
                <p className="bt-who">{first.count}권{ties.length > 0 && <span>외 {ties.length}권도 {first.count}권</span>}</p>
              </li>
            ) : (
              <li key={m.month} className="yr-m is-wait">
                <span className="mo">{monthNo(m.month)}</span>
                <span className="yr-ph">겹친 책이 없어요</span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="yr-cols">
        <section className="block" aria-labelledby="yr-au-h">
          <div className="yr-sec-h"><h2 className="t-heading" id="yr-au-h">많이 읽은 작가</h2><p className="only-desk">그 작가 책을 고른 권수</p></div>
          {recap.authors.length ? (
            <ol className="yr-au">
              {recap.authors.map((a) => (
                <li key={a.name}>
                  <span className="r">{a.rank}</span>
                  <span><b>{a.name}</b><span className="bt-names">{a.titles.slice(0, 3).join(" · ")}{a.titles.length > 3 ? ` 외 ${a.titles.length - 3}권` : ""}</span></span>
                  <span className="n">{a.count}권 · {a.books}종</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty"><strong>같은 작가 책을 두 번 이상 고른 일이 없어요</strong></div>
          )}
        </section>
        {mine && (
          <aside className="yr-me">
            <h3>나의 {year}<small>나에게만 보여요</small></h3>
            {mine.count > 0 ? (
              <>
                <p>
                  <b>{mine.count}권</b>을 고르고 일지 <b>{mine.journals}편</b>을 썼어요.
                  {mine.sharedTops > 0 && <> 달마다 1위 책 중 <b>{mine.sharedTops}권</b>을 같이 읽었어요.</>}
                </p>
                {mine.author && <p>가장 많이 고른 작가는 <b>{mine.author.name}</b>({mine.author.count}권).</p>}
              </>
            ) : (
              <p>{year}년엔 고른 책이 없어요.</p>
            )}
            <div className="row-gap only-desk"><Link className="btn btn-sm" href="/me">내 기록 보기</Link></div>
          </aside>
        )}
      </div>
      <p className="yr-foot">취소 안 된 구매 요청 기준이에요. 회차는 읽는 달로 나눠요. 시트에서 옮긴 기록은 제목으로 같은 책을 묶었어요.</p>
    </>
  );
}

/** 표지: 동아리 베스트와 같은 방식 (못 받은 표지는 응답 뒤에 마저 받아 다음에 보인다) */
async function loadCovers(isbns: (string | null)[]): Promise<Map<string, Yes24Cached>> {
  if (!yes24Enabled()) return new Map();
  const got = await yes24CoversWithin(isbns, undefined, 30);
  if (got.rest) {
    const rest = got.rest;
    after(() => rest);
  }
  return got.covers;
}
