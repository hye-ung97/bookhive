import { beforeEach, describe, expect, it, vi } from "vitest";

// books 표 대신 메모리 표, yes24 Open API 대신 책마다 걸리는 시간을 정할 수 있는 가짜
const db = new Map<string, Record<string, unknown>>();
const delays = new Map<string, number>();
const asked: string[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        in: async (_col: string, list: string[]) => ({ data: list.filter((i) => db.has(i)).map((i) => ({ ...db.get(i) })) }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        db.set(row.isbn as string, { ...db.get(row.isbn as string), ...row });
        return { error: null };
      },
    }),
  }),
}));

vi.mock("@/lib/books/yes24", () => ({
  yes24Enabled: () => true,
  yes24Item: async ({ isbn }: { isbn: string }) => {
    asked.push(isbn);
    await new Promise((r) => setTimeout(r, delays.get(isbn) ?? 0));
    const itemId = Number(isbn.slice(-6));
    return {
      itemId, title: isbn, author: "", publisher: "", isbn, listPrice: 10000, price: 9000, status: "판매중", adult: false,
      cover: `https://image.yes24.com/goods/${itemId}/L`, link: `https://www.yes24.com/product/goods/${itemId}`,
    };
  },
}));

const { yes24CoversWithin } = await import("@/lib/books/yes24-cache");

// 체크섬이 맞는 ISBN (normalizeIsbn을 통과해야 한다)
const SIDDHARTHA = "9788937460586";
const WHY_WORK = "9791130637037";
const OLIVE = "9791191824582";

beforeEach(() => {
  db.clear();
  delays.clear();
  asked.length = 0;
});

describe("yes24CoversWithin (모두의 일지 표지)", () => {
  it("저장된 책은 yes24에 묻지 않고, 처음 보는 책은 그 자리에서 받아 와 바로 보여 준다", async () => {
    db.set(SIDDHARTHA, {
      isbn: SIDDHARTHA, yes24_item_id: 257435, cover: "https://image.yes24.com/goods/257435/L",
      yes24_link: "https://www.yes24.com/product/goods/257435", yes24_price: 9000, item_status: "판매중", yes24_checked_at: "2020-01-01T00:00:00Z",
    });
    const { covers, rest } = await yes24CoversWithin([SIDDHARTHA, WHY_WORK, null], 1000);
    expect(asked).toEqual([WHY_WORK]);
    expect(rest).toBeNull();
    expect([...covers.keys()].sort()).toEqual([SIDDHARTHA, WHY_WORK].sort());
    expect(covers.get(WHY_WORK)?.link).toBe("https://www.yes24.com/product/goods/637037");
  });

  it("시간 안에 못 받으면 그때까지 저장된 책만 보여 주고, 나머지는 rest로 마저 채운다 (다시 묻지 않음)", async () => {
    delays.set(WHY_WORK, 10);
    delays.set(OLIVE, 200);
    const { covers, rest } = await yes24CoversWithin([WHY_WORK, OLIVE], 60);
    expect([...covers.keys()]).toEqual([WHY_WORK]);
    expect(rest).not.toBeNull();
    await rest;
    expect(db.get(OLIVE)?.yes24_item_id).toBe(824582);
    expect(asked.sort()).toEqual([WHY_WORK, OLIVE].sort());
  });

  it("yes24에 없다고 확인한 책은 하루 동안 다시 묻지 않는다", async () => {
    db.set(OLIVE, { isbn: OLIVE, yes24_item_id: null, cover: null, yes24_link: null, yes24_price: null, item_status: null, yes24_checked_at: new Date().toISOString() });
    const { covers, rest } = await yes24CoversWithin([OLIVE], 1000);
    expect(asked).toEqual([]);
    expect(covers.size).toBe(0);
    expect(rest).toBeNull();
  });
});
