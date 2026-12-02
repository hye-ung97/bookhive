import { md, mdKo, won } from "./format";
import type { Cycle } from "./types";

// Slack 공지 기본 문구 (관리자가 보내기 전에 수정할 수 있다). 사람은 "@이름"으로 쓰고, 보낼 때 Slack 멘션으로 바꾼다

/** round: 회차 이름(12월 회차), label: 묶음 이름(yes24 1차), names: 요청자(중복 허용), count: 책 권수 */
type Base = { round: string; label: string; names: string[]; count: number };

/**
 * 배송완료(🚚)와 같은 택배 알림 모양으로, 첫 줄을 "📦 주문완료"로 시작해 채널·푸시 알림에서 바로 구분되게 한다.
 * 채널 메시지에는 멘션 없이 인원·권수만. 누구 책인지는 스레드(orderThreadText)에서 멘션한다 (둘 다 하면 알림이 두 번 감)
 */
export function orderNoticeText({ round, label, names, count, eta }: Base & { eta: string | null }): string {
  return [
    `📦 *주문완료* · [${round}] ${label}`,
    `주문을 마쳤어요. 책이 도착하면 다시 알려 드릴게요.`,
    eta ? `• 도착 예정: ${md(eta)}` : null,
    `• 받는 분: ${new Set(names).size}명 · 책 ${count}권`,
    `누구 책인지는 스레드에서 확인해 주세요 👇`,
  ]
    .filter(Boolean)
    .join("\n");
}

export const ORDER_THREAD_BUTTON = "▶ 내 구매 요청 보기";

/** 스레드의 책 목록: 한 줄에 책 한 권. 이름·제목 가나다순이라 같은 사람 책끼리 붙고, 미리보기와 보낸 공지의 순서가 같다 */
function bookLines(books: { name: string; title: string }[]): string[] {
  const sorted = [...books].sort((a, b) => a.name.localeCompare(b.name, "ko") || a.title.localeCompare(b.title, "ko"));
  return sorted.map((b, i) => `${i + 1}. @${b.name} · ${b.title}`);
}

export function orderThreadText(books: { name: string; title: string }[]): string {
  return [`📚 이번에 주문한 책 · ${books.length}권`, ...bookLines(books)].join("\n");
}

/**
 * 택배 도착 알림처럼: 첫 줄을 "🚚 배송완료"로 시작해 채널·푸시 알림에서 주문완료와 바로 구분되게 한다.
 * 주문완료처럼 채널 메시지에는 인원·권수만, 누구 책인지는 스레드(deliveryThreadText)에서 멘션한다
 */
export function deliveryNoticeText({ round, label, names, count }: Base): string {
  return [
    `🚚 *배송완료* · [${round}] ${label}`,
    `띵동! 주문한 책이 도착했어요.`,
    `• 보관 장소: 6층 총무 자리 옆`,
    `• 받는 분: ${new Set(names).size}명 · 책 ${count}권`,
    `누구 책인지는 스레드에서 확인해 주세요 👇`,
  ].join("\n");
}

/** 채널 메시지의 📦·🚚는 공지 종류, 스레드의 📚는 책 목록. 주문완료 스레드(📚 이번에 주문한 책)와 같은 모양 */
export function deliveryThreadText(books: { name: string; title: string }[]): string {
  return [`📚 도착한 책 · ${books.length}권`, ...bookLines(books)].join("\n");
}

// ───────── 총무 DM: 멤버가 책을 요청하거나 일지를 처음 쓸 때 (시트 시절 Slack 워크플로 알림 대신) ─────────

/** Slack이 서식으로 읽는 &, <, >를 글자 그대로 보이게 (책 제목·일지 본문용) */
export const slackEscape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** round: 회차 이름(12월 회차), link: 사이트의 그 회차 전체 구매 요청. "구매일지 링크" 자리 */
export function requestNoticeText({ round, title, url, price, name, link }: {
  round: string; title: string; url: string | null; price: number; name: string; link: string;
}): string {
  return [
    `• 요청 항목: ${slackEscape(title)}${url ? ` / ${url}` : ""}`,
    `• 금액: ${won(price)}원`,
    `• 요청자: ${name}`,
    `<${link}|${round} 전체 구매 요청 보기>`,
  ].join("\n");
}

/**
 * 작성자·책 제목·지각 여부만 (본문은 링크로). 구매 요청 알림과 같은 모양.
 * book: 신청한 책 제목(이관 일지는 원본 제목, 둘 다 없으면 null), late: 일지 마감일이 지나 쓴 "지각" 일지,
 * link: 모두의 일지에서 이 일지로 바로 가는 주소
 */
export function journalNoticeText({ round, name, book, late, link }: {
  round: string; name: string; book: string | null; late: boolean; link: string;
}): string {
  return [
    `• 작성자: ${name}`,
    `• 책 제목: ${book ? slackEscape(book) : "-"}`,
    `• 지각 여부: ${late ? "지각" : "아니요"}`,
    `<${link}|${round} 일지 보기>`,
  ].join("\n");
}

// ───────── 활동 안내 공지: 회차를 열 때 운영진이 동아리 채널에 @channel로 보내는 공지 (설정 › 활동 안내 공지) ─────────

/** 비어 있는 자리. 미리보기에선 빨간 점선으로 보이고, 이 표시가 남아 있으면 보내지 않는다 */
export const blank = (label: string) => `⟦${label}⟧`;
export const hasBlank = (text: string) => /⟦[^⟧\n]*⟧/.test(text);

/** 사진 촬영일 칸 수 (공지 문구가 "한·두·세 차례"까지) */
export const MAX_PHOTO_DATES = 3;
const TIMES = ["한", "두", "세"];

const prevMonthOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
};

/**
 * 공지의 📝 칸: 바로 전 달 회차의 일지 마감일. 그 회차가 없거나, 일지 마감일이 없거나, 이미 지났으면 null (칸이 빠진다)
 * month·today는 'YYYY-MM-01'·'YYYY-MM-DD' 문자열
 */
export function prevJournalFor(cycles: Pick<Cycle, "month" | "journal_deadline">[], month: string, today: string): { month: string; deadline: string } | null {
  const prev = cycles.find((c) => c.month === prevMonthOf(month));
  return prev?.journal_deadline && prev.journal_deadline >= today ? { month: prev.month, deadline: prev.journal_deadline } : null;
}

/**
 * 운영진이 매달 손으로 치던 공지 그대로. 사람이 고르는 건 사진 촬영일뿐이고, 나머지는 회차 날짜에서 채운다.
 * month: 이 회차의 읽는 달, photoDates: 촬영일(빈 값·중복은 빼고 빠른 날부터), requestDeadline: 이 회차 구매 요청 마감일,
 * prevJournal: prevJournalFor의 결과. "@channel"은 보낼 때 채널 멘션으로 바뀐다
 */
export function monthlyNoticeText({ month, photoDates, requestDeadline, prevJournal }: {
  month: string; photoDates: string[]; requestDeadline: string | null; prevJournal: { month: string; deadline: string } | null;
}): string {
  const [y, m] = month.split("-").map(Number);
  const dates = [...new Set(photoDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
  const times = TIMES[dates.length - 1] ?? String(dates.length);
  const schedule = dates.length ? `${dates.map((d) => `\`${mdKo(d)}\``).join(", ")} ${times} 차례 진행` : blank("촬영일을 골라 주세요");
  const pm = prevJournal ? Number(prevJournal.month.split("-")[1]) : 0;
  return [
    `📢 *${String(y).slice(2)}년 ${m}월 회차 활동 안내* @channel`,
    "",
    `안녕하세요! ${y}년 ${m}월회차 활동 관련 안내드립니다.`,
    "",
    `📸 *${m}월 요청 사진 촬영*`,
    `• 일정: ${schedule}`,
    dates.length > 1
      ? `• 촬영 인비 보내드리면 ${times} 날짜 중 _하루만_ 참석/불참 표시 부탁드립니다.`
      : `• 촬영 인비 보내드리면 참석/불참 표시 부탁드립니다.`,
    "",
    `📚 *${m}월 회차 책 요청*`,
    `• 요청 마감: ${requestDeadline ? `_${mdKo(requestDeadline)}까지_` : blank("마감일 없음")}`,
    "",
    ...(prevJournal ? [`📝 *${pm}월 회차 활동 일지*`, `• 제출 기한: _${mdKo(prevJournal.deadline)}까지_`, ""] : []),
    "감사합니다 🙏",
  ].join("\n");
}
