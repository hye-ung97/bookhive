import type { Metadata } from "next";
import Link from "next/link";
import { DdayChip, StatusBadge } from "@/components/badges";
import { Icon } from "@/components/icon";
import { ViewOnlyBar } from "@/components/view-only";
import { requireMe } from "@/lib/auth";
import { STORE_NAME, type Store } from "@/lib/books/parse-store-url";
import { yes24Enabled } from "@/lib/books/yes24";
import { getMyRequest, listCycles, myBudgets, myPhotoCycles, openCycles, readingCycle, requestsForCycle } from "@/lib/data";
import { kstToday, md, roundKey, roundLabel, won } from "@/lib/format";
import type { RequestRow } from "@/lib/types";
import { NEWS, newMarks } from "@/lib/whats-new";
import { DeleteRequest } from "./delete-request";
import { RequestForm, type Editing, type FormCycle } from "./request-form";

export const metadata: Metadata = { title: "구매 요청" };

/** photoWaiting: 이 회차 활동 사진을 아직 확인받지 않았다 → 묶음에 안 담긴 요청은 "사진 대기" */
function MyRequestItem({ r, editable, photoWaiting }: { r: RequestRow; editable: boolean; photoWaiting: boolean }) {
  const otherStore = r.purchase_store && r.purchase_store !== r.store;
  return (
    <li>
      <span className="t">{r.title}</span>
      <span className="p">{won(r.price)}원</span>
      <span className="m">
        <StatusBadge status={r.status} />
        <span>{STORE_NAME[r.store]}</span>
        {otherStore && <span>{STORE_NAME[r.purchase_store!]}에서 구매</span>}
        {r.status === "ordered" && r.expected_arrival && <span>도착 예정 {md(r.expected_arrival)}</span>}
        {r.status === "cart" && <span>장바구니에 담겨 바꿀 수 없어요 · 총무에게 문의</span>}
        {!r.verified && r.status === "requested" && <span className="mark warn">도서 확인 안 됨</span>}
        {photoWaiting && r.status === "requested" && <span className="mark warn">사진 대기</span>}
      </span>
      {editable && (
        <span className="acts">
          <Link className="btn btn-sm" href={`/requests?edit=${r.id}`}>수정</Link>
          <DeleteRequest id={r.id} title={r.title} price={r.price} />
        </span>
      )}
    </li>
  );
}

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ cycle?: string; edit?: string; saved?: string }> }) {
  const me = await requireMe();
  const sp = await searchParams;
  const today = kstToday();
  // 고치는 요청(?edit)도 회차를 기다릴 일이 없어 같이 받는다
  const [cycles, budgets, photoCycles, editRow] = await Promise.all([
    listCycles(),
    myBudgets(me.id),
    myPhotoCycles(me.id),
    sp.edit ? getMyRequest(sp.edit, me.id) : Promise.resolve(null),
  ]);
  const open = openCycles(cycles);
  const reading = readingCycle(cycles);

  const editing: Editing | null =
    editRow && editRow.status === "requested" && open.some((c) => c.id === editRow.cycle_id) && editRow.url
      ? { id: editRow.id, cycleId: editRow.cycle_id, title: editRow.title, price: editRow.price, url: editRow.url, store: editRow.store as Store }
      : null;

  const formCycles: FormCycle[] = open.map((c) => {
    const b = budgets.get(c.id);
    return {
      id: c.id,
      key: roundKey(c.month),
      label: roundLabel(c.month, today),
      deadline: c.request_deadline,
      budget: b?.budget ?? c.budget_per_person,
      used: b?.used ?? 0,
      reserved: b?.reserved ?? 0,
      participant: Boolean(b),
    };
  });
  const mine = await Promise.all(open.map((c) => requestsForCycle(c.id, me.id)));
  // 링크 칸 검색 목록의 "이미 요청" (취소 제외, 같은 ISBN = 같은 책: DB의 중복 기준과 같다)
  const requested = Object.fromEntries(open.map((c, i) => [c.id, mine[i].flatMap((r) => (r.isbn ? [r.isbn] : []))]));
  // 링크로 요청하기(아래 폼)는 그대로, yes24 추천에서 골라 요청하는 길을 하나 더. 새 기능 소식 뒤 2주 동안 NEW
  const discoverNew = newMarks(NEWS, today, { staff: me.isAdmin || me.isViewer, enabled: { yes24: yes24Enabled() } }).includes("/requests/discover");
  const discover = yes24Enabled() && (
    <Link className="btn" href="/requests/discover">
      <Icon name="book" />뭐 읽지? 추천 보기{discoverNew && <span className="new-tag">NEW</span>}
    </Link>
  );

  if (!open.length) {
    return (
      <>
        <div className="page-head"><h1 className="t-title">책 요청</h1>{discover}</div>
        <div className="empty">
          <strong>지금 요청을 받는 회차가 없어요</strong>
          <p>총무가 다음 회차를 열면 알려 드려요.</p>
        </div>
      </>
    );
  }

  const first = open[0];
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="t-title">책 요청</h1>
          {open.length === 1 && first.request_deadline && (
            <p className="page-sub">
              {roundLabel(first.month, today)} 요청 마감 <b>{md(first.request_deadline)}</b>
              <DdayChip date={first.request_deadline} today={today} />
            </p>
          )}
        </div>
        {discover}
      </div>
      <ViewOnlyBar />
      <p className="note">
        <Icon name="info" />
        <span>
          {reading ? `지금 읽는 ${roundLabel(reading.month, today)} 책이 아니라, ` : ""}
          <b>다음에 읽을 회차</b>의 책을 요청해요. 한 회차에 1인 {won(first.budget_per_person)}원까지예요.
        </span>
      </p>
      {sp.saved === "edit" && (
        <p className="note note-ok" role="status"><Icon name="checkc" /><span>요청을 수정했어요.</span></p>
      )}

      <div className="split">
        <RequestForm key={editing?.id ?? "new"} cycles={formCycles} initialCycleKey={sp.cycle} editing={editing} discover={Boolean(discover)} requested={requested} />
        <div className="rq-mine">
          {open.map((c, i) => {
            const b = budgets.get(c.id);
            const photoWaiting = !photoCycles.has(c.id);
            const waiting = photoWaiting && mine[i].some((r) => r.status === "requested");
            return (
              <section key={c.id} className="split-col" aria-labelledby={`mine-${c.id}`}>
                <div className="block-head">
                  <h2 className="t-heading" id={`mine-${c.id}`}>내 {roundLabel(c.month, today)} 요청 · {mine[i].length}권</h2>
                  {mine[i].length > 0 && <span>요청 → 장바구니 → 주문 → 배송</span>}
                </div>
                {waiting && (
                  <p className="note note-warn">
                    <Icon name="alert" />
                    <span><b>활동 사진이 아직 확인되지 않았어요.</b> 운영진이 사진을 확인하면 주문해요. 사진을 찍었다면 총무에게 알려 주세요.</span>
                  </p>
                )}
                {mine[i].length ? (
                  <ul className="req-list">
                    {mine[i].map((r) => (
                      <MyRequestItem key={r.id} r={r} editable={r.status === "requested"} photoWaiting={photoWaiting} />
                    ))}
                  </ul>
                ) : (
                  <div className="empty">
                    <strong>{me.isViewer ? "요청한 책이 없어요" : "아직 요청한 책이 없어요"}</strong>
                    {me.isViewer ? (
                      <p>보기 전용은 책을 요청하지 않아요.</p>
                    ) : (
                      <p><span className="rq-left">왼쪽</span><span className="rq-up">위</span>에서 첫 책을 요청해 보세요.</p>
                    )}
                  </div>
                )}
                <div className="sumline">
                  <span>합계{b && b.reserved > 0 ? ` (커피 예약 ${won(b.reserved)}원 포함)` : ""}</span>
                  <span>{won((b?.used ?? 0) + (b?.reserved ?? 0))} / {won(b?.budget ?? c.budget_per_person)}원</span>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
