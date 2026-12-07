import { cookies } from "next/headers";
import { AppShell } from "@/components/app-shell";
import { requireMe } from "@/lib/auth";
import { yes24Enabled } from "@/lib/books/yes24";
import { photoPendingCount } from "@/lib/data";
import { kstToday } from "@/lib/format";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { NEWS, newMarks } from "@/lib/whats-new";

// 로그인한 활동 멤버만. 세션은 있는데 명단에서 빠졌으면 로그아웃시키고 안내 (각 페이지도 requireMe로 다시 확인)
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireMe();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  // 운영 목차의 활동 사진 옆 숫자(보기 전용도 같이 본다). 곁들이는 정보라 실패해도 화면은 그린다
  const photoPending = me.isAdmin || me.isViewer ? await photoPendingCount().catch(() => 0) : 0;
  const yes24 = yes24Enabled();
  // 새 기능 소식 뒤 2주 동안 목차에 붙는 NEW (레이아웃은 화면을 옮겨도 다시 그리지 않지만 날짜로만 정해서 괜찮다)
  const marks = newMarks(NEWS, kstToday(), { staff: me.isAdmin || me.isViewer, enabled: { yes24 } });
  return (
    <AppShell me={{ name: me.name, isAdmin: me.isAdmin, isViewer: me.isViewer, roleTitle: me.roleTitle, photoPending, newMarks: marks }} theme={theme} yes24={yes24}>
      {children}
    </AppShell>
  );
}
