import "server-only";
import { createClient } from "@supabase/supabase-js";
import { serverSupabaseUrl } from "./urls";

/** secret key 클라이언트 (RLS 우회). 책 조회 캐시 쓰기처럼 서버 내부 작업에만 쓴다. 브라우저에 줄 URL은 toPublicUrl로 바꾼다 */
export function createAdminClient() {
  return createClient(serverSupabaseUrl(), process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
