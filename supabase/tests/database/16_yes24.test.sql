-- yes24: 뭐 읽지? 추천 분야는 운영진만 통째로 바꾸고 멤버는 읽기만, books의 yes24 칸은 멤버가 읽는다 (npx supabase test db)
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into public.members (id, name, email, role, role_title) values
  ('16000000-0000-0000-0000-0000000000a1', '분야관리자', 'y24-admin@t.test', 'admin', '총무'),
  ('16000000-0000-0000-0000-0000000000a2', '분야멤버', 'y24-member@t.test', 'member', null),
  ('16000000-0000-0000-0000-0000000000a3', '분야보기', 'y24-viewer@t.test', 'viewer', null);
insert into auth.users (id, email) values
  ('16000000-0000-0000-0000-0000000000b1', 'y24-admin@t.test'),
  ('16000000-0000-0000-0000-0000000000b2', 'y24-member@t.test'),
  ('16000000-0000-0000-0000-0000000000b3', 'y24-viewer@t.test');
insert into public.books (isbn, yes24_item_id, cover, yes24_link, yes24_price, item_status, yes24_checked_at)
values ('9788936434120', 13137546, 'https://image.yes24.com/goods/13137546/L', 'https://www.yes24.com/product/goods/13137546', 13500, '판매중', now());

create function pg_temp.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

select ok(not has_function_privilege('anon', 'public.admin_set_discover_categories(jsonb)', 'execute'), '비로그인은 추천 분야를 못 바꿈');

select pg_temp.login('16000000-0000-0000-0000-0000000000b2');
select throws_ok($$ select public.admin_set_discover_categories('[{"id": "001001046", "name": "소설/시/희곡"}]') $$,
  'P0001', 'NOT_ADMIN', '일반 멤버는 추천 분야를 못 바꿈');
select is((select cover from public.books where isbn = '9788936434120'), 'https://image.yes24.com/goods/13137546/L', '멤버는 books의 yes24 표지를 읽음');

select pg_temp.login('16000000-0000-0000-0000-0000000000b3');
select throws_ok($$ select public.admin_set_discover_categories('[{"id": "001001046", "name": "소설/시/희곡"}]') $$,
  'P0001', 'NOT_ADMIN', '보기 전용도 추천 분야를 못 바꿈');

select pg_temp.login('16000000-0000-0000-0000-0000000000b1');
select throws_ok($$ select public.admin_set_discover_categories('{"id": "001001046"}') $$, 'P0001', 'CATEGORY_INVALID', '배열이 아니면 거절');
select throws_ok($$ select public.admin_set_discover_categories('[{"id": "abc", "name": "x"}]') $$, 'P0001', 'CATEGORY_INVALID', '분야 번호 형식이 아니면 거절');
select throws_ok($$ select public.admin_set_discover_categories('[{"id": "001001046", "name": " "}]') $$, 'P0001', 'CATEGORY_INVALID', '이름이 비면 거절');
select throws_ok($$ select public.admin_set_discover_categories('[{"id": "001001046", "name": "a"}, {"id": "001001046", "name": "b"}]') $$,
  'P0001', 'CATEGORY_INVALID', '같은 분야를 두 번 넣으면 거절');

select is(public.admin_set_discover_categories('[{"id": "001001046", "name": "소설/시/희곡"}, {"id": "001001047", "name": "에세이"}]'), 2, '두 분야 저장');
select is(public.admin_set_discover_categories('[{"id": "001001047", "name": "에세이"}, {"id": "001001019", "name": "인문"}]'), 2,
  '다시 저장하면 통째로 바뀜 (빠진 분야는 지워짐)');

select pg_temp.login('16000000-0000-0000-0000-0000000000b2');
select is((select string_agg(name, ',' order by sort) from public.discover_categories), '에세이,인문', '멤버는 고른 순서대로 분야를 읽음');

select pg_temp.login('16000000-0000-0000-0000-0000000000b1');
select is(public.admin_set_discover_categories('[]'), 0, '빈 목록이면 모두 빼기');

reset role;
select ok(exists (select 1 from public.admin_audit_logs where table_name = 'discover_categories' and action = 'DELETE' and old_data ->> 'category_id' = '001001046'),
  '빠진 분야는 감사 로그에 남음');

select * from finish();
rollback;
