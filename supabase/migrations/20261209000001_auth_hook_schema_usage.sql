-- 가입 훅(hook_before_user_created)은 supabase_auth_admin이 부른다. public 스키마 사용 권한이 있어야 함수에 닿는다.
-- Supabase 클라우드는 대시보드에서 훅을 켤 때 이 권한을 자동으로 넣어 주지만, 셀프호스팅(Coolify)에는 없어서 명시한다.
grant usage on schema public to supabase_auth_admin;
