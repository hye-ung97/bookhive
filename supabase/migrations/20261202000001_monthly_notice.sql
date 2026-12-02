-- 활동 안내 공지: 회차를 열 때 운영진이 설정 화면에서 동아리 채널에 @channel로 보내는 공지.
-- 다시 보낼 수 있어서 보낼 때마다 기록이 한 줄씩 생긴다 (dedupe_key: monthly_notice:{회차}:{보낸 시각}).
-- 보낸 문구는 message에 남겨 설정 화면에 "보낸 메시지"로 다시 보여 준다.
alter table public.notification_logs drop constraint notification_logs_kind_check;
alter table public.notification_logs add constraint notification_logs_kind_check
  check (kind in ('order_done', 'delivery_done', 'request_reminder', 'journal_reminder', 'admin_digest', 'new_request', 'new_journal', 'monthly_notice'));
