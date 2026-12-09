"use client";

import { useLinkStatus } from "next/link";

/**
 * <Link> 안에 넣어 그 링크로 옮기는 중인지 보여 준다 (Doan 캔버스 loading-drafts C).
 * - bar: 같은 화면 안 탭·칩·[더 보기]. 누른 칸 아래 달리는 막대, 그 줄 뒤의 목록은 globals.css가 흐리게 한다
 * - dot: 목차·하단 탭·운영 메뉴. 화면 틀(loading.tsx)을 아직 못 받았을 때만 이름 옆 깜빡이는 점 (받아 두었으면 바로 뼈대가 떠서 안 보인다)
 */
export function PendingMark({ kind = "bar" }: { kind?: "bar" | "dot" }) {
  const { pending } = useLinkStatus();
  return <span className={kind === "bar" ? "lk-bar" : "lk-dot"} data-pending={pending ? "" : undefined} aria-hidden="true" />;
}
