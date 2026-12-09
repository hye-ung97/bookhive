import { describe, expect, it } from "vitest";
import { isSeen, NEWS, newMarks, parseSeen, pickNews, type News, type NewsViewer } from "@/lib/whats-new";

const member: NewsViewer = { staff: false, enabled: { yes24: true } };
const staff: NewsViewer = { staff: true, enabled: { yes24: true } };

const item = (to: "all" | "staff", title: string) => ({ to, title, body: `${title} 설명`, href: `/${title}`, cta: `${title} 열기` });

const yes24: News = {
  id: "2026-12-07-yes24",
  date: "2026-12-07",
  needs: "yes24",
  items: [item("all", "discover"), item("all", "covers"), item("staff", "orders")],
  marks: ["/requests", "/admin/orders"],
};
const photos: News = { id: "2026-11-16-photos", date: "2026-11-16", items: [item("staff", "photos")], marks: ["/admin/photos"] };
const penalties: News = { id: "2026-11-18-penalties", date: "2026-11-18", items: [item("all", "penalties")] };
const list = [yes24, penalties, photos];

const titles = (n: News) => n.items.map((it) => it.title);

describe("parseSeen · isSeen", () => {
  it("묶음 id 모양만 받는다", () => {
    expect(parseSeen("2026-12-07-yes24")).toBe("2026-12-07-yes24");
    expect(parseSeen(undefined)).toBeUndefined();
    expect(parseSeen("")).toBeUndefined();
    expect(parseSeen("yes24")).toBeUndefined();
    expect(parseSeen("2026-12-07")).toBeUndefined();
  });

  it("같은 묶음이나 더 나중 묶음을 봤으면 본 것", () => {
    expect(isSeen("2026-12-07-yes24", "2026-12-07-yes24")).toBe(true);
    expect(isSeen("2026-12-07-yes24", "2026-11-18-penalties")).toBe(true);
    expect(isSeen("2026-11-18-penalties", "2026-12-07-yes24")).toBe(false);
    expect(isSeen(undefined, "2026-12-07-yes24")).toBe(false);
  });
});

describe("pickNews", () => {
  it("멤버에게는 모두 항목만", () => {
    const got = pickNews([yes24], undefined, "2026-12-07", member);
    expect(got && titles(got.latest)).toEqual(["discover", "covers"]);
  });

  it("운영진·보기 전용에게는 운영진 항목까지 (목록 순서 그대로)", () => {
    const got = pickNews([yes24], undefined, "2026-12-07", staff);
    expect(got && titles(got.latest)).toEqual(["discover", "covers", "orders"]);
  });

  it("이미 본 묶음은 띄우지 않는다", () => {
    expect(pickNews([yes24], "2026-12-07-yes24", "2026-12-08", member)).toBeNull();
  });

  it("더 나중 소식을 봤으면 지난 묶음도 띄우지 않는다", () => {
    expect(pickNews(list, "2026-12-07-yes24", "2026-12-08", staff)).toBeNull();
  });

  it("소식 날짜부터 30일까지만 띄운다 (새 멤버·쿠키를 지운 사람)", () => {
    expect(pickNews([yes24], undefined, "2027-01-06", member)).not.toBeNull();
    expect(pickNews([yes24], undefined, "2027-01-07", member)).toBeNull();
  });

  it("배포일 전에는 띄우지 않는다", () => {
    expect(pickNews([yes24], undefined, "2026-12-06", member)).toBeNull();
  });

  it("기능이 꺼져 있으면 그 묶음은 빠진다", () => {
    expect(pickNews([yes24], undefined, "2026-12-07", { staff: true, enabled: { yes24: false } })).toBeNull();
  });

  it("항목에 needs가 있으면 그 기능이 꺼졌을 때 그 항목만 빠진다", () => {
    const best: News = { id: "2026-12-08-club-best", date: "2026-12-08", items: [item("all", "best"), { ...item("all", "club-tab"), needs: "yes24" }] };
    expect(titles(pickNews([best], undefined, "2026-12-08", member)!.latest)).toEqual(["best", "club-tab"]);
    expect(titles(pickNews([best], undefined, "2026-12-08", { staff: false, enabled: { yes24: false } })!.latest)).toEqual(["best"]);
  });

  it("내 항목이 없는 묶음은 세지 않는다 (운영진 기능만 바뀐 소식은 멤버에게 안 뜬다)", () => {
    expect(pickNews([photos], undefined, "2026-11-20", member)).toBeNull();
    const got = pickNews([penalties, photos], undefined, "2026-11-20", member);
    expect(got?.latest.id).toBe("2026-11-18-penalties");
    expect(got?.older).toEqual([]);
  });

  it("안 본 묶음이 여럿이면 가장 최근 것을 펼치고 나머지는 지난 소식으로 (목록 순서와 상관없이)", () => {
    const got = pickNews([photos, yes24, penalties], undefined, "2026-12-07", staff);
    expect(got?.latest.id).toBe("2026-12-07-yes24");
    expect(got?.older.map((n) => n.id)).toEqual(["2026-11-18-penalties", "2026-11-16-photos"]);
  });

  it("중간까지 본 사람에게는 그 뒤 묶음만", () => {
    const got = pickNews(list, "2026-11-16-photos", "2026-12-07", staff);
    expect(got?.latest.id).toBe("2026-12-07-yes24");
    expect(got?.older.map((n) => n.id)).toEqual(["2026-11-18-penalties"]);
  });
});

describe("newMarks", () => {
  it("소식 날짜부터 14일 동안 붙인다 (본 기록과 상관없이)", () => {
    expect(newMarks([yes24], "2026-12-07", member)).toEqual(["/requests", "/admin/orders"]);
    expect(newMarks([yes24], "2026-12-21", member)).toEqual(["/requests", "/admin/orders"]);
    expect(newMarks([yes24], "2026-12-22", member)).toEqual([]);
    expect(newMarks([yes24], "2026-12-06", member)).toEqual([]);
  });

  it("기능이 꺼져 있거나 내 항목이 없는 묶음은 붙이지 않는다", () => {
    expect(newMarks([yes24], "2026-12-07", { staff: true, enabled: { yes24: false } })).toEqual([]);
    expect(newMarks([photos], "2026-11-16", member)).toEqual([]);
    expect(newMarks([photos], "2026-11-16", staff)).toEqual(["/admin/photos"]);
  });

  it("겹치는 주소는 한 번만", () => {
    const again: News = { ...penalties, id: "2026-12-08-more", date: "2026-12-08", marks: ["/requests"] };
    expect(newMarks([again, yes24], "2026-12-08", member)).toEqual(["/requests", "/admin/orders"]);
  });
});

describe("NEWS (실제 소식 목록)", () => {
  it("id는 날짜로 시작하고 그 날짜가 date와 같다", () => {
    for (const n of NEWS) {
      expect(parseSeen(n.id)).toBe(n.id);
      expect(n.id.startsWith(`${n.date}-`)).toBe(true);
    }
  });

  it("최근 묶음이 위, id가 겹치지 않는다", () => {
    const ids = NEWS.map((n) => n.id);
    expect(ids).toEqual([...ids].sort().reverse());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("항목 링크와 NEW 주소는 사이트 안 주소", () => {
    for (const n of NEWS) {
      for (const it of n.items) expect(it.href).toMatch(/^\/[a-z]/);
      for (const m of n.marks ?? []) expect(m).toMatch(/^\/[a-z]/);
    }
  });

  it("12/8 동아리 베스트 소식: 결산 · 동아리 베스트 · 우리 동아리 탭(yes24가 켜져 있을 때), 목차 NEW는 동아리 베스트", () => {
    const got = pickNews(NEWS, undefined, "2026-12-08", member);
    expect(got?.latest.id).toBe("2026-12-08-club-best");
    expect(got?.latest.items.map((it) => it.href)).toEqual(["/best/2026", "/best", "/requests/discover?tab=club"]);
    expect(pickNews(NEWS, undefined, "2026-12-08", { staff: false, enabled: { yes24: false } })?.latest.items.map((it) => it.href)).toEqual(["/best/2026", "/best"]);
    expect(newMarks(NEWS, "2026-12-08", member)).toContain("/best");
  });

  it("12/9 베스트셀러 기간 소식: yes24가 켜져 있을 때만, 일간 베스트셀러로 바로 · 목차 NEW는 뭐 읽지?", () => {
    const got = pickNews(NEWS, undefined, "2026-12-09", member);
    expect(got?.latest.id).toBe("2026-12-09-best-span");
    expect(got?.latest.items.map((it) => it.href)).toEqual(["/requests/discover?tab=best&span=day"]);
    expect(pickNews(NEWS, "2026-12-08-club-best", "2026-12-09", { staff: false, enabled: { yes24: false } })).toBeNull();
    expect(newMarks(NEWS, "2026-12-09", member)).toContain("/requests/discover");
  });

  it("12/7 yes24 소식: 멤버 2개, 운영진·보기 전용 4개", () => {
    expect(pickNews(NEWS, undefined, "2026-12-07", member)?.latest.items).toHaveLength(2);
    expect(pickNews(NEWS, undefined, "2026-12-07", staff)?.latest.items).toHaveLength(4);
  });
});
