# 시끌북적

독서 동아리 운영 사이트. 구글 시트로 하던 구매 요청·예산·일지·주문 관리를 옮긴다.

- 스택: Next.js 16 (App Router) + Supabase (Auth·Postgres·RLS) + Vercel
- 핵심 규칙: 회차(읽는 달) 기준, 1인 회차당 30,000원 엄격 차단, yes24·교보문고 도서만
- 회차 단계: 회차 만들기 → 요청 받는 중 → [요청 마감하기] → 읽는 중 → [회차 마감하기] → 마감

## 로컬에서 실행

필요: Node 22 (`.nvmrc`), Docker

```bash
npm install
npm run db:start            # 로컬 Supabase (DB·인증·메일함·Realtime). 처음엔 이미지 받느라 몇 분 걸림
cp .env.example .env.local  # npx supabase status 의 PUBLISHABLE_KEY, SECRET_KEY를 채우고 NEXT_PUBLIC_DEV_EMAIL_LOGIN=true
npm run db:reset            # 마이그레이션 + 예시 데이터(supabase/seed.sql)
npm run dev                 # http://localhost:3000
```

로컬 로그인: 로그인 화면 아래 "이메일 링크로 로그인(개발용)"에 예시 멤버 이메일을 넣고, 메일함 http://127.0.0.1:54324 에서 링크를 누른다.

| 계정 | 권한 |
|---|---|
| haneul.kim@sikkeul.test | 관리자(총무) |
| seojun.park@sikkeul.test | 일반 멤버 |

명단에 없는 이메일은 가입 훅(`hook_before_user_created`)이 거부한다. 운영에서는 Google 로그인만 켠다.

## 주문·배송과 Slack (2단계)

- 관리자 > 주문·배송: 미배정 요청을 구매처별 장바구니 묶음에 담는다. 요청 서점과 구매처가 달라도 된다(교보 요청을 yes24에서 구매)
- 묶음 이름은 회차·구매처별 순번(yes24 1차, 교보문고 2차). 장바구니 → 주문완료(주문일·도착 예정일·실결제액) → 배송완료
- 주문완료·배송완료 때 Slack 공지(멘션, 도착 예정일, 주문 이미지 첨부). 묶음당 종류별로 한 번만 나간다
- 영수증은 Supabase Storage 비공개 버킷(`receipts`)에 브라우저가 직접 올린다(이미지는 압축)
- 관리자 > 회차 현황: 잔액 있는 사람을 골라 커피 예정으로 묶기 → 사용완료(실결제액) → 영수증

## 활동 사진

- 회사 활동비는 활동 사진이 있는 사람 몫만 나온다. 관리자 > 활동 사진(`/admin/photos`)에서 회차마다 사진을 찍은 참가자를 눌러 체크하고 [저장]한다. 단체 사진이면 [모두 체크] 뒤 빠진 사람만 다시 누른다. 누가 언제 체크했는지 `cycle_participants.photo_checked_at`·`photo_checked_by`와 감사 로그에 남는다. 체크는 회차마다 따로다
- 주문·배송의 미배정 요청은 "주문할 요청"(체크한 사람)과 "사진 대기"(체크 전, 사람별)로 나뉜다. 사진 대기 요청은 담거나 끌 수 없고, 묶음 담기 DB 함수(`put_into_bundles`·`add_to_bundle`)도 `PHOTO_PENDING`으로 거절한다. 요청 자체는 막지 않는다(한도도 그대로 잡힌다)
- 체크를 풀어도 이미 묶음에 든 책은 자동으로 빼지 않는다. 저장할 때 확인창이 뜨고, 묶음 줄에 "사진 아직"이 보여 총무가 직접 [빼기]한다
- 회차를 마감하면 남은 사진 대기 요청은 취소된다(`cancel_reason = '사진 대기 · 회차 마감'`). 마감 확인창에 건수가 나오고, [회차 다시 열기]로 되돌리면 되살아난다. 시트에서 옮긴 요청은 건드리지 않는다
- 멤버는 구매 요청의 내 요청(안내 한 줄 포함)과 내 기록에서 "사진 대기"를 본다. 다른 사람의 체크 여부는 RLS로 보이지 않는다
- 관리자 목차의 "활동 사진 · 아직 N"은 주문·배송이 처음 여는 회차(요청 중 → 읽는 중)의 체크 전 활동 멤버 수
- 이 기능 전에 요청을 마감한 회차(읽는 중·마감)는 마이그레이션에서 모두 체크로 옮겼다(화면에 "확인 · 이 기능 전 회차"). 시안은 Doan 캔버스 `activity-photo`

## 벌점

- 0.5점 단위, 3점이 쌓이면 퇴출 대상. 추가·지우기는 운영진만 DB 함수(`admin_add_penalty`·`admin_delete_penalty`)로 한다
- 멤버는 벌점 화면(`/penalties`)·내 기록에서 자기 벌점과 내역만 본다. 누적 현황과 다른 사람의 내역은 운영진·보기 전용만 보고, 주소나 API로 불러도 RLS(`penalties_select`)가 자기 행만 돌려준다

## 일지·AI 초안·마감 알림 (4단계)

- 일지 쓰기: 읽는 중인 회차에, 그 회차에 본인이 신청한 책으로 한 편(500자 이내). 일지 마감일이 지나도 쓸 수 있고 "지각"으로 표시된다. 회차를 마감하면 읽기 전용
- 모두의 일지(`/journals`): 회차별로 멤버 모두의 일지를 읽는다(시트 시절처럼 공개). AI 초안 사용 여부(`ai_assisted`)는 컬럼 권한으로 숨긴다
- 아직 안 쓴 사람: 모두의 일지 위에 마감 알림과 같은 기준(활동 중인 참가자 중 책을 신청했는데 일지가 없는 사람)으로 이름을 보여준다. 마감된 회차에도 남는다. 참가자 명단은 RLS로 본인 행만 보이므로 이름만 돌려주는 `journal_pending` RPC로 읽는다
- [CSV 내려받기]·[시트에 올리기]: 운영진(관리자)만 보이고, 주소로 직접 불러도 막는다. [시트에 올리기]는 누를 때마다 구글 시트의 회차 탭(`2026.11`)을 지금 일지로 통째로 덮어쓴다(자동 동기화 없음). 두 버튼이 같은 표(`src/lib/journal-sheet.ts`)를 쓴다: 그 회차 참가자 중 활동 중인 멤버 전원을 이름 가나다순으로, 일지를 안 쓴 사람은 책·독후감 칸을 비워 둔다(탈퇴한 사람은 일지를 썼을 때만 나온다)
- AI 초안: 책 소개(카카오) + 내 메모로 초안을 만들어 미리보기 → [본문에 넣기]. Gemini → Groq 순서로 시도하고, 둘 다 안 되면 프롬프트를 복사해 다른 AI에 붙여 넣는다. 1인 하루 10회
- 마감 알림: 매일 오전 9시대(Vercel Cron `0 0 * * *` UTC) `/api/cron/daily`가 마감일이 지난 회차의 미제출자를 동아리 채널에 멘션한다. 요청 마감 알림은 [요청 마감하기], 일지 알림은 [회차 마감하기]를 누르면 멈춘다. 같은 날 두 번 불려도 한 번만 나간다
- 관리자 > 설정 > Slack 알림: 대상·문구 미리보기, [지금 보내기], 발송 기록
- 총무 알림: 멤버가 책을 요청하거나 일지를 처음 쓰면 봇이 총무(운영진 중 직함에 "총무"가 들어간 사람)에게 DM을 보낸다(시트 시절 Slack 워크플로 알림 대신). 요청·일지마다 한 번, 응답을 보낸 뒤(`after`) 보내서 멤버는 기다리지 않는다. 일지를 고쳐 써도 다시 보내지 않는다
- 멤버 Slack 연결: 관리자 > 멤버의 Slack 칸은 상태(연결·미연결·확인 전)만 보이고, 누르면 연결 창에서 Slack 이름·ID를 보고 바꾼다. 미연결이면 Slack 멤버 ID(U…, 프로필 → ⋮ → 멤버 ID 복사)를 넣는다. 프로필 링크를 붙여 넣어도 된다. 저장할 때 `users.info`로 사람 계정인지 확인하고 Slack 이름(`members.slack_name`)을 같이 남겨 표에 보여 준다. 같은 ID는 두 멤버에 못 넣는다(unique). [이메일로 찾기]는 Google 이메일로 `users.lookupByEmail`. 연결 끊기는 없다: 비어 있으면 알림을 보낼 때 이메일로 찾아 자동 연결하기 때문. 봇이 설정 전이면 형식만 보고 "확인 전"(`slack_checked = false`)으로 저장하고, 봇 설정 뒤 첫 알림 때 확인해 이름을 채운다(없는 계정이면 멘션하지 않음). 이 기능 전에 이메일로 자동 연결된 ID는 확인된 것으로 두고, 이름은 연결 창을 열 때 Slack에서 받아 저장한다

AI 키: `GEMINI_API_KEY`(https://aistudio.google.com/apikey), `GROQ_API_KEY`(https://console.groq.com/keys). 무료 등급은 입력이 학습에 쓰일 수 있어 메모에 개인정보를 넣지 않도록 화면에 안내한다. 로컬 E2E에서는 `AI_FAKE=true`로 가짜 초안을 쓴다(운영에서는 무시).

크론: `CRON_SECRET`을 Vercel 환경변수에 넣으면 Vercel이 `Authorization: Bearer <값>`으로 부른다. 로컬 확인은 `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily`.

Slack 연결: `.env.local`에 `SLACK_BOT_TOKEN`(scopes: `chat:write`, `files:write`, `users:read`, `users:read.email`), `SLACK_CHANNEL_ID`를 넣고 `SLACK_DRY_RUN=false`. 봇을 공지 채널에 초대해야 한다. 값이 없으면 실제로 보내지 않고 "기록만 남김"으로 처리되며, 나중에 [공지 다시 보내기]로 보낼 수 있다.

## yes24 Open API (뭐 읽지? · 주문 가격 · 일지 표지)

`YES24_API_KEY`(https://developers.yes24.com, 동아리 공용 yes24 계정으로 발급)를 서버 환경변수에만 넣는다. 없으면 아래 기능이 숨고 지금처럼 동작한다. 기본 키는 하루 20,000건·초당 10건. 시안은 Doan 캔버스 `yes24-books`, 검색은 `book-search-drafts`(A안)

- **뭐 읽지?**(`/requests/discover`, 구매 요청 머리의 버튼): yes24 베스트셀러·스테디셀러·주목할 신간을 허용 분야별로 20권씩. 카드에서 [이 책 요청하기] → 확인창(회차·yes24 판매가·남는 금액) → [요청하기]로 그 자리에서 요청된다. 서버가 yes24에서 지금 판매가·ISBN을 다시 받아 `store_lookups`에 쓰고 구매 요청 폼과 같은 `create_request`를 부른다(한도·중복·총무 DM 그대로). 확인창에 보인 금액과 yes24 가격이 달라졌으면 요청하지 않고 새 금액을 보여 준다
- **뭐 읽지? 검색**: 추천 목록 위 검색 칸(`?q=`)으로 yes24 국내도서를 제목·작가·출판사·ISBN으로 찾는다(`goods/itemList`, `category=BOOK`). 찾으면 탭·분야 칩 자리에 결과 머리(권수·정확도순/신간순·[추천 목록으로])가 오고, 카드·확인창·요청은 추천 목록과 같다. 정렬은 실제 응답으로 골랐다: 정확도순 `DEFAULT`, 신간순 `RECENT`(`RELATION`은 세트·특별판이 먼저 나와 안 쓴다). yes24가 오타를 고쳐 찾아도 응답에 표시가 없어 결과만 보여 준다. 책 요청 폼의 링크 칸 안내에서도 이어진다
- 카드 상태는 폼·DB와 같은 기준(`cardState`): 이번 회차에 같은 ISBN으로 요청한 책은 "이미 요청했어요", 남은 금액(한도 − 요청 − 커피 예약)보다 비싸면 흐리게. 품절·절판·성인 도서는 목록에서 뺀다(예약판매는 보여 준다)
- **추천 분야**: 관리자 › 설정 › 뭐 읽지? 추천 분야. yes24 국내도서 분야(`001001xxx`) 중 회사 규정상 주문할 수 있는 분야를 체크한다(`discover_categories`, `admin_set_discover_categories`, 감사 로그). yes24 API는 분야를 하나씩만 받아 "전체" 칩은 없다. 검색 결과는 분야가 섞여 오므로 응답의 분야 이름(`goodsSortNm`의 국내도서 바로 아래, 예: `국내도서-소설/시/희곡`)이 고른 분야에 없으면 요청 버튼을 잠근다(분야를 모르면 막지 않음). 링크로 붙인 책은 분야로 막지 않는다
- **링크 요청은 그대로**(yes24·교보문고). yes24 링크는 상품 페이지 대신 API로 조회하고(실패하면 페이지 읽기), 교보는 지금처럼 페이지를 읽는다
- **주문·배송**: 묶을 요청과 장바구니 yes24 묶음의 책마다 지금 yes24 판매가가 요청 금액과 다르면 줄에 보인다(오르면 빨강), 판매중이 아니면 경고(품절·절판·예약판매). 교보 요청을 yes24에서 살 때 ISBN으로 찾은 yes24 상품 페이지가 검색 결과 대신 열린다. 장바구니 묶음에 지금 가격 기준 예상 결제액과 [가격 다시 확인]. 교보에서 사는 묶음·주문한 묶음은 그대로
- **모두의 일지 표지**: 일지 카드 왼쪽에 yes24 표지(누르면 상품 페이지). 저장된 정보를 읽고, 아직 물어본 적 없는 책은 그 자리에서 받아 와(최대 2.5초, 20권) 처음 보는 사람에게도 표지가 보인다. 그 안에 못 받은 책은 응답을 보낸 뒤(`after`) 마저 채운다. ISBN이 없는 책은 책 아이콘
- **캐시**: 책 한 권은 `books`(ISBN 기본키)의 yes24 칸에 저장해 같은 책은 다시 묻지 않는다. 표지·상품 링크는 계속 쓰고, 가격·판매 상태는 1시간이 지나면 다시 받는다(`yes24_checked_at`, 약관: 변동 정보는 최신 유지). yes24에 없는 책도 하루 동안 다시 묻지 않는다. 추천 목록은 Next 데이터 캐시로 1시간, 검색 결과는 10분(우리 DB에 쌓지 않는다: 약관의 대량 수집 금지). 여러 권을 한꺼번에 물을 때는 초당 8건씩
- **출처 표시**(약관): 표지·카드는 yes24 상품 페이지로 연결하고, 화면 아래에 "도서 정보 제공 YES24" 로고. 애드온(제휴 수익) 링크(`addOnLink`)는 쓰지 않는다

## 같이 읽는 중

- 로그인 후 모든 화면에서, 지금 이 탭을 보고 있는 멤버 수만큼 본문 오른쪽 빈칸 바닥 선반에 동물이 앉아 책을 읽는다. 이름은 안 나오고 숫자(`같이 읽는 중 7명`)와 내 캐릭터 위 `나` 딱지만 보인다
- Supabase Realtime Presence 비공개 채널 `reading-room`. `realtime.messages` RLS(`can_join_reading_room`)가 활동 멤버만 들여보낸다. presence에는 브라우저마다 만든 무작위 키와 동물 번호만 싣는다(멤버 id 없음). 같은 브라우저의 탭 여러 개는 한 마리
- 동물은 들어올 때 아무도 안 쓰는 것 중 무작위(25마리, `src/components/readers/`). 다른 탭·창에 5분 넘게 있으면 일어나고 돌아오면 다시 앉는다(잠깐 바꾸는 건 그대로). 모바일(768px 미만)은 연결하지 않는다
- Realtime은 브라우저 하나의 presence 신호를 30초에 5번 안팎만 받고, 넘치면 그 채널을 닫는다. 그래서 같은 신호는 다시 보내지 않고, 탭 전환에는 신호를 보내지 않으며, 서버가 채널을 닫으면 30초 뒤 다시 들어간다
- 빈칸이 두 마리 폭보다 좁으면(화면 폭 약 1600px 미만) 숨긴다. 숨겨져도 접속 수에는 잡힌다. 계산은 `src/lib/reading-room.ts`, 시안은 Doan 캔버스 `reading-room-drafts`
- 로컬 확인: `npm run db:start`가 Realtime도 띄운다. 이미 Realtime 없이 띄워 두었다면 `npx supabase stop` 후 다시 `npm run db:start`(데이터는 남는다)

## 모두의 일지 시트 연결

사이트가 시트에 직접 쓰지 않고, 시트에 붙인 Apps Script 웹 앱에 표를 보낸다. Google Cloud 프로젝트·서비스 계정이 필요 없고, 스크립트는 시트 주인 권한으로 돈다.

1. 일지를 모을 구글 시트를 새로 만들고 확장 프로그램 > Apps Script에 `scripts/sheets/journals.gs`를 붙여 넣는다
2. 프로젝트 설정 > 스크립트 속성에 `SECRET`(긴 임의 문자열, 예: `openssl rand -hex 32`)을 넣는다
3. 배포 > 새 배포 > 웹 앱: 실행 사용자 "나", 액세스 "모든 사용자" → 권한 승인 → 웹 앱 URL(`.../exec`)을 복사한다
4. Vercel 환경변수에 `JOURNAL_SHEET_WEBAPP_URL`(3의 URL), `JOURNAL_SHEET_SECRET`(2와 같은 값)을 넣는다

- 회사 Workspace 계정에서 액세스 "모든 사용자"가 안 보이면 관리자가 막아 둔 것이다. 개인 Google 계정으로 시트를 만들면 된다
- 스크립트를 고치면 배포 관리 > 수정 > 새 버전으로 다시 배포해야 반영된다(URL은 그대로)

## 시트 이관 (3단계)

11월 회차 주문이 끝난 뒤 한 번 실행한다. 원본 CSV·매핑표·리포트는 `data/legacy/`에 생기고 커밋되지 않는다(개인정보·독후감 원문).

1. 두 시트를 "링크가 있는 모든 사용자: 보기"로 열고 `npm run migrate -- fetch`
2. `npm run migrate -- members` → `data/legacy/members.csv`의 `email` 칸에 각자 로그인할 Google 이메일을 채운다(탈퇴 멤버는 비워도 됨). `delivery_note`는 가장 최근 탭의 이름 메모라 오래된 것은 지운다
3. `npm run migrate -- import --dry-run --prod` → 운영 DB에 넣어 보고 되돌린다. `data/legacy/report.md`를 총무가 확인
4. `npm run migrate -- import --prod` → 시트를 보기 전용으로 바꾸고, 사이트에서 12월 회차를 만든다

이관 뒤 시트에 일지가 늦게 채워졌으면 `fetch` 후 `npm run migrate -- journals --tab=2026-10 --prod`(먼저 `--dry-run`). 빠진 일지만 넣고 이미 있는 일지는 건드리지 않는다. `import`를 다시 돌리면 사이트에서 바꾼 요청·회차 상태까지 시트 값으로 덮인다

이관 일지의 표지(모두의 일지): 시트에는 ISBN이 없어 표지를 찾을 수 없다. 2026-12-07에 아래 순서로 채웠다 (221편 중 209편)
1. `npm run migrate -- backfill-isbn --all --prod` → 일지가 이어진 요청 중 서점 링크가 있는 것은 그 상품 페이지의 ISBN을 요청에 채운다
2. `npm run migrate -- legacy-isbn search --prod` → 그래도 ISBN이 없는 이관 일지를 제목으로 찾아(같은 제목을 ISBN과 함께 요청한 책 → 카카오 책 검색) `data/legacy/legacy-isbn.csv`로. 사람이 확인하고 틀린 ISBN은 고치거나 지운다
3. `npm run migrate -- legacy-isbn apply --prod`(먼저 `--dry-run`) → `journals.legacy_isbn`에 넣는다. 일지 날짜는 그대로

옮기는 규칙
- 회차는 탭 이름(읽는 달)으로 정한다. 한도 30,000원, 2026.10·11만 45,000원(9월 휴회 보전). 가장 최근 회차는 "읽는 중", 나머지는 "마감"(`--reading=YYYY-MM|none`)
- 구분: 배송완료·주문완료는 그대로, 주문변경·0원은 취소, 공란은 마감 회차면 배송완료. 이름 옆 괄호 메모는 떼어 낸다. 2026.07 45행(8월 탭과 중복)은 뺀다
- 지출: 서점 결제는 "시트 기록" 묶음(어떤 요청이 들어갔는지는 연결하지 않음, 영수증은 드라이브 링크·파일 이름), 스타벅스·커피·원두는 커피 묶음(명단의 잔액을 예약액으로)
- 일지: 같은 회차에 본인이 신청한 책과 제목 유사도 0.8 이상이면 연결하고, 아니면 원본 제목만 남긴다. 작성일을 모르는 일지(2026.04 이후)는 회차 1일로 표시
- 한도 검사는 이관 중에만 끈다(`app.bypass_budget`, 로그인 사용자 요청에는 무시됨). 과거 초과 30건은 리포트에 적힌다
- 다시 실행해도 안전하다: 모든 행이 `legacy_ref`(예: `s1:2026.10:r23`)로 덮어써지고, 바뀐 행만 갱신한다

## 운영 Supabase

- 프로젝트 `bookhive`(서울, ap-northeast-2). 마이그레이션은 예시 데이터 없이 `supabase db push --db-url <session pooler URL>`로 올린다
- 가입 제한: 대시보드 Authentication > Auth Hooks > Before User Created → Postgres `public.hook_before_user_created` (설정 완료)
- 접속 정보는 `.env.supabase-prod`(커밋 금지)에 둔다. 앱 키는 Vercel 환경변수에만 넣는다

## 검사

```bash
npm run typecheck && npm run lint
npm test                   # 단위: URL 판정·서점 페이지 추출·날짜/금액·에러 문구·Slack 호출·Slack 멤버 ID 입력·공지 문구·글자 수·AI 공급자 전환·알림 문구·시트 파서·일지 내보내기(CSV)·벌점 누적·같이 읽는 중 자리 계산
npm run test:db            # pgTAP: 한도·잠금·권한·가입 훅·묶음·커피·영수증·감사 로그·일지·AI 횟수·미작성자·함수 권한·이관 예외·벌점·같이 읽는 중 채널 권한·멤버 Slack 연결·활동 사진·보기 전용 (234개)
npm run test:integration   # 실제 동시 요청으로 한도 검증 (로컬 Supabase 필요)
```

## 구조

```
supabase/migrations/   테이블·RLS·DB 함수 (한도 검사는 enforce_budget 트리거)
supabase/tests/        pgTAP
src/lib/books/         URL 판정(parse-store-url), 서점 페이지 추출(extract), 조회+캐시(lookup)
src/lib/data.ts        화면용 조회
src/lib/ai/            AI 초안 (Gemini → Groq → 프롬프트 반환)
src/lib/reminders.ts   마감 알림 대상·문구·발송
src/app/(app)/         로그인 후 화면 (홈, 구매 요청, 일지, 내 기록, 벌점, 관리자)
src/app/api/books/     링크 붙여넣기 시 책 정보 조회
src/app/api/ai/        AI 초안
src/app/api/cron/      매일 마감 알림 (vercel.json)
scripts/migrate/       시트 이관 (parse.ts 순수 파서, run.ts CLI)
```
