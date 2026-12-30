-- ============================================================================
-- 리프트체크 실시간 TV 관제판 (/forkcare/tv/) — Supabase 무료 DB 스키마
-- ----------------------------------------------------------------------------
-- 사용법: supabase.com → 프로젝트 → 왼쪽 SQL Editor → New query →
--         이 파일 전체를 붙여넣고 [Run] (여러 번 실행해도 안전하게 작성됨)
-- 테이블: public.sites / public.equipment / public.visits
--   · sites     업체(거래처) — 주소·구역·좌표·대수·담당·메모
--   · equipment 장비(호기)   — 사이트별 지게차, 호기 코드·모델·QR·최근 부하전압·2달 점검일
--                              + 기종(fuel_type: electric/전동 · diesel·lpg/엔진) · 번호판(plate_no) · 엔진 정기검사일(inspection_date) · 가동시간(hour_meter)
--   · visits    방문 기록    — 방문 시각·5L 보충량·기본/부하전압·타이어·그리스·사진 URL·기사명
-- 실시간: supabase_realtime publication 에 세 테이블 추가 (관제판이 즉시 반영)
-- 보안:   이 파일은 빠른 프로토타입용으로 anon 키 읽기/쓰기를 허용한다.
--         실제 거래처·연락처를 넣기 전에 아래 "보안 강화" 주석을 참고할 것.
-- ============================================================================

-- 0) 확장 (uuid 기본값용)
create extension if not exists pgcrypto;

-- ────────────────────────────────────────────────────────────────────────────
-- 1) sites — 업체(거래처)
--    구역(region) 예: '대구 성서·달서', '구미', '경산 진량', '왜관', '포항', '영천', '김천', '안동', '서울', '오송', '부산', '함안', '거제', '산청'
--    ※ 지역명·주소는 관제판 전국 지도의 시·군과 자동 매칭된다. (위도·경도가 있으면 전국 어디든 그 좌표로 표시)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.sites (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,                          -- 업체명
  address     text not null default '',               -- 주소
  region      text not null default '',               -- 구역명 (지도 매칭용, 예: '구미')
  district    text not null default '',               -- 시/군 (예: '경북 구미')
  lat         double precision,                       -- 위도 (선택 — 있으면 지도에 실제 좌표로 배치)
  lng         double precision,                       -- 경도 (선택)
  unit_count  integer not null default 0,             -- 관리 대수 (equipment 가 비었을 때 표시용)
  phone       text not null default '',               -- 전화번호
  memo        text not null default '',               -- 메모
  active      boolean not null default true,          -- false 면 관제판에서 숨김
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ────────────────────────────────────────────────────────────────────────────
-- 2) equipment — 장비(호기)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.equipment (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references public.sites(id) on delete cascade,
  code             text not null default '',          -- 호기 코드 (예: 'F-014-01')
  model            text not null default '',          -- 모델 (예: '도요타 8FBR15')
  qr_code          text not null default '',          -- QR 스티커 값 (URL 또는 코드)
  load_voltage     numeric(4,1),                      -- 최근 부하전압(V) — 전동만. 47.0 미만이면 관제판 '배터리 주의'
  load_checked_at  date,                              -- 최근 2달 주기 부하전압 점검일 (전동, 56일 주기 계산)
  fuel_type        text not null default 'electric',  -- 기종: 'electric'(전동) / 'diesel' · 'lpg' · 'engine'(엔진)
  plate_no         text not null default '',          -- 건설기계 등록번호판 (엔진차, 예: '경북04가0001' — 가상 번호)
  inspection_date  date,                              -- 엔진 정기검사 만료일 (30일 이내 임박 · 지나면 초과)
  hour_meter       integer,                           -- 엔진 가동시간계(hr)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists equipment_site_idx on public.equipment(site_id);
-- 기존 설치 호환: v1.2에서 추가된 선택 컬럼 (이미 있으면 무시 — 여러 번 실행해도 안전)
alter table public.equipment add column if not exists fuel_type       text not null default 'electric';
alter table public.equipment add column if not exists plate_no        text not null default '';
alter table public.equipment add column if not exists inspection_date date;
alter table public.equipment add column if not exists hour_meter      integer;

-- ────────────────────────────────────────────────────────────────────────────
-- 3) visits — 방문 기록 (5L 보충·부하전압 이력)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.visits (
  id            uuid primary key default gen_random_uuid(),
  site_id       uuid not null references public.sites(id) on delete cascade,
  equipment_id  uuid references public.equipment(id) on delete set null,
  visited_at    timestamptz not null default now(),   -- 방문 시각
  water_l       numeric(4,1) not null default 5,      -- 증류수 보충량(L) — 5L 단위
  base_voltage  numeric(4,1),                         -- 배터리 기본 전압(V)
  load_voltage  numeric(4,1),                         -- 부하 전압(V)
  tire          text not null default '',             -- 타이어: 양호 / 주의 / 교체임박
  grease        text not null default '',             -- 그리스 부위: '구동부,엑슬,마스트'
  photo_url     text not null default '',             -- 사진 URL (Storage 공개 링크)
  engineer      text not null default '',             -- 기사명
  note          text not null default '',             -- 메모 (예: 'TV 관제판 방문완료 체크')
  created_at    timestamptz not null default now()
);
create index if not exists visits_site_at_idx on public.visits(site_id, visited_at desc);
create index if not exists visits_at_idx on public.visits(visited_at desc);

-- ────────────────────────────────────────────────────────────────────────────
-- 4) updated_at 자동 갱신 트리거
-- ────────────────────────────────────────────────────────────────────────────
create or replace function public.forkcare_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_sites_updated on public.sites;
create trigger trg_sites_updated before update on public.sites
  for each row execute function public.forkcare_touch_updated_at();

drop trigger if exists trg_equipment_updated on public.equipment;
create trigger trg_equipment_updated before update on public.equipment
  for each row execute function public.forkcare_touch_updated_at();

-- ────────────────────────────────────────────────────────────────────────────
-- 5) RLS (Row Level Security) 기본 정책 — anon 키로 읽기 + 방문 기록 쓰기
--    · 관제판은 anon key 하나로 동작한다. (로그인 없음)
--    · 아래 정책은 "프로토타입" 수준이다. 인터넷에 공개되는 anon key 이므로
--      민감한 실제 거래처·개인정보를 넣기 전에 "보안 강화" 주석을 적용할 것.
-- ────────────────────────────────────────────────────────────────────────────
alter table public.sites     enable row level security;
alter table public.equipment enable row level security;
alter table public.visits    enable row level security;

-- sites: 읽기 허용 / 쓰기는 프로토타입에서 anon 허용 (관리 화면·SQL 로 입력)
drop policy if exists "forkcare anon read sites"   on public.sites;
drop policy if exists "forkcare anon write sites"  on public.sites;
create policy "forkcare anon read sites"  on public.sites  for select using (true);
create policy "forkcare anon write sites" on public.sites  for all    using (true) with check (true);

-- equipment: 읽기 + 쓰기 허용 (프로토타입)
drop policy if exists "forkcare anon read equipment"  on public.equipment;
drop policy if exists "forkcare anon write equipment" on public.equipment;
create policy "forkcare anon read equipment"  on public.equipment for select using (true);
create policy "forkcare anon write equipment" on public.equipment for all    using (true) with check (true);

-- visits: 읽기 + 방문 기록 추가(insert) + 수정 허용 (관제판 '방문 완료 체크'가 insert)
drop policy if exists "forkcare anon read visits"   on public.visits;
drop policy if exists "forkcare anon insert visits" on public.visits;
drop policy if exists "forkcare anon update visits" on public.visits;
create policy "forkcare anon read visits"   on public.visits for select using (true);
create policy "forkcare anon insert visits" on public.visits for insert with check (true);
create policy "forkcare anon update visits" on public.visits for update using (true) with check (true);

-- ── 보안 강화 (실제 거래처 데이터 넣기 전) ────────────────────────────────
--  1) Supabase 대시보드 → Authentication → Users 에서 관제판 계정 1개를 만들고
--     (이메일 로그인) 아래처럼 anon 쓰기 정책을 지운 뒤 authenticated 만 허용한다.
--       drop policy "forkcare anon write sites" on public.sites;
--       drop policy "forkcare anon write equipment" on public.equipment;
--       drop policy "forkcare anon insert visits" on public.visits;
--       drop policy "forkcare anon update visits" on public.visits;
--       create policy "forkcare auth write sites" on public.sites
--         for all to authenticated using (true) with check (true);
--       create policy "forkcare auth write equipment" on public.equipment
--         for all to authenticated using (true) with check (true);
--       create policy "forkcare auth write visits" on public.visits
--         for all to authenticated using (true) with check (true);
--  2) 읽기도 로그인 사용자만 보게 하려면 select 정책의 `using (true)` 를
--     `to authenticated using (true)` 로 바꾼다.
--     (그러면 관제판도 로그인 세션이 있어야 데이터가 보인다 — 현재 관제판은 anon 전용)

-- ────────────────────────────────────────────────────────────────────────────
-- 6) Realtime — supabase_realtime publication 에 세 테이블 등록
--    (이미 등록돼 있으면 건너뜀 · 여러 번 실행해도 안전)
-- ────────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['sites', 'equipment', 'visits'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
exception when undefined_object then
  -- publication 이 없는 아주 오래된 프로젝트는 무시 (관제판은 REST 폴링으로도 동작)
  raise notice 'supabase_realtime publication 없음 — REST 폴링으로 동작합니다';
end $$;

-- ============================================================================
-- 7) 샘플 seed — 가상 업체 3곳 + 장비 + 방문 기록 (실제 업체·개인정보 아님)
--    고정 uuid 라서 여러 번 실행해도 중복되지 않음 (on conflict do nothing)
-- ============================================================================
insert into public.sites (id, name, address, region, district, lat, lng, unit_count, phone, memo) values
  ('11111111-1111-4111-8111-111111111101', '샘플물류', '대구 달서구 성서공단로 00 (가상)', '대구 성서·달서', '대구', 35.8455, 128.5085, 3, '053-000-0001', '가상 샘플 업체'),
  ('11111111-1111-4111-8111-111111111102', '샘플정밀', '경북 구미시 1공단로 00 (가상)',   '구미',          '경북 구미', 36.1195, 128.3445, 2, '054-000-0002', '가상 샘플 업체'),
  ('11111111-1111-4111-8111-111111111103', '샘플냉동', '경북 칠곡군 왜관읍 00 (가상)',     '왜관',          '경북 칠곡', 35.9860, 128.3970, 1, '054-000-0003', '가상 샘플 업체')
on conflict (id) do nothing;

insert into public.equipment (id, site_id, code, model, qr_code, load_voltage, load_checked_at, fuel_type, plate_no, inspection_date, hour_meter) values
  ('22222222-2222-4222-8222-222222222101', '11111111-1111-4111-8111-111111111101', 'F-S01-01', '도요타 8FBR15', 'forkcare://S01-01', 48.4, current_date - 40, 'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222102', '11111111-1111-4111-8111-111111111101', 'F-S01-02', '니찌유 FBR15',  'forkcare://S01-02', 48.1, current_date - 12, 'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222103', '11111111-1111-4111-8111-111111111101', 'F-S01-03', '두산 BR20S',    'forkcare://S01-03', 47.8, current_date - 50, 'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222104', '11111111-1111-4111-8111-111111111102', 'F-S02-01', '스미토모 1.5t', 'forkcare://S02-01', 46.8, current_date - 8,  'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222105', '11111111-1111-4111-8111-111111111102', 'F-S02-02', '도요타 7FBRS15','forkcare://S02-02', 48.6, current_date - 30, 'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222106', '11111111-1111-4111-8111-111111111103', 'F-S03-01', '클라크 C25',    'forkcare://S03-01', 48.2, current_date - 20, 'electric', '', null, null),
  ('22222222-2222-4222-8222-222222222107', '11111111-1111-4111-8111-111111111103', 'F-S03-02', '두산 D30S',     'forkcare://S03-02', null, null,                'diesel',   '경북04가0001', current_date + 20, 1240)
on conflict (id) do nothing;

-- 방문 기록: 오늘 기준 상대 시각 (관제판의 방문완료 체크(+5L)도 같은 테이블에 insert 된다)
insert into public.visits (id, site_id, equipment_id, visited_at, water_l, base_voltage, load_voltage, tire, grease, photo_url, engineer, note) values
  ('33333333-3333-4333-8333-333333333101', '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222101', now() - interval '5 days',  5, 48.6, 48.4, '양호', '구동부,엑슬,마스트', '', '김기사', '증류수 5L 보충'),
  ('33333333-3333-4333-8333-333333333102', '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222101', now() - interval '33 days', 10, 48.6, 48.5, '양호', '구동부,엑슬', '', '김기사', '정기점검 · 증류수 10L'),
  ('33333333-3333-4333-8333-333333333103', '11111111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222104', now() - interval '22 days', 5, 48.3, 46.8, '주의', '구동부,엑슬', '', '김기사', '부하전압 46.8V · 배터리 주의'),
  ('33333333-3333-4333-8333-333333333104', '11111111-1111-4111-8111-111111111103', '22222222-2222-4222-8222-222222222106', now() - interval '37 days', 5, 48.2, 48.2, '양호', '구동부,엑슬', '', '김기사', '증류수 5L 보충')
on conflict (id) do nothing;

-- ============================================================================
-- 참고: 자주 쓰는 SQL 예시
--   · 새 업체 추가
--       insert into public.sites (name, address, region, district, lat, lng, unit_count, phone, memo)
--       values ('예시기업', '대구 달서구 ...', '대구 성서·달서', '대구', 35.84, 128.51, 5, '053-000-0000', '비고');
--   · 업체의 장비 추가 (전동)
--       insert into public.equipment (site_id, code, model, qr_code)
--       select id, 'F-01-01', '도요타 8FBR15', 'forkcare://F-01-01' from public.sites where name = '예시기업';
--   · 업체의 엔진 장비 추가 (디젤 · 번호판 · 정기검사일 · 가동시간)
--       insert into public.equipment (site_id, code, model, qr_code, fuel_type, plate_no, inspection_date, hour_meter)
--       select id, 'F-01-02', '두산 D30S', 'forkcare://F-01-02', 'diesel', '경북04가0001', current_date + 20, 1240 from public.sites where name = '예시기업';
--   · 확인
--       select * from public.sites order by created_at desc;
--       select * from public.visits order by visited_at desc limit 20;
-- ============================================================================
