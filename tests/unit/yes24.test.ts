import { describe, expect, it } from "vitest";
import { buyLink, looksLikeUrl } from "@/lib/books/parse-store-url";
import { cardState, coverAt, isListable, normalizeSearchQuery, priceNote, shortAuthor, statusWarning, toSearchBook, toYes24Book } from "@/lib/books/yes24-book";

// yes24 Open API 실제 응답(2026-12-07, 베스트셀러 소설/시/희곡)에서 가져온 항목
const raw = {
  itemId: 197068949, title: "가호", author: "무라카미 하루키 저/홍은주 역", publisher: "문학동네",
  isbn13: "9791141691370", shopPrice: 18500, salePrice: 16650, itemStatus: "판매중", adultYn: "N",
  cover: "https://image.yes24.com/goods/197068949/L", link: "https://www.yes24.com/product/goods/197068949", publishDate: "20261021",
};

describe("toYes24Book", () => {
  it("판매가·ISBN·표지·링크를 그대로", () => {
    expect(toYes24Book(raw)).toEqual({
      itemId: 197068949, title: "가호", author: "무라카미 하루키 저/홍은주 역", publisher: "문학동네", isbn: "9791141691370",
      listPrice: 18500, price: 16650, status: "판매중", adult: false,
      cover: "https://image.yes24.com/goods/197068949/L", link: "https://www.yes24.com/product/goods/197068949",
      year: "2026", category: null,
    });
  });

  it("상품 검색 응답의 분야(goodsSortNm)는 국내도서 바로 아래 이름만, 판매가는 소수점이 와도 숫자로", () => {
    // 상품 검색(goods/itemList) 실제 응답(2026-12-07) 모양
    expect(toYes24Book({ ...raw, goodsSortNm: "국내도서-소설/시/희곡", salePrice: 13500.0 })).toMatchObject({ category: "소설/시/희곡", price: 13500 });
    expect(toYes24Book({ ...raw, goodsSortNm: "국내도서-IT 모바일-컴퓨터수험서" }).category).toBe("IT 모바일");
    expect(toYes24Book({ ...raw, goodsSortNm: "" }).category).toBeNull();
    expect(toYes24Book({ ...raw, publishDate: null }).year).toBeNull();
  });

  it("ISBN 체크섬이 틀리면 null, 링크가 없으면 상품번호로 만든다", () => {
    const b = toYes24Book({ ...raw, isbn13: "9791141691371", link: null });
    expect(b.isbn).toBeNull();
    expect(b.link).toBe("https://www.yes24.com/product/goods/197068949");
  });
});

describe("isListable", () => {
  it.each([
    ["판매중", "N", true],
    ["예약판매", "N", true],
    ["품절", "N", false],
    ["절판", "N", false],
    ["판매중", "Y", false],
  ])("%s · 성인 %s → %s", (itemStatus, adultYn, ok) => {
    expect(isListable(toYes24Book({ ...raw, itemStatus, adultYn }))).toBe(ok);
  });
});

describe("shortAuthor", () => {
  it.each([
    ["무라카미 하루키 저/홍은주 역", "무라카미 하루키"],
    ["양귀자 저", "양귀자"],
    ["김채원,남의현,현호정 저", "김채원 외"],
    ["엘리너 파전 저/김진희 그림/이도우 역", "엘리너 파전"],
    ["", ""],
    [null, ""],
  ])("%s → %s", (input, out) => {
    expect(shortAuthor(input)).toBe(out);
  });
});

describe("coverAt", () => {
  it("yes24 표지 주소만 크기를 바꾼다", () => {
    expect(coverAt("https://image.yes24.com/goods/8759796/L", "M")).toBe("https://image.yes24.com/goods/8759796/M");
    expect(coverAt("https://example.com/a.jpg", "M")).toBe("https://example.com/a.jpg");
    expect(coverAt(null, "M")).toBeNull();
  });
});

describe("cardState (뭐 읽지? 카드)", () => {
  const cycle = { budget: 30000, remaining: 14880 };
  const base = { cycle, canRequest: true, requestedIsbns: new Set(["9788936434120"]) };

  it("남은 금액 안이면 요청할 수 있다 (경계 포함)", () => {
    expect(cardState({ isbn: null, price: 14880 }, base)).toEqual({ kind: "ok" });
  });
  it("남은 금액보다 비싸면 얼마나 넘는지", () => {
    expect(cardState({ isbn: null, price: 15120 }, base)).toEqual({ kind: "over", by: 240 });
  });
  it("한 권이 한도 자체를 넘으면 따로", () => {
    expect(cardState({ isbn: null, price: 33000 }, base)).toEqual({ kind: "over_limit", budget: 30000 });
  });
  it("이번 회차에 같은 ISBN으로 요청한 책은 이미 요청 (회차가 없거나 잠겨도)", () => {
    expect(cardState({ isbn: "9788936434120", price: 13500 }, base)).toEqual({ kind: "mine" });
    expect(cardState({ isbn: "9788936434120", price: 13500 }, { ...base, canRequest: false })).toEqual({ kind: "mine" });
  });
  it("검색 결과에서 운영진이 고른 분야 밖이면 잠그고, 분야를 모르거나 추천 목록이면 막지 않는다", () => {
    const allowed = { ...base, allowedCategories: new Set(["소설/시/희곡", "에세이"]) };
    expect(cardState({ isbn: null, price: 1000, category: "IT 모바일" }, allowed)).toEqual({ kind: "off_category", category: "IT 모바일" });
    expect(cardState({ isbn: null, price: 1000, category: "에세이" }, allowed)).toEqual({ kind: "ok" });
    expect(cardState({ isbn: null, price: 1000, category: null }, allowed)).toEqual({ kind: "ok" });
    expect(cardState({ isbn: null, price: 1000, category: "IT 모바일" }, base)).toEqual({ kind: "ok" });
    expect(cardState({ isbn: "9788936434120", price: 1000, category: "IT 모바일" }, allowed)).toEqual({ kind: "mine" });
  });
  it("지난 회차에 내가 산 책은 요청 버튼 대신 표시 (이번 회차 요청이 먼저, 회차가 없거나 잠겨도)", () => {
    expect(cardState({ isbn: null, price: 1000, boughtOn: "2025-11-01" }, base)).toEqual({ kind: "mine_before", month: "2025-11-01" });
    expect(cardState({ isbn: null, price: 99000, boughtOn: "2025-11-01" }, { ...base, cycle: null })).toEqual({ kind: "mine_before", month: "2025-11-01" });
    expect(cardState({ isbn: "9788936434120", price: 1000, boughtOn: "2025-11-01" }, base)).toEqual({ kind: "mine" });
    expect(cardState({ isbn: null, price: 1000, boughtOn: null }, base)).toEqual({ kind: "ok" });
  });
  it("요청 받는 회차가 없거나, 참가자가 아니거나 보기 전용이면 잠근다", () => {
    expect(cardState({ isbn: null, price: 1000 }, { ...base, cycle: null })).toEqual({ kind: "no_cycle" });
    expect(cardState({ isbn: null, price: 1000 }, { ...base, canRequest: false })).toEqual({ kind: "locked" });
  });
});

describe("normalizeSearchQuery (뭐 읽지? 검색어)", () => {
  it.each([
    ["  한강  ", "한강"],
    ["클레어   키건", "클레어 키건"],
    ["흰", "흰"],
    ["   ", ""],
    [null, ""],
    ["978-89-364-3412-0", "9788936434120"],
    ["89 364 3412 x", "893643412X"],
    ["2024 노벨문학상", "2024 노벨문학상"],
  ])("%s → %s", (input, out) => {
    expect(normalizeSearchQuery(input)).toBe(out);
  });
  it("100자까지만", () => {
    expect(normalizeSearchQuery("가".repeat(150))).toHaveLength(100);
  });
});

describe("looksLikeUrl (요청 폼 링크 칸: 링크 vs 검색어)", () => {
  it.each([
    ["https://www.yes24.com/product/goods/13137546", true],
    ["http://product.kyobobook.co.kr/detail/S000213447321", true],
    ["www.yes24.com/product/goods/1", true],
    ["m.yes24.com/goods/detail/1", true],
    ["yes24.com/product/goods/1", true],
    ["coupang.com/vp/products/1", true],
    ["  https://example.com  ", true],
    ["클레어 키건", false],
    ["흰", false],
    ["Node.js 교과서", false],
    ["Node.js", false],
    ["9788936434120", false],
    ["978-89-364-3412-0", false],
  ])("%s → %s", (input, out) => {
    expect(looksLikeUrl(input)).toBe(out);
  });
});

describe("toSearchBook (링크 칸 검색 목록)", () => {
  it("저자를 줄이고 저자·출판사 한 줄, 출간 연도·분야는 그대로", () => {
    expect(toSearchBook(toYes24Book({ ...raw, goodsSortNm: "국내도서-소설/시/희곡" }))).toEqual({
      itemId: 197068949, title: "가호", author: "무라카미 하루키", byline: "무라카미 하루키 · 문학동네", year: "2026",
      price: 16650, cover: "https://image.yes24.com/goods/197068949/L", isbn: "9791141691370",
      link: "https://www.yes24.com/product/goods/197068949", category: "소설/시/희곡",
    });
  });
});

describe("priceNote · statusWarning (주문·배송)", () => {
  const now = (price: number, status = "판매중", stale = false) => ({ price, status, checkedAt: "2026-12-07T05:20:00Z", stale });

  it("같으면 표시하지 않고, 다른 서점 요청이면 같아도 보여 준다", () => {
    expect(priceNote(15120, now(15120))).toBeNull();
    expect(priceNote(11700, now(11700), true)).toEqual({ tone: "muted", text: "yes24 11,700원 · 같아요" });
  });
  it("오르면 up, 내리면 down", () => {
    expect(priceNote(19800, now(20700))).toEqual({ tone: "up", text: "지금 20,700원 (+900)" });
    expect(priceNote(15750, now(15120))).toEqual({ tone: "down", text: "지금 15,120원 (−630)" });
    expect(priceNote(13500, now(13950), true)).toEqual({ tone: "up", text: "yes24 13,950원 (+450)" });
  });
  it("못 받아 온 값은 회색으로 마지막 값", () => {
    expect(priceNote(15120, now(15120, "판매중", true))).toEqual({ tone: "muted", text: "가격 확인 못 함 · 마지막 값 15,120원" });
  });
  it("값이 없으면 아무것도", () => {
    expect(priceNote(15120, null)).toBeNull();
  });
  it("판매중이 아니면 경고", () => {
    expect(statusWarning(now(1000, "품절"))).toBe("yes24 품절");
    expect(statusWarning(now(1000, "예약판매"))).toBe("yes24 예약판매");
    expect(statusWarning(now(1000))).toBeNull();
    expect(statusWarning(null)).toBeNull();
  });
});

describe("buyLink · yes24 상품 페이지", () => {
  const kyoboReq = { store: "kyobo" as const, url: "https://product.kyobobook.co.kr/detail/S000220209296", isbn: "9791193229484", title: "AI 에이전트 실행 세계 1" };

  it("교보 요청을 yes24에서 살 때 ISBN으로 찾은 yes24 상품 페이지가 있으면 검색 대신", () => {
    expect(buyLink({ ...kyoboReq, yes24Link: "https://www.yes24.com/product/goods/1" }, "yes24")).toEqual({
      href: "https://www.yes24.com/product/goods/1", kind: "product",
    });
  });
  it("못 찾았으면 지금처럼 검색", () => {
    expect(buyLink({ ...kyoboReq, yes24Link: null }, "yes24").kind).toBe("search");
  });
});
