// 날짜(KST)·금액·회차 표시. 서버(UTC)에서 돌아도 한국 날짜가 나오도록 Intl로 계산한다.

const KST = "Asia/Seoul";
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 오늘 날짜(KST) 'YYYY-MM-DD' */
export function kstToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: KST, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function utcDay(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** 'YYYY-MM-DD'의 n일 뒤 (음수면 앞). '2026-12-01', -1 → '2026-11-30' */
export function addDays(iso: string, n: number): string {
  return new Date(utcDay(iso) + n * 86_400_000).toISOString().slice(0, 10);
}

/** 마감까지 남은 날 (오늘 마감이면 0, 지났으면 음수) */
export function dday(iso: string, today: string = kstToday()): number {
  return Math.round((utcDay(iso) - utcDay(today)) / 86_400_000);
}

/** '2026-12-24' → '12/24(목)' */
export function md(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${m}/${d}(${WEEKDAYS[new Date(utcDay(iso)).getUTCDay()]})`;
}

/** '2026-12-08' → '12월 8일(화)' (활동 안내 공지처럼 사람이 쓰던 문장 속 날짜) */
export function mdKo(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${m}월 ${d}일(${WEEKDAYS[new Date(utcDay(iso)).getUTCDay()]})`;
}

/**
 * 시각(ISO) → 한국 시간 '12/2(수) 오전 9:11'.
 * toLocaleTimeString("ko-KR")은 런타임 ICU에 따라 "AM 9:11"로 나와서 직접 만든다 (한국은 서머타임이 없어 +9시간 고정)
 */
export function kstTime(iso: string): string {
  const k = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  const h = k.getUTCHours();
  const day = k.toISOString().slice(0, 10);
  return `${md(day)} ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
}

export const won = (n: number) => n.toLocaleString("ko-KR");

/** 회차 월('2026-12-01') → URL 키 '2026-12' */
export const roundKey = (month: string) => month.slice(0, 7);

/** 회차 이름은 항상 읽는 달 기준. 올해가 아니면 연도를 붙인다 */
export function roundLabel(month: string, today: string = kstToday()): string {
  const [y, m] = month.split("-").map(Number);
  return y === Number(today.slice(0, 4)) ? `${m}월 회차` : `${y}년 ${m}월 회차`;
}
