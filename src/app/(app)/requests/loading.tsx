import { PageSkeleton } from "@/components/page-skeleton";

// 책 요청 ↔ 뭐 읽지?처럼 이 묶음 안에서 화면을 옮길 때 본문 자리에 뼈대 (Doan 캔버스 loading-drafts A).
// 같은 화면에서 ?tab= 같은 주소 조건만 바뀔 땐 뜨지 않는다 (그땐 누른 탭·칩에 PendingMark)
export default function Loading() {
  return <PageSkeleton />;
}
