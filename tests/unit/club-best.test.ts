import { describe, expect, it } from "vitest";
import {
  boughtBefore,
  buyerNames,
  buyersByMonth,
  clubIndex,
  firstAuthor,
  groupBooks,
  inPeriod,
  LEFT_NAME,
  memberMap,
  myYear,
  normalizeTitle,
  othersOf,
  periods,
  periodStats,
  pickPeriod,
  quoteJournal,
  quoteLine,
  rankAuthors,
  rankBooks,
  rankWithChanges,
  recapSeason,
  recapYears,
  requestMonths,
  yearRecap,
  type BestJournal,
  type BestMember,
  type BestRequest,
} from "@/lib/club-best";

let seq = 0;
const req = (memberId: string, month: string, title: string, extra: Partial<BestRequest> = {}): BestRequest => {
  seq += 1;
  return {
    id: `r${seq}`,
    cycleId: `c-${month}`,
    month: `${month}-01`,
    memberId,
    title,
    author: null,
    isbn: null,
    createdAt: `${month}-01T00:00:${String(seq % 60).padStart(2, "0")}Z`,
    ...extra,
  };
};
const jn = (memberId: string, month: string, extra: Partial<BestJournal> = {}): BestJournal => {
  seq += 1;
  return { id: `j${seq}`, cycleId: `c-${month}`, month: `${month}-01`, memberId, requestId: null, legacyIsbn: null, legacyTitle: null, ...extra };
};
const members: BestMember[] = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase(), left: false }));
members.push({ id: "x", name: "떠난사람", left: true }, { id: "y", name: "떠난사람2", left: true });
const mm = memberMap(members);
const all = () => true;

describe("normalizeTitle · firstAuthor", () => {
  it("괄호 부제·띄어쓰기·기호를 빼고 견준다", () => {
    expect(normalizeTitle("불편한 편의점 (리커버)")).toBe(normalizeTitle("불편한편의점"));
    expect(normalizeTitle("[양장] 데미안")).toBe("데미안");
    expect(normalizeTitle("물고기는 존재하지 않는다!")).toBe("물고기는존재하지않는다");
  });

  it("권 번호가 다르면 다른 책", () => {
    expect(normalizeTitle("불편한 편의점 2")).not.toBe(normalizeTitle("불편한 편의점"));
  });

  it("괄호뿐인 제목은 괄호 안 글자로", () => {
    expect(normalizeTitle("(소년이 온다)")).toBe("소년이온다");
  });

  it("첫 작가만", () => {
    expect(firstAuthor("한강 (지은이)")).toBe("한강");
    expect(firstAuthor("한강 저")).toBe("한강");
    expect(firstAuthor("무라카미 하루키 저/홍은주 역")).toBe("무라카미 하루키");
    expect(firstAuthor("김채원,남의현 저")).toBe("김채원");
    expect(firstAuthor("김난도 외 저")).toBe("김난도");
    expect(firstAuthor("편혜영 저")).toBe("편혜영");
    expect(firstAuthor("")).toBeNull();
    expect(firstAuthor(null)).toBeNull();
  });
});

describe("groupBooks", () => {
  it("ISBN이나 제목이 같으면 한 책 (시트에서 옮긴 ISBN 없는 요청도 제목으로 이어진다)", () => {
    const groups = groupBooks({
      requests: [
        req("a", "2025-04", "소년이 온다", { isbn: "9788936434120", author: "한강 저" }),
        req("b", "2025-05", "소년이 온다 (리커버)"),
        req("c", "2026-01", "소년이온다", { isbn: "9788936434120" }),
        req("d", "2026-02", "작별하지 않는다"),
      ],
      journals: [],
    });
    expect(groups).toHaveLength(2);
    const g = groups.find((x) => x.key === "9788936434120")!;
    expect(g.requests.map((r) => r.memberId)).toEqual(["a", "b", "c"]);
    expect(g.author).toBe("한강 저");
    expect(groups.find((x) => x.key !== g.key)!.key).toBe("t:작별하지않는다");
  });

  it("ISBN 없는 요청은 이어진 일지의 legacy_isbn으로 묶는다", () => {
    const old = req("a", "2025-03", "데미안 (민음사)");
    const groups = groupBooks({
      requests: [old, req("b", "2026-03", "Demian", { isbn: "9788937460449" })],
      journals: [jn("a", "2025-03", { requestId: old.id, legacyIsbn: "9788937460449" })],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].isbn).toBe("9788937460449");
    expect(groups[0].journals).toHaveLength(1);
  });

  it("요청과 안 이어진 옛 일지는 ISBN → 제목으로 찾는다", () => {
    const groups = groupBooks({
      requests: [req("a", "2025-03", "모순", { isbn: "9788998441012" }), req("b", "2025-04", "흰")],
      journals: [
        jn("a", "2025-03", { legacyIsbn: "9788998441012" }),
        jn("b", "2025-04", { legacyTitle: "흰 " }),
        jn("c", "2025-04", { legacyTitle: "없는 책" }),
      ],
    });
    expect(groups.find((g) => g.title === "모순")!.journals).toHaveLength(1);
    expect(groups.find((g) => g.title === "흰")!.journals).toHaveLength(1);
  });
});

describe("clubIndex · boughtBefore · othersOf (yes24 책 → 동아리 N명 · 내가 샀어요)", () => {
  const SONYEON = "9788936434120";
  const lookupFor = (meId: string | null) => {
    const old = req("b", "2025-03", "데미안 (민음사)");
    return clubIndex(
      groupBooks({
        requests: [
          req("a", "2025-11", "소년이 온다", { isbn: SONYEON, author: "한강 저" }),
          req("b", "2026-01", "소년이 온다", { isbn: SONYEON, author: "한강" }),
          req("a", "2026-03", "소년이 온다", { isbn: SONYEON, author: "한강 저" }),
          req("x", "2026-02", "소년이 온다 (리커버)", { author: "한강 (지은이)" }),
          req("a", "2027-01", "작별하지 않는다", { isbn: "9788954682152", author: "한강 저" }),
          req("c", "2026-05", "엄마", { author: "김엄마 저" }),
          old,
        ],
        journals: [jn("b", "2025-03", { requestId: old.id, legacyIsbn: "9788937460449" })],
      }),
      meId,
    );
  };

  it("ISBN이 같으면 그 책: 고른 사람 수(나간 멤버·나 포함, 두 번 골라도 한 명)와 내 요청 회차", () => {
    const mark = lookupFor("a")({ isbn: SONYEON, title: "아무 제목", author: "누구" });
    expect(mark).toEqual({
      people: 3,
      mine: [{ cycleId: "c-2025-11", month: "2025-11-01" }, { cycleId: "c-2026-03", month: "2026-03-01" }],
    });
  });

  it("ISBN이 달라도 제목(괄호 뺌)·첫 작가가 같으면 같은 책 (리커버·양장)", () => {
    const lookup = lookupFor("a");
    expect(lookup({ isbn: "9791100000001", title: "소년이 온다 (리커버 특별판)", author: "한강 저" })?.people).toBe(3);
    expect(lookup({ isbn: null, title: "[양장] 소년이 온다", author: "한강" })?.people).toBe(3);
  });

  it("제목만 같고 첫 작가가 다르면 다른 책. 작가가 비어 있으면 제목만으로", () => {
    const lookup = lookupFor("a");
    expect(lookup({ isbn: null, title: "엄마", author: "박다른 저" })).toBeNull();
    expect(lookup({ isbn: null, title: "엄마", author: "김엄마 저/옮긴이 역" })?.people).toBe(1);
    expect(lookup({ isbn: null, title: "엄마", author: "" })?.people).toBe(1);
    // 시트에서 옮긴 요청은 작가가 없어 제목만으로, 이어진 일지의 legacy_isbn으로도
    expect(lookup({ isbn: null, title: "데미안", author: "헤르만 헤세 저/전영애 역" })?.people).toBe(1);
    expect(lookup({ isbn: "9788937460449", title: "Demian", author: "Hermann Hesse" })?.people).toBe(1);
  });

  it("동아리가 안 고른 책은 null", () => {
    expect(lookupFor("a")({ isbn: "9788954651134", title: "흰", author: "한강 저" })).toBeNull();
  });

  it("boughtBefore: 지금 보는 요청 회차는 빼고 마지막으로 산 달", () => {
    const lookup = lookupFor("a");
    const sonyeon = lookup({ isbn: SONYEON, title: "", author: null });
    const farewell = lookup({ isbn: "9788954682152", title: "", author: null });
    expect(boughtBefore(sonyeon, "c-2027-01")).toBe("2026-03-01");
    expect(boughtBefore(sonyeon, "c-2026-03")).toBe("2025-11-01");
    expect(boughtBefore(farewell, "c-2027-01")).toBeNull();
    expect(boughtBefore(farewell, null)).toBe("2027-01-01");
    expect(boughtBefore(null, "c-2027-01")).toBeNull();
  });

  it("othersOf: 나 말고 고른 사람 수 (나만 산 책은 0이라 수 줄을 그리지 않는다)", () => {
    const lookup = lookupFor("a");
    expect(othersOf(lookup({ isbn: SONYEON, title: "", author: null }))).toBe(2);
    expect(othersOf(lookup({ isbn: "9788954682152", title: "", author: null }))).toBe(0);
    expect(othersOf(lookupFor(null)({ isbn: SONYEON, title: "", author: null }))).toBe(3);
    expect(othersOf(null)).toBe(0);
  });
});

describe("rankBooks", () => {
  it("권수로 센다: 같은 사람이 두 번 골라도 2권", () => {
    const groups = groupBooks({ requests: [req("a", "2025-03", "모순"), req("a", "2026-03", "모순")], journals: [] });
    const [top] = rankBooks(groups, mm, all);
    expect(top.count).toBe(2);
    expect(top.people).toBe(1);
  });

  it("한 번만 고른 책은 순위에 넣지 않는다", () => {
    const groups = groupBooks({ requests: [req("a", "2025-03", "모순"), req("b", "2025-03", "흰")], journals: [] });
    expect(rankBooks(groups, mm, all)).toEqual([]);
  });

  it("권수 → 일지 수, 둘 다 같으면 공동 순위 (1 · 2 · 2 · 4)", () => {
    const r1 = req("a", "2025-03", "가");
    const groups = groupBooks({
      requests: [r1, req("b", "2025-03", "가"), req("c", "2025-03", "가"), req("a", "2025-04", "나"), req("b", "2025-04", "나"), req("c", "2025-04", "나"),
        req("a", "2025-05", "다"), req("b", "2025-05", "다"), req("c", "2025-05", "다"), req("a", "2025-06", "라"), req("b", "2025-06", "라")],
      journals: [jn("a", "2025-03", { requestId: r1.id })],
    });
    const ranked = rankBooks(groups, mm, all);
    expect(ranked.map((b) => [b.title, b.rank])).toEqual([["가", 1], ["다", 2], ["나", 2], ["라", 4]]);
  });

  it("공동 순위가 한도에 걸치면 그 순위까지 다", () => {
    const groups = groupBooks({
      requests: ["가", "나", "다"].flatMap((t) => [req("a", "2025-03", t), req("b", "2025-03", t)]),
      journals: [],
    });
    expect(rankBooks(groups, mm, all, { limit: 2 })).toHaveLength(3);
    expect(rankBooks(groups, mm, all, { limit: 2 }).every((b) => b.rank === 1)).toBe(true);
  });

  it("기간으로 자른다", () => {
    const groups = groupBooks({ requests: [req("a", "2025-03", "가"), req("b", "2026-03", "가"), req("c", "2026-04", "가")], journals: [] });
    expect(rankBooks(groups, mm, inPeriod("2026", []))[0].count).toBe(2);
    expect(rankBooks(groups, mm, inPeriod("2025", []))).toEqual([]);
  });

  it("나간 멤버는 셈에 넣고 이름은 가린다", () => {
    const groups = groupBooks({ requests: [req("a", "2025-03", "가"), req("x", "2025-04", "가")], journals: [] });
    const [top] = rankBooks(groups, mm, all);
    expect(top.count).toBe(2);
    expect(top.buyers.map((b) => b.name)).toEqual(["A", LEFT_NAME]);
  });
});

describe("rankWithChanges", () => {
  const groups = groupBooks({
    requests: [
      req("a", "2026-01", "가"), req("b", "2026-01", "가"), req("c", "2026-01", "가"),
      req("a", "2026-02", "나"), req("b", "2026-02", "나"),
      req("c", "2026-03", "나"), req("d", "2026-03", "나"), req("a", "2026-03", "다"), req("b", "2026-03", "다"),
    ],
    journals: [],
  });
  const months = ["2026-01-01", "2026-02-01", "2026-03-01"];

  it("마지막 회차를 빼고 센 순위와 견준다", () => {
    const ranked = rankWithChanges(groups, mm, all, months);
    expect(ranked.map((b) => [b.title, b.rank, b.change])).toEqual([
      ["나", 1, { kind: "up", by: 1 }],
      ["가", 2, { kind: "down", by: 1 }],
      ["다", 3, { kind: "new" }],
    ]);
  });

  it("끝난 기간이나 회차가 하나뿐이면 변동을 붙이지 않는다", () => {
    expect(rankWithChanges(groups, mm, (m) => m < "2026-03-01", months).every((b) => b.change === null)).toBe(true);
    expect(rankWithChanges(groups, mm, (m) => m === "2026-03-01", months).every((b) => b.change === null)).toBe(true);
  });
});

describe("기간", () => {
  it("전체 · 기록 있는 해(최근부터) · 최근 3회차", () => {
    const list = periods(["2025-03-01", "2025-11-01", "2026-01-01"]);
    expect(list.map((p) => p.key)).toEqual(["all", "2026", "2025", "recent3"]);
    expect(pickPeriod(list, "2024").key).toBe("all");
    expect(pickPeriod(list, "2025").label).toBe("2025년");
  });

  it("최근 3회차는 요청이 있는 마지막 세 회차", () => {
    const months = requestMonths([req("a", "2025-10", "가"), req("a", "2025-11", "가"), req("a", "2025-12", "가"), req("a", "2026-01", "가")]);
    const f = inPeriod("recent3", months);
    expect(months.filter(f)).toEqual(["2025-11-01", "2025-12-01", "2026-01-01"]);
  });

  it("숫자 4개", () => {
    const groups = groupBooks({ requests: [req("a", "2025-03", "가"), req("b", "2025-03", "가"), req("a", "2025-04", "나")], journals: [] });
    expect(periodStats(groups, all)).toEqual({ count: 3, kinds: 2, ranked: 1, cycles: 2, first: "2025-03-01", last: "2025-04-01" });
  });
});

describe("이름 · 일지 한 줄", () => {
  it("최근에 고른 사람부터 한 번씩, 나간 멤버는 맨 뒤에 하나로", () => {
    const buyers = [
      { memberId: "a", name: "A", month: "2025-01-01" },
      { memberId: "x", name: LEFT_NAME, month: "2025-02-01" },
      { memberId: "b", name: "B", month: "2025-03-01" },
      { memberId: "y", name: LEFT_NAME, month: "2025-04-01" },
      { memberId: "a", name: "A", month: "2025-05-01" },
    ];
    expect(buyerNames(buyers, mm)).toEqual({ shown: ["A", "B", `${LEFT_NAME} 2명`], rest: 0 });
    expect(buyerNames(buyers, mm, 1)).toEqual({ shown: ["A"], rest: 3 });
  });

  it("회차별로 고른 사람 (최근 회차부터)", () => {
    expect(buyersByMonth([
      { memberId: "a", name: "A", month: "2025-01-01" },
      { memberId: "b", name: "B", month: "2025-01-01" },
      { memberId: "c", name: "C", month: "2025-03-01" },
    ])).toEqual([{ month: "2025-03-01", names: ["C"] }, { month: "2025-01-01", names: ["A", "B"] }]);
  });

  it("가장 최근 일지의 첫 문장", () => {
    expect(quoteJournal([jn("a", "2025-01"), jn("b", "2025-05")])!.memberId).toBe("b");
    expect(quoteJournal([])).toBeNull();
    expect(quoteLine("짧은 소설인데 다 읽고 한참 앉아 있었다. 모른 척하지 않는 일이\n얼마나 큰 용기인지.")).toBe("짧은 소설인데 다 읽고 한참 앉아 있었다.");
    expect(quoteLine("가".repeat(100), 10)).toBe(`${"가".repeat(10)}…`);
  });
});

describe("rankAuthors", () => {
  it("작가 책을 고른 권수 → 책 수", () => {
    const groups = groupBooks({
      requests: [
        req("a", "2025-03", "소년이 온다", { author: "한강 저" }), req("b", "2025-03", "소년이 온다", { author: "한강 저" }),
        req("c", "2025-04", "흰", { author: "한강 (지은이)" }),
        req("a", "2025-05", "모순", { author: "양귀자" }), req("b", "2025-05", "모순", { author: "양귀자" }),
        req("c", "2025-06", "이처럼 사소한 것들", { author: "클레어 키건 저/홍한별 역" }),
      ],
      journals: [],
    });
    expect(rankAuthors(groups, all)).toEqual([
      { name: "한강", rank: 1, count: 3, books: 2, titles: ["소년이 온다", "흰"] },
      { name: "양귀자", rank: 2, count: 2, books: 1, titles: ["모순"] },
    ]);
  });
});

describe("연말 결산", () => {
  it("12월부터 다음 해 1월까지 결산을 앞에 내세운다", () => {
    expect(recapSeason("2026-12-08")).toBe(2026);
    expect(recapSeason("2027-01-31")).toBe(2026);
    expect(recapSeason("2027-02-01")).toBeNull();
    expect(recapSeason("2026-11-30")).toBeNull();
  });

  it("열 수 있는 해: 지난해까지, 올해는 12월부터", () => {
    const months = ["2025-03-01", "2026-01-01"];
    expect(recapYears(months, "2026-11-30")).toEqual([2025]);
    expect(recapYears(months, "2026-12-01")).toEqual([2026, 2025]);
    expect(recapYears(months, "2027-02-01")).toEqual([2026, 2025]);
  });

  it("올해의 책 · 달마다 1위 · 나의 한 해", () => {
    const r1 = req("a", "2026-03", "가", { author: "한강" });
    const groups = groupBooks({
      requests: [
        r1, req("b", "2026-03", "가", { author: "한강" }), req("c", "2026-05", "가", { author: "한강" }),
        req("a", "2026-05", "나", { author: "한강" }), req("b", "2026-05", "나", { author: "한강" }),
        req("c", "2026-06", "다"), req("d", "2026-06", "라"),
        req("a", "2025-12", "가"),
      ],
      journals: [jn("a", "2026-03", { requestId: r1.id }), jn("e", "2026-06")],
    });
    const recap = yearRecap(groups, mm, 2026, ["2026-03-01", "2026-05-01", "2026-06-01", "2026-07-01"]);
    expect(recap).toMatchObject({ year: 2026, count: 7, kinds: 4, journals: 1, members: 4, cycles: 4, topPeak: "2026-03-01", ranked: 2 });
    expect(recap.top.map((b) => [b.title, b.count])).toEqual([["가", 3]]);
    expect(recap.months.map((m) => [m.month, m.books.map((b) => b.title)])).toEqual([
      ["2026-03-01", ["가"]],
      ["2026-05-01", ["나"]],
      ["2026-06-01", []],
      ["2026-07-01", []],
    ]);
    expect(recap.authors).toEqual([{ name: "한강", rank: 1, count: 5, books: 2, titles: ["가", "나"] }]);
    expect(myYear(groups, recap, "a")).toEqual({ count: 2, journals: 1, sharedTops: 2, author: { name: "한강", count: 2 } });
    expect(myYear(groups, recap, "d")).toEqual({ count: 1, journals: 0, sharedTops: 0, author: null });
  });
});
