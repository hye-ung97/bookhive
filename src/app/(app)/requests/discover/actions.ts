"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireMe } from "@/lib/auth";
import { yes24Item } from "@/lib/books/yes24";
import { BUYABLE_STATUS, shortAuthor, yes24ProductUrl } from "@/lib/books/yes24-book";
import { saveYes24Book } from "@/lib/books/yes24-cache";
import { clubDataChanged } from "@/lib/club-cache";
import { toUserMessage } from "@/lib/errors";
import { won } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { notifyNewRequest } from "@/lib/treasurer-notices";

export type DiscoverResult =
  | { ok: true; title: string; remaining: number }
  | { ok: false; message: string; /** yes24 가격이 바뀌었으면 지금 가격 */ price?: number };

/**
 * 뭐 읽지? 확인창의 [요청하기]: yes24에서 지금 판매가·ISBN을 다시 받아 구매 요청 폼과 같은 create_request로 요청을 만든다.
 * 금액은 yes24 판매가 그대로. 확인창에 보인 금액(shownPrice)과 달라졌으면 요청하지 않고 새 금액을 돌려준다.
 * ISBN·검증 여부는 지금처럼 서버가 쓴 조회 캐시(store_lookups)로만 정해진다
 */
export async function requestYes24Book(input: { itemId: number; cycleId: string; shownPrice: number; idem: string }): Promise<DiscoverResult> {
  const me = await requireMe();
  if (me.isViewer) return { ok: false, message: "보기 전용은 책을 요청할 수 없어요." };
  if (!Number.isSafeInteger(input.itemId) || input.itemId <= 0) return { ok: false, message: "책 정보를 확인해 주세요. 새로고침해 주세요." };

  let book;
  try {
    book = await yes24Item({ itemId: input.itemId });
  } catch {
    return { ok: false, message: "yes24에서 책 정보를 받지 못했어요. 잠시 후 다시 눌러 주세요." };
  }
  if (!book || !book.isbn) return { ok: false, message: "yes24에서 이 책을 찾지 못했어요. 링크를 붙여서 요청해 주세요." };
  if (book.adult || !BUYABLE_STATUS.has(book.status)) {
    return { ok: false, message: `yes24에서 ${book.status || "판매하지 않는"} 상태라 요청할 수 없어요.` };
  }
  if (book.price !== input.shownPrice) {
    return {
      ok: false,
      price: book.price,
      message: `yes24 가격이 ${won(input.shownPrice)}원에서 ${won(book.price)}원으로 바뀌었어요. 금액을 확인하고 다시 눌러 주세요.`,
    };
  }

  const url = yes24ProductUrl(book.itemId);
  const author = shortAuthor(book.author) || null;
  await saveYes24Book(book);
  const { error: lookupError } = await createAdminClient().from("store_lookups").upsert({
    url, store: "yes24", isbn: book.isbn, title: book.title, author, store_price: book.price, fetched_at: new Date().toISOString(),
  });
  if (lookupError) console.warn("[discover] store_lookups failed", lookupError.message);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_request", {
    p_cycle_id: input.cycleId,
    p_title: book.title,
    p_author: author,
    p_price: book.price,
    p_store: "yes24",
    p_url: url,
    p_idem: input.idem || null,
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  const created = data as { id: string; remaining: number; duplicate?: boolean };
  if (!created.duplicate) after(() => notifyNewRequest(created.id)); // 총무 DM은 응답을 보낸 뒤에
  clubDataChanged();
  revalidatePath("/", "layout");
  return { ok: true, title: book.title, remaining: created.remaining };
}
