import "server-only";
import { updateTag } from "next/cache";

/** 요청 사이에 나눠 쓰는 동아리 기록(data.ts clubBestData)의 캐시 태그 */
export const CLUB_TAG = "club-best-data";

/**
 * 요청·일지·멤버 이름/상태가 바뀐 서버 액션에서 부른다: 다음 화면은 기다려서라도 새 기록을 읽는다
 * (방금 한 요청이 뭐 읽지?·동아리 베스트에 바로 보이게. 서버 액션 안에서만 부를 수 있다)
 */
export function clubDataChanged() {
  updateTag(CLUB_TAG);
}
