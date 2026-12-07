-- yes24 Open API: 책 캐시(books)에 yes24 상품 정보(상품번호·표지·상품 링크·판매가·판매 상태)를 더하고,
-- 뭐 읽지? 추천 분야를 저장한다.
-- books 쓰기는 지금처럼 서버(secret key)만. 가격·판매 상태는 yes24_checked_at 기준으로 다시 받는다
-- (약관: 가격·재고 같은 변동 정보는 최신으로 유지). yes24_checked_at이 있는데 yes24_item_id가 비어 있으면
-- "yes24에 없는 책"을 확인한 것이라 하루 동안 다시 묻지 않는다.
alter table public.books
  add column yes24_item_id bigint,
  add column cover text,
  add column yes24_link text,
  add column yes24_price int,
  add column item_status text,
  add column yes24_checked_at timestamptz;
create unique index books_yes24_item_idx on public.books (yes24_item_id) where yes24_item_id is not null;

-- ───────── 뭐 읽지? 추천 분야: 회사 규정상 주문할 수 있는 yes24 분야. 모든 회차 공통, 운영진만 바꾼다 ─────────
create table public.discover_categories (
  category_id text primary key check (category_id ~ '^[0-9]{3,12}$'),
  name text not null check (char_length(name) between 1 and 50),
  sort int not null,
  updated_by uuid references public.members (id),
  updated_at timestamptz not null default now()
);

alter table public.discover_categories enable row level security;
revoke all on public.discover_categories from anon, authenticated;
grant select on public.discover_categories to authenticated;
create policy discover_categories_select on public.discover_categories
  for select to authenticated
  using ((select public.current_member_id()) is not null);
create trigger audit_discover_categories after insert or update or delete on public.discover_categories
  for each row execute function public.audit_row();

-- 추천 분야 통째로 바꾸기 (관리자). p_categories = [{"id": "001001046", "name": "소설/시/희곡"}, ...] 이 순서대로 칩이 나온다
create function public.admin_set_discover_categories(p_categories jsonb)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := public.assert_admin();
  v_list jsonb := coalesce(p_categories, '[]'::jsonb);
  v_count int;
begin
  if jsonb_typeof(v_list) <> 'array' or jsonb_array_length(v_list) > 60 then
    raise exception 'CATEGORY_INVALID' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_list) as e(item)
    where jsonb_typeof(e.item) <> 'object'
      or coalesce(e.item ->> 'id', '') !~ '^[0-9]{3,12}$'
      or char_length(btrim(coalesce(e.item ->> 'name', ''))) not between 1 and 50
  ) or (select count(distinct e.item ->> 'id') from jsonb_array_elements(v_list) as e(item)) <> jsonb_array_length(v_list) then
    raise exception 'CATEGORY_INVALID' using errcode = 'P0001';
  end if;

  delete from public.discover_categories dc
  where not exists (select 1 from jsonb_array_elements(v_list) as e(item) where e.item ->> 'id' = dc.category_id);

  insert into public.discover_categories (category_id, name, sort, updated_by, updated_at)
  select e.item ->> 'id', btrim(e.item ->> 'name'), e.pos::int, v_me, now()
  from jsonb_array_elements(v_list) with ordinality as e(item, pos)
  on conflict (category_id) do update
    set name = excluded.name, sort = excluded.sort, updated_by = excluded.updated_by, updated_at = excluded.updated_at
    where (public.discover_categories.name, public.discover_categories.sort) is distinct from (excluded.name, excluded.sort);

  select count(*) into v_count from public.discover_categories;
  return v_count;
end;
$$;

revoke execute on function public.admin_set_discover_categories(jsonb) from public, anon;
grant execute on function public.admin_set_discover_categories(jsonb) to authenticated;
