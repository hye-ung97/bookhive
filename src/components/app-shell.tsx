"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { applyTheme, type Theme } from "@/lib/theme";
import { PendingMark } from "./pending-mark";
import { ReadingRoom } from "./reading-room";
import { SiteFooter } from "./site-footer";
import { ThemeMenu } from "./theme-menu";
import { ViewOnlyProvider } from "./view-only";

type NavItem = { href: string; label: string; short?: string; noTab?: boolean };

const MEMBER_NAV: NavItem[] = [
  { href: "/", label: "홈" },
  { href: "/requests", label: "구매 요청" },
  { href: "/journal", label: "일지 쓰기", short: "일지" },
  // 하단 탭엔 자리가 없어 뭐 읽지?(구매 요청)에서 들어간다. 연말 결산(/best/2026)도 이 아래
  { href: "/best", label: "동아리 베스트", noTab: true },
  { href: "/me", label: "내 기록" },
  // 모바일 하단 탭은 자리가 모자라 넣지 않는다. 내 기록 맨 위 벌점 줄에서 들어간다
  { href: "/penalties", label: "벌점", noTab: true },
];
export const ADMIN_NAV: NavItem[] = [
  { href: "/admin/rounds", label: "회차 현황", short: "회차" },
  // 사진 체크 → 주문 순서로 쓰므로 주문·배송 앞에 둔다
  { href: "/admin/photos", label: "활동 사진", short: "사진" },
  { href: "/admin/orders", label: "주문·배송" },
  { href: "/admin/members", label: "멤버" },
  { href: "/admin/settings", label: "설정" },
];

/** yes24 자료를 보여 주는 화면 (뭐 읽지? 추천 목록, 모두의 일지·동아리 베스트 표지). 푸터 크레딧 맨 앞에 출처를 붙인다 */
const YES24_PATHS = ["/requests/discover", "/journals", "/best"];

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

/** 데스크톱 왼쪽 목차 + 모바일 위 막대·하단 글자 탭. 지금 화면은 검게 뒤집는다 */
export function AppShell({
  me,
  theme: initialTheme,
  yes24,
  children,
}: {
  me: { name: string; isAdmin: boolean; isViewer: boolean; roleTitle: string | null; photoPending?: number; newMarks?: string[] };
  theme: Theme;
  /** yes24 연결이 켜져 있는지 (서버 환경변수라 레이아웃이 알려 준다) */
  yes24: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [theme, setTheme] = useState(initialTheme);
  // 모두의 일지는 메뉴에 따로 없고 일지 쓰기에서 들어가므로 일지 쓰기에 불을 켠다
  const navActive = (href: string) => isActive(pathname, href) || (href === "/journal" && isActive(pathname, "/journals"));
  // 활동 사진 옆 "아직 N": 처음 여는 회차에서 사진 체크 전인 사람 수. 새 기능이 생긴 메뉴는 소식 뒤 2주 동안 "NEW"
  const badge = (href: string) =>
    href === "/admin/photos" && me.photoPending ? `아직 ${me.photoPending}` : me.newMarks?.includes(href) ? "NEW" : null;
  const link = (item: NavItem) => (
    <Link key={item.href} className="nav" href={item.href} aria-current={navActive(item.href) ? "page" : undefined}>
      {item.label}
      {badge(item.href) && <small>{badge(item.href)}</small>}
      <PendingMark kind="dot" />
    </Link>
  );
  // 보기 전용도 운영 화면을 운영진과 똑같이 본다 (버튼만 비활성화)
  const staff = me.isAdmin || me.isViewer;
  const tabs: NavItem[] = [...MEMBER_NAV.filter((t) => !t.noTab), ...(staff ? [{ href: "/admin/rounds", label: "운영" }] : [])];
  // 탭에 없는 화면은 들어오는 탭에 불을 켠다 (운영 화면 → 운영, 벌점 → 내 기록, 동아리 베스트·결산 → 구매 요청)
  const tabActive = (href: string) =>
    href.startsWith("/admin")
      ? isActive(pathname, "/admin")
      : navActive(href) || (href === "/me" && isActive(pathname, "/penalties")) || (href === "/requests" && isActive(pathname, "/best"));
  const yes24Credit = yes24 && YES24_PATHS.some((p) => isActive(pathname, p));
  const initial = me.name.slice(-2, -1) || me.name[0];
  const signout = (
    <form className="signout" action="/auth/signout" method="post">
      <button type="submit">로그아웃</button>
    </form>
  );
  // 목차와 모바일 위 막대 두 곳에 같은 버튼을 두므로 상태는 여기서 하나로 들고 있는다
  const changeTheme = (next: Theme) => {
    applyTheme(next);
    setTheme(next);
  };

  return (
    <div className="app-frame">
      <div className="shell">
        <aside className="side" aria-label="사이드바">
          <div className="side-inner">
            <Link className="logo" href="/">
              <b>시끌북적</b>
              <span>독서 동아리</span>
            </Link>
            <nav className="navlist" aria-label="메뉴">
              {MEMBER_NAV.map(link)}
              {staff && (
                <>
                  <p className="grp-t">운영{me.isViewer && <small>보기 전용</small>}</p>
                  {ADMIN_NAV.map(link)}
                </>
              )}
            </nav>
            <div className="who">
              <b>{me.name}</b>
              {me.roleTitle ?? (me.isAdmin ? "관리자" : me.isViewer ? "보기 전용" : "멤버")}
              <div className="who-acts">
                {signout}
                <ThemeMenu theme={theme} onChange={changeTheme} placement="up" />
              </div>
            </div>
          </div>
        </aside>
        <div className="maincol">
          <header className="appbar">
            <Link className="logo" href="/">시끌북적</Link>
            <div className="appbar-right">
              <ThemeMenu theme={theme} onChange={changeTheme} placement="down" />
              {signout}
              <span className="mono" aria-hidden="true">{initial}</span>
            </div>
          </header>
          <main>
            <ViewOnlyProvider value={me.isViewer}>{children}</ViewOnlyProvider>
          </main>
          <SiteFooter yes24={yes24Credit} />
        </div>
        <nav className="tabs" aria-label="하단 메뉴">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={tabActive(t.href) ? "page" : undefined}>
              {t.short ?? t.label}
              <PendingMark kind="dot" />
            </Link>
          ))}
        </nav>
      </div>
      <ReadingRoom />
    </div>
  );
}

/** 모바일 운영 화면 위 운영 메뉴 5칸 (데스크톱은 왼쪽 목차에 있어 CSS로 숨긴다) */
export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="anav" aria-label="운영 메뉴">
      {ADMIN_NAV.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isActive(pathname, item.href) ? "page" : undefined}>
          {item.short ?? item.label}
          <PendingMark kind="dot" />
        </Link>
      ))}
    </nav>
  );
}
