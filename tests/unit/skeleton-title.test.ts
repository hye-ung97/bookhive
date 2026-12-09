import { describe, expect, it } from "vitest";
import { skeletonTitle } from "@/lib/skeleton-title";

describe("skeletonTitle (화면을 옮기는 동안 뼈대 위 제목)", () => {
  it.each([
    ["/requests", "책 요청"],
    ["/requests/discover", "뭐 읽지?"],
    ["/journal", "일지"],
    ["/journals", "모두의 일지"],
    ["/best", "동아리 베스트"],
    ["/me", "내 기록"],
    ["/penalties", "벌점"],
    ["/admin/orders", "주문·배송"],
    ["/admin/settings", "설정"],
  ])("%s → %s", (path, title) => {
    expect(skeletonTitle(path)).toBe(title);
  });

  it("그때그때 다른 제목(홈 날짜, 결산)과 모르는 주소는 null (뼈대 줄로)", () => {
    expect(skeletonTitle("/")).toBeNull();
    expect(skeletonTitle("/best/2026")).toBeNull();
    expect(skeletonTitle("/privacy")).toBeNull();
  });

  it("이름이 앞만 같은 주소는 다른 화면 (/journals는 /journal이 아니다)", () => {
    expect(skeletonTitle("/journalsx")).toBeNull();
    expect(skeletonTitle("/meet")).toBeNull();
  });
});
