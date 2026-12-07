-- 시트에서 옮긴 일지의 책 ISBN (모두의 일지 표지용).
-- 시트 시절 일지는 구매 요청과 이어지지 않았거나(책 매칭 실패) 요청에 ISBN이 없어 표지를 찾을 수 없다.
-- 책 제목으로 찾아 검토한 ISBN을 여기 둔다 (npm run migrate -- legacy-isbn). 구매 요청에 ISBN이 있으면 그쪽이 먼저
alter table public.journals
  add column legacy_isbn text check (legacy_isbn ~ '^97[89][0-9]{10}$');

-- journals는 컬럼 단위로 읽기 권한을 준다 (ai_assisted는 숨김, 20261023000009)
grant select (legacy_isbn) on public.journals to authenticated;
