// 화면을 옮기는 동안 뼈대(components/page-skeleton.tsx) 맨 위에 띄우는 그 화면 제목 (Doan 캔버스 loading-drafts A).
// 각 화면 h1과 같은 글자. 날짜·회차가 들어가 그때그때 다른 제목(홈 날짜, 동아리 결산)은 null → 뼈대 줄로

const TITLES: [prefix: string, title: string | null][] = [
  ["/requests/discover", "뭐 읽지?"],
  ["/requests", "책 요청"],
  ["/journals", "모두의 일지"],
  ["/journal", "일지"],
  ["/best/", null],
  ["/best", "동아리 베스트"],
  ["/me", "내 기록"],
  ["/penalties", "벌점"],
  ["/admin/rounds", "회차 현황"],
  ["/admin/photos", "활동 사진"],
  ["/admin/orders", "주문·배송"],
  ["/admin/members", "멤버"],
  ["/admin/settings", "설정"],
];

/** 주소 → 화면 제목. "/best/"처럼 /로 끝나는 칸은 그 아래 화면만 (결산 /best/2026) */
export function skeletonTitle(pathname: string): string | null {
  for (const [prefix, title] of TITLES) {
    const hit = prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`);
    if (hit) return title;
  }
  return null;
}
