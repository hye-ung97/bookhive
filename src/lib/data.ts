import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { STORE_NAME, type Store } from "./books/parse-store-url";
import { clubIndex, groupBooks, type BestData, type ClubMark } from "./club-best";
import { CLUB_TAG } from "./club-cache";
import { roundKey } from "./format";
import type { PenaltyRow } from "./penalties";
import { withThumbs, type ReceiptView } from "./receipts";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import type { Budget, Cycle, RequestRow } from "./types";

const CYCLE_COLUMNS = "id, month, status, budget_per_person, budget_note, request_deadline, journal_deadline, plan_url, report_url";
const REQUEST_COLUMNS =
  "id, cycle_id, member_id, member_name, title, author, isbn, price, store, url, verified, looked_up_price, bundle_id, purchase_store, expected_arrival, status, created_at";

/** 최신 회차가 앞. 한 요청 안에서는 한 번만 읽는다 (화면과 그 안의 함수가 같이 불러도) */
export const listCycles = cache(async (): Promise<Cycle[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("cycles").select(CYCLE_COLUMNS).order("month", { ascending: false });
  if (error) throw error;
  return data as Cycle[];
});

export const findByKey = (cycles: Cycle[], key: string | undefined) =>
  key ? cycles.find((c) => roundKey(c.month) === key) : undefined;

/** 요청 받는 중인 회차 (빠른 달부터). 접수 기간이 겹치면 2개 이상일 수 있다 */
export const openCycles = (cycles: Cycle[]) =>
  cycles.filter((c) => c.status === "requesting").sort((a, b) => a.month.localeCompare(b.month));

/**
 * 읽는 중인 회차 (빠른 달부터). 다음 달 회차의 요청을 마감하면(→ 읽는 중) 이번 달 회차를 마감할 때까지
 * 둘이 겹친다 (예: 12월 요청 마감 11/13 ~ 11월 일지 마감 11/23)
 */
export const readingCycles = (cycles: Cycle[]) =>
  cycles.filter((c) => c.status === "reading").sort((a, b) => a.month.localeCompare(b.month));

/** 읽는 중인 회차 중 가장 이른 것: 회차를 하나만 골라 여는 화면의 기본값 */
export const readingCycle = (cycles: Cycle[]) => readingCycles(cycles)[0];

/** 내 회차별 예산 (RLS로 본인 행만 보인다) */
export async function myBudgets(memberId: string): Promise<Map<string, Budget>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("v_participant_budget").select("*").eq("member_id", memberId);
  if (error) throw error;
  return new Map((data as Budget[]).map((b) => [b.cycle_id, b]));
}

/** 회차의 요청 목록 (취소 제외, 먼저 들어온 순) */
export async function requestsForCycle(cycleId: string, memberId?: string): Promise<RequestRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("v_requests")
    .select(REQUEST_COLUMNS)
    .eq("cycle_id", cycleId)
    .neq("status", "cancelled")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true }); // 같은 시각에 들어온 요청도 순서가 바뀌지 않게
  if (memberId) query = query.eq("member_id", memberId);
  const { data, error } = await query;
  if (error) throw error;
  return data as RequestRow[];
}

export async function getMyRequest(id: string, memberId: string): Promise<RequestRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("v_requests")
    .select(REQUEST_COLUMNS)
    .eq("id", id)
    .eq("member_id", memberId)
    .maybeSingle();
  return (data as RequestRow | null) ?? null;
}

/** 활동 멤버 수 (보기 전용은 회차에 참가하지 않아 뺀다) */
export async function activeMemberCount(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("members")
    .select("id", { count: "exact", head: true })
    .eq("status", "active")
    .neq("role", "viewer");
  return count ?? 0;
}

/**
 * 활동 중인 멤버 이름 (멤버 목록은 이름까지 모두에게 공개라 RPC 없이 읽는다).
 * 보기 전용은 요청·일지·벌점 대상이 아니라 활동 명단(요청 안 한 사람, 벌점 현황)에서 뺀다
 */
export async function activeMembers(): Promise<Participant[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("members").select("id, name").eq("status", "active").neq("role", "viewer");
  if (error) throw error;
  return (data ?? []).map((m) => ({ member_id: m.id as string, name: m.name as string }));
}

export type MemberBudgetRow = Budget & { name: string; role_title: string | null };

/** 관리자: 회차 참가자 전원의 예산 (관리자는 RLS로 모든 행이 보인다) */
export async function cycleBudgets(cycleId: string): Promise<MemberBudgetRow[]> {
  const supabase = await createClient();
  const [{ data: budgets, error }, { data: members }] = await Promise.all([
    supabase.from("v_participant_budget").select("*").eq("cycle_id", cycleId),
    supabase.from("members").select("id, name, role_title"),
  ]);
  if (error) throw error;
  const byId = new Map((members ?? []).map((m) => [m.id as string, m]));
  return (budgets as Budget[])
    .map((b) => ({ ...b, name: byId.get(b.member_id)?.name ?? "?", role_title: byId.get(b.member_id)?.role_title ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

// ───────── 4단계: 일지 ─────────

export type JournalRow = {
  id: string;
  cycle_id: string;
  member_id: string;
  purchase_request_id: string | null;
  body: string;
  legacy_book_title: string | null;
  created_at: string;
  updated_at: string;
};

// ai_assisted는 멤버에게 컬럼 권한이 없다 (AI 사용 여부는 내부 기록)
const JOURNAL_COLUMNS = "id, cycle_id, member_id, purchase_request_id, body, legacy_book_title, created_at, updated_at";

/** 내 일지. cycleId를 주면 그 회차만 */
export async function myJournals(memberId: string, cycleId?: string): Promise<JournalRow[]> {
  const supabase = await createClient();
  let query = supabase.from("journals").select(JOURNAL_COLUMNS).eq("member_id", memberId);
  if (cycleId) query = query.eq("cycle_id", cycleId);
  const { data, error } = await query;
  if (error) throw error;
  return data as JournalRow[];
}

/**
 * isbn: 일지의 책 ISBN. 표지를 찾는 데 쓴다. 구매 요청의 ISBN, 없으면 시트에서 옮긴 일지에 따로 찾아 둔 ISBN(legacy_isbn).
 * 둘 다 없으면 null
 */
export type SharedJournal = JournalRow & { name: string; book: string | null; isbn: string | null };

/** 모두의 일지: 회차의 일지 전부 (멤버 모두에게 공개). 제출 순 */
export async function cycleJournals(cycleId: string): Promise<SharedJournal[]> {
  const supabase = await createClient();
  const [{ data, error }, { data: members }, { data: requests }] = await Promise.all([
    supabase.from("journals").select(`${JOURNAL_COLUMNS}, legacy_isbn`).eq("cycle_id", cycleId).order("created_at").order("id"),
    supabase.from("members").select("id, name"),
    supabase.from("purchase_requests").select("id, title, isbn").eq("cycle_id", cycleId),
  ]);
  if (error) throw error;
  const names = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));
  const books = new Map((requests ?? []).map((r) => [r.id as string, r as { title: string; isbn: string | null }]));
  return (data as (JournalRow & { legacy_isbn: string | null })[]).map(({ legacy_isbn, ...j }) => {
    const r = books.get(j.purchase_request_id ?? "");
    return { ...j, name: names.get(j.member_id) ?? "?", book: r?.title ?? j.legacy_book_title, isbn: r?.isbn ?? legacy_isbn ?? null };
  });
}

export type Participant = { member_id: string; name: string };

/**
 * 관리자: 회차 참가자 중 지금 활동 중인 멤버 (마감 알림과 같은 기준. 관리자는 RLS로 모든 행이 보인다).
 * 탈퇴해도 참가자 행은 남으므로 members.status로 거른다
 */
export async function cycleParticipants(cycleId: string): Promise<Participant[]> {
  const supabase = await createClient();
  const [{ data, error }, { data: members }] = await Promise.all([
    supabase.from("cycle_participants").select("member_id").eq("cycle_id", cycleId),
    supabase.from("members").select("id, name").eq("status", "active"),
  ]);
  if (error) throw error;
  const active = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));
  return (data ?? []).flatMap((p) => {
    const name = active.get(p.member_id as string);
    return name ? [{ member_id: p.member_id as string, name }] : [];
  });
}

/**
 * 모두의 일지 "아직 안 쓴 사람": 활동 중인 참가자 중 책을 신청했는데 일지가 없는 사람 (마감 알림과 같은 기준). 이름 가나다순.
 * 참가자 명단은 RLS로 본인 행만 보이므로 이름만 돌려주는 RPC로 읽는다. 곁들이는 정보라 실패해도 화면은 그린다
 */
export async function journalPending(cycleId: string): Promise<Participant[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("journal_pending", { p_cycle_id: cycleId });
  if (error) {
    console.warn("[journal-pending] failed", error.message);
    return [];
  }
  return (data as Participant[]).sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/** 동아리 제출 현황: 책을 신청한 사람 중 일지를 낸 사람 수 */
export async function journalProgress(cycleId: string): Promise<{ writers: number; submitted: number }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("journal_progress", { p_cycle_id: cycleId }).maybeSingle<{ writers: number; submitted: number }>();
  return data ?? { writers: 0, submitted: 0 };
}

/** 내 기록: 모든 회차의 내 요청 (취소 제외) */
export async function myRequestsAll(memberId: string): Promise<RequestRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_requests")
    .select(REQUEST_COLUMNS)
    .eq("member_id", memberId)
    .neq("status", "cancelled")
    .order("created_at")
    .order("id");
  if (error) throw error;
  return data as RequestRow[];
}

// ───────── 동아리 베스트 (계산은 club-best.ts) ─────────

const PAGE_ROWS = 1000; // supabase/config.toml max_rows: 한 번에 이만큼만 온다

/** 한 쪽씩 끝까지 읽는다 (요청·일지는 해마다 쌓여 1천 줄을 넘는다) */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE_ROWS) return out;
  }
}

type Db = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createAdminClient>;

/** 동아리 베스트 기록 읽기: 취소 안 된 요청(지금 요청 받는 회차 포함)·일지·멤버. 회차 달은 바뀌지 않아 id → 달만 쓴다 */
async function readClubBest(db: Db): Promise<BestData> {
  const [{ data: cycles, error: cycleError }, { data: members, error }, requests, journals] = await Promise.all([
    db.from("cycles").select("id, month"),
    db.from("members").select("id, name, status"),
    readAll<{ id: string; cycle_id: string; member_id: string; title: string; author: string | null; isbn: string | null; created_at: string }>((from, to) =>
      db.from("purchase_requests").select("id, cycle_id, member_id, title, author, isbn, created_at").is("cancelled_at", null)
        .order("created_at").order("id").range(from, to),
    ),
    readAll<{ id: string; cycle_id: string; member_id: string; purchase_request_id: string | null; legacy_isbn: string | null; legacy_book_title: string | null }>((from, to) =>
      db.from("journals").select("id, cycle_id, member_id, purchase_request_id, legacy_isbn, legacy_book_title")
        .order("created_at").order("id").range(from, to),
    ),
  ]);
  if (cycleError) throw cycleError;
  if (error) throw error;
  const monthOf = new Map((cycles ?? []).map((c) => [c.id as string, c.month as string]));
  return {
    members: (members ?? []).map((m) => ({ id: m.id as string, name: m.name as string, left: m.status === "left" })),
    requests: requests.flatMap((r) => {
      const month = monthOf.get(r.cycle_id);
      return month
        ? [{ id: r.id, cycleId: r.cycle_id, month, memberId: r.member_id, title: r.title, author: r.author, isbn: r.isbn, createdAt: r.created_at }]
        : [];
    }),
    journals: journals.flatMap((j) => {
      const month = monthOf.get(j.cycle_id);
      return month
        ? [{ id: j.id, cycleId: j.cycle_id, month, memberId: j.member_id, requestId: j.purchase_request_id, legacyIsbn: j.legacy_isbn, legacyTitle: j.legacy_book_title }]
        : [];
    }),
  };
}

/**
 * 요청 사이에 나눠 쓰는 동아리 기록 (뭐 읽지?·요청 폼 검색·동아리 베스트·결산이 화면마다 전부 읽지 않게).
 * 이 행들은 RLS로 멤버 모두에게 같은 내용이 공개라(누가 읽어도 같다) secret key로 한 번 읽어 공유한다. 화면·API가 먼저 멤버인지 확인한다.
 * 요청·일지·멤버가 바뀌는 서버 액션이 CLUB_TAG를 비우고(club-cache.ts), 놓친 길(시트 옮기기 스크립트 등)은 5분 뒤 새로 읽는다.
 * 지금 크기는 해마다 수백 KB. Vercel 데이터 캐시 한 칸(2MB)을 넘으면 캐시되지 않고 매번 읽을 뿐 화면은 같다
 */
const cachedClubBest = unstable_cache(() => readClubBest(createAdminClient()), ["club-best-data-v1"], { tags: [CLUB_TAG], revalidate: 300 });

/**
 * 동아리 베스트에 쓰는 기록 전부 + 회차 목록 (회차 상태는 자주 바뀌어 캐시하지 않고 이번 요청에서 새로).
 * 일지 본문은 한 줄로 보여 줄 것만 journalBodies로. secret key가 없는 환경이면 지금처럼 로그인 사용자 권한으로 바로 읽는다
 */
export async function clubBestData(): Promise<{ cycles: Cycle[]; data: BestData }> {
  const [cycles, data] = await Promise.all([
    listCycles(),
    process.env.SUPABASE_SECRET_KEY ? cachedClubBest() : createClient().then(readClubBest),
  ]);
  return { cycles, data };
}

/**
 * yes24 책 → 동아리 기록 찾기 (뭐 읽지? 추천 목록·검색 카드, 요청 폼 검색 목록의 "동아리 N명 · 내가 샀어요").
 * 곁들이는 정보라 기록을 못 읽으면 null (카드는 지금처럼 그대로)
 */
export async function clubLookup(meId: string): Promise<((book: { isbn: string | null; title: string; author: string | null }) => ClubMark | null) | null> {
  try {
    const { data } = await clubBestData();
    return clubIndex(groupBooks(data), meId);
  } catch (e) {
    console.warn("[club] lookup failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** 일지 본문 (동아리 베스트의 '일지에서 한 줄'). 곁들이는 정보라 실패하면 빈 값 */
export async function journalBodies(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("journals").select("id, body").in("id", ids);
  if (error) console.warn("[club-best] journal bodies failed", error.message);
  return new Map((data ?? []).map((j) => [j.id as string, j.body as string]));
}

/** 회차들의 취소 안 된 요청 권수 (내 기록 맨 위 결산 줄의 "올해 우리는 N권") */
export async function requestCount(cycleIds: string[]): Promise<number> {
  if (!cycleIds.length) return 0;
  const supabase = await createClient();
  const { count } = await supabase.from("purchase_requests").select("id", { count: "exact", head: true }).in("cycle_id", cycleIds).is("cancelled_at", null);
  return count ?? 0;
}

/** 내 커피 묶음 (본인 행만 보인다) */
export async function myCoffee(memberId: string): Promise<{ cycle_id: string; title: string; status: string; amount: number }[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("coffee_plan_members")
    .select("amount, coffee_plans!inner(cycle_id, title, status)")
    .eq("member_id", memberId);
  return (data ?? [])
    .map((r) => ({ amount: r.amount as number, plan: r.coffee_plans as unknown as { cycle_id: string; title: string; status: string } }))
    .filter((r) => r.plan.status !== "cancelled")
    .map((r) => ({ cycle_id: r.plan.cycle_id, title: r.plan.title, status: r.plan.status, amount: r.amount }));
}

// ───────── 2단계: 주문 묶음·커피 (관리자 화면) ─────────

export type BundleRow = {
  id: string;
  cycle_id: string;
  store: "yes24" | "kyobo" | "other";
  status: "cart" | "ordered" | "delivered";
  paid_amount: number | null;
  ordered_at: string | null;
  expected_arrival: string | null;
  delivered_at: string | null;
  note: string | null;
  seq: number;
  item_count: number;
  request_total: number;
  /** 시트에서 옮긴 지출 (요청과 연결 안 됨) */
  is_legacy: boolean;
};

export type NoticeRow = { bundle_id: string; kind: string; status: string; sent_at: string | null; attachments: number; error: string | null };

export type BundleView = BundleRow & { items: RequestRow[]; receipts: ReceiptView[]; notices: NoticeRow[] };

export async function bundlesForCycle(cycleId: string): Promise<BundleView[]> {
  const supabase = await createClient();
  const { data: bundles, error } = await supabase.from("v_bundles").select("*").eq("cycle_id", cycleId).order("created_at");
  if (error) throw error;
  const ids = (bundles as BundleRow[]).map((b) => b.id);
  if (!ids.length) return [];
  const [{ data: items }, { data: receipts }, { data: notices }] = await Promise.all([
    supabase.from("v_requests").select(REQUEST_COLUMNS).in("bundle_id", ids).order("created_at").order("id"),
    supabase.from("receipts").select("id, bundle_id, coffee_plan_id, file_name, mime, size_bytes, external_ref, created_at, storage_path").in("bundle_id", ids).order("created_at"),
    supabase.from("notification_logs").select("bundle_id, kind, status, sent_at, attachments, error").in("bundle_id", ids),
  ]);
  const views = await withThumbs(receipts ?? []);
  return (bundles as BundleRow[]).map((b) => ({
    ...b,
    items: ((items ?? []) as RequestRow[]).filter((r) => r.bundle_id === b.id),
    receipts: views.filter((r) => r.bundle_id === b.id),
    notices: ((notices ?? []) as NoticeRow[]).filter((n) => n.bundle_id === b.id),
  }));
}

/** 아직 묶음에 담기지 않은 요청 */
export async function unassignedRequests(cycleId: string): Promise<RequestRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_requests")
    .select(REQUEST_COLUMNS)
    .eq("cycle_id", cycleId)
    .is("bundle_id", null)
    .eq("status", "requested")
    .order("created_at")
    .order("id");
  if (error) throw error;
  return data as RequestRow[];
}

export type CoffeePlanView = {
  id: string;
  title: string;
  memo: string | null;
  status: "planned" | "used" | "cancelled";
  spent_amount: number | null;
  used_at: string | null;
  members: { member_id: string; name: string; amount: number }[];
  total: number;
  receipts: ReceiptView[];
};

export async function coffeePlans(cycleId: string): Promise<CoffeePlanView[]> {
  const supabase = await createClient();
  const { data: plans, error } = await supabase
    .from("coffee_plans")
    .select("id, title, memo, status, spent_amount, used_at, created_at")
    .eq("cycle_id", cycleId)
    .neq("status", "cancelled")
    .order("created_at");
  if (error) throw error;
  const ids = (plans ?? []).map((p) => p.id as string);
  if (!ids.length) return [];
  const [{ data: rows }, { data: members }, { data: receipts }] = await Promise.all([
    supabase.from("coffee_plan_members").select("plan_id, member_id, amount").in("plan_id", ids),
    supabase.from("members").select("id, name"),
    supabase.from("receipts").select("id, bundle_id, coffee_plan_id, file_name, mime, size_bytes, external_ref, created_at, storage_path").in("coffee_plan_id", ids).order("created_at"),
  ]);
  const names = new Map((members ?? []).map((m) => [m.id as string, m.name as string]));
  const views = await withThumbs(receipts ?? []);
  return (plans ?? []).map((p) => {
    const list = (rows ?? [])
      .filter((r) => r.plan_id === p.id)
      .map((r) => ({ member_id: r.member_id as string, name: names.get(r.member_id) ?? "?", amount: r.amount as number }));
    return {
      id: p.id, title: p.title, memo: p.memo, status: p.status, spent_amount: p.spent_amount, used_at: p.used_at,
      members: list, total: list.reduce((a, m) => a + m.amount, 0), receipts: views.filter((r) => r.coffee_plan_id === p.id),
    };
  });
}

export type CycleWarnings = { unrequested: number; unassigned: number; photoWaiting: number; undelivered: number; plannedCoffee: number };

/** 단계를 넘길 때 확인창에 띄울 남은 일 */
export async function cycleWarnings(cycleId: string): Promise<CycleWarnings> {
  const supabase = await createClient();
  const [budgets, requests, bundles, coffee, checks] = await Promise.all([
    supabase.from("v_participant_budget").select("request_count").eq("cycle_id", cycleId),
    // 시트에서 옮긴 요청(legacy_ref)은 시트에서 이미 주문·배송된 것이라 묶음 대상이 아니다 (회차 마감 때 취소 대상도 아님)
    supabase.from("purchase_requests").select("id, member_id").eq("cycle_id", cycleId).is("cancelled_at", null).is("bundle_id", null)
      .is("legacy_status", null).is("legacy_ref", null),
    supabase.from("order_bundles").select("id, status").eq("cycle_id", cycleId),
    supabase.from("coffee_plans").select("id").eq("cycle_id", cycleId).eq("status", "planned"),
    photoChecks(cycleId),
  ]);
  const open = requests.data ?? [];
  const waiting = open.filter((r) => !checks.get(r.member_id as string)?.checked_at).length;
  return {
    unrequested: (budgets.data ?? []).filter((b) => b.request_count === 0).length,
    unassigned: open.length - waiting,
    photoWaiting: waiting,
    undelivered: (bundles.data ?? []).filter((b) => b.status !== "delivered").length,
    plannedCoffee: (coffee.data ?? []).length,
  };
}

// ───────── 활동 사진: 체크한 사람의 요청만 묶음에 담는다 ─────────

export type PhotoCheck = { checked_at: string | null; checked_by: string | null };

/** 관리자: 회차 참가자별 사진 체크 (관리자는 RLS로 모든 행이 보인다) */
export async function photoChecks(cycleId: string): Promise<Map<string, PhotoCheck>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cycle_participants")
    .select("member_id, photo_checked_at, photo_checked_by")
    .eq("cycle_id", cycleId);
  if (error) throw error;
  return new Map(
    (data ?? []).map((p) => [p.member_id as string, { checked_at: p.photo_checked_at as string | null, checked_by: p.photo_checked_by as string | null }]),
  );
}

/** 내가 사진 체크를 받은 회차 id (RLS로 본인 행만 보인다) */
export async function myPhotoCycles(memberId: string): Promise<Set<string>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cycle_participants")
    .select("cycle_id")
    .eq("member_id", memberId)
    .not("photo_checked_at", "is", null);
  if (error) throw error;
  return new Set((data ?? []).map((p) => p.cycle_id as string));
}

export type PhotoBook = { title: string; price: number; bundle: string; status: "cart" | "ordered" | "delivered" };

export type PhotoPerson = {
  member_id: string;
  name: string;
  role_title: string | null;
  left: boolean;
  checked_at: string | null;
  /** 체크한 운영진. 체크는 있는데 비어 있으면 이 기능 전에 요청을 마감한 회차 */
  checked_by_name: string | null;
  /** 묶음에 안 담긴 요청 (체크 전이면 "사진 대기") */
  waiting: { count: number; total: number };
  /** 이미 묶음에 든 책 (체크를 풀 때 확인창에 보여 준다) */
  bundled: PhotoBook[];
};

/**
 * 관리자 활동 사진 화면: 참가자 중 활동 중이거나 이 회차에 요청이 남은 사람. 이름 가나다순.
 * 탈퇴해도 참가자 행은 남으므로 요청이 없는 탈퇴 멤버는 뺀다
 */
export async function photoRoster(cycleId: string): Promise<PhotoPerson[]> {
  const supabase = await createClient();
  const [checks, { data: members, error }, requests, { data: bundles }] = await Promise.all([
    photoChecks(cycleId),
    supabase.from("members").select("id, name, role_title, status"),
    requestsForCycle(cycleId),
    supabase.from("v_bundles").select("id, store, seq, status").eq("cycle_id", cycleId),
  ]);
  if (error) throw error;
  const byId = new Map((members ?? []).map((m) => [m.id as string, m]));
  const bundleOf = new Map((bundles ?? []).map((b) => [b.id as string, b]));
  return [...checks.entries()]
    .map(([memberId, check]) => {
      const m = byId.get(memberId);
      const mine = requests.filter((r) => r.member_id === memberId);
      const open = mine.filter((r) => !r.bundle_id && r.status === "requested");
      const bundled = mine.flatMap((r) => {
        const b = r.bundle_id ? bundleOf.get(r.bundle_id) : undefined;
        if (!b) return [];
        return [{
          title: r.title,
          price: r.price,
          bundle: `${STORE_NAME[b.store as Store] ?? b.store} ${b.seq}차`,
          status: b.status as PhotoBook["status"],
        }];
      });
      return {
        member_id: memberId,
        name: (m?.name as string) ?? "?",
        role_title: (m?.role_title as string | null) ?? null,
        left: m?.status === "left",
        checked_at: check.checked_at,
        checked_by_name: check.checked_by ? ((byId.get(check.checked_by)?.name as string) ?? null) : null,
        waiting: { count: open.length, total: open.reduce((a, r) => a + r.price, 0) },
        bundled,
      };
    })
    .filter((p) => !p.left || p.waiting.count > 0 || p.bundled.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/** 관리자 목차의 "아직 N": 주문·배송·활동 사진이 처음 여는 회차에서 사진 체크 전인 활동 멤버 수 */
export async function photoPendingCount(): Promise<number> {
  const cycles = await listCycles();
  const cycle = openCycles(cycles)[0] ?? readingCycle(cycles);
  if (!cycle) return 0;
  const supabase = await createClient();
  const [checks, { data: members }] = await Promise.all([
    photoChecks(cycle.id),
    supabase.from("members").select("id").eq("status", "active"),
  ]);
  const active = new Set((members ?? []).map((m) => m.id as string));
  return [...checks.entries()].filter(([id, c]) => active.has(id) && !c.checked_at).length;
}

// ───────── 벌점 ─────────

/** 벌점 내역. 최근 순. memberId를 주면 그 사람 것만. 멤버는 RLS로 자기 것만, 운영진·보기 전용은 모두 보인다 */
export async function listPenalties(memberId?: string): Promise<PenaltyRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("penalties")
    .select("id, member_id, given_on, points, reason, created_at")
    .order("given_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (memberId) query = query.eq("member_id", memberId);
  const { data, error } = await query;
  if (error) throw error;
  return (data as PenaltyRow[]).map((p) => ({ ...p, points: Number(p.points) }));
}

// ───────── 멤버 관리 (관리자) ─────────

export type AdminMember = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member" | "viewer";
  role_title: string | null;
  status: "active" | "left";
  slack_user_id: string | null;
  /** 저장할 때 Slack에서 받은 이름 (예전에 이메일로 자동 연결된 ID는 다음 알림 때 채워진다) */
  slack_name: string | null;
  /** ID를 Slack에서 확인했는지. false인 ID는 "확인 전"(봇 설정 전에 형식만 보고 넣음) */
  slack_checked: boolean;
  signed_in: boolean;
  joined_on: string | null;
  left_on: string | null;
};

/** 이메일은 RLS로 본인만 보이므로 운영 화면용 DB 함수로 읽는다 (관리자·보기 전용) */
export async function adminMembers(): Promise<AdminMember[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_members");
  if (error) throw error;
  return data as AdminMember[];
}
