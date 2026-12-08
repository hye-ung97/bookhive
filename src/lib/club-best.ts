// 동아리 베스트 (Doan 캔버스 club-best-drafts): 구매 요청을 책별로 모아 많이 고른 순서로 보여 준다.
// DB·네트워크를 모르는 순수 함수라 동아리 베스트(/best), 연말 결산(/best/[year]), 뭐 읽지? 우리 동아리 탭이 같은 계산을 쓴다.
// 뭐 읽지? 추천 목록·검색 카드와 요청 폼 검색 목록의 "동아리 N명 · 내가 샀어요"(clubIndex)도 여기서 센다.
// - 세는 것: 취소 안 된 요청 전부. 지금 요청 받는 회차도 넣는다 (요청 수정이 잦지 않아 순위가 크게 흔들리지 않는다)
// - 점수: 권수. 같은 사람이 다른 회차에 같은 책을 또 골라도 2권
// - 같은 책: ISBN(요청 ISBN, 없으면 그 요청에 이어진 일지의 legacy_isbn)이나 제목(괄호 부제·띄어쓰기·기호를 뺀 것)이 같으면 한 책.
//   시트에서 옮긴 요청은 ISBN이 없는 일이 많아 제목으로 새 요청과 이어진다
// - 동점: 권수 → 일지 수. 둘 다 같으면 공동 순위 (9 · 9 · 11)
// - 순위에는 2권 이상 고른 책만, 20위까지 (공동 순위가 20위에 걸치면 그 순위까지)
// - 사람 순위는 만들지 않는다: 한도가 같아 "많이 산 사람"은 뜻이 없고 비교 압박만 된다. 개인 숫자는 결산의 '나의 한 해'처럼 본인에게만

export type BestRequest = {
  id: string;
  cycleId: string;
  /** 회차 읽는 달 'YYYY-MM-01' */
  month: string;
  memberId: string;
  title: string;
  author: string | null;
  isbn: string | null;
  createdAt: string;
};

export type BestJournal = {
  id: string;
  cycleId: string;
  month: string;
  memberId: string;
  requestId: string | null;
  /** 시트에서 옮긴 일지에 따로 찾아 둔 ISBN */
  legacyIsbn: string | null;
  /** 요청과 이어지지 않은 옛 일지의 책 제목 */
  legacyTitle: string | null;
};

export type BestMember = { id: string; name: string; left: boolean };

export type BestData = { requests: BestRequest[]; journals: BestJournal[]; members: BestMember[] };

/** 나간 멤버는 셈에는 넣고 이름은 가린다 */
export const LEFT_NAME = "지난 멤버";
export const RANK_LIMIT = 20;
/** 이만큼 고른 책부터 순위에 (한 번 고른 책이 순위처럼 보이지 않게) */
export const MIN_COUNT = 2;

// ───────── 같은 책 묶기 ─────────

const BRACKETS = /[([{<（［【〈《「『][^)\]}>）］】〉》」』]*[)\]}>）］】〉》」』]/g;

/** 같은 책인지 견주는 제목: 괄호 부제("(리커버)", "[양장]")·띄어쓰기·기호를 빼고 소문자로. "불편한 편의점 2"는 숫자가 남아 다른 책 */
export function normalizeTitle(title: string | null | undefined): string {
  const t = (title ?? "").normalize("NFC").toLowerCase();
  const strip = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");
  return strip(t.replace(BRACKETS, "")) || strip(t);
}

/** 이름 뒤 역할 꼬리 ("김난도 외 저"처럼 여럿 붙어도 다 뗀다) */
const ROLE = /(\s+(저|지음|글|편|편저|엮음|원작|공저|외))+\s*$/;

/** 작가 순위에 쓰는 첫 작가: "한강 (지은이)"·"한강 저"·"무라카미 하루키 저/홍은주 역"·"김채원,남의현 저" → 앞사람 이름만 */
export function firstAuthor(author: string | null | undefined): string | null {
  const first = (author ?? "").split("/")[0].replace(/\([^)]*\)/g, "").split(",")[0].replace(ROLE, "").trim();
  return first || null;
}

export type BookGroup = {
  /** 순위 변동을 견줄 때 쓰는 책 키: 대표 ISBN, 없으면 't:' + 견주는 제목 */
  key: string;
  title: string;
  author: string | null;
  isbn: string | null;
  /** 회차 순 (오래된 것부터) */
  requests: BestRequest[];
  journals: BestJournal[];
};

const byTime = (a: BestRequest, b: BestRequest) =>
  a.month.localeCompare(b.month) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** 요청을 책별로 묶고 일지를 붙인다. 기간과 상관없이 전체 기록으로 묶어서 기간을 바꿔도 같은 책은 같은 키 */
export function groupBooks(data: Pick<BestData, "requests" | "journals">): BookGroup[] {
  const reqs = [...data.requests].sort(byTime);
  const linkedIsbn = new Map<string, string>();
  for (const j of data.journals) if (j.requestId && j.legacyIsbn && !linkedIsbn.has(j.requestId)) linkedIsbn.set(j.requestId, j.legacyIsbn);
  const isbnOf = (r: BestRequest) => r.isbn ?? linkedIsbn.get(r.id) ?? null;

  // ISBN이나 제목이 같은 요청끼리 잇는다 (A-B는 ISBN, B-C는 제목으로 같으면 셋이 한 책)
  const parent = reqs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const firstOf = new Map<string, number>();
  const link = (k: string, i: number) => {
    const j = firstOf.get(k);
    if (j === undefined) firstOf.set(k, i);
    else {
      const [a, b] = [find(i), find(j)];
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  };
  reqs.forEach((r, i) => {
    const isbn = isbnOf(r);
    if (isbn) link(`i:${isbn}`, i);
    const t = normalizeTitle(r.title);
    if (t) link(`t:${t}`, i);
  });

  const members = new Map<number, BestRequest[]>();
  reqs.forEach((r, i) => {
    const root = find(i);
    const list = members.get(root);
    if (list) list.push(r);
    else members.set(root, [r]);
  });

  const groups = new Map<number, BookGroup>();
  for (const [root, list] of members) {
    // 표지·작가는 ISBN 있는 최근 요청을 따른다. 판이 여럿이면 가장 많이 고른 ISBN
    const isbns = new Map<string, number>();
    for (const r of list) {
      const isbn = isbnOf(r);
      if (isbn) isbns.set(isbn, (isbns.get(isbn) ?? 0) + 1);
    }
    const isbn = [...isbns.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const rep = [...list].reverse().find((r) => isbn && isbnOf(r) === isbn) ?? list[list.length - 1];
    const author = rep.author ?? [...list].reverse().find((r) => r.author)?.author ?? null;
    groups.set(root, { key: isbn ?? `t:${normalizeTitle(rep.title)}`, title: rep.title, author, isbn, requests: list, journals: [] });
  }

  // 일지: 요청과 이어졌으면 그 책, 아니면(시트에서 옮긴 일지) ISBN → 제목으로 찾는다
  const groupOfRequest = new Map<string, BookGroup>();
  reqs.forEach((r, i) => groupOfRequest.set(r.id, groups.get(find(i))!));
  const groupOfKey = (k: string) => {
    const i = firstOf.get(k);
    return i === undefined ? undefined : groups.get(find(i));
  };
  for (const j of data.journals) {
    const g = j.requestId
      ? groupOfRequest.get(j.requestId)
      : (j.legacyIsbn ? groupOfKey(`i:${j.legacyIsbn}`) : undefined) ?? (j.legacyTitle ? groupOfKey(`t:${normalizeTitle(j.legacyTitle)}`) : undefined);
    g?.journals.push(j);
  }
  return [...groups.values()];
}

// ───────── yes24 책 → 동아리 기록 (Doan 캔버스 club-marks-drafts) ─────────
// 뭐 읽지? 추천 목록·검색 카드와 요청 폼 검색 목록에 "동아리 N명"과 "내가 샀어요 · 25년 11월"을 붙인다.
// 수는 동아리 베스트와 같은 데이터(취소 안 된 요청 전부, 지금 요청 받는 회차·나간 멤버 포함, 기간은 전체). 이름·일지 수는 쓰지 않는다

/** 한 책의 동아리 기록 */
export type ClubMark = {
  /** 이 책을 고른 사람 수 (나도 넣는다) */
  people: number;
  /** 내가 이 책을 요청한 회차 (오래된 것부터) */
  mine: { cycleId: string; month: string }[];
};

export function clubMarkOf(g: Pick<BookGroup, "requests">, meId: string | null): ClubMark {
  return {
    people: new Set(g.requests.map((r) => r.memberId)).size,
    mine: g.requests.filter((r) => r.memberId === meId).map((r) => ({ cycleId: r.cycleId, month: r.month })),
  };
}

/** 나 말고 고른 사람 수. 0이면 카드에 수 줄을 그리지 않는다 ("동아리 1명"은 나라서) */
export const othersOf = (mark: ClubMark | null | undefined) => (mark ? mark.people - (mark.mine.length ? 1 : 0) : 0);

/** 지난 회차에 내가 마지막으로 산 달. 지금 보고 있는 요청 회차(cycleId)의 요청은 "이미 요청했어요"라 뺀다 */
export function boughtBefore(mark: ClubMark | null | undefined, cycleId: string | null | undefined): string | null {
  const past = (mark?.mine ?? []).filter((m) => m.cycleId !== cycleId);
  return past.length ? past[past.length - 1].month : null;
}

const authorKey = (author: string | null | undefined) => normalizeTitle(firstAuthor(author));

/**
 * yes24 책 → 동아리 기록 찾기. ISBN(요청 ISBN · 일지의 legacy_isbn)이 같거나, 제목(괄호 부제 뺌)과 첫 작가가 같으면 같은 책.
 * 리커버·양장처럼 ISBN이 다른 판도 붙고, 제목만 같고 작가가 다른 책은 붙지 않는다.
 * 작가가 비어 있는 기록(시트에서 옮긴 요청)이 있거나 yes24 책에 작가가 없으면 제목만으로 맞춘다
 */
export function clubIndex(groups: BookGroup[], meId: string | null): (book: { isbn: string | null; title: string; author: string | null }) => ClubMark | null {
  const byIsbn = new Map<string, BookGroup>();
  // groupBooks가 같은 제목을 한 책으로 묶어서 제목 하나에 책 하나
  const byTitle = new Map<string, { group: BookGroup; authors: Set<string>; anyless: boolean }>();
  for (const g of groups) {
    for (const r of g.requests) {
      if (r.isbn && !byIsbn.has(r.isbn)) byIsbn.set(r.isbn, g);
      const t = normalizeTitle(r.title);
      if (!t) continue;
      const e = byTitle.get(t) ?? { group: g, authors: new Set<string>(), anyless: false };
      const a = authorKey(r.author);
      if (a) e.authors.add(a);
      else e.anyless = true;
      byTitle.set(t, e);
    }
  }
  for (const g of groups) for (const j of g.journals) if (j.legacyIsbn && !byIsbn.has(j.legacyIsbn)) byIsbn.set(j.legacyIsbn, g);

  const marks = new Map<BookGroup, ClubMark>();
  return (book) => {
    let g = book.isbn ? byIsbn.get(book.isbn) : undefined;
    if (!g) {
      const e = byTitle.get(normalizeTitle(book.title));
      const a = authorKey(book.author);
      if (e && (!a || e.anyless || e.authors.has(a))) g = e.group;
    }
    if (!g) return null;
    let mark = marks.get(g);
    if (!mark) marks.set(g, (mark = clubMarkOf(g, meId)));
    return mark;
  };
}

// ───────── 기간 ─────────

export type PeriodKey = "all" | "recent3" | `${number}`;
export type Period = { key: PeriodKey; label: string };

const yearOf = (month: string) => Number(month.slice(0, 4));

/** 회차 달 → '26년 11월' (순위 줄의 마지막으로 고른 회차) */
export const monthShort = (month: string) => `${month.slice(2, 4)}년 ${Number(month.slice(5, 7))}월`;

/** 요청이 있는 회차 달 (오래된 것부터, 겹치지 않게) */
export const requestMonths = (requests: BestRequest[]) => [...new Set(requests.map((r) => r.month))].sort();

/** 기간 칩: 전체 · 기록이 있는 해(최근 해부터) · 최근 3회차 */
export function periods(months: string[]): Period[] {
  const years = [...new Set(months.map(yearOf))].sort((a, b) => b - a);
  return [
    { key: "all", label: "전체" },
    ...years.map((y) => ({ key: `${y}` as PeriodKey, label: `${y}년` })),
    { key: "recent3", label: "최근 3회차" },
  ];
}

/** 주소의 period → 기간. 모르는 값이면 전체 */
export const pickPeriod = (list: Period[], key: string | undefined): Period => list.find((p) => p.key === key) ?? list[0];

/** 기간에 드는 회차 달인지 */
export function inPeriod(key: PeriodKey, months: string[]): (month: string) => boolean {
  if (key === "all") return () => true;
  if (key === "recent3") {
    const recent = new Set(months.slice(-3));
    return (m) => recent.has(m);
  }
  return (m) => m.startsWith(`${key}-`);
}

// ───────── 책 순위 ─────────

export type Buyer = { memberId: string; name: string; month: string };

export type RankChange = { kind: "up"; by: number } | { kind: "down"; by: number } | { kind: "same" } | { kind: "new" };

export type RankedBook = {
  key: string;
  title: string;
  author: string | null;
  isbn: string | null;
  rank: number;
  /** 기간 안에 고른 권수 (점수) */
  count: number;
  /** 기간 안에 고른 사람 수 */
  people: number;
  /** 기간 안에 쓴 이 책 일지 */
  journals: BestJournal[];
  /** 기간 안에 고른 사람 (회차 순). 나간 멤버는 LEFT_NAME */
  buyers: Buyer[];
  /** 기간 안에서 마지막으로 고른 회차 달 */
  lastMonth: string;
  change: RankChange | null;
};

export const nameOf = (members: Map<string, BestMember>, id: string) => {
  const m = members.get(id);
  return !m ? "?" : m.left ? LEFT_NAME : m.name;
};

export const memberMap = (members: BestMember[]) => new Map(members.map((m) => [m.id, m]));

/** 기간 안에서 센 책 (권수 0인 책은 뺀다). 순위·동점은 아직 */
function countBooks(groups: BookGroup[], members: Map<string, BestMember>, within: (month: string) => boolean): Omit<RankedBook, "rank" | "change">[] {
  return groups.flatMap((g) => {
    const rs = g.requests.filter((r) => within(r.month));
    if (!rs.length) return [];
    return [{
      key: g.key,
      title: g.title,
      author: g.author,
      isbn: g.isbn,
      count: rs.length,
      people: new Set(rs.map((r) => r.memberId)).size,
      journals: g.journals.filter((j) => within(j.month)),
      buyers: rs.map((r) => ({ memberId: r.memberId, name: nameOf(members, r.memberId), month: r.month })),
      lastMonth: rs[rs.length - 1].month,
    }];
  });
}

/**
 * 책 순위: 권수 → 일지 수로 줄 세우고, 둘 다 같으면 공동 순위. 보여 주는 순서만 마지막으로 고른 회차가 최근인 책부터.
 * min권 이상 고른 책만, limit위까지 (공동 순위가 걸치면 그 순위까지 다)
 */
export function rankBooks(
  groups: BookGroup[],
  members: Map<string, BestMember>,
  within: (month: string) => boolean,
  { limit = RANK_LIMIT, min = MIN_COUNT }: { limit?: number; min?: number } = {},
): RankedBook[] {
  const list = countBooks(groups, members, within)
    .filter((b) => b.count >= min)
    .sort((a, b) => b.count - a.count || b.journals.length - a.journals.length || b.lastMonth.localeCompare(a.lastMonth) || a.title.localeCompare(b.title, "ko"));
  const out: RankedBook[] = [];
  list.forEach((b, i) => {
    const prev = out[i - 1];
    const tie = prev && prev.count === b.count && prev.journals.length === b.journals.length;
    const rank = tie ? prev.rank : i + 1;
    if (rank <= limit) out.push({ ...b, rank, change: null });
  });
  return out;
}

/**
 * 순위 변동: 기간 안의 마지막 회차를 빼고 다시 센 순위와 견준다 (▲ · ▼ · – · NEW = 그땐 순위 밖).
 * 빼고 나면 견줄 순위가 없으면(첫 회차) 변동을 붙이지 않는다 → 화면은 변동 칸을 숨긴다
 */
export function withChanges(current: RankedBook[], previous: RankedBook[]): RankedBook[] {
  if (!previous.length) return current;
  const before = new Map(previous.map((b) => [b.key, b.rank]));
  return current.map((b) => {
    const was = before.get(b.key);
    const change: RankChange =
      was === undefined ? { kind: "new" } : was > b.rank ? { kind: "up", by: was - b.rank } : was < b.rank ? { kind: "down", by: b.rank - was } : { kind: "same" };
    return { ...b, change };
  });
}

/** 기간 순위 + 변동. 변동은 마지막 회차가 이 기간에 들 때만 (지난해처럼 끝난 기간은 바뀔 일이 없다) */
export function rankWithChanges(
  groups: BookGroup[],
  members: Map<string, BestMember>,
  within: (month: string) => boolean,
  months: string[],
): RankedBook[] {
  const current = rankBooks(groups, members, within);
  const last = months[months.length - 1];
  const inside = months.filter(within);
  if (!last || !within(last) || inside.length < 2) return current;
  return withChanges(current, rankBooks(groups, members, (m) => within(m) && m !== last));
}

export type PeriodStats = {
  /** 고른 권수 */
  count: number;
  /** 서로 다른 책 */
  kinds: number;
  /** 2권 이상 고른 책 (순위에 드는 책) */
  ranked: number;
  /** 회차 수 */
  cycles: number;
  first: string | null;
  last: string | null;
};

export function periodStats(groups: BookGroup[], within: (month: string) => boolean): PeriodStats {
  const counts = groups.map((g) => g.requests.filter((r) => within(r.month)).length).filter((n) => n > 0);
  const months = [...new Set(groups.flatMap((g) => g.requests.filter((r) => within(r.month)).map((r) => r.month)))].sort();
  return {
    count: counts.reduce((a, n) => a + n, 0),
    kinds: counts.length,
    ranked: counts.filter((n) => n >= MIN_COUNT).length,
    cycles: months.length,
    first: months[0] ?? null,
    last: months[months.length - 1] ?? null,
  };
}

/** 순위를 매길 만큼 겹친 책이 적을 때(3권 미만) 대신 보여 줄 최근에 고른 책 (마지막으로 고른 회차가 최근인 것부터) */
export function recentBooks(groups: BookGroup[], members: Map<string, BestMember>, within: (month: string) => boolean, limit = 10) {
  return countBooks(groups, members, within)
    .sort((a, b) => b.lastMonth.localeCompare(a.lastMonth) || b.count - a.count)
    .slice(0, limit);
}

/**
 * 고른 사람 이름 한 줄: 최근에 고른 사람부터 한 사람은 한 번. 나간 멤버는 맨 뒤에 '지난 멤버'(여럿이면 'N명') 하나로.
 * max개까지 보여 주고 나머지는 사람 수(rest)
 */
export function buyerNames(buyers: Buyer[], members: Map<string, BestMember>, max = 3): { shown: string[]; rest: number } {
  const seen = new Set<string>();
  const active: string[] = [];
  let left = 0;
  for (const b of [...buyers].reverse()) {
    if (seen.has(b.memberId)) continue;
    seen.add(b.memberId);
    if (members.get(b.memberId)?.left) left += 1;
    else active.push(b.name);
  }
  const tokens = [...active.map((n) => ({ n, people: 1 })), ...(left ? [{ n: left > 1 ? `${LEFT_NAME} ${left}명` : LEFT_NAME, people: left }] : [])];
  const shown = tokens.slice(0, max);
  return { shown: shown.map((t) => t.n), rest: seen.size - shown.reduce((a, t) => a + t.people, 0) };
}

/** 회차별로 고른 사람 (최근 회차부터). 같은 회차에 같은 사람이 두 번이면 한 번만 */
export function buyersByMonth(buyers: Buyer[]): { month: string; names: string[] }[] {
  const byMonth = new Map<string, Map<string, string>>();
  for (const b of buyers) {
    const m = byMonth.get(b.month) ?? new Map<string, string>();
    m.set(b.memberId, b.name);
    byMonth.set(b.month, m);
  }
  return [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, m]) => ({ month, names: [...m.values()] }));
}

/** 일지에서 한 줄로 보여 줄 일지: 이 책의 가장 최근 일지 */
export const quoteJournal = (journals: BestJournal[]): BestJournal | null =>
  [...journals].sort((a, b) => b.month.localeCompare(a.month) || b.id.localeCompare(a.id))[0] ?? null;

/** 일지 본문 → 한 줄: 첫 문장(마침표·물음표·느낌표까지), 길면 max자에서 자른다 */
export function quoteLine(body: string, max = 90): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const sentence = /^.+?[.!?。](?=\s|$)/u.exec(flat)?.[0] ?? flat;
  return sentence.length > max ? `${sentence.slice(0, max).trimEnd()}…` : sentence;
}

// ───────── 작가 순위 ─────────

export type RankedAuthor = { name: string; rank: number; count: number; books: number; titles: string[] };

/** 작가 순위: 그 작가 책을 고른 권수 → 책 수. 2권 이상 고른 작가만 */
export function rankAuthors(
  groups: BookGroup[],
  within: (month: string) => boolean,
  { limit = RANK_LIMIT, min = MIN_COUNT }: { limit?: number; min?: number } = {},
): RankedAuthor[] {
  const byAuthor = new Map<string, { name: string; count: number; books: { title: string; count: number }[] }>();
  for (const g of groups) {
    const name = firstAuthor(g.author);
    const count = g.requests.filter((r) => within(r.month)).length;
    if (!name || !count) continue;
    const k = name.replace(/\s+/g, "");
    const a = byAuthor.get(k) ?? { name, count: 0, books: [] };
    a.count += count;
    a.books.push({ title: g.title, count });
    byAuthor.set(k, a);
  }
  const list = [...byAuthor.values()]
    .filter((a) => a.count >= min)
    .sort((a, b) => b.count - a.count || b.books.length - a.books.length || a.name.localeCompare(b.name, "ko"));
  const out: RankedAuthor[] = [];
  list.forEach((a, i) => {
    const prev = out[i - 1];
    const rank = prev && prev.count === a.count && prev.books === a.books.length ? prev.rank : i + 1;
    if (rank > limit) return;
    const titles = [...a.books].sort((x, y) => y.count - x.count).map((b) => b.title);
    out.push({ name: a.name, rank, count: a.count, books: a.books.length, titles });
  });
  return out;
}

// ───────── 연말 결산 ─────────

/** 결산을 앞에 내세우는 때: 12월 1일 ~ 다음 해 1월 31일. 12월 회차(읽는 달)는 11월에 요청이 마감돼 12월이면 한 해가 다 모인다 */
export function recapSeason(today: string): number | null {
  const [y, m] = today.split("-").map(Number);
  return m === 12 ? y : m === 1 ? y - 1 : null;
}

/** 열 수 있는 결산 연도 (최근 해부터): 기록이 있는 해 중 지난해까지, 올해는 12월부터 */
export function recapYears(months: string[], today: string): number[] {
  const [y, m] = today.split("-").map(Number);
  return [...new Set(months.map(yearOf))].filter((year) => year < y || (year === y && m === 12)).sort((a, b) => b - a);
}

export type MonthTop = { month: string; books: RankedBook[] };

export type YearRecap = {
  year: number;
  count: number;
  kinds: number;
  journals: number;
  /** 그해 책을 고르거나 일지를 쓴 멤버 */
  members: number;
  cycles: number;
  /** 올해의 책 (공동 1위면 여럿) */
  top: RankedBook[];
  /** 올해의 책을 가장 많이 고른 달 */
  topPeak: string | null;
  /** 회차 하나에서 가장 많이 고른 책. 2권 이상 고른 책이 없으면 books가 빈 배열 */
  months: MonthTop[];
  authors: RankedAuthor[];
  /** 올해 순위 (올해 순위 보기 링크의 권수) */
  ranked: number;
};

export function yearRecap(groups: BookGroup[], members: Map<string, BestMember>, year: number, cycleMonths: string[]): YearRecap {
  const within = inPeriod(`${year}`, []);
  const stats = periodStats(groups, within);
  const ranking = rankBooks(groups, members, within);
  const top = ranking.filter((b) => b.rank === 1);
  const peakOf = (b: RankedBook | undefined) => {
    if (!b) return null;
    const per = new Map<string, number>();
    for (const x of b.buyers) per.set(x.month, (per.get(x.month) ?? 0) + 1);
    return [...per.entries()].sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))[0]?.[0] ?? null;
  };
  const inYear = (m: string) => yearOf(m) === year;
  const months = [...new Set([...cycleMonths.filter(inYear), ...groups.flatMap((g) => g.requests.map((r) => r.month)).filter(inYear)])].sort();
  const people = new Set<string>();
  let journals = 0;
  for (const g of groups) {
    for (const r of g.requests) if (within(r.month)) people.add(r.memberId);
    for (const j of g.journals) if (within(j.month)) {
      people.add(j.memberId);
      journals += 1;
    }
  }
  return {
    year,
    count: stats.count,
    kinds: stats.kinds,
    journals,
    members: people.size,
    cycles: months.length,
    top,
    topPeak: peakOf(top[0]),
    months: months.map((month) => ({ month, books: rankBooks(groups, members, (m) => m === month).filter((b) => b.rank === 1) })),
    authors: rankAuthors(groups, within, { limit: 5 }),
    ranked: ranking.length,
  };
}

export type MyYear = {
  count: number;
  journals: number;
  /** 달마다 1위 책 중 나도 고른 책 수 */
  sharedTops: number;
  /** 내가 2권 이상 고른 작가 중 가장 많이 */
  author: { name: string; count: number } | null;
};

/** 나의 한 해: 본인에게만 보여 준다 */
export function myYear(groups: BookGroup[], recap: YearRecap, memberId: string): MyYear {
  const within = inPeriod(`${recap.year}`, []);
  let count = 0;
  let journals = 0;
  const authors = new Map<string, { name: string; count: number }>();
  const mine = new Set<string>();
  for (const g of groups) {
    const rs = g.requests.filter((r) => r.memberId === memberId && within(r.month));
    count += rs.length;
    journals += g.journals.filter((j) => j.memberId === memberId && within(j.month)).length;
    if (rs.length) mine.add(g.key);
    const name = firstAuthor(g.author);
    if (name && rs.length) {
      const k = name.replace(/\s+/g, "");
      const a = authors.get(k) ?? { name, count: 0 };
      a.count += rs.length;
      authors.set(k, a);
    }
  }
  const sharedTops = recap.months.filter((m) => m.books.some((b) => mine.has(b.key))).length;
  const author = [...authors.values()].filter((a) => a.count >= MIN_COUNT).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"))[0] ?? null;
  return { count, journals, sharedTops, author };
}
