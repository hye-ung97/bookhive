// 새 기능 소식 (Doan 캔버스 whats-new). 새 기능 커밋에 묶음 하나를 같이 넣으면 배포와 함께 나간다.
// 홈에 들어올 때 확인창으로 한 번 보여 주고, 바뀐 메뉴·버튼에는 소식 날짜부터 2주 동안 NEW를 붙인다.
// 본 기록은 쿠키(news_seen = 마지막으로 본 묶음 id) 하나라 DB를 쓰지 않는다. 그래서 폰·PC에서 한 번씩 뜬다.
// 운영 공지(모임·일정)는 여기 넣지 않는다: Slack 활동 안내 공지가 맡는다.
// 브라우저(확인창)에서도 쿠키 이름을 가져다 쓰므로 서버 전용 모듈을 가져오지 않는다

import { dday } from "./format";

/** all: 모두, staff: 운영진과 보기 전용 (보기 전용도 운영 화면을 운영진과 똑같이 본다) */
export type NewsAudience = "all" | "staff";
/** 켜져 있을 때만 소식을 띄우는 기능. 예: yes24는 YES24_API_KEY가 없으면 화면에서 숨는다 */
export type NewsFeature = "yes24";

/** needs: 이 항목만 그 기능이 켜져 있을 때 (묶음의 needs는 묶음 전체) */
export type NewsItem = { to: NewsAudience; title: string; body: string; href: string; cta: string; needs?: NewsFeature };

export type News = {
  /** 'YYYY-MM-DD-이름'. 날짜로 시작해서 글자 순서가 곧 시간 순서다 (쿠키에 이 값이 남는다) */
  id: string;
  /** 배포일 'YYYY-MM-DD'. 이 날부터 30일 동안 확인창, 14일 동안 NEW */
  date: string;
  needs?: NewsFeature;
  items: NewsItem[];
  /** NEW를 붙일 메뉴·버튼의 주소. 운영 화면 주소는 운영 목차에만 있으니 대상을 따로 적지 않는다 */
  marks?: string[];
};

export type NewsViewer = { staff: boolean; enabled: Record<NewsFeature, boolean> };

export const NEWS_SEEN_COOKIE = "news_seen";
/** 소식 날짜부터 이만큼 지나면 확인창을 띄우지 않는다 (새 멤버·쿠키를 지운 사람에게 지난 소식이 쏟아지지 않게) */
export const NEWS_SHOW_DAYS = 30;
/** 소식 날짜부터 이만큼 NEW를 붙인다 (12/7 소식이면 12/21까지) */
export const NEWS_MARK_DAYS = 14;

/** 최근 묶음이 위 */
export const NEWS: News[] = [
  {
    id: "2026-12-09-best-span",
    date: "2026-12-09",
    needs: "yes24",
    items: [
      {
        to: "all",
        title: "뭐 읽지? 일간·월간 베스트셀러",
        body: "베스트셀러에서 종합·일간·월간을 골라 순위를 볼 수 있어요. 순위가 오르내린 책에는 ▲▼가 붙어요. 주목할 신간 탭은 빠졌어요.",
        href: "/requests/discover?tab=best&span=day",
        cta: "일간 베스트셀러 보기",
      },
    ],
    marks: ["/requests/discover"],
  },
  {
    id: "2026-12-08-club-best",
    date: "2026-12-08",
    items: [
      {
        to: "all",
        title: "2026 시끌북적 결산",
        body: "올해 우리가 함께 고른 책을 한 장에 모았어요. 올해의 책, 달마다 가장 많이 고른 책, 나의 2026까지. 1월 말까지 동아리 베스트 맨 위에 걸어 둬요.",
        href: "/best/2026",
        cta: "결산 보기",
      },
      {
        to: "all",
        title: "동아리 베스트",
        body: "동아리가 그동안 고른 책을 많이 고른 순서로 모았어요. 누가 어느 회차에 골랐는지, 일지 한 줄까지 볼 수 있어요.",
        href: "/best",
        cta: "동아리 베스트 보기",
      },
      {
        to: "all",
        needs: "yes24",
        title: "뭐 읽지? 우리 동아리 탭",
        body: "멤버들이 많이 고른 책을 뭐 읽지?에서 바로 요청해요. 지난 회차에 내가 산 책은 따로 알려 줘요.",
        href: "/requests/discover?tab=club",
        cta: "우리 동아리 탭 열기",
      },
    ],
    marks: ["/best", "/requests/discover"],
  },
  {
    id: "2026-12-07-yes24",
    date: "2026-12-07",
    needs: "yes24",
    items: [
      {
        to: "all",
        title: "뭐 읽지?",
        body: "yes24 베스트셀러·스테디셀러·신간에서 골라 그 자리에서 바로 요청해요. 한도와 마감은 지금과 같아요.",
        href: "/requests/discover",
        cta: "뭐 읽지? 열기",
      },
      {
        to: "all",
        title: "모두의 일지에 책 표지",
        body: "일지마다 책 표지가 붙어요. 표지를 누르면 yes24 상품 페이지가 열려요.",
        href: "/journals",
        cta: "모두의 일지 보기",
      },
      {
        to: "staff",
        title: "주문·배송에 지금 yes24 가격",
        body: "요청 금액과 지금 판매가가 다르면 줄마다 보여 주고, 품절·예약판매는 경고해요. 교보 요청도 yes24 상품 페이지로 바로 열려요.",
        href: "/admin/orders",
        cta: "주문·배송 열기",
      },
      {
        to: "staff",
        title: "뭐 읽지? 추천 분야",
        body: "회사 규정상 살 수 있는 yes24 분야를 체크해요. 체크한 분야만 멤버 추천 목록에 나와요.",
        href: "/admin/settings",
        cta: "설정 열기",
      },
    ],
    marks: ["/requests", "/requests/discover", "/admin/orders"],
  },
];

const ID_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/;

/** 쿠키 값 → 마지막으로 본 묶음 id. 모양이 다르면 본 적 없는 것으로 */
export const parseSeen = (value: string | undefined): string | undefined => (value && ID_RE.test(value) ? value : undefined);

/** 이 묶음을 이미 봤나 (그보다 나중 묶음을 봤어도 본 것) */
export const isSeen = (seen: string | undefined, id: string): boolean => seen !== undefined && seen >= id;

/** 소식 날짜부터 오늘까지 지난 날 (오늘 나간 소식이면 0, 아직 안 나갔으면 음수) */
const age = (n: News, today: string) => -dday(n.date, today);

/** 이 사람에게 보일 항목만 남긴 묶음. 기능이 꺼져 있거나 남는 항목이 없으면 null */
function forViewer(n: News, viewer: NewsViewer): News | null {
  if (n.needs && !viewer.enabled[n.needs]) return null;
  const items = n.items.filter((it) => (it.to === "all" || viewer.staff) && (!it.needs || viewer.enabled[it.needs]));
  return items.length ? { ...n, items } : null;
}

export type PickedNews = { latest: News; older: News[] };

/**
 * 홈 확인창에 띄울 소식: 30일 안에 나왔고, 안 봤고, 내 항목이 있는 묶음.
 * 가장 최근 묶음은 펼치고 나머지는 제목만 (오래 안 들어온 사람에게 창이 길어지지 않게). 없으면 null
 */
export function pickNews(list: News[], seen: string | undefined, today: string, viewer: NewsViewer): PickedNews | null {
  const shown = [...list]
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .filter((n) => !isSeen(seen, n.id) && age(n, today) >= 0 && age(n, today) <= NEWS_SHOW_DAYS)
    .map((n) => forViewer(n, viewer))
    .filter((n): n is News => n !== null);
  return shown.length ? { latest: shown[0], older: shown.slice(1) } : null;
}

/** 지금 NEW를 붙일 주소. 본 기록과 상관없이 날짜만 본다 (확인창을 그냥 닫은 사람도 찾을 수 있게) */
export function newMarks(list: News[], today: string, viewer: NewsViewer): string[] {
  const marks = list
    .filter((n) => age(n, today) >= 0 && age(n, today) <= NEWS_MARK_DAYS && forViewer(n, viewer))
    .flatMap((n) => n.marks ?? []);
  return [...new Set(marks)];
}
