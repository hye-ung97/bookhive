import { describe, expect, it } from "vitest";
import { toUserMessage } from "@/lib/errors";
import { addDays, dday, kstTime, kstToday, md, mdKo, roundLabel } from "@/lib/format";

describe("KST 날짜", () => {
  it("UTC 15시 이후는 한국 날짜로 다음 날", () => {
    expect(kstToday(new Date("2026-12-23T14:59:59Z"))).toBe("2026-12-23");
    expect(kstToday(new Date("2026-12-23T15:00:00Z"))).toBe("2026-12-24");
  });

  it("D-day: 마감 당일 0, 지나면 음수", () => {
    expect(dday("2026-12-24", "2026-12-18")).toBe(6);
    expect(dday("2026-12-24", "2026-12-24")).toBe(0);
    expect(dday("2026-12-24", "2026-12-26")).toBe(-2);
    expect(dday("2027-01-01", "2026-12-31")).toBe(1);
  });

  it("n일 앞뒤: 달·해가 바뀌어도 (뭐 읽지? 일간·월간 기준인 어제)", () => {
    expect(addDays("2026-12-09", -1)).toBe("2026-12-08");
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("요일 표시", () => {
    expect(md("2026-12-24")).toBe("12/24(목)");
    expect(md("2027-01-01")).toBe("1/1(금)");
    expect(mdKo("2026-12-08")).toBe("12월 8일(화)");
    expect(mdKo("2027-01-01")).toBe("1월 1일(금)");
  });

  it("보낸 시각: 한국 시간 오전/오후 (런타임 ICU와 상관없이)", () => {
    expect(kstTime("2026-12-02T00:44:17Z")).toBe("12/2(수) 오전 9:44");
    expect(kstTime("2026-12-02T03:05:00Z")).toBe("12/2(수) 오후 12:05");
    expect(kstTime("2026-12-02T15:30:00Z")).toBe("12/3(목) 오전 12:30");
    expect(kstTime("2026-12-31T14:59:00Z")).toBe("12/31(목) 오후 11:59");
  });

  it("회차 이름은 읽는 달 기준, 다른 해면 연도 표시", () => {
    expect(roundLabel("2026-12-01", "2026-10-23")).toBe("12월 회차");
    expect(roundLabel("2027-01-01", "2026-10-23")).toBe("2027년 1월 회차");
  });
});

describe("에러 문구", () => {
  it("한도 초과는 남은 금액을 알려줌", () => {
    expect(toUserMessage({ message: "BUDGET_EXCEEDED", details: '{"remaining":4000}' })).toContain("4,000원");
  });
  it("Slack ID 중복은 이미 연결된 멤버 이름을 알려줌", () => {
    expect(toUserMessage({ message: "SLACK_ID_TAKEN", details: '{"name":"이서연"}' })).toBe(
      "이 ID는 이미 이서연 님에게 연결돼 있어요. 잘못 넣었다면 이서연 님 Slack 칸을 먼저 바꿔 주세요.",
    );
    expect(toUserMessage({ message: "SLACK_ID_TAKEN" })).toBe("이 ID는 이미 다른 멤버에게 연결돼 있어요.");
  });
  it("모르는 코드는 일반 문구", () => {
    expect(toUserMessage({ message: "boom" })).toBe("처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
  });
});
