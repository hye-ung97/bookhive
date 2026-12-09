// 앱 서버가 Supabase를 부를 주소와 브라우저가 쓸 주소를 나눈다.
// Coolify에서는 앱과 Supabase가 같은 서버·같은 Docker 네트워크에 있어, 서버 쪽 호출을 공개 주소(Cloudflare 경유, 호출당 ~100ms)
// 대신 내부 주소(호출당 ~1ms)로 보낸다. SUPABASE_INTERNAL_URL이 없으면(로컬·다른 환경) 지금처럼 공개 주소 하나로 동작한다.

/** 브라우저가 여는 Supabase 주소 (로그인 이동·영수증 링크·Realtime) */
export function publicSupabaseUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
}

/** 앱 서버가 Supabase API를 부를 주소 */
export function serverSupabaseUrl(): string {
  return (process.env.SUPABASE_INTERNAL_URL || publicSupabaseUrl()).replace(/\/$/, "");
}

/**
 * 로그인 세션 쿠키 이름. supabase-js는 클라이언트 주소로 이름을 정해서(sb-<호스트 첫 마디>-auth-token)
 * 서버만 내부 주소로 바꾸면 브라우저가 만든 쿠키를 못 읽는다. 그래서 공개 주소 기준으로 고정한다
 */
export function authCookieName(): string {
  return `sb-${new URL(publicSupabaseUrl()).hostname.split(".")[0]}-auth-token`;
}

/** 서버 주소로 만들어진 URL(signed URL·OAuth 이동 주소)을 브라우저가 열 수 있는 공개 주소로 */
export function toPublicUrl(url: string): string {
  const server = serverSupabaseUrl();
  const pub = publicSupabaseUrl();
  return server !== pub && url.startsWith(server) ? pub + url.slice(server.length) : url;
}
