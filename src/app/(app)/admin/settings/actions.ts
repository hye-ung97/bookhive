"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { yes24Categories } from "@/lib/books/yes24";
import { toUserMessage } from "@/lib/errors";
import { hasBlank } from "@/lib/notice-text";
import { sendNotice } from "@/lib/notify";
import { reminderFor, sendReminder, setReminderSkip } from "@/lib/reminders";
import { createClient } from "@/lib/supabase/server";
import type { CycleStatus } from "@/lib/types";

export type ActionState = { ok: boolean; message: string } | null;

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const dateOrNull = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function setCycleStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_cycle_status", {
    p_cycle_id: text(formData, "cycleId"),
    p_status: text(formData, "status") as CycleStatus,
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "바꿨어요" };
}

export async function updateDeadlines(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_cycle_deadlines", {
    p_cycle_id: text(formData, "cycleId"),
    p_request_deadline: dateOrNull(text(formData, "requestDeadline")),
    p_journal_deadline: dateOrNull(text(formData, "journalDeadline")),
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "마감일을 저장했어요" };
}

/** [지금 보내기]: 자동 알림과 별개로 지금 미제출자에게 채널 멘션 */
export async function sendReminderNow(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const supabase = await createClient();
  const { data: cycle } = await supabase
    .from("cycles")
    .select("id, month, status, request_deadline, journal_deadline")
    .eq("id", text(formData, "cycleId"))
    .maybeSingle();
  const reminder = cycle ? await reminderFor(cycle) : null;
  if (!reminder?.targets.length) return { ok: false, message: "알림을 보낼 미제출자가 없어요." };
  const result = await sendReminder(reminder, "manual");
  revalidatePath("/admin/settings");
  if (result.status === "sent") return { ok: true, message: `Slack에 보냈어요 · ${reminder.targets.length}명 멘션` };
  if (result.status === "skipped") return { ok: true, message: "Slack 미설정이라 보내지 않고 기록만 남겼어요" };
  return { ok: false, message: `보내지 못했어요 (${result.error ?? result.status})` };
}

/**
 * 활동 안내 공지: 운영진이 확인한 문구 그대로 동아리 채널에 보낸다 ("@channel"은 채널 멘션으로).
 * 다시 보낼 수 있어서 보낼 때마다 기록 키가 다르다. 요청 받는 중인 회차에서만
 */
export async function sendMonthlyNotice(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  // 폼으로 넘어온 줄바꿈(\r\n)을 Slack·기록용 \n으로
  const message = String(formData.get("message") ?? "").replace(/\r\n?/g, "\n").trim();
  if (!message) return { ok: false, message: "보낼 문구가 비어 있어요." };
  if (hasBlank(message)) return { ok: false, message: "빨간 점선 자리를 채워 주세요." };
  const supabase = await createClient();
  const { data: cycle } = await supabase.from("cycles").select("id, status").eq("id", text(formData, "cycleId")).maybeSingle();
  if (!cycle) return { ok: false, message: "회차를 찾지 못했어요." };
  if (cycle.status !== "requesting") return { ok: false, message: "요청 받는 중인 회차에서만 보낼 수 있어요." };
  const result = await sendNotice({
    kind: "monthly_notice", dedupeKey: `monthly_notice:${cycle.id}:${Date.now()}`, cycleId: cycle.id, trigger: "manual", text: message,
  });
  revalidatePath("/admin/settings");
  if (result.status === "sent") return { ok: true, message: "Slack에 보냈어요 · 동아리 채널 @channel" };
  if (result.status === "skipped") return { ok: true, message: "Slack 미설정이라 보내지 않고 기록만 남겼어요" };
  // already: 같은 키의 기록을 못 남김 (동시에 두 번 눌렀거나 기록 종류가 DB에 아직 없음)
  return { ok: false, message: `보내지 못했어요 (${result.error ?? "기록을 남기지 못했어요"}). 다시 시도해 주세요.` };
}

/** 이번 회차 알림에서 빼기·다시 넣기 (시트 비고의 "양도·skip" 대신) */
export async function toggleReminderSkip(formData: FormData): Promise<void> {
  await requireAdmin();
  await setReminderSkip(text(formData, "cycleId"), text(formData, "memberId"), text(formData, "skip") === "1");
  revalidatePath("/admin/settings");
}

export async function createCycle(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const month = text(formData, "month");
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, message: "회차 달을 골라 주세요." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_cycle", {
    p_month: `${month}-01`,
    p_request_deadline: dateOrNull(text(formData, "requestDeadline")),
    p_journal_deadline: dateOrNull(text(formData, "journalDeadline")),
  });
  if (error) return { ok: false, message: toUserMessage(error) };
  revalidatePath("/", "layout");
  redirect(`/admin/settings?round=${month}&created=1`);
}

/**
 * 뭐 읽지? 추천 분야 저장 (모든 회차 공통). 고른 분야 번호만 받고, 이름·순서는 yes24 분야 목록에서 다시 가져온다
 * (화면이 보낸 이름은 믿지 않는다). 순서는 yes24 목록 순서
 */
export async function saveDiscoverCategories(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const picked = new Set(formData.getAll("cat").map(String));
  let all;
  try {
    all = await yes24Categories();
  } catch {
    return { ok: false, message: "yes24 분야 목록을 받지 못했어요. 잠시 후 다시 저장해 주세요." };
  }
  const categories = all.filter((c) => picked.has(c.id)).map((c) => ({ id: c.id, name: c.name }));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_discover_categories", { p_categories: categories });
  if (error) return { ok: false, message: toUserMessage(error) };
  revalidatePath("/admin/settings");
  revalidatePath("/requests/discover");
  return { ok: true, message: categories.length ? `추천 분야 ${categories.length}개를 저장했어요` : "추천 분야를 모두 뺐어요. 뭐 읽지?에 추천이 나오지 않아요" };
}
