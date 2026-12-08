import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { yes24Enabled, yes24Search } from "@/lib/books/yes24";
import { isListable, normalizeSearchQuery, toSearchBook, type BookSearchResponse } from "@/lib/books/yes24-book";
import { clubLookup } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

/** 링크 칸 아래 목록에 보여 줄 권수 (나머지는 뭐 읽지? 검색으로) */
const LIMIT = 5;

// 구매 요청 폼의 링크 칸에 제목·작가를 치면 호출. 로그인한 멤버만, yes24 국내도서 검색 첫 쪽에서 요청할 수 있는 책 5권.
// 줄마다 동아리 기록(동아리 N명 · 내가 요청한 회차)을 붙인다. 기록을 못 읽으면 club 없이 (목록은 그대로)
export async function GET(request: NextRequest) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (!yes24Enabled()) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 404 });
  const query = normalizeSearchQuery(request.nextUrl.searchParams.get("q"));
  if (!query) return NextResponse.json({ error: "EMPTY_QUERY" }, { status: 400 });

  const supabase = await createClient();
  try {
    const [{ items, total }, { data: cats }, lookup] = await Promise.all([
      yes24Search(query, "accuracy", 1),
      supabase.from("discover_categories").select("name"),
      clubLookup(me.id),
    ]);
    const seen = new Set<number>();
    const books = items
      .filter((b) => !seen.has(b.itemId) && seen.add(b.itemId) && isListable(b))
      .slice(0, LIMIT)
      .map((b) => ({ ...toSearchBook(b), club: lookup?.(b) ?? null }));
    const names = ((cats ?? []) as { name: string }[]).map((c) => c.name.trim());
    const body: BookSearchResponse = { total, items: books, allowed: names.length ? names : null };
    return NextResponse.json(body);
  } catch (e) {
    console.warn("[books/search] failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "UNAVAILABLE" }, { status: 503 });
  }
}
