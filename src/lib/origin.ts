/**
 * 사용자가 접속한 사이트 주소(https://도메인). 로그인 뒤 돌려보낼 주소를 만들 때 쓴다.
 * 프록시(Coolify의 Traefik 등) 뒤에서는 request.nextUrl.origin이 서버 내부 주소(localhost:3000)가 되므로
 * 프록시가 넣어 주는 x-forwarded-host·x-forwarded-proto를 먼저 본다. 값이 여러 개면 첫 번째가 사용자 쪽이다.
 */
export function originFromHeaders(h: Headers): string {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || null;
  const host = first(h.get("x-forwarded-host")) ?? first(h.get("host"));
  const local = host?.startsWith("localhost") || host?.startsWith("127.");
  const proto = first(h.get("x-forwarded-proto")) ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}
