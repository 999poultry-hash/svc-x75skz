# 리프트체크 실시간 TV 관제판 — Supabase 무료 연결 가이드 (5분)

관제판 주소: **https://999poultry-hash.github.io/svc-x75skz/forkcare/tv/**

> 키가 없어도 관제판은 `로컬 데모(가상 샘플)`로 바로 동작합니다.
> 아래 순서대로 하면 `Supabase 실시간` 모드로 바뀌고, 다른 기기에서 넣은 방문 기록이 TV에 자동 반영됩니다.

---

## 1단계 · Supabase 프로젝트 만들기 (약 2분)

1. https://supabase.com 접속 → **Start your project** → GitHub 또는 Google 계정으로 로그인
2. **New project**
   - **Project name**: `forkcare` (아무 이름이나 가능)
   - **Database Password**: 아무 비밀번호나 정해 적어 둔다 (관제판에는 안 씀)
   - **Region**: **Northeast Asia (Seoul)** 선택 ← 한국에서 가장 빠름
   - **Create new project** → 1~2분 기다리면 프로젝트가 열린다

## 2단계 · SQL 스키마 한 번에 실행 (약 1분)

1. 왼쪽 메뉴 **SQL Editor** → **New query**
2. 이 저장소의 [`forkcare/tv/supabase-schema.sql`](./supabase-schema.sql)
   파일 내용 **전체를 복사해서** 붙여넣기
3. 오른쪽 아래 **Run** (또는 Ctrl+Enter)
4. 맨 아래에 **Success** 가 뜨면 끝.
   - `sites` · `equipment` · `visits` 테이블 3개가 생기고
   - 실시간 publication 등록 + RLS 기본 정책 + **가상 샘플 3곳**(샘플물류·샘플정밀·샘플냉동)이 들어간다
   - 여러 번 실행해도 안전하다 (이미 있으면 건너뜀)
5. 왼쪽 **Table Editor** 에서 `sites` 를 눌러 샘플 3곳이 보이는지 확인

## 3단계 · URL 과 Anon Key 복사 (약 30초)

1. 왼쪽 맨 아래 **Project Settings**(톱니 ⚙) → **API** (또는 **Data API**)
2. 두 줄을 복사해 둔다
   - **Project URL** — `https://xxxxxxxxxxxx.supabase.co`
   - **anon public** key — `eyJhbGciOi...` 로 시작하는 긴 문자열
     (⚠️ `service_role` 키가 아니라 **anon public** 키를 쓴다)

## 4단계 · 관제판에 붙여넣고 연결 테스트 (약 30초)

1. TV/PC에서 **https://999poultry-hash.github.io/svc-x75skz/forkcare/tv/** 열기
2. 오른쪽 위 **`설정/데이터`** 버튼 클릭
3. **2 · Supabase 실시간 연결** 칸에
   - `Supabase URL` → Project URL 붙여넣기 (`https://...supabase.co`)
   - `Anon Key (anon public)` → anon public 키 붙여넣기
4. **`연결 테스트`** 클릭
   - 성공하면: `연결 성공 · sites 3 · equipment 6 · visits 4 ...` 메시지가 뜨고
   - 헤더의 모드 배지가 **`● Supabase 실시간`** 으로 바뀐다
   - 지도에 샘플 3곳(샘플물류·샘플정밀·샘플냉동)이 뜬다
5. 한 번 연결하면 브라우저에 URL·키가 저장돼 **다음부터는 켜자마자 자동 연결**된다.
   - 되돌리려면: `설정/데이터` → **`로컬로 되돌리기`**

> 연결은 **REST(https) 10초 안전 폴링**으로 항상 동작하고,
> 인터넷이 열려 있으면 `@supabase/supabase-js`(CDN)를 자동으로 불러와
> WebSocket 실시간 구독까지 함께 켠다. CDN이 막혀 있어도 앱은 죽지 않는다.

## 5단계 · 데이터 넣고 지우기

**쉬운 방법 — Table Editor (엑셀처럼 편집)**
- `sites`: 업체명 / address(주소) / **region(구역명)** / district(시·군) / lat·lng(위도·경도, 선택) /
  unit_count(대수) / phone / memo
  - `region` 은 지도 구역과 자동 매칭된다: `대구 성서·달서`, `구미`, `경산 진량`, `왜관`, `포항`, `영천`, `김천`, `안동`
  - (그 밖의 지역명을 쓰면 `기타 지역`으로 묶이고, lat·lng를 넣으면 그 좌표에 찍힌다)
- `equipment`: site_id(어느 업체) / code(호기) / model(모델) / qr_code / load_voltage(최근 부하전압) / load_checked_at(2달 점검일)
  - v1.2 선택 컬럼(엔진차): `fuel_type`('electric' 전동 · 'diesel'/'lpg'/'engine' 엔진) · `plate_no`(건설기계 번호판) · `inspection_date`(엔진 정기검사 만료일) · `hour_meter`(가동시간 hr) — 기존 DB에도 `alter table ... add column if not exists`로 자동 추가됩니다.
- `visits`: site_id / equipment_id / visited_at(방문 시각) / water_l(보충 L) / base_voltage / load_voltage / tire / grease / photo_url / engineer / note

**SQL 로 넣기 — SQL Editor 에서 실행**
```sql
-- 1) 업체
insert into public.sites (name, address, region, district, lat, lng, unit_count, phone, memo)
values ('예시기업', '대구 달서구 성서공단로 00', '대구 성서·달서', '대구', 35.84, 128.51, 5, '053-000-0000', '새 업체');

-- 2) 장비 (방금 넣은 업체에 호기 5대)
insert into public.equipment (site_id, code, model, qr_code)
select id, 'F-01-0' || g, '도요타 8FBR15', 'forkcare://F-01-0' || g
from public.sites, generate_series(1,5) g
where name = '예시기업';

-- 3) 방문 기록
insert into public.visits (site_id, visited_at, water_l, base_voltage, load_voltage, tire, grease, engineer, note)
select id, now(), 5, 48.5, 48.1, '양호', '구동부,엑슬', '김기사', '증류수 5L 보충'
from public.sites where name = '예시기업';
```

**관제판에서도 쓸 수 있다**
- 업체 핀 클릭 → 드로어 → **`✓ 방문 완료 체크 (+5L)`** → `visits` 테이블에 자동으로
  한 줄이 들어간다(water_l=5, engineer=김기사, note=`TV 관제판 방문완료 체크`).
- 다른 기기(폰·PC)에서 같은 Supabase에 넣은 기록은 10초 이내(WebSocket이 되면 즉시) TV에 반영된다.

## 무료 플랜 주의사항

- Supabase Free: DB 500MB · 트래픽 5GB/월 · 실시간 동시 연결 200개 (관제판 1~2대에는 차고 넘침)
- **7일 동안 아무 요청이 없으면 프로젝트가 일시정지(paused)** 된다.
  → 대시보드에서 **Restore** 누르면 되고, 평소 관제판을 켜 두면 자동으로 요청이 있어 멈추지 않는다.
- 프로젝트 2개 이상 무료로 쓸 수 있다.

## 보안 — 꼭 읽어 주세요

- **anon key** 는 "공개돼도 되는 키"다. 브라우저에 들어가도 된다. (비밀 키 `service_role` 은 절대 넣지 말 것)
- 위 스키마의 RLS 기본 정책은 **프로토타입용**으로, anon 키로 `sites`·`equipment`·`visits` 읽기/쓰기를 허용한다.
  - URL과 anon key를 아는 사람은 누구나 데이터를 읽고 방문 기록을 추가할 수 있다.
  - **실제 거래처명·전화번호·담당자 등 민감한 정보를 넣기 전에** `supabase-schema.sql` 맨 아래
    "보안 강화" 주석을 보고 anon 쓰기 정책을 지우고 로그인(authenticated)만 허용하도록 바꾼다.
  - 이 단계에서는 관제판에 로그인 기능이 없어 anon 읽기가 필요하므로, 주소·연락처는 최소한만 두고
    사진은 Supabase **Storage**에 올려 공개 URL만 `photo_url` 에 적는 방법을 권한다.

## 문제 해결

| 증상 | 원인 / 해결 |
|---|---|
| `연결 실패: HTTP 404 · {"message":"relation \"public.sites\" does not exist"}` | 2단계 SQL을 아직 실행하지 않음 → SQL Editor에서 `supabase-schema.sql` 전체 Run |
| `연결 실패: HTTP 401` | anon key를 잘못 복사(공백·줄바꿈) 또는 `service_role` 키를 넣음 → **anon public** 키 다시 복사 |
| `응답 시간 초과(9초)` / 네트워크 오류 | URL 오타 확인(`https://xxxx.supabase.co`, 끝에 `/` 없이), 학교·회사 방화벽이면 다른 네트워크에서 시도 |
| 연결은 되는데 지도가 비어 있다 | `sites` 테이블이 비었거나 `active=false` → Table Editor 에서 샘플 3곳 확인 |
| 실시간이 안 붙는 것 같다 | 정상: 10초마다 REST 폴링으로 동기화된다. WebSocket(CDN) 구독은 연결되면 자동으로 함께 켜진다 |
| 연결을 취소하고 데모로 돌아가기 | `설정/데이터` → **`로컬로 되돌리기`** (또는 **`샘플로 초기화`**) |
| 프로젝트가 paused | supabase.com 대시보드 → 프로젝트 → **Restore project** |

## 같은 브라우저에서 현장 앱(`/forkcare/`)과 연결하기

- 현장 앱(https://999poultry-hash.github.io/svc-x75skz/forkcare/) 헤더의 **`TV 관제판`** 버튼으로 관제판을 열 수 있다.
- 현장 앱에서 방문 기록을 저장하면 **`BroadcastChannel('forkcare-live')` → `forkcare:state-saved`** 메시지를 보내고, 같은 브라우저에 열려 있는 관제판 탭이 **자동으로 현장 앱 기록을 다시 불러와 즉시 갱신**된다. (별도 버튼 불필요 · 수동으로는 `설정/데이터` → **3 · 같은 브라우저 실시간 동기화** → **`현장 앱 기록 불러오기`**)
- **다른 기기(폰 ↔ TV)까지 이어려면 Supabase를 연결한다.**
  - 현장 앱 헤더 오른쪽 **⚙(설정 · 연동)** → `Supabase URL` / `Anon Key` 입력 → **`연결 테스트`** → `로컬로 되돌리기`.
  - 관제판과 **같은 테이블(`sites` · `equipment` · `visits`)** 을 쓴다. 현장 앱은 방문 저장 시 `visits`에 POST하고, `sites`·`equipment`에 해당 업체/호기가 없으면 자동으로 등록한다.
  - 전송에 실패해도 로컬 저장은 그대로 유지되고, 실패 건은 **미전송 큐**에 쌓여 연결이 돌아오면 자동 재전송된다(설정 화면에 `미전송 N건` 표시).
- 관제판 탭 여러 개를 켜 두면 **BroadcastChannel `forkcare-live`** 로 서로 즉시 동기화된다.
  (한 탭에서 `방문 완료 체크` → 다른 탭의 핀·KPI·피드·조치 큐가 바로 갱신)
