// 동아리 베스트(/best)·연말 결산(/best/[year])·뭐 읽지? 우리 동아리 탭이 같이 쓰는 조각
import { Icon } from "./icon";
import { buyerNames, firstAuthor, type BestMember, type Buyer, type RankChange, type RankedBook } from "@/lib/club-best";

/** "한강" (요청에 저자가 없으면 빈 줄) */
export const byline = (b: Pick<RankedBook, "author">) => firstAuthor(b.author) ?? "";

/** 순위 변동 글자: ▲2 · ▼1 · – · NEW */
export function ChangeMark({ change }: { change: RankChange | null }) {
  if (!change) return null;
  if (change.kind === "new") return <span className="new-tag">NEW</span>;
  if (change.kind === "same") return <>–</>;
  return <>{change.kind === "up" ? "▲" : "▼"}{change.by}</>;
}

export const changeClass = (change: RankChange | null) => (change?.kind === "down" ? " dn" : change?.kind === "same" ? " eq" : "");

type Counted = Pick<RankedBook, "count" | "people" | "journals">;

/** "7권 · 6명 · 일지 6". 고른 사람 수는 권수와 다를 때만 (한 사람이 두 번 고른 책) */
export function Who({ b, icon = true, journals = true, suffix = "" }: { b: Counted; icon?: boolean; journals?: boolean; suffix?: string }) {
  const rest = [b.people !== b.count ? `${b.people}명` : null, journals ? `일지 ${b.journals.length}` : null].filter(Boolean);
  return (
    <span className="bt-who">
      {icon && <Icon name="users" />}
      {b.count}권{suffix}
      {rest.length > 0 && <span>· {rest.join(" · ")}</span>}
    </span>
  );
}

/** 고른 사람 이름: 최근에 고른 사람 max명까지, 나머지는 "외 N명" */
export function Names({ buyers, members, max = 3, bold = false }: { buyers: Buyer[]; members: Map<string, BestMember>; max?: number; bold?: boolean }) {
  const { shown, rest } = buyerNames(buyers, members, max);
  const list = shown.join(" · ");
  return (
    <span className="bt-names">
      {bold ? <b>{list}</b> : list}
      {rest > 0 && ` 외 ${rest}명`}
    </span>
  );
}
