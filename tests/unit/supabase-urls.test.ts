import { afterEach, describe, expect, it, vi } from "vitest";
import { authCookieName, publicSupabaseUrl, serverSupabaseUrl, toPublicUrl } from "@/lib/supabase/urls";

describe("Supabase 주소 (서버는 내부, 브라우저는 공개)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("내부 주소가 있으면 서버는 내부로, 브라우저용은 공개 주소 그대로", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://bookhive-api.skillflo.app/");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "http://supabase-kong-abc:8000");
    expect(publicSupabaseUrl()).toBe("https://bookhive-api.skillflo.app");
    expect(serverSupabaseUrl()).toBe("http://supabase-kong-abc:8000");
  });

  it("쿠키 이름은 공개 주소 기준으로 고정 (supabase-js 기본값과 같음 → 브라우저·기존 세션과 호환)", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://bookhive-api.skillflo.app");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "http://supabase-kong-abc:8000");
    expect(authCookieName()).toBe("sb-bookhive-api-auth-token");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    expect(authCookieName()).toBe("sb-127-auth-token");
  });

  it("내부 주소로 만든 signed URL·로그인 이동 주소를 공개 주소로 바꿈", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://bookhive-api.skillflo.app");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "http://supabase-kong-abc:8000");
    expect(toPublicUrl("http://supabase-kong-abc:8000/storage/v1/object/sign/receipts/a.jpg?token=t")).toBe(
      "https://bookhive-api.skillflo.app/storage/v1/object/sign/receipts/a.jpg?token=t",
    );
    expect(toPublicUrl("http://supabase-kong-abc:8000/auth/v1/authorize?provider=google")).toBe(
      "https://bookhive-api.skillflo.app/auth/v1/authorize?provider=google",
    );
    expect(toPublicUrl("https://drive.google.com/x")).toBe("https://drive.google.com/x");
  });

  it("내부 주소가 없으면(로컬 등) 둘 다 공개 주소, URL도 그대로", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("SUPABASE_INTERNAL_URL", "");
    expect(serverSupabaseUrl()).toBe("http://127.0.0.1:54321");
    expect(toPublicUrl("http://127.0.0.1:54321/storage/v1/x")).toBe("http://127.0.0.1:54321/storage/v1/x");
  });
});
