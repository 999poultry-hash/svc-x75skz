/* =========================================================================
 * 리프트체크 (LiftCheck) — 실시간 TV 웹 관제판  (svc-x75skz/forkcare/tv/)
 * - 로컬 데모(가상 샘플) / 주소록 CSV 업로드 / Supabase 실시간(어댑터)
 * - localStorage + BroadcastChannel('forkcare-live') 동일 브라우저 동기화
 * - 외부 의존성 0 (데모) · Supabase 연결 시에만 REST/WebSocket 사용
 * ========================================================================= */
(function () {
  'use strict';

  /* ─────────────── 상수 ─────────────── */
  var LS_TV = 'forkcare.tv.state.v1';
  var LS_CFG = 'forkcare.tv.config.v1';
  var LS_FIELD = 'forkcare.state.v1';       // 현장 PWA(/forkcare/) localStorage 키
  var CH_NAME = 'forkcare-live';
  /* 실서버 기본값 — 무료 Supabase 프로젝트(공개 클라이언트용 publishable 키, Secret 아님).
   * URL·키를 직접 넣지 않아도 이 실서버에 자동 연결된다. ?admin=1 설정에서 다른 값으로 덮어쓸 수 있다. */
  var SB_DEFAULT = {
    url: 'https://evlzuvxdkkpisrvealxa.supabase.co',
    key: 'sb_publishable_CFyWVVilAxrOkNhL6asCLw_2GH_YcyL'
  };
  var CYCLE_DAYS = 30;                      // 전체 기본 방문 주기(일) · v1.6: 업체별 개별 주기 지원
  var LOAD_CYCLE = 56;                      // 2달 주기 부하전압 점검(일)
  /* v1.6 : 방문 주기 — 현장 앱과 같은 localStorage 키(같은 origin) · 실서버 sites.visit_cycle_days */
  var LS_CYCLE_GLOBAL = 'forkcare.cycle.global.v1';
  var LS_CYCLE_SITES = 'forkcare.cycle.sites.v1';
  var STAFF = '김기사';
  /* 사무실 TV 보기 전용(읽기 전용) — 설정/데이터는 ?admin=1 로 열었을 때만 노출 */
  var ADMIN_MODE = (function () {
    try { return new URLSearchParams(window.location.search).get('admin') === '1'; }
    catch (e) { return /[?&]admin=1(&|$)/.test(window.location.search); }
  })();
  var KST_OFF = 9 * 3600 * 1000;
  var DAY_MS = 86400000;
  var TAB_ID = 't-' + Math.random().toString(36).slice(2, 8);

  /* ─────────────── 전국 구역(시·군)·권역 ─────────────── */
  /* 단일 투영: X=(lng-124.0)*80.7, Y=(38.9-lat)*100 (1°위도=100 · 1°경도=80.7 ≈ cos 36.2° 보정) */
  var GEO = { lon0: 124.0, lat0: 38.9, kx: 80.7, ky: 100.0 };
  var DISTRICTS = [
    { key: 'daegu',      name: '대구 성서·달서', lat: 35.8400, lng: 128.5800, group: 'dg-daegu' },
    { key: 'gyeongsan',  name: '경산 진량',      lat: 35.8500, lng: 128.8000, group: 'dg-daegu' },
    { key: 'gumi',       name: '구미',           lat: 36.1200, lng: 128.3500, group: 'dg-gumi' },
    { key: 'waegwan',    name: '왜관',           lat: 35.9700, lng: 128.4000, group: 'dg-gumi' },
    { key: 'gimcheon',   name: '김천',           lat: 36.1400, lng: 128.1200, group: 'dg-gumi' },
    { key: 'pohang',     name: '포항',           lat: 36.0300, lng: 129.3500, group: 'dg-pohang' },
    { key: 'yeongcheon', name: '영천',           lat: 35.9700, lng: 128.9400, group: 'dg-pohang' },
    { key: 'andong',     name: '안동',           lat: 36.5700, lng: 128.7300, group: 'dg-pohang' },
    { key: 'busan',      name: '부산',           lat: 35.1600, lng: 129.0500, group: 'gn' },
    { key: 'haman',      name: '함안',           lat: 35.2800, lng: 128.5000, group: 'gn' },
    { key: 'geoje',      name: '거제',           lat: 34.8800, lng: 128.6200, group: 'gn' },
    { key: 'sancheong',  name: '산청',           lat: 35.4200, lng: 127.8700, group: 'gn' },
    { key: 'seoul',      name: '서울·수도권',    lat: 37.5200, lng: 126.9200, group: 'seoul' },
    { key: 'osong',      name: '충청(오송)',     lat: 36.6200, lng: 127.3300, group: 'chung' },
    { key: 'gwangju',    name: '광주·전남',      lat: 35.1600, lng: 126.8500, group: 'other' },
    { key: 'jeonju',     name: '전주·전북',      lat: 35.8200, lng: 127.1500, group: 'other' },
    { key: 'gangwon',    name: '강원',           lat: 37.7500, lng: 128.0000, group: 'other' },
    { key: 'ulsan',      name: '울산',           lat: 35.5400, lng: 129.3100, group: 'other' },
    { key: 'jeju',       name: '제주',           lat: 33.5000, lng: 126.5300, group: 'other' }
  ];
  var DIST_BY_KEY = {};
  DISTRICTS.forEach(function (d) { DIST_BY_KEY[d.key] = d; });
  var DG_KEYS = ['daegu', 'gyeongsan', 'waegwan', 'gumi', 'gimcheon', 'pohang', 'yeongcheon', 'andong'];
  var REGION_GROUPS = [
    { key: 'dg-daegu',  name: '대구·경산',          keys: ['daegu', 'gyeongsan'] },
    { key: 'dg-gumi',   name: '구미·왜관·김천',      keys: ['gumi', 'waegwan', 'gimcheon'] },
    { key: 'dg-pohang', name: '포항·영천·안동',      keys: ['pohang', 'yeongcheon', 'andong'] },
    { key: 'gn',        name: '부산·함안·거제·산청', keys: ['busan', 'haman', 'geoje', 'sancheong'] },
    { key: 'seoul',     name: '서울·수도권',         keys: ['seoul'] },
    { key: 'chung',     name: '충청(오송)',          keys: ['osong'] },
    { key: 'other',     name: '기타 지역',           keys: ['gwangju', 'jeonju', 'gangwon', 'ulsan', 'jeju', 'other'] }
  ];
  /* 지도 모드별 viewBox · 단위당 화면 px (1920×1080 · map-box 880×706 기준) */
  var MAP_VIEWS = {
    nation: { vb: [8, 18, 606, 486.4], u: 880 / 606, label: '전국 경과일 히트맵' },
    dg:     { vb: [272, 175, 222, 178], u: 880 / 222, label: '대구·경북 경과일 히트맵' }
  };
  var DG_S = 1.055 / (880 / 222);   // v1.1 좌표 단위 → v1.2 대구·경북 좌표 단위 (화면 크기 동일 유지)
  /* 전국 모드 허브 라벨 (전국 지도에서 라벨 카드를 띄우는 대표 업체) */
  var NATION_HUBS = {
    'F-35': { label: '서울',       side: 'left',  dy: -12 },
    'F-37': { label: '오송(충북)', side: 'left',  dy: -12 },
    'F-02': { label: '구미',       side: 'above', dx: -10, dy: -10 },
    'F-09': { label: '안동',       side: 'above', dy: -12 },
    'F-08': { label: '포항',       side: 'right', dy: -12 },
    'F-39': { label: '부산',       side: 'right', dy: -12 },
    'F-41': { label: '함안',       side: 'above', dy: -4 },
    'F-43': { label: '거제',       side: 'right', dy: 5 },
    'F-44': { label: '산청',       side: 'left',  dy: 7 }
  };
  /* 대구·경북 클러스터 라벨 (전국 모드) — v1.8: 내륙 확대 viewBox에 맞춘 지도 좌표 */
  var NATION_CLUSTER = { siteId: 'F-05', label: '대구·경북', x: 456, y: 336, lx: 447, ly: 322 };

  var MODELS = ['도요타 8FBR15', '니찌유 FBR15', '두산 BR20S', '스미토모 1.5t', '클라크 C25', '도요타 7FBRS15', '니찌유 FBR18'];
  var ENGINE_MODELS = ['두산 D30S', '현대 30D', '도요타 8FD25', '도요타 8FGL15'];   // 디젤·디젤·디젤·LPG
  var ENGINE_FUELS = ['디젤', '디젤', '디젤', 'LPG'];
  var PLATE_PREFIX = { daegu: '대구', seoul: '서울', osong: '충북', busan: '부산', haman: '경남', geoje: '경남', sancheong: '경남' };
  var GREASE_SETS = [
    ['구동부', '엑슬'],
    ['구동부', '엑슬', '마스트'],
    ['엑슬', '마스트'],
    ['구동부', '엑슬', '마스트', '사이드쉬프트']
  ];
  var WATERS = [5, 5, 10, 5, 20, 5, 5, 10, 5, 15];
  var TODAY_WATERS = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 10, 10, 20, 20, 20, 5]; // 19곳(엔진 전용 0L 반영) 합 140L
  var CIRCLED = ['①', '②', '③', '④', '⑤'];

  /* ─────────────── 가상 샘플 (실제 업체·개인정보·실번호판 없음) ─────────────── */
  /* 대수 합 440대 · 45개 업체 · 6개 권역 · 전동 364대 / 엔진 76대 (전부 가상 이름·가상 연락처·가상 번호판) */
  var SEED_DEFS = [
    { id: 'F-01', name: '김천물류', d: 'gimcheon', units: 8, daysAgo: 9, lat: 36.1691, lng: 128.1000, primary: true, lx: -97, ly: -85, stale: 2, eng: 2, phone: '054-000-0001', addr: '경북 김천시 공단로 00 (가상)', memo: '증류수 5L 정기 보충 · 30일 주기' },
    { id: 'F-02', name: '구미정밀', d: 'gumi', units: 14, daysAgo: 22, lat: 36.1002, lng: 128.3000, primary: true, lx: -257, ly: -20, stale: 3, eng: 3, phone: '054-000-0002', addr: '경북 구미시 1공단로 00 (가상)', memo: '2달 주기 점검(부하전압) 진행 중' },
    { id: 'F-03', name: '왜관정밀', d: 'waegwan', units: 2, daysAgo: 64, lat: 35.9321, lng: 128.3400, primary: true, lx: -250, ly: 22, stale: 0, route: 1, phone: '054-000-0003', addr: '경북 칠곡군 왜관읍 공단로 00 (가상)', memo: '30일 주기 34일 초과 · 오늘 1순위' },
    { id: 'F-04', name: '칠곡냉동', d: 'waegwan', units: 6, daysAgo: 37, lat: 36.1907, lng: 128.5740, primary: true, lx: -69, ly: -100, stale: 0, route: 2, phone: '054-000-0004', addr: '경북 칠곡군 왜관읍 냉동로 00 (가상)', memo: '부하전압 46.8V · 배터리 주의' },
    { id: 'F-05', name: '성서물류', d: 'daegu', units: 18, daysAgo: 5, lat: 35.7941, lng: 128.6140, primary: true, lx: -18, ly: 74, stale: 2, eng: 4, phone: '053-000-0005', addr: '대구 달서구 성서공단로 00 (가상)', memo: '성서공단 대형 창고 · 18대' },
    { id: 'F-06', name: '경산푸드', d: 'gyeongsan', units: 12, daysAgo: 14, lat: 35.8459, lng: 128.9060, primary: true, lx: -9, ly: 39, stale: 2, eng: 2, phone: '053-000-0006', addr: '경북 경산시 진량읍 공단로 00 (가상)', memo: '식품 냉장 창고 · 월 2회' },
    { id: 'F-07', name: '영천제지', d: 'yeongcheon', units: 9, daysAgo: 27, lat: 36.0097, lng: 129.0060, primary: true, lx: -84, ly: -94, stale: 2, eng: 1, phone: '054-000-0007', addr: '경북 영천시 공단로 00 (가상)', memo: '부하전압 46.4V · 배터리 주의' },
    { id: 'F-08', name: '포항스틸', d: 'pohang', units: 12, daysAgo: 26, lat: 36.0528, lng: 129.3260, primary: true, lx: 36, ly: 20, stale: 5, eng: 5, phone: '054-000-0008', addr: '경북 포항시 철강공단로 00 (가상)', memo: '대형 3톤 포함 · 중량물' },
    { id: 'F-09', name: '안동농산', d: 'andong', units: 5, daysAgo: 41, lat: 36.5700, lng: 128.7740, primary: true, lx: 38, ly: -26, stale: 0, route: 3, eng: 2, phone: '054-000-0009', addr: '경북 안동시 농공단지로 00 (가상)', memo: '2달 주기 점검 미완 · 30일 주기 11일 초과' },
    { id: 'F-10', name: '다사금속', d: 'daegu', units: 12, daysAgo: 0, lat: 35.9493, lng: 128.5020, stale: 0, eng: 2, phone: '053-000-0010', addr: '대구 달성군 다사읍 문산공단 00 (가상)', memo: '증류수 5L · 부하전압 정상' },
    { id: 'F-11', name: '성서포장', d: 'daegu', units: 10, daysAgo: 0, lat: 35.8200, lng: 128.7600, stale: 2, phone: '053-000-0011', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-12', name: '달서기계', d: 'daegu', units: 14, daysAgo: 0, lat: 35.7209, lng: 128.6860, stale: 1, eng: 2, phone: '053-000-0012', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-13', name: '월배물류', d: 'daegu', units: 14, daysAgo: 0, lat: 35.8071, lng: 128.3200, stale: 1, eng: 2, phone: '053-000-0013', addr: '대구 달서구 월배로 00 (가상)', memo: '' },
    { id: 'F-14', name: '죽전금속', d: 'daegu', units: 12, daysAgo: 0, lat: 35.9321, lng: 128.8020, stale: 1, phone: '053-000-0014', addr: '대구 달서구 죽전로 00 (가상)', memo: '' },
    { id: 'F-15', name: '화원정밀', d: 'daegu', units: 10, daysAgo: 0, lat: 35.7295, lng: 128.4220, stale: 1, phone: '053-000-0015', addr: '대구 달성군 화원읍 00 (가상)', memo: '' },
    { id: 'F-16', name: '대구신소재', d: 'daegu', units: 12, daysAgo: 19, lat: 35.8890, lng: 128.6900, stale: 1, phone: '053-000-0016', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-17', name: '성주물류', d: 'daegu', units: 12, daysAgo: 24, lat: 35.9493, lng: 128.6100, stale: 0, eng: 1, phone: '053-000-0017', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-18', name: '구미산업', d: 'gumi', units: 10, daysAgo: 0, lat: 36.0247, lng: 128.1700, stale: 2, phone: '054-000-0018', addr: '경북 구미시 2공단로 00 (가상)', memo: '' },
    { id: 'F-19', name: '구미정공', d: 'gumi', units: 8, daysAgo: 0, lat: 36.0894, lng: 128.4400, stale: 2, phone: '054-000-0019', addr: '경북 구미시 1공단로 00 (가상)', memo: '' },
    { id: 'F-20', name: '금오금속', d: 'gumi', units: 8, daysAgo: 16, lat: 36.1864, lng: 128.1660, stale: 1, phone: '054-000-0020', addr: '경북 구미시 3공단로 00 (가상)', memo: '' },
    { id: 'F-21', name: '구미전자', d: 'gumi', units: 6, daysAgo: 0, lat: 35.9278, lng: 128.1340, stale: 1, phone: '054-000-0021', addr: '경북 구미시 4공단로 00 (가상)', memo: '' },
    { id: 'F-22', name: '경산물류', d: 'gyeongsan', units: 8, daysAgo: 29, lat: 35.8200, lng: 129.0300, stale: 0, phone: '053-000-0022', addr: '경북 경산시 진량읍 공단로 00 (가상)', memo: '오늘 남은 4곳 중 1곳 (예정)' },
    { id: 'F-23', name: '진량산업', d: 'gyeongsan', units: 8, daysAgo: 0, lat: 35.9062, lng: 129.0900, stale: 2, phone: '053-000-0023', addr: '경북 경산시 진량읍 00 (가상)', memo: '' },
    { id: 'F-24', name: '압량기계', d: 'gyeongsan', units: 6, daysAgo: 0, lat: 35.7015, lng: 128.8100, stale: 1, phone: '053-000-0024', addr: '경북 경산시 압량읍 00 (가상)', memo: '' },
    { id: 'F-25', name: '경산금속', d: 'gyeongsan', units: 6, daysAgo: 0, lat: 35.8200, lng: 129.1700, stale: 1, phone: '053-000-0025', addr: '경북 경산시 진량읍 00 (가상)', memo: '' },
    { id: 'F-26', name: '칠곡산업', d: 'waegwan', units: 14, daysAgo: 0, lat: 35.8372, lng: 128.2500, stale: 1, eng: 3, phone: '054-000-0026', addr: '경북 칠곡군 왜관읍 00 (가상)', memo: '' },
    { id: 'F-27', name: '북삼포장', d: 'waegwan', units: 12, daysAgo: 0, lat: 35.8416, lng: 128.4340, stale: 0, phone: '054-000-0027', addr: '경북 칠곡군 북삼읍 00 (가상)', memo: '' },
    { id: 'F-28', name: '포항제강', d: 'pohang', units: 7, daysAgo: 0, lat: 36.1907, lng: 129.2740, stale: 2, eng: 7, phone: '054-000-0028', addr: '경북 포항시 철강공단로 00 (가상)', memo: '' },
    { id: 'F-29', name: '영일금속', d: 'pohang', units: 6, daysAgo: 0, lat: 35.7984, lng: 129.2100, stale: 2, eng: 2, phone: '054-000-0029', addr: '경북 포항시 남구 00 (가상)', memo: '' },
    { id: 'F-30', name: '포항금속', d: 'pohang', units: 5, daysAgo: 0, lat: 36.2726, lng: 129.2400, stale: 2, phone: '054-000-0030', addr: '경북 포항시 북구 00 (가상)', memo: '' },
    { id: 'F-31', name: '영천기계', d: 'yeongcheon', units: 9, daysAgo: 7, lat: 35.9924, lng: 129.1500, stale: 1, eng: 2, phone: '054-000-0031', addr: '경북 영천시 공단로 00 (가상)', memo: '' },
    { id: 'F-32', name: '청통물류', d: 'yeongcheon', units: 8, daysAgo: 0, lat: 35.9924, lng: 128.8700, stale: 1, phone: '054-000-0032', addr: '경북 영천시 청통면 00 (가상)', memo: '' },
    { id: 'F-33', name: '김천산업', d: 'gimcheon', units: 10, daysAgo: 3, lat: 36.0657, lng: 128.0340, stale: 1, eng: 2, phone: '054-000-0033', addr: '경북 김천시 공단로 00 (가상)', memo: '' },
    { id: 'F-34', name: '안동산업', d: 'andong', units: 7, daysAgo: 12, lat: 36.6821, lng: 128.6900, stale: 0, eng: 3, phone: '054-000-0034', addr: '경북 안동시 농공단지로 00 (가상)', memo: '' },
    { id: 'F-35', name: '서울물류', d: 'seoul', units: 16, daysAgo: 6,  lat: 37.5550, lng: 126.9050, primary: true, stale: 2, eng: 2, phone: '02-000-0035', addr: '서울 강서구 공항대로 00 (가상)', memo: '수도권 대형 창고 · 16대' },
    { id: 'F-36', name: '경기정밀', d: 'seoul', units: 11, daysAgo: 9,  lat: 37.3200, lng: 126.8300, stale: 3, eng: 1, phone: '031-000-0036', addr: '경기 안산시 공단로 00 (가상)', memo: '' },
    { id: 'F-37', name: '오송바이오', d: 'osong', units: 12, daysAgo: 8,  lat: 36.6200, lng: 127.3300, primary: true, stale: 2, phone: '043-000-0037', addr: '충북 청주시 흥덕구 오송읍 00 (가상)', memo: '오송 공단 · 12대' },
    { id: 'F-38', name: '청주정밀', d: 'osong', units: 6,  daysAgo: 26, lat: 36.6800, lng: 127.4900, stale: 1, phone: '043-000-0038', addr: '충북 청주시 청원구 00 (가상)', memo: '' },
    { id: 'F-39', name: '부산항물류', d: 'busan', units: 16, daysAgo: 12, lat: 35.1600, lng: 129.0500, primary: true, stale: 4, eng: 4, phone: '051-000-0039', addr: '부산 사하구 감천항로 00 (가상)', memo: '항만 창고 · 16대' },
    { id: 'F-40', name: '사상기계', d: 'busan', units: 8,  daysAgo: 0,  lat: 35.2000, lng: 129.0000, stale: 1, eng: 2, phone: '051-000-0040', addr: '부산 사상구 공단로 00 (가상)', memo: '오늘 방문 완료' },
    { id: 'F-41', name: '함안산업', d: 'haman', units: 9,  daysAgo: 35, lat: 35.2900, lng: 128.5000, primary: true, eng: 3, phone: '055-000-0041', addr: '경남 함안군 칠원읍 00 (가상)', memo: '30일 주기 5일 초과' },
    { id: 'F-42', name: '창원물류', d: 'haman', units: 12, daysAgo: 22, lat: 35.2300, lng: 128.6800, stale: 1, eng: 2, phone: '055-000-0042', addr: '경남 창원시 성산구 00 (가상)', memo: '' },
    { id: 'F-43', name: '거제조선', d: 'geoje', units: 10, daysAgo: 21, lat: 34.8800, lng: 128.6200, primary: true, stale: 2, eng: 5, phone: '055-000-0043', addr: '경남 거제시 사등면 00 (가상)', memo: '조선 기자재 창고 · 10대' },
    { id: 'F-44', name: '산청농산', d: 'sancheong', units: 8, daysAgo: 48, lat: 35.4100, lng: 127.8700, primary: true, eng: 8, phone: '055-000-0044', addr: '경남 산청군 금서면 00 (가상)', memo: '30일 주기 18일 초과 · 오늘 1순위' },
    { id: 'F-45', name: '진주기계', d: 'sancheong', units: 12, daysAgo: 14, lat: 35.1800, lng: 128.1000, stale: 2, eng: 4, phone: '055-000-0045', addr: '경남 진주시 상평공단로 00 (가상)', memo: '' }
  ];
  /* 오늘 방문 계획(23곳) = 오늘 완료 19곳 + 남은 4곳(F-03, F-04, F-09, F-22) */
  var PLAN_REMAIN = { 'F-03': 1, 'F-04': 1, 'F-09': 1, 'F-22': 1 };

  /* 사이트 최저 부하전압 지정 (배터리 주의 2건: F-04 46.8V · F-07 46.4V) */
  var MIN_LOAD_OVERRIDE = { 'F-04': 46.8, 'F-07': 46.4, 'F-10': 48.2 };
  /* 2달 주기 점검 대기 14대 배정: [전동 호기idx, 잔여일] (음수=기한 초과) */
  var PENDING = {
    'F-02': { 1: 2, 4: 6, 7: -3 },
    'F-04': { 0: 0 },
    'F-03': { 0: 5 },
    'F-09': { 1: 8 },
    'F-05': { 2: 3, 6: 10 },
    'F-06': { 1: 11 },
    'F-07': { 0: 7 },
    'F-08': { 3: 12, 6: -1 },
    'F-01': { 0: 13 },
    'F-10': { 0: 14 }
  };
  /* 대구·경북 확대 모드: 카드가 멀리 떨어진 대표 핀 리더선 */
  var DG_LEADERS = { 'F-02': true, 'F-03': true };
  /* 엔진 정기검사 만료일 오버라이드 (오늘 기준 일수, 음수=초과). 나머지는 31~250일 뒤로 분산 */
  var INSPECT_OVERRIDE = { 'F-08': { 0: -9 }, 'F-41': { 0: 14 }, 'F-35': { 0: 22 }, 'F-05': { 2: 28 } };

  /* ─────────────── DOM ─────────────── */
  function $(id) { return document.getElementById(id); }
  var stage, el = {};
  var state = null, cfg = { url: '', key: '', enabled: false };
  var bc = null;
  var ui = { drawerSiteId: null, modalOpen: false };
  var rtPollTimer = null, rtSyncBusy = false, rtSyncTimer = null, sbClient = null, rtMode = '';
  var sbNet = { status: 'idle', http: null, lastOkAt: 0, lastTryAt: 0, err: '', ws: 'none' };
  var sbRetryTimer = null;

  /* (app.js v1.0) */
  /* ─────────────── 유틸 ─────────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  function fmt1(n) { var v = Number(n); return isFinite(v) ? v.toFixed(1) : '-'; }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
  function trunc(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function kstDate(ms) {
    var d = new Date(ms + KST_OFF);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function kstTime(ms) {
    var d = new Date(ms + KST_OFF);
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }
  function kstHM(ms) {
    var d = new Date(ms + KST_OFF);
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function kstMD(ms) {
    var d = new Date(ms + KST_OFF);
    return (d.getUTCMonth() + 1) + '.' + pad2(d.getUTCDate());
  }
  function isoKST(ms) {
    var d = new Date(ms + KST_OFF);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function parseISO(s) {
    if (s == null) return NaN;
    s = String(s);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T00:00:00+09:00');
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return Date.parse(s.slice(0, 16).replace(' ', 'T') + ':00+09:00');
    return Date.parse(s);
  }
  function todayKST() { return kstDate(Date.now()); }
  function dateToUTC(iso) { var p = String(iso).slice(0, 10).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function diffDays(a, b) { return Math.round((dateToUTC(b) - dateToUTC(a)) / DAY_MS); }
  function addDays(iso, n) {
    var d = new Date(dateToUTC(iso) + n * DAY_MS);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function weekdayKOR(ms) { return '일월화수목금토'[new Date(ms + KST_OFF).getUTCDay()]; }
  function distName(key) { return DIST_BY_KEY[key] ? DIST_BY_KEY[key].name : '기타'; }

  function hashStr(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h;
  }
  function matchDistrict(text) {
    var t = String(text || '');
    var rules = [
      ['seoul',     ['서울', '경기', '인천', '수원', '성남', '안산', '시흥', '화성', '평택', '용인', '부천', '김포', '광명', '안양', '의왕', '군포', '하남', '파주', '고양', 'seoul', 'gyeonggi', 'incheon']],
      ['osong',     ['오송', '청주', '충북', '충청북', '충남', '충청남', '세종', '대전', '천안', '아산', '진천', '음성', 'daejeon', 'sejong', 'chungcheong', 'chungbuk', 'chungnam']],
      ['busan',     ['부산', 'busan']],
      ['haman',     ['함안', '창원', '김해', '마산', '양산', 'haman', 'changwon']],
      ['geoje',     ['거제', '통영', 'geoje', 'tongyeong']],
      ['sancheong', ['산청', '진주', '합천', 'sancheong', 'jinju']],
      ['pohang',    ['포항', '경주', 'pohang', 'gyeongju']],
      ['gyeongsan', ['경산', '진량', 'gyeongsan']],
      ['waegwan',   ['왜관', '칠곡', 'waegwan']],
      ['gumi',      ['구미', 'gumi']],
      ['yeongcheon',['영천', 'yeongcheon']],
      ['gimcheon',  ['김천', 'gimcheon']],
      ['andong',    ['안동', 'andong']],
      ['daegu',     ['성서', '달서', '달성', '다사', '대구', 'daegu']],
      ['ulsan',     ['울산', 'ulsan']],
      ['gwangju',   ['광주', '전남', '목포', '여수', '순천', 'gwangju', 'jeonnam']],
      ['jeonju',    ['전주', '전북', '익산', '군산', 'jeonju', 'jeonbuk']],
      ['gangwon',   ['강원', '춘천', '원주', '강릉', 'gangwon']],
      ['jeju',      ['제주', '서귀포', 'jeju']]
    ];
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i][1].length; j++) if (t.indexOf(rules[i][1][j]) >= 0) return rules[i][0];
    }
    return null;
  }
  /* 위·경도 → 지도 좌표 (전국·대구경북 공용 단일 투영) */
  function projectLatLng(lat, lng) {
    var x = (Number(lng) - GEO.lon0) * GEO.kx;
    var y = (GEO.lat0 - Number(lat)) * GEO.ky;
    return { x: Math.round(Math.max(110, Math.min(560, x)) * 100) / 100, y: Math.round(Math.max(18, Math.min(584, y)) * 100) / 100 };
  }
  /* 업로드·연동 데이터: 같은 구역에 여러 곳이면 겹치지 않게 슬롯 오프셋으로 배치 (v1.2 좌표 단위) */
  var SLOT_OFFSETS = [[0, 0], [17, -8], [17, 8], [-17, -8], [-17, 8], [0, -15], [0, 15], [28, 0], [-28, 0], [28, -15], [28, 15], [-28, -15], [-28, 15], [0, -24], [34, -30], [34, 30], [-34, -30], [-34, 30], [44, 0], [-44, 0], [44, -16], [-44, -16], [44, 16], [-44, 16]];
  function placeInDistrict(dKey, idx, seedText) {
    var d = DIST_BY_KEY[dKey];
    var ax, ay;
    if (d) { var p = projectLatLng(d.lat, d.lng); ax = p.x; ay = p.y; }
    else { var po = projectLatLng(36.35, 127.38); ax = po.x; ay = po.y; }   // 미분류 기본 앵커(대전 부근)
    var off = SLOT_OFFSETS[idx % SLOT_OFFSETS.length];
    var ring = Math.floor(idx / SLOT_OFFSETS.length);
    var h = hashStr(seedText);
    var jx = ((h % 25) - 12) * 0.1, jy = (((h >> 7) % 25) - 12) * 0.1;
    var x = ax + off[0] + ring * 6 + jx;
    var y = ay + off[1] + ring * 4 + jy;
    return { x: Math.round(Math.max(120, Math.min(556, x)) * 10) / 10, y: Math.round(Math.max(24, Math.min(580, y)) * 10) / 10 };
  }
  function isUUID(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || '')); }

  /* ─────────────── 시드 생성 ─────────────── */
  var _plateSeq = 0;
  function pwrOf(u) { return u.power === 'eng' ? 'eng' : 'ev'; }
  /* ── 충전플러그 점검 (TV v1.4) : visits.note 의 '충전플러그 {상태}' 역파싱 ── */
  var PLUG_OPTS = ['양호', '노후', '파손', '교체요망', '교체완료'];
  function parsePlugFromNote(note) {
    var m = String(note || '').match(/충전플러그\s*(양호|노후|파손|교체요망|교체완료)/);
    return m ? m[1] : '';
  }
  function plugFeedInfo(p) {
    if (p === '파손') return { rowCls: 'alert', stat: '플러그 주의', statCls: 'r', level: 'P1' };
    if (p === '교체요망') return { rowCls: 'warn', stat: '교체요망', statCls: 'a', level: 'P2' };
    if (p === '노후') return { rowCls: '', stat: '플러그 노후', statCls: 'a', level: '' };
    return null;
  }
  function plateFor(def, j) {
    _plateSeq++;
    var pre = PLATE_PREFIX[def.d] || '경북';
    var ch = ['가', '나', '다', '라'][j % 4];
    return pre + '04' + ch + ('000' + _plateSeq).slice(-4);
  }
  function mkEngUnit(def, si, j, today, evN, gDays) {
    var mi = (si + j * 3 + 1) % ENGINE_MODELS.length;
    var insDue, insDate;
    if (def.inspDate && j === 0) insDate = def.inspDate;
    else if (def.inspDate) insDate = addDays(def.inspDate, 14 * j);
    else {
      if (def.inspDueList && def.inspDueList[j] != null) insDue = def.inspDueList[j];
      else if (INSPECT_OVERRIDE[def.id] && INSPECT_OVERRIDE[def.id][j] != null) insDue = INSPECT_OVERRIDE[def.id][j];
      else insDue = 31 + ((si * 17 + j * 41) % 220);
      insDate = addDays(today, insDue);
    }
    var hr = def.hourBase != null ? (def.hourBase + j * 340) : (420 + ((si * 137 + j * 311) % 2600));
    var code = def.id + '-' + pad2(evN + j + 1);
    return {
      id: code, code: code, model: ENGINE_MODELS[mi], qr: 'forkcare://' + code,
      power: 'eng', fuel: def.fuel || ENGINE_FUELS[mi],
      loadV: null, loadCheckedAt: null, hourMeter: hr,
      plateNo: (def.plateNo && j === 0) ? def.plateNo : plateFor(def, j),
      inspectDate: insDate,
      lastVisit: addDays(today, -gDays), lastVisitDays: gDays
    };
  }
  function makeUnitsAndVisits(def, si, today, nowMs) {
    var minLoad = MIN_LOAD_OVERRIDE[def.id] != null ? MIN_LOAD_OVERRIDE[def.id] : round1(47.9 + (si % 8) * 0.1);
    var units = [];
    var total = def.units;
    var engN = def.eng != null ? Math.min(total, def.eng) : 0;
    var evN = total - engN;
    var staleLeft = def.stale || 0;
    var i, j;
    for (i = 0; i < evN; i++) {
      var uDays = def.daysAgo;
      if (def.daysAgo <= CYCLE_DAYS && staleLeft > 0) { uDays = 33 + ((si * 7 + i * 13) % 26); staleLeft--; }
      var loadV = round1(minLoad + (i % 5) * 0.2);
      if (def.id === 'F-04' || def.id === 'F-07') loadV = i === 0 ? minLoad : round1(47.2 + ((si * 3 + i) % 12) * 0.15);
      units.push({
        id: def.id + '-' + pad2(i + 1), code: def.id + '-' + pad2(i + 1),
        model: def.evModel || MODELS[(si * 3 + i) % MODELS.length], qr: 'forkcare://' + def.id + '-' + pad2(i + 1),
        power: 'ev', fuel: null,
        loadV: loadV, loadCheckedAt: null, hourMeter: null, plateNo: null, inspectDate: null,
        lastVisit: addDays(today, -uDays), lastVisitDays: uDays
      });
    }
    for (j = 0; j < engN; j++) {
      var gDays = def.daysAgo;
      if (def.daysAgo <= CYCLE_DAYS && staleLeft > 0) { gDays = 33 + ((si * 5 + j * 17) % 26); staleLeft--; }
      units.push(mkEngUnit(def, si, j, today, evN, gDays));
    }
    // 2달 주기 부하전압 점검 일정 (전동만)
    var pend = PENDING[def.id];
    var evIdx = 0;
    for (i = 0; i < units.length; i++) {
      var uu = units[i];
      if (pwrOf(uu) !== 'ev') continue;
      if (pend && pend[evIdx] != null) uu.loadCheckedAt = addDays(today, -(LOAD_CYCLE - pend[evIdx]));
      else { var dueIn = 17 + ((si * 7 + evIdx * 3) % 40); uu.loadCheckedAt = addDays(today, -(LOAD_CYCLE - dueIn)); }
      evIdx++;
    }
    // 방문 이력 (최근 5회, 약 30일 간격)
    var visits = [];
    var doneIdx = TODAY_DONE_INDEX ? TODAY_DONE_INDEX[def.id] : null;
    var latestMs;
    if (def.daysAgo === 0) latestMs = doneIdx != null ? todayVisitTime(doneIdx) : nowMs - 3600 * 1000;
    else latestMs = parseISO(addDays(today, -def.daysAgo) + 'T' + pad2(9 + (si % 8)) + ':' + pad2((si * 7) % 60));
    var gap = 28 + (si % 5);
    var engHours = 0;
    for (i = 0; i < units.length; i++) if (pwrOf(units[i]) === 'eng' && units[i].hourMeter > engHours) engHours = units[i].hourMeter;
    var engineOnly = evN === 0 && engN > 0;
    for (var k = 0; k < 5; k++) {
      var atMs = latestMs - k * gap * DAY_MS;
      var water;
      if (engineOnly) water = 0;
      else if (k === 0 && def.daysAgo === 0 && doneIdx != null) water = TODAY_WATERS[doneIdx % TODAY_WATERS.length];
      else water = WATERS[(si * 3 + k + 1) % WATERS.length];
      var base = engineOnly ? null : round1(48.3 + ((si + k) % 4) * 0.15);
      var load;
      if (engineOnly) load = null;
      else if (k === 0) load = minLoad;
      else load = round1(47.9 + ((si + k * 2) % 8) * 0.1);
      var v = {
        id: 'v-' + def.id + '-' + k, siteId: def.id, at: isoKST(atMs),
        water: water, work: engineOnly ? ['엔진 정기점검'] : ((k === 0 && si % 3 === 0) ? ['정기점검', '증류수 보충'] : ['증류수 보충']),
        base: base, load: load, tire: ((si + k) % 7 === 0) ? '주의' : '양호',
        grease: GREASE_SETS[(si + k) % GREASE_SETS.length].slice(), by: STAFF, seed: true
      };
      if (engN > 0) {
        v.eng = {
          units: engN,
          oil: (si + k) % 3 === 0 ? '교환' : '점검',
          filter: (si + k) % 2 === 0 ? '교환' : '청소',
          coolant: (si + k) % 4 === 0 ? '보충' : '정상',
          air: (si + k) % 3 === 1 ? '교환' : '청소',
          hours: Math.max(0, engHours - k * 42)
        };
      }
      visits.push(v);
    }
    return { units: units, visits: visits };
  }

  var _doneTimes = null;
  function todayVisitTime(idx) {
    if (!_doneTimes) _doneTimes = computeDoneTimes();
    return _doneTimes[idx % _doneTimes.length];
  }
  function computeDoneTimes() {
    var now = Date.now();
    var today = kstDate(now);
    var d = new Date(dateToUTC(today));
    var todayStart = d.getTime() - KST_OFF;  // KST 자정(ms)
    var startMs = Math.max(todayStart + 5 * 60000, now - 4 * 3600 * 1000);
    var endMs = now - 40000;
    if (endMs - startMs < 19 * 60000) { startMs = todayStart + 5 * 60000; endMs = Math.max(now, startMs + 19 * 60000); }
    var arr = [];
    for (var i = 0; i < 19; i++) arr.push(Math.round(startMs + (endMs - startMs) * (i + 1) / 19));
    return arr;
  }

  var TODAY_DONE_INDEX = null;
  function buildSeedState() {
    _doneTimes = computeDoneTimes();
    _plateSeq = 0;
    TODAY_DONE_INDEX = {};
    var di = 0;
    SEED_DEFS.forEach(function (d) { if (d.daysAgo === 0) TODAY_DONE_INDEX[d.id] = di++; });
    var now = Date.now();
    var today = todayKST();
    var sites = [], visits = [];
    SEED_DEFS.forEach(function (def, si) {
      var uv = makeUnitsAndVisits(def, si, today, now);
      var pos = projectLatLng(def.lat, def.lng);
      var site = {
        id: def.id, name: def.name,
        district: def.d, districtName: distName(def.d),
        lat: def.lat, lng: def.lng,
        x: pos.x, y: pos.y,
        unitCount: def.units,
        primary: !!def.primary, lx: def.lx != null ? def.lx : null, ly: def.ly != null ? def.ly : 38,
        route: def.route || 0,
        planToday: def.daysAgo === 0 ? true : !!PLAN_REMAIN[def.id],
        phone: def.phone || '', addr: def.addr || '', memo: def.memo || '',
        units: uv.units
      };
      sites.push(site);
      Array.prototype.push.apply(visits, uv.visits);
    });
    return { version: 2, mode: 'demo', updatedAt: now, sites: sites, visits: visits };
  }

  /* ─────────────── 상태 저장/로드 ─────────────── */
  function loadSavedState() {
    try {
      var raw = localStorage.getItem(LS_TV);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && s.version === 2 && Array.isArray(s.sites) && Array.isArray(s.visits) && s.sites.length) return s;
    } catch (e) {}
    return null;
  }
  function saveState() {
    if (state.mode === 'supabase') return;
    try { localStorage.setItem(LS_TV, JSON.stringify(state)); } catch (e) {}
  }
  function loadCfg() {
    try {
      var raw = localStorage.getItem(LS_CFG);
      if (raw) {
        var c = JSON.parse(raw);
        if (c && c.mode === 'local') return { url: '', key: '', enabled: false, mode: 'local' };
        if (c && c.url && c.key) return { url: c.url || '', key: c.key || '', enabled: c.enabled !== false, mode: (c.url === SB_DEFAULT.url && c.key === SB_DEFAULT.key) ? 'default' : 'custom' };
      }
    } catch (e) {}
    /* 저장된 설정이 없으면 내장 실서버 기본값으로 자동 연결 */
    return { url: SB_DEFAULT.url, key: SB_DEFAULT.key, enabled: true, mode: 'default' };
  }
  function saveCfg() {
    try { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); } catch (e) {}
  }
  var LS_UI = 'forkcare.tv.ui.v2';
  function loadUi() {
    try {
      var raw = localStorage.getItem(LS_UI);
      if (raw) {
        var o = JSON.parse(raw);
        return { mapMode: o.mapMode === 'dg' ? 'dg' : 'nation', powerFilter: (o.powerFilter === 'ev' || o.powerFilter === 'eng') ? o.powerFilter : 'all' };
      }
    } catch (e) {}
    return { mapMode: 'nation', powerFilter: 'all' };
  }
  function saveUi() {
    try { localStorage.setItem(LS_UI, JSON.stringify({ mapMode: ui.mapMode, powerFilter: ui.powerFilter })); } catch (e) {}
  }

  /* ─────────────── 계산(파생) ─────────────── */
  /* ── v1.6 : 방문 주기 (전체 기본 + 업체별 개별) ──
   *  하드코딩 30일/45일 제거 · 히트맵 4단계도 주기 비율로 동적 계산
   *  정상 ≤ round(c*0.67) · 예정 ≤ c · 주의 ≤ round(c*1.5) · 초과 > round(c*1.5) */
  function globalCycle() {
    try {
      var n = parseInt(localStorage.getItem(LS_CYCLE_GLOBAL), 10);
      if (n >= 1 && n <= 365) return n;
    } catch (e) {}
    return CYCLE_DAYS;
  }
  function siteCycleMap() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_CYCLE_SITES) || '{}');
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch (e) {}
    return {};
  }
  function siteCycle(s) {
    var m = siteCycleMap();
    var k = String((s && (s.id || s.name)) || '');
    if (Object.prototype.hasOwnProperty.call(m, k)) {
      var v = parseInt(m[k], 10);
      if (v > 0) return v;
      return globalCycle();   /* 0 = 기본값 따름(명시 선택) */
    }
    var sv = s && s.visit_cycle_days != null ? parseInt(s.visit_cycle_days, 10) : 0;
    if (sv > 0) return sv;
    return globalCycle();
  }
  function dueSoonWin(c) { c = Number(c) > 0 ? Number(c) : 30; return c <= 15 ? 3 : Math.min(7, Math.floor(c * 0.25)); }
  function clsOfDays(d, c) {
    c = Number(c) > 0 ? Number(c) : 30;
    var g = Math.round(c * 0.67), w = Math.round(c * 1.5);
    return d <= g ? 'g' : d <= c ? 'b' : d <= w ? 'a' : 'r';
  }
  function unitDaysAgo(u, today, c) { return u.lastVisit ? Math.max(0, diffDays(u.lastVisit, today)) : (Number(c) > 0 ? Number(c) : CYCLE_DAYS); }
  function inspStatus(inspectDate, today) {
    if (!inspectDate) return null;
    var due = diffDays(today, String(inspectDate).slice(0, 10));   // 양수 = 남은 일, 음수 = 초과
    return { due: due, cls: due < 0 ? 'over' : due <= 30 ? 'soon' : 'ok', label: due < 0 ? 'D+' + Math.abs(due) : 'D-' + due };
  }

  function compute() {
    var now = Date.now();
    var today = kstDate(now);
    var f = ui.powerFilter || 'all';
    var visitsBySite = {};
    var i, j;
    for (i = 0; i < state.visits.length; i++) {
      var v = state.visits[i];
      (visitsBySite[v.siteId] = visitsBySite[v.siteId] || []).push(v);
    }
    var allVisits = state.visits.slice().sort(function (a, b) { return parseISO(b.at) - parseISO(a.at); });
    var siteInfos = [];
    var byId = {};
    var districtAgg = {};
    var totalUnits = 0, evUnitsTotal = 0, engUnitsTotal = 0;
    var viewUnits = 0, viewOnTime = 0, viewSites = 0;
    var overdueList = [];
    var batteryList = [];
    var loadCheck = { over: 0, week: 0, later: 0, total: 0, weekSites: [] };
    var inspAlerts = [];
    var plugAlerts = [];
    var inspOverCount = 0, inspSoonCount = 0, engTotalCount = 0;
    var todayDone = 0, todayPlanned = 0, todayWater = 0, todayVisits = 0;
    var weekDone = 0;

    for (i = 0; i < state.sites.length; i++) {
      var s = state.sites[i];
      var sv = visitsBySite[s.id] || [];
      sv.sort(function (a, b) { return parseISO(b.at) - parseISO(a.at); });
      var lastMs = sv.length ? parseISO(sv[0].at) : (s.lastVisitDate ? parseISO(s.lastVisitDate + 'T09:00') : NaN);
      var cyc = siteCycle(s);                           /* v1.6 : 이 업체의 방문 주기 */
      var daysAgo = isFinite(lastMs) ? Math.max(0, diffDays(kstDate(lastMs), today)) : cyc;
      var over = daysAgo - cyc;
      var cls = sv.length ? clsOfDays(daysAgo, cyc) : 'b';   // 방문 기록이 없는 신규 업체는 '예정'(파랑)으로
      var units = s.units || [];
      var evUs = [], engUs = [];
      for (j = 0; j < units.length; j++) (pwrOf(units[j]) === 'eng' ? engUs : evUs).push(units[j]);
      var evN = evUs.length, engN = engUs.length;

      // 전동 : 부하전압 · 2달 주기 점검
      var evWarn = 0, evMinLoad = null, evDays = null, pendingCount = 0, overCheck = 0, weekCheck = 0;
      for (j = 0; j < evN; j++) {
        var eu = evUs[j];
        if (eu.loadV != null) {
          if (eu.loadV < 47) { evWarn++; batteryList.push({ site: s, unit: eu, loadV: eu.loadV }); }
          if (evMinLoad == null || eu.loadV < evMinLoad) evMinLoad = eu.loadV;
        }
        var ed = unitDaysAgo(eu, today, cyc);
        if (evDays == null || ed < evDays) evDays = ed;
        var due = eu.loadCheckedAt ? LOAD_CYCLE - diffDays(eu.loadCheckedAt, today) : 999;
        eu._due = due;
        if (due <= 14) {
          pendingCount++;
          if (due < 0) { overCheck++; loadCheck.over++; }
          else if (due <= 7) { weekCheck++; loadCheck.week++; }
          else loadCheck.later++;
        }
      }
      if (pendingCount > 0 && weekCheck > 0 && loadCheck.weekSites.indexOf(s) < 0) loadCheck.weekSites.push(s);
      loadCheck.total += pendingCount;

      // 엔진 : 가동시간 · 정기검사
      var engDays = null, engMinDue = null, engOver = 0, engSoon = 0, engMaxHr = null;
      var inspOverUnits = [], inspSoonUnits = [];
      for (j = 0; j < engN; j++) {
        var gu = engUs[j];
        var gd = unitDaysAgo(gu, today, cyc);
        if (engDays == null || gd < engDays) engDays = gd;
        if (gu.hourMeter != null && (engMaxHr == null || gu.hourMeter > engMaxHr)) engMaxHr = gu.hourMeter;
        var st = inspStatus(gu.inspectDate, today);
        gu._insp = st;
        if (st) {
          if (st.due < 0) { engOver++; inspOverUnits.push(gu); inspOverCount++; }
          else if (st.due <= 30) { engSoon++; inspSoonUnits.push(gu); inspSoonCount++; }
          if (st.due <= 30) {
            if (engMinDue == null || st.due < engMinDue) engMinDue = st.due;
            inspAlerts.push({ site: s, unit: gu, due: st.due, cls: st.cls });
          }
        }
      }
      engTotalCount += engN;

      // 필터(전체/전동/엔진) 적용 단위
      var vUnits = f === 'all' ? units : (f === 'eng' ? engUs : evUs);
      var hasView = vUnits.length > 0;
      if (hasView) { viewSites++; viewUnits += vUnits.length; }

      var planned = s.planToday === true || (s.planToday == null && (daysAgo === 0 || daysAgo >= cyc - 1));
      var doneToday = daysAgo === 0;
      if (planned) { todayPlanned++; if (doneToday) todayDone++; }
      if (daysAgo <= 7) weekDone++;
      totalUnits += units.length;
      evUnitsTotal += evN; engUnitsTotal += engN;

      var agg = districtAgg[s.district] || (districtAgg[s.district] = { key: s.district, name: s.districtName, units: 0, onTime: 0, sites: 0 });
      if (hasView) {
        agg.sites++;
        agg.units += vUnits.length;
        for (j = 0; j < vUnits.length; j++) {
          if (unitDaysAgo(vUnits[j], today, cyc) <= cyc) { agg.onTime++; viewOnTime++; }
        }
      }

      var evD = evDays == null ? daysAgo : evDays;
      var engD = engDays == null ? daysAgo : engDays;
      var info = {
        site: s, visits: sv, lastMs: isFinite(lastMs) ? lastMs : null,
        daysAgo: daysAgo, over: over, cls: cls,
        doneToday: doneToday, planned: planned,
        warnUnits: evWarn, minLoad: evMinLoad,
        pendingCount: pendingCount, overCheck: overCheck, weekCheck: weekCheck,
        priority: over >= 15 ? 'P1' : over >= 1 ? 'P2' : null,
        evN: evN, engN: engN,
        evDays: evD, evCls: clsOfDays(evD, cyc), evOver: evD - cyc, evWarn: evWarn, evMinLoad: evMinLoad,
        engDays: engD, engCls: clsOfDays(engD, cyc), engOver: engD - cyc,
        engMaxHr: engMaxHr, inspOver: engOver, inspSoon: engSoon, inspMinDue: engMinDue,
        inspOverUnits: inspOverUnits, inspSoonUnits: inspSoonUnits,
        cycle: cyc
      };
      if (f === 'ev' && evN > 0) { info.vDays = info.evDays; info.vCls = info.evCls; info.vOver = info.evOver; info.vUnitN = evN; info.vWarn = evWarn; info.vMinLoad = evMinLoad; }
      else if (f === 'eng' && engN > 0) { info.vDays = info.engDays; info.vCls = info.engCls; info.vOver = info.engOver; info.vUnitN = engN; info.vWarn = 0; info.vMinLoad = null; }
      else if (f === 'all') { info.vDays = daysAgo; info.vCls = cls; info.vOver = over; info.vUnitN = evN + engN; info.vWarn = evWarn; info.vMinLoad = evMinLoad; }
      else { info.vDays = null; info.vCls = null; info.vOver = null; info.vUnitN = 0; info.vWarn = 0; info.vMinLoad = null; }

      siteInfos.push(info);
      byId[s.id] = info;
      if (over >= 1) overdueList.push(info);
    }
    // 충전플러그 : 장비별 '가장 최근 충전플러그 기록'이 파손(P1)·교체요망(P2)이면 오늘 조치 필요 큐에 노출 (교체완료·양호가 기록되면 해제)
    var plugSeen = {};
    for (i = 0; i < allVisits.length; i++) {
      var qv = allVisits[i];
      if (!qv.plug) continue;
      var qkey = qv.siteId + '|' + (qv.unitId || '');
      if (plugSeen[qkey]) continue;
      plugSeen[qkey] = 1;
      if (qv.plug !== '파손' && qv.plug !== '교체요망') continue;
      var qinfo = byId[qv.siteId];
      if (!qinfo) continue;
      var qunit = null;
      (qinfo.site.units || []).forEach(function (uu) {
        if (qunit) return;
        if (String(uu.id) === String(qv.unitId) || (uu.code && String(uu.code) === String(qv.unitId))) qunit = uu;
      });
      var pa = { site: qinfo.site, info: qinfo, unit: qunit, visit: qv, plug: qv.plug, priority: qv.plug === '파손' ? 'P1' : 'P2' };
      plugAlerts.push(pa);
      qinfo.plugList = (qinfo.plugList || []).concat([pa]);
      if (qv.plug === '파손') qinfo.plugP1 = (qinfo.plugP1 || 0) + 1; else qinfo.plugP2 = (qinfo.plugP2 || 0) + 1;
    }
    plugAlerts.sort(function (a, b) {
      var xa = a.priority === 'P1' ? 0 : 1, xb = b.priority === 'P1' ? 0 : 1;
      if (xa !== xb) return xa - xb;
      return parseISO(b.visit.at) - parseISO(a.visit.at);
    });
    overdueList.sort(function (a, b) { return b.over - a.over || b.daysAgo - a.daysAgo; });
    inspAlerts.sort(function (a, b) { return a.due - b.due; });
    batteryList.sort(function (a, b) { return a.loadV - b.loadV; });

    var todayDate = today;
    for (i = 0; i < allVisits.length; i++) {
      var ad = kstDate(parseISO(allVisits[i].at));
      if (ad === todayDate) { todayVisits++; todayWater += Number(allVisits[i].water) || 0; }
    }

    // 권역별 집계 (필터 적용 단위 기준)
    var distStats = [];
    REGION_GROUPS.forEach(function (g) {
      var gu = 0, gon = 0, gs = 0;
      g.keys.forEach(function (k) {
        var a = districtAgg[k];
        if (a) { gu += a.units; gon += a.onTime; gs += a.sites; }
      });
      if (gu > 0) distStats.push({ key: g.key, name: g.name, units: gu, sites: gs, onTime: gon, pct: Math.round(gon / gu * 100) });
    });
    var overallPct = viewUnits ? Math.round(viewOnTime / viewUnits * 1000) / 10 : 0;

    // 월 누적
    var monthPrefix = today.slice(0, 7);
    var monthVisits = 0, monthWater = 0;
    for (i = 0; i < allVisits.length; i++) {
      if (String(allVisits[i].at).slice(0, 7) === monthPrefix) {
        monthVisits++;
        monthWater += Number(allVisits[i].water) || 0;
      }
    }
    var gapSum = 0, gapN = 0;
    Object.keys(visitsBySite).forEach(function (sid) {
      var arr = visitsBySite[sid].slice().sort(function (a, b) { return parseISO(a.at) - parseISO(b.at); });
      for (var k = 1; k < arr.length; k++) {
        var g = diffDays(kstDate(parseISO(arr[k - 1].at)), kstDate(parseISO(arr[k].at)));
        if (g > 0 && g < 120) { gapSum += g; gapN++; }
      }
    });
    var avgGap = gapN ? Math.round(gapSum / gapN) : 30;
    var checkRate = totalUnits ? Math.round((totalUnits - loadCheck.over) / totalUnits * 100) : 100;

    var p1 = 0, p2 = 0;
    overdueList.forEach(function (o) { if (o.priority === 'P1') p1++; else p2++; });

    return {
      now: now, today: today,
      siteInfos: siteInfos, byId: byId,
      totalSites: state.sites.length, totalUnits: totalUnits,
      evUnits: evUnitsTotal, engUnits: engUnitsTotal,
      viewUnits: viewUnits, viewSites: viewSites, overallPct: overallPct,
      todayPlanned: todayPlanned, todayDone: todayDone,
      todayPct: todayPlanned ? Math.round(todayDone / todayPlanned * 1000) / 10 : 0,
      todayWater: todayWater, todayBottles: Math.round(todayWater / 5), todayVisits: todayVisits,
      overdue: { list: overdueList, count: overdueList.length, p1: p1, p2: p2 },
      insp: { list: inspAlerts, count: inspAlerts.length, over: inspOverCount, soon: inspSoonCount, engTotal: engTotalCount },
      plug: { list: plugAlerts, count: plugAlerts.length, p1: plugAlerts.filter(function (x) { return x.priority === 'P1'; }).length, p2: plugAlerts.filter(function (x) { return x.priority === 'P2'; }).length },
      battery: { list: batteryList, count: batteryList.length },
      loadCheck: loadCheck,
      week: { done: weekDone, total: state.sites.length, pct: state.sites.length ? Math.round(weekDone / state.sites.length * 1000) / 10 : 0 },
      regionStats: distStats, districtStats: distStats,
      month: { visits: monthVisits, water: monthWater, bottles: Math.round(monthWater / 5), avgGap: avgGap, checkRate: checkRate },
      allVisits: allVisits
    };
  }

  /* ─────────────── 렌더 : 주기 범례·부제 (v1.6 — 고정 30일 문구 제거) ─────────────── */
  function renderCycleLegend() {
    var c = globalCycle();
    var g = Math.round(c * 0.67), w = Math.round(c * 1.5);
    var box = document.querySelector('.legend');
    if (box) box.innerHTML =
      '<span><i class="lg g"></i>0–' + g + '일 정상</span>' +
      '<span><i class="lg b"></i>' + (g + 1) + '–' + c + '일 예정</span>' +
      '<span><i class="lg a"></i>' + (c + 1) + '–' + w + '일 주의</span>' +
      '<span><i class="lg r"></i>' + (w + 1) + '일+ 초과</span>';
    var sub = $('mapSub');
    if (sub) sub.textContent = '마지막 방문 후 경과일 · 업체별 주기 기준(기본 ' + c + '일)';
  }

  /* ─────────────── 렌더 : 헤더/시계/모드 ─────────────── */
  function setModeBadge() {
    var m = state.mode;
    var map = {
      demo: ['demo', '로컬 데모(가상 샘플)'],
      csv: ['csv', '주소록 업로드'],
      supabase: ['supabase', '실서버 연결됨 · LIVE'],
      field: ['field', '현장 앱 연동']
    };
    var cur = map[m] || map.demo;
    ['modeBadge', 'modalModeBadge'].forEach(function (id) {
      var b = $(id);
      if (b) { b.className = 'mode-badge ' + cur[0]; var t = b.querySelector('span'); if (t) t.textContent = cur[1]; }
    });
    var mi = $('modalModeInfo');
    if (mi) mi.textContent = '데이터 기준 ' + kstTime(state.updatedAt) + ' (' + kstDate(state.updatedAt) + ')';
    var fr = $('feedRight');
    if (fr) fr.textContent = (m === 'supabase' ? '최근 6건 · 실서버 실시간 동기화' : m === 'csv' ? '최근 6건 · 주소록 업로드 데이터' : m === 'field' ? '최근 6건 · 현장 앱 기록 연동' : '최근 6건 · 현장 모바일 QR 스캔 즉시 반영');
    setLiveUi();
  }

  function tick() {
    var now = Date.now();
    el.clockTime.textContent = kstTime(now);
    el.clockDate.textContent = kstDate(now) + ' (' + weekdayKOR(now) + ') · KST';
    el.dataTime.textContent = kstTime(state.updatedAt);
    var sec = Math.max(0, Math.floor((now - state.updatedAt) / 1000));
    el.dataAgo.textContent = sec < 5 ? '· 방금' : sec < 60 ? '· ' + sec + '초 전' : sec < 3600 ? '· ' + Math.floor(sec / 60) + '분 전' : '· ' + Math.floor(sec / 3600) + '시간 전';
  }

  /* ─────────────── 렌더 : 헤더 칩 ─────────────── */
  function renderChips(D) {
    el.chipUnitsB.textContent = D.totalUnits;
    el.chipUnitsE.textContent = '전동 ' + D.evUnits + ' · 엔진 ' + D.engUnits;
    if (el.chipEvBar) el.chipEvBar.style.width = (D.totalUnits ? D.evUnits / D.totalUnits * 100 : 0).toFixed(1) + '%';
    if (el.chipEngBar) el.chipEngBar.style.width = (D.totalUnits ? D.engUnits / D.totalUnits * 100 : 0).toFixed(1) + '%';
    el.chipTodayB.textContent = D.todayDone + '/' + D.todayPlanned;
    el.chipTodayE.textContent = '완료율 ' + D.todayPct.toFixed(1) + '%';
    el.chipOverdueB.textContent = D.overdue.count;
    el.chipOverdueE.textContent = 'P1 ' + D.overdue.p1 + ' · P2 ' + D.overdue.p2;
    el.chipBatteryB.textContent = D.battery.count;
    var todayChip = el.chipTodayB.closest('.chip');
    todayChip.className = 'chip ' + (D.todayPct >= 85 ? 'g' : 'a');
    var overChip = el.chipOverdueB.closest('.chip');
    overChip.className = 'chip ' + (D.overdue.count === 0 ? 'g' : 'r');
    var batChip = el.chipBatteryB.closest('.chip');
    batChip.className = 'chip ' + (D.battery.count === 0 ? 'g' : 'a');
  }

  /* ─────────────── 렌더 : 지도 (전국 ↔ 대구·경북) ─────────────── */
  var COLOR = { g: '#22C55E', b: '#3B82F6', a: '#F59E0B', r: '#EF4444' };
  var GRAD = { g: 'url(#gGreen)', b: 'url(#gBlue)', a: 'url(#gAmber)', r: 'url(#gRed)' };
  var META_COL = { g: '#86EFAC', b: '#93C5FD', a: '#FCD34D', r: '#FCA5A5' };
  var STATUS_TXT = { g: '정상', b: '예정', a: '주의', r: '초과' };
  var CLS_RANK = { g: 0, b: 1, a: 2, r: 3 };
  var curVB = MAP_VIEWS.nation.vb.slice();
  var vbAnim = null;

  function r2(n) { return Math.round(n * 100) / 100; }

  function tweenVB(target, animate) {
    if (vbAnim) { cancelAnimationFrame(vbAnim); vbAnim = null; }
    var from = curVB.slice();
    if (!animate) {
      curVB = target.slice();
      el.mapSvg.setAttribute('viewBox', curVB.join(' '));
      return;
    }
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var dur = 540;
    function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      curVB = [0, 1, 2, 3].map(function (i) { return from[i] + (target[i] - from[i]) * e; });
      el.mapSvg.setAttribute('viewBox', curVB.map(function (v) { return r2(v); }).join(' '));
      if (p < 1) vbAnim = requestAnimationFrame(step);
      else { vbAnim = null; curVB = target.slice(); el.mapSvg.setAttribute('viewBox', curVB.join(' ')); }
    }
    vbAnim = requestAnimationFrame(step);
  }

  function applyMapMode(mode, animate) {
    if (mode !== 'dg') mode = 'nation';
    ui.mapMode = mode;
    saveUi();
    var svg = el.mapSvg;
    if (!svg) return;
    svg.classList.toggle('m-nation', mode === 'nation');
    svg.classList.toggle('m-dg', mode === 'dg');
    if (el.mapTitle) el.mapTitle.textContent = MAP_VIEWS[mode].label;
    document.querySelectorAll('#mapMode button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === mode); });
    tweenVB(MAP_VIEWS[mode].vb, !!animate);
    renderPins(compute());
  }

  function setPowerFilter(f) {
    if (f !== 'ev' && f !== 'eng') f = 'all';
    ui.powerFilter = f;
    saveUi();
    document.querySelectorAll('#pwrFilter button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-pwr') === f); });
    renderAll();
  }

  function estTextW(s, f) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) w += f;
      else if (c === 32) w += f * 0.33;
      else if (c === 0xB7) w += f * 0.45;
      else if (c === 40 || c === 41) w += f * 0.36;
      else if (c === 46) w += f * 0.3;
      else w += f * 0.62;
    }
    return w;
  }
  var PILL = { nf: 12.4, mf: 9.8, padX: 6.5, dot: 4.8, gap: 4.2, h: 21 };
  function pillW(name, meta) {
    return PILL.padX * 2 + PILL.dot + PILL.gap + estTextW(name, PILL.nf) + (meta ? PILL.gap + estTextW(meta, PILL.mf) : 0);
  }
  function pinPill(x, y, w, name, meta, cls, siteId, extraCls, action, aria) {
    var col = COLOR[cls] || COLOR.g;
    var metaCol = META_COL[cls] || '#86EFAC';
    var h = PILL.h;
    var out = '<g class="hub-pill' + (extraCls ? ' ' + extraCls : '') + '"'
      + (siteId ? ' data-site-id="' + esc(siteId) + '"' : '')
      + (action ? ' data-action="' + esc(action) + '"' : '')
      + (siteId || action ? ' tabindex="0" role="button"' : '')
      + ' aria-label="' + esc(aria || (name + ' ' + (meta || '') + ' 상세 보기')) + '">';
    out += '<rect class="pill-rect" x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + h + '" rx="5.6" fill="#0B1424" fill-opacity=".93" stroke="' + col + '" stroke-opacity=".74" stroke-width="1.5"/>';
    out += '<circle cx="' + r2(x + PILL.padX + 2.4) + '" cy="' + r2(y + h / 2) + '" r="2.4" fill="' + col + '"/>';
    var tx = x + PILL.padX + PILL.dot + PILL.gap;
    out += '<text x="' + r2(tx) + '" y="' + r2(y + 14.4) + '" class="np-name">' + esc(name) + '</text>';
    if (meta) out += '<text x="' + r2(tx + estTextW(name, PILL.nf) + PILL.gap) + '" y="' + r2(y + 14.4) + '" class="np-meta" style="fill:' + metaCol + '">' + esc(meta) + '</text>';
    out += '</g>';
    return out;
  }

  function siteMetaText(info) {
    var o = info.vOver != null ? info.vOver : info.over;
    var head = (info.visits && info.visits.length) ? (o <= 0 ? 'D-' + Math.abs(o) : 'D+' + o) : '방문 전';
    var cyc = info.cycle || globalCycle();
    return head + ' · ' + info.vUnitN + '대 · ' + cyc + '일 주기';
  }

  function pinsNation(D) {
    var u = MAP_VIEWS.nation.u;
    var out = [];
    var shown = 0;
    var demo = state.mode === 'demo';
    var pillSites = [];
    /* v1.8: 지도 프레임 안쪽으로 이름표를 클램핑 — 동쪽 끝 업체도 라벨이 잘리지 않는다 */
    var vbN = MAP_VIEWS.nation.vb;
    var safeX0 = vbN[0] + 7 / u, safeX1 = vbN[0] + vbN[2] - 7 / u;
    var safeY0 = vbN[1] + 7 / u, safeY1 = vbN[1] + vbN[3] - 7 / u;
    function clampNationPill(px, py, w) {
      if (px < safeX0) px = safeX0;
      if (px + w > safeX1) px = safeX1 - w;
      if (py < safeY0) py = safeY0;
      if (py + PILL.h > safeY1) py = safeY1 - PILL.h;
      return { x: px, y: py };
    }
    D.siteInfos.forEach(function (info) {
      if (info.vDays == null) return;
      var s = info.site;
      var c = info.vCls, col = COLOR[c], grad = GRAD[c];
      var hub = demo ? NATION_HUBS[s.id] : null;
      var x = s.x, y = s.y;
      shown++;
      var engBadge = ui.powerFilter !== 'ev' && (info.inspOver > 0 || info.inspSoon > 0);
      if (hub) {
        out.push('<g class="pin hub" data-site-id="' + esc(s.id) + '" transform="translate(' + r2(x) + ',' + r2(y) + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(s.name + ' · ' + info.vDays + '일 경과(주기 ' + (info.cycle || globalCycle()) + '일) · ' + info.vUnitN + '대' + (info.engN ? ' (전동 ' + info.evN + ' · 엔진 ' + info.engN + ')' : '')) + '</title>');
        if (c === 'r') out.push('<circle class="pulsering" r="16" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="1.6"/><circle r="20" fill="#EF4444" opacity=".12"/>');
        out.push('<circle r="13" fill="' + col + '" opacity=".14"/>');
        out.push('<circle r="9.4" fill="none" stroke="' + col + '" stroke-opacity=".42" stroke-width="1.1"/>');
        out.push('<circle class="pin-body" r="5.6" fill="' + grad + '" stroke="#0B1120" stroke-width="1.8" filter="url(#softShadow)"/>');
        if (info.vWarn > 0) out.push('<circle cx="6" cy="-6" r="2.7" fill="#F59E0B" stroke="#0B1020" stroke-width=".9"/>');
        if (engBadge) out.push('<circle cx="-6.2" cy="-6.2" r="2.9" fill="' + (info.inspOver > 0 ? '#EF4444' : '#F59E0B') + '" stroke="#0B1020" stroke-width=".9"/>');
        out.push('</g>');
        var meta = info.vDays + '일 · ' + (info.cycle || globalCycle()) + '일 주기';
        var w = pillW(hub.label, meta);
        var dy = (hub.dy || 0) / u;
        var px, py;
        var leftX = x - w - 11, rightX = x + 11;
        if (hub.side === 'left') { px = leftX < safeX0 ? rightX : leftX; py = y + dy; }
        else if (hub.side === 'right') { px = rightX + w > safeX1 ? leftX : rightX; py = y + dy; }
        else if (hub.side === 'above') { px = x - w / 2; py = y - PILL.h - 9 + dy; }
        else { px = x - w / 2; py = y + 9 + dy; }
        px += (hub.dx || 0) / u;
        var cl = clampNationPill(px, py, w); px = cl.x; py = cl.y;
        out.push(pinPill(px, py, w, hub.label, meta, c, s.id));
      } else {
        out.push('<g class="pin dot" data-site-id="' + esc(s.id) + '" transform="translate(' + r2(x) + ',' + r2(y) + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(s.name + ' · ' + info.vDays + '일 경과(주기 ' + (info.cycle || globalCycle()) + '일) · ' + info.vUnitN + '대' + (info.engN ? ' (전동 ' + info.evN + ' · 엔진 ' + info.engN + ')' : '')) + '</title>');
        if (c === 'r') out.push('<circle class="pulsering" r="8" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="1.3"/>');
        out.push('<circle r="6.6" fill="' + col + '" opacity=".16"/>');
        out.push('<circle class="pin-body" r="3.4" fill="' + grad + '" stroke="#0B1120" stroke-width="1.1" filter="url(#softShadow)"/>');
        if (engBadge) out.push('<circle cx="-3.7" cy="-3.7" r="1.9" fill="' + (info.inspOver > 0 ? '#EF4444' : '#F59E0B') + '" stroke="#0B1020" stroke-width=".7"/>');
        out.push('</g>');
        if (!demo) pillSites.push({ info: info, idx: shown });
      }
    });
    // 비데모(실서버·CSV·연동) 모드 : 업체명 필 라벨 — 충돌 없는 자리만 리더선과 함께 그린다 (겹치면 생략)
    if (pillSites.length) {
      var h2 = PILL.h;
      var occ = [];
      D.siteInfos.forEach(function (ii) {
        if (ii.vDays == null) return;
        occ.push({ x0: ii.site.x - 7, y0: ii.site.y - 7, x1: ii.site.x + 7, y1: ii.site.y + 7 });
      });
      var minX = safeX0, maxX = safeX1, minY = safeY0, maxY = safeY1;
      var placed = [];
      // 우선순위: 초과·주의(빨강/주황) 먼저, 그다음 오래된 업체 순
      var order = pillSites.slice().sort(function (a, b) {
        var ra = CLS_RANK[a.info.vCls] || 0, rb = CLS_RANK[b.info.vCls] || 0;
        if (ra !== rb) return rb - ra;
        return (b.info.vDays || 0) - (a.info.vDays || 0);
      });
      var pad = 3;
      order.forEach(function (o) {
        if (placed.length >= 12) return;
        var info = o.info, s = info.site;
        var meta = (info.visits && info.visits.length ? info.vDays + '일' : '신규') + ' · ' + (info.cycle || globalCycle()) + '일 주기';
        var label = trunc(s.name, 9);
        var w = pillW(label, meta);
        var cands = [
          [11, -h2 / 2], [-w - 11, -h2 / 2], [-w / 2, -h2 - 9], [-w / 2, 9],
          [11, -h2 - 4], [-w - 11, -h2 - 4], [11, 4], [-w - 11, 4],
          [-w / 2, -h2 - 22], [-w / 2, 22], [22, -h2 - 15], [-w - 22, -h2 - 15],
          [22, 15], [-w - 22, 15], [-w / 2, -h2 - 38], [-w / 2, 38],
          [36, -h2 / 2], [-w - 36, -h2 / 2], [-w / 2, -h2 - 56], [-w / 2, 56],
          [48, -h2 - 26], [-w - 48, -h2 - 26], [48, 26], [-w - 48, 26]
        ];
        var best = null;
        for (var ci = 0; ci < cands.length && !best; ci++) {
          var box = { x0: s.x + cands[ci][0], y0: s.y + cands[ci][1] };
          box.x1 = box.x0 + w; box.y1 = box.y0 + h2;
          if (box.x0 < minX || box.x1 > maxX || box.y0 < minY || box.y1 > maxY) continue;
          var hit = false;
          for (var k = 0; k < occ.length && !hit; k++) { var ob = occ[k]; if (!(box.x1 + pad <= ob.x0 || ob.x1 + pad <= box.x0 || box.y1 + pad <= ob.y0 || ob.y1 + pad <= box.y0)) hit = true; }
          for (var k2 = 0; k2 < placed.length && !hit; k2++) { var pb = placed[k2]; if (!(box.x1 + pad <= pb.x0 || pb.x1 + pad <= box.x0 || box.y1 + pad <= pb.y0 || box.y1 + pad <= box.y0)) hit = true; }
          if (!hit) best = box;
        }
        if (!best) return;   // 충돌 없이 놓을 자리가 없으면 라벨을 생략한다 (핀·툴팁은 그대로)
        placed.push(best);
        // 리더선 (핀 → 라벨)
        var cx = Math.max(best.x0, Math.min(s.x, best.x1));
        var cy = Math.max(best.y0, Math.min(s.y, best.y1));
        out.push('<line class="pill-leader" x1="' + r2(s.x) + '" y1="' + r2(s.y) + '" x2="' + r2(cx) + '" y2="' + r2(cy) + '" stroke="' + (COLOR[info.vCls] || '#94A3B8') + '" stroke-opacity=".5" stroke-width=".9" stroke-dasharray="2 2"/>');
        out.push(pinPill(best.x0, best.y0, w, label, meta, info.vCls, s.id));
      });
    }
    // 대구·경북 클러스터 라벨 (데모)
    if (demo) {
      var dgSites = D.siteInfos.filter(function (ii) { return ii.vDays != null && DG_KEYS.indexOf(ii.site.district) >= 0; });
      if (dgSites.length) {
        var cUnits = 0, worst = 'g';
        dgSites.forEach(function (ii) { cUnits += ii.vUnitN; if (CLS_RANK[ii.vCls] > CLS_RANK[worst]) worst = ii.vCls; });
        var nm = NATION_CLUSTER.label, mt = dgSites.length + '곳 · ' + cUnits + '대';
        var w2 = pillW(nm, mt);
        var cl2 = clampNationPill(NATION_CLUSTER.x, NATION_CLUSTER.y, w2);
        var cxp = cl2.x, cyp = cl2.y;
        var tx = NATION_CLUSTER.lx, ty = NATION_CLUSTER.ly;
        out.push('<line x1="' + r2(cxp) + '" y1="' + r2(cyp + PILL.h * 0.55) + '" x2="' + r2(tx) + '" y2="' + r2(ty) + '" stroke="#60A5FA" stroke-opacity=".5" stroke-width="1.1" stroke-dasharray="2.4 2.2"/>');
        out.push(pinPill(cxp, cyp, w2, nm, mt, worst, null, 'cluster', 'to-dg'));
      }
    }
    return out.join('');
  }

  function pinsDG(D) {
    var F = DG_S;
    var out = [];
    var shown = 0;
    D.siteInfos.forEach(function (info) {
      if (info.vDays == null) return;
      var s = info.site;
      if (DG_KEYS.indexOf(s.district) < 0) return;
      shown++;
      var c = info.vCls, col = COLOR[c], grad = GRAD[c];
      var unitN = info.vUnitN;
      var title = s.name + ' · ' + info.vDays + '일 경과(주기 ' + (info.cycle || globalCycle()) + '일) · ' + unitN + '대';
      var showRoute = s.route && !info.doneToday;
      var label = s.primary || (state.sites.length <= 14 && state.mode !== 'demo') || (state.mode !== 'demo' && shown <= 10);
      if (label) {
        out.push('<g class="pin big" data-site-id="' + esc(s.id) + '" transform="translate(' + r2(s.x) + ',' + r2(s.y) + ') scale(' + F.toFixed(4) + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(title) + '</title>');
        if (c === 'r') out.push('<circle class="pulsering" r="46" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="3"/><circle r="58" fill="none" stroke="#EF4444" stroke-opacity=".26" stroke-width="2"/><circle r="48" fill="#EF4444" opacity=".13"/>');
        out.push('<circle class="pin-body" r="41" fill="' + col + '" opacity=".10"/>');
        out.push('<circle class="pin-body" r="33" fill="none" stroke="' + col + '" stroke-opacity=".38" stroke-width="2"/>');
        out.push('<circle class="pin-body" r="27" fill="' + grad + '" stroke="#0B1120" stroke-width="4" filter="url(#softShadow)"/>');
        var dTxt = info.vDays + '일';
        out.push('<text y="7" text-anchor="middle" class="pdays"' + (dTxt.length > 4 ? ' style="font-size:17px"' : '') + '>' + dTxt + '</text>');
        if (info.vWarn > 0) out.push('<circle cx="20" cy="-20" r="8" fill="#F59E0B" stroke="#0B1020" stroke-width="2.6"/>');
        if (ui.powerFilter !== 'ev' && info.inspOver > 0) out.push('<circle cx="0" cy="-44" r="9" fill="#EF4444" stroke="#0B1020" stroke-width="2.6"/>');
        else if (ui.powerFilter !== 'ev' && info.inspSoon > 0) out.push('<circle cx="0" cy="-44" r="9" fill="#F59E0B" stroke="#0B1020" stroke-width="2.6"/>');
        if (showRoute) out.push('<g><circle cx="-28" cy="-28" r="15" fill="#0B1424" stroke="#93C5FD" stroke-width="2.2"/><text x="-28" y="-22.5" text-anchor="middle" class="rnum">' + s.route + '</text></g>');
        out.push('</g>');
        var name = trunc(s.name, 9);
        var w = Math.max(138, Math.min(236, name.length * 22 + 30));
        var lx = s.lx != null ? s.lx : -w / 2;
        var above = s.labelAbove != null ? s.labelAbove : false;
        var ly = s.ly != null ? s.ly : (above ? -96 : 38);
        var meta = siteMetaText(info);
        var strokeOp = c === 'r' ? '.7' : c === 'a' ? '.62' : (c === 'b' ? '.55' : '.5');
        if (DG_LEADERS[s.id]) {
          var clx = s.x + (lx + w) * F, cly = s.y + (ly + 14) * F;
          var ddx = clx - s.x, ddy = cly - s.y, dlen = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
          var ex = s.x + ddx / dlen * (40 / MAP_VIEWS.dg.u), ey = s.y + ddy / dlen * (40 / MAP_VIEWS.dg.u);
          out.push('<line x1="' + r2(clx) + '" y1="' + r2(cly) + '" x2="' + r2(ex) + '" y2="' + r2(ey) + '" stroke="#7FA8E8" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="2.6 2.6"/>');
        }
        out.push('<g class="pin-label" data-site-id="' + esc(s.id) + '" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기" transform="translate(' + r2(s.x + lx * F) + ',' + r2(s.y + ly * F) + ') scale(' + F.toFixed(4) + ')">'
          + '<rect class="pl-rect" x="0" y="0" width="' + w + '" height="50" rx="11" fill="#0B1424" fill-opacity=".94" stroke="' + col + '" stroke-opacity="' + strokeOp + '" stroke-width="1.7"/>'
          + '<text x="12" y="22" class="pname">' + esc(name) + '</text>'
          + '<text x="12" y="44" class="pmeta" style="fill:' + META_COL[c] + '">' + esc(meta) + '</text>'
          + '</g>');
      } else {
        out.push('<g class="pin small" data-site-id="' + esc(s.id) + '" transform="translate(' + r2(s.x) + ',' + r2(s.y) + ') scale(' + F.toFixed(4) + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(title) + '</title>');
        if (c === 'r') out.push('<circle class="pulsering" r="22" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="2.4"/>');
        out.push('<circle class="pin-body" r="24" fill="' + col + '" opacity=".12"/>');
        out.push('<circle class="pin-body" r="12" fill="' + grad + '" stroke="#0B1120" stroke-width="3" filter="url(#softShadow)"/>');
        if (info.vWarn > 0) out.push('<circle cx="11" cy="-11" r="5.5" fill="#F59E0B" stroke="#0B1020" stroke-width="2.2"/>');
        if (ui.powerFilter !== 'ev' && info.inspOver > 0) out.push('<circle cx="-11" cy="-11" r="5.5" fill="#EF4444" stroke="#0B1020" stroke-width="2.2"/>');
        else if (ui.powerFilter !== 'ev' && info.inspSoon > 0) out.push('<circle cx="-11" cy="-11" r="5.5" fill="#F59E0B" stroke="#0B1020" stroke-width="2.2"/>');
        if (showRoute) out.push('<g><circle cx="-12" cy="-12" r="9.5" fill="#0B1424" stroke="#93C5FD" stroke-width="2"/><text x="-12" y="-8" text-anchor="middle" class="rnum" style="font-size:12px">' + s.route + '</text></g>');
        out.push('</g>');
      }
    });
    return out.join('');
  }

  function routeDG(D) {
    var F = DG_S;
    var rs = D.siteInfos.filter(function (i) { return i.vDays != null && i.site.route && !i.doneToday && DG_KEYS.indexOf(i.site.district) >= 0; })
      .sort(function (a, b) { return a.site.route - b.site.route; });
    var html = '';
    if (rs.length >= 2) {
      var d = 'M' + rs[0].site.x + ' ' + rs[0].site.y;
      for (var k = 1; k < rs.length; k++) {
        var x1 = rs[k - 1].site.x, y1 = rs[k - 1].site.y, x2 = rs[k].site.x, y2 = rs[k].site.y;
        d += ' C' + r2(x1 + (x2 - x1) * 0.33) + ' ' + r2(y1 + (y2 - y1) * 0.22) + ',' +
          r2(x1 + (x2 - x1) * 0.66) + ' ' + r2(y1 + (y2 - y1) * 0.78) + ',' + r2(x2) + ' ' + r2(y2);
      }
      html = '<g fill="none" stroke-linecap="round"><path d="' + d + '" stroke="#0B1120" stroke-opacity=".6" stroke-width="' + r2(7.5 * F) + '"/>'
        + '<path d="' + d + '" stroke="#E2E8F0" stroke-opacity=".88" stroke-width="' + r2(3.4 * F) + '" stroke-dasharray="' + r2(11 * F) + ' ' + r2(9 * F) + '"/></g>';
    }
    return html;
  }

  function setScale(txt, px) {
    if (el.mapScaleTxt) el.mapScaleTxt.textContent = txt;
    if (el.mapScaleBar) el.mapScaleBar.style.width = Math.round(px) + 'px';
  }

  function renderMapChip(D) {
    var rs = D.siteInfos.filter(function (i) { return i.site.route && !i.doneToday; })
      .sort(function (a, b) { return a.site.route - b.site.route; });
    var remain = Math.max(0, D.todayPlanned - D.todayDone);
    if (rs.length) {
      el.mapChipT.textContent = '오늘 순회 코스 ' + rs.length + '곳';
      el.mapChipR.textContent = rs.map(function (i) { return CIRCLED[i.site.route - 1] + ' ' + i.site.name; }).join(' → ');
      el.mapChipS.textContent = '(오늘 남은 ' + remain + '곳 중 우선 ' + rs.length + '곳)';
    } else {
      el.mapChipT.textContent = '오늘 순회 코스 완료';
      el.mapChipR.textContent = '남은 코스 없음';
      el.mapChipS.textContent = '(오늘 남은 ' + remain + '곳)';
    }
  }

  function renderPins(D) {
    var dg = ui.mapMode === 'dg';
    var pf = ui.powerFilter;
    var pfTxt = pf === 'ev' ? '전동' : pf === 'eng' ? '엔진' : '';
    var shown = 0;
    D.siteInfos.forEach(function (i) {
      if (i.vDays == null) return;
      if (dg && DG_KEYS.indexOf(i.site.district) < 0) return;
      shown++;
    });
    if (dg) {
      el.pinsLayer.innerHTML = pinsDG(D);
      el.routeLayer.innerHTML = routeDG(D);
      var dgUnits = 0, dgSites = 0;
      D.siteInfos.forEach(function (i) { if (i.vDays != null && DG_KEYS.indexOf(i.site.district) >= 0) { dgSites++; dgUnits += i.vUnitN; } });
      var labeled = D.siteInfos.filter(function (i) { return i.vDays != null && i.site.primary && DG_KEYS.indexOf(i.site.district) >= 0; }).length;
      var footNote = state.mode === 'demo' ? '※ 가상 샘플' : state.mode === 'csv' ? '※ 주소록 데이터' : state.mode === 'supabase' ? '※ Supabase 실시간' : '※ 현장 앱 기록';
      el.mapFoot1.innerHTML = '<b>원 안 = 방문 후 경과일</b>(업체별 주기 · 기본 ' + globalCycle() + '일) · ' + (pfTxt ? pfTxt + ' 기준 · ' : '') + '대구·경북 ' + dgSites + '곳 ' + dgUnits + '대' + (dgSites > labeled ? ' · 큰 핀 ' + labeled + '곳 대표' : '') + ' · 파란 번호 = 순회 코스 · 핀 클릭 = 상세 보기 · ' + footNote + ' · <b>기준 ' + kstTime(state.updatedAt) + '</b>';
      setScale('50 km', 44.9 * MAP_VIEWS.dg.u);
    } else {
      el.pinsLayer.innerHTML = pinsNation(D);
      el.routeLayer.innerHTML = '';
      var footNote2 = state.mode === 'demo' ? '※ 가상 샘플' : state.mode === 'csv' ? '※ 주소록 데이터' : state.mode === 'supabase' ? '※ Supabase 실시간' : '※ 현장 앱 기록';
      el.mapFoot1.innerHTML = '<b>핀 = 업체 위치</b> · 색 = 방문 후 경과일(업체별 주기 · 기본 ' + globalCycle() + '일) · ' + (pfTxt ? pfTxt + ' 기준 · ' : '') + '표시 ' + shown + '곳 / 전체 ' + D.totalSites + '곳 · ' + D.totalUnits + '대 (전동 ' + D.evUnits + ' · 엔진 ' + D.engUnits + ') · 핀 클릭 = 상세 · ' + footNote2 + ' · <b>기준 ' + kstTime(state.updatedAt) + '</b>';
      setScale('100 km', 89.8 * MAP_VIEWS.nation.u);
    }
    if (state.mode === 'supabase' && state.serverCounts) {
      el.mapFoot2.innerHTML = '실서버 연결됨 · 사이트 ' + state.serverCounts.sites + ' · 장비 ' + state.serverCounts.equipment + ' · 방문 ' + state.serverCounts.visits + ' · ' + (rtMode === 'ws' ? 'WebSocket 실시간 + 5초 폴백 폴링' : '5초 폴백 폴링') + (sbNet.http ? ' · HTTP ' + sbNet.http.sites + '/' + sbNet.http.equipment + '/' + sbNet.http.visits : '');
    } else el.mapFoot2.innerHTML = '';
    renderMapChip(D);
  }

  /* ─────────────── 렌더 : 권역 차트 ─────────────── */
  function renderChart(D) {
    var pf = ui.powerFilter;
    var pfLabel = pf === 'ev' ? '전동' : pf === 'eng' ? '엔진' : '';
    el.chartSub.textContent = (pfLabel ? pfLabel + ' · ' : '') + D.viewSites + '개 업체 · ' + D.viewUnits + '대';
    var out = [];
    D.regionStats.forEach(function (d) {
      var col, bg;
      if (d.pct >= 85) { col = '#4ADE80'; bg = 'linear-gradient(90deg,#16A34A,#4ADE80)'; }
      else if (d.pct >= 70) { col = '#FBBF24'; bg = 'linear-gradient(90deg,#D97706,#FBBF24)'; }
      else { col = '#F87171'; bg = 'linear-gradient(90deg,#DC2626,#F87171)'; }
      out.push('<div class="crow" data-key="' + esc(d.key) + '" data-sites="' + d.sites + '" data-units="' + d.units + '" data-ontime="' + d.onTime + '" data-pct="' + d.pct + '">'
        + '<div class="crow-top"><span class="crow-name">' + esc(d.name) + '</span><span class="crow-pct" style="color:' + col + '">' + d.pct + '%</span></div>'
        + '<div class="crow-bar-row"><div class="crow-bar"><i style="width:' + Math.max(2, Math.min(100, d.pct)) + '%;background:' + bg + '"></i></div><span class="crow-cnt">' + d.sites + '곳 · ' + d.units + '대</span></div>'
        + '</div>');
    });
    el.chartRows.innerHTML = out.join('');
    var sumSites = 0, sumUnits = 0;
    D.regionStats.forEach(function (d) { sumSites += d.sites; sumUnits += d.units; });
    var ok = sumSites === D.viewSites && sumUnits === D.viewUnits;
    if (el.chartTotal) {
      el.chartTotal.innerHTML = '<b>' + (pfLabel ? pfLabel + ' 합계' : '전국 합계') + '</b><span>' + sumSites + '곳 · ' + sumUnits + '대 · 가중평균 ' + D.overallPct.toFixed(1) + '%</span>';
      el.chartTotal.className = 'chart-total' + (ok ? '' : ' bad');
      el.chartTotal.setAttribute('data-ok', ok ? '1' : '0');
      el.chartTotal.setAttribute('data-sites', String(sumSites));
      el.chartTotal.setAttribute('data-units', String(sumUnits));
    }
    el.chartNote.textContent = '권역 합계 ' + sumSites + '곳 · ' + sumUnits + '대 ' + (ok ? '= 전체 합계 일치' : '≠ 전체 합계 불일치') + ' · 주기 진행률 = 업체별 주기 내 방문 완료 비중';
  }

  /* ─────────────── 렌더 : KPI ─────────────── */
  function renderKPIs(D) {
    el.kpi1Num.textContent = D.todayPct.toFixed(1);
    el.kpi1Sub.textContent = '(' + D.todayDone + '/' + D.todayPlanned + '곳)';
    el.kpi2Num.textContent = D.todayWater;
    el.kpi2Sub.textContent = D.todayBottles + '통 · 5L×' + D.todayBottles;
    el.kpi2Cnt.textContent = '오늘 ' + D.todayVisits + '건 방문 기록';

    var lc = D.loadCheck;
    el.kpi3Num.textContent = lc.total;
    el.k3Over.textContent = lc.over;
    el.k3Week.textContent = lc.week;
    el.k3Later.textContent = lc.later;
    var tot = lc.total || 1;
    el.k3b1.style.width = (lc.over / tot * 100).toFixed(1) + '%';
    el.k3b2.style.width = (lc.week / tot * 100).toFixed(1) + '%';
    el.k3b3.style.width = (lc.later / tot * 100).toFixed(1) + '%';
    el.kpi3Foot.textContent = '합계 ' + lc.total + '대';
    if (el.kpi3Insp) {
      var ins = D.insp;
      var icls = ins.over > 0 ? 'rd' : ins.soon > 0 ? 'am' : 'ok';
      el.kpi3Insp.innerHTML = '엔진 정기검사 <b class="' + icls + '">초과 ' + ins.over + ' · 임박 ' + ins.soon + '</b>';
      el.kpi3Insp.setAttribute('data-over', String(ins.over));
      el.kpi3Insp.setAttribute('data-soon', String(ins.soon));
    }

    var wk = D.week;
    el.kpi4Num.textContent = wk.done;
    el.kpi4Den.textContent = '/' + wk.total + '곳';
    el.kpi4Pct.textContent = wk.pct.toFixed(1) + '%';
    el.k4Arc.setAttribute('stroke-dasharray', (125.66 * wk.pct / 100).toFixed(1) + ' 126');
    el.kpi4FootL.textContent = '완료 ' + wk.done + '곳 · 남은 ' + (wk.total - wk.done) + '곳';
    el.kpi4FootR.textContent = '최근 7일 방문 업체 기준';
    var arcCol = wk.pct >= 85 ? '#4ADE80' : wk.pct >= 70 ? '#FBBF24' : '#F87171';
    el.k4Arc.setAttribute('stroke', arcCol);
  }

  /* ─────────────── 렌더 : 실시간 피드 ─────────────── */
  function buildFeed(D) {
    var now = Date.now();
    var evs = [];
    var i;
    for (i = 0; i < D.allVisits.length && i < 14; i++) {
      var v = D.allVisits[i];
      var info = D.byId[v.siteId];
      if (!info) continue;
      var t = parseISO(v.at);
      var warn = v.load != null && Number(v.load) < 47;
      var model = info.site.units && info.site.units[0] ? info.site.units[0].model : '지게차';
      var pinf = plugFeedInfo(v.plug);
      var det;
      if (v.eng) det = (Number(v.water) > 0 ? '증류수 ' + v.water + 'L · ' : '') + '엔진 ' + v.eng.units + '대 · 엔진오일 ' + v.eng.oil + ' · 가동 ' + fmtNum(v.eng.hours) + 'hr';
      else if (warn) det = '부하전압 ' + fmt1(v.load) + 'V · 배터리 주의';
      else if ((v.work || []).indexOf('정기점검') >= 0) det = model + ' · 증류수 ' + v.water + 'L · 2달 점검';
      else det = model + ' · 증류수 ' + v.water + 'L 보충';
      if (pinf) det = '충전플러그 ' + v.plug + ' · ' + det;
      var fKind = warn ? 'warn' : 'done', fCls = warn ? 'a' : 'g', fStat = warn ? '주의' : '완료', fStatCls = warn ? 'a' : 'g';
      if (pinf) {
        if (pinf.rowCls === 'alert') fKind = 'alert';
        else if (pinf.rowCls === 'warn' && fKind !== 'alert') fKind = 'warn';
        fCls = pinf.statCls; fStat = pinf.stat; fStatCls = pinf.statCls;
      }
      evs.push({
        t: t, kind: fKind, cls: fCls,
        stat: fStat, statCls: fStatCls,
        site: info.site.name, det: det, isNew: (now - t) < 120000 && (now - t) >= -5000 && !v.seed
      });
    }
    evs.sort(function (a, b) { return b.t - a.t; });
    var anchor = evs.length >= 2 ? evs[1].t : (evs.length ? evs[0].t : now) - 60000;
    var conds = [];
    if (D.insp.list.length) {
      var ia = D.insp.list[0];
      var io = ia.due < 0;
      conds.push({
        t: anchor - 30000, kind: 'insp', cls: io ? 'r' : 'a', stat: '검사', statCls: io ? 'r' : 'a',
        site: ia.site.name,
        det: '정기검사 ' + (io ? 'D+' + Math.abs(ia.due) + ' 초과' : 'D-' + ia.due + ' 임박') + ' · ' + ia.unit.model + ' · ' + (ia.unit.plateNo || ''),
        isNew: false
      });
    }
    if (D.overdue.list.length) {
      var o = D.overdue.list[0];
      var oc = siteCycle(o.site);
      conds.push({
        t: anchor - 60000, kind: 'alert', cls: 'r', stat: '초과', statCls: 'r',
        site: o.site.name, det: o.daysAgo + '일 경과 · D+' + o.over + ' · ' + (o.cls === 'r' ? Math.round(oc * 1.5) + '일+ 초과' : oc + '일 주기 초과'), isNew: false
      });
    }
    if (D.loadCheck.weekSites.length) {
      conds.push({
        t: anchor - 120000, kind: 'prog', cls: 'b', stat: '진행', statCls: 'b',
        site: D.loadCheck.weekSites[0].name, det: '2달 주기 점검 · 타이어·그리스', isNew: false
      });
    }
    if (D.battery.list.length) {
      var b = D.battery.list[0];
      conds.push({
        t: anchor - 180000, kind: 'warn', cls: 'a', stat: '주의', statCls: 'a',
        site: b.site.name, det: '부하전압 ' + fmt1(b.loadV) + 'V · 배터리 주의', isNew: false
      });
    }
    conds.sort(function (a, b) { return b.t - a.t; });
    Array.prototype.push.apply(evs, conds);
    evs.sort(function (a, b) { return b.t - a.t; });
    return evs.slice(0, 6);
  }

  function renderFeed(D) {
    var evs = buildFeed(D);
    if (!evs.length) {
      el.feedList.innerHTML = state.mode === 'supabase'
        ? '<div class="frow fempty">실서버 방문 기록 0건<br>현장 앱에서 방문 기록을 저장하면 실시간으로 여기에 표시됩니다</div>'
        : '<div class="frow fempty">표시할 방문 기록이 없습니다</div>';
      return;
    }
    var out = [];
    evs.forEach(function (e) {
      var rowCls = 'frow' + (e.isNew ? ' new' : e.kind === 'alert' ? ' alert' : e.kind === 'warn' ? ' warn' : (e.kind === 'insp' && e.cls === 'r') ? ' alert' : '');
      out.push('<div class="' + rowCls + '">'
        + '<span class="ftime">' + kstHM(e.t) + '</span>'
        + '<span class="fnew">' + (e.isNew ? '<span>방금</span>' : '') + '</span>'
        + '<i class="fdot ' + e.cls + '"></i>'
        + '<span class="fco" title="' + esc(e.site) + '">' + esc(trunc(e.site, 5)) + '</span>'
        + '<span class="fdet" title="' + esc(e.det) + '">' + esc(e.det) + '</span>'
        + '<span class="fstat ' + e.statCls + '">' + e.stat + '</span>'
        + '</div>');
    });
    el.feedList.innerHTML = out.join('');
  }

  /* ─────────────── 렌더 : 조치 필요 큐 (방문 초과 + 엔진 정기검사) ─────────────── */
  function buildQueueItems(D) {
    var items = [];
    D.overdue.list.forEach(function (o) { items.push({ type: 'site', info: o, priority: o.priority, sev: o.over, site: o.site }); });
    D.insp.list.forEach(function (a) {
      var over = a.due < 0;
      items.push({ type: 'insp', info: D.byId[a.site.id], priority: over ? 'P1' : 'P2', sev: over ? -a.due : 30 - a.due, site: a.site, unit: a.unit, due: a.due });
    });
    (D.plug && D.plug.list || []).forEach(function (p) {
      items.push({ type: 'plug', info: p.info, priority: p.priority, sev: 0, site: p.site, unit: p.unit, plug: p.plug, visit: p.visit });
    });
    items.sort(function (x, y) {
      var px = x.priority === 'P1' ? 0 : 1, py = y.priority === 'P1' ? 0 : 1;
      if (px !== py) return px - py;
      var tx = x.type === 'site' ? 0 : (x.type === 'plug' ? 1 : 2), ty = y.type === 'site' ? 0 : (y.type === 'plug' ? 1 : 2);
      if (tx !== ty) return tx - ty;
      return y.sev - x.sev;
    });
    return items;
  }

  function renderQueue(D) {
    var all = buildQueueItems(D);
    var list = all.slice(0, 4);
    var pq = D.plug ? D.plug.count : 0;
    el.queueCount.textContent = (D.overdue.count + D.insp.count + pq) + '건';
    el.queueSub.textContent = '방문 ' + D.overdue.count + ' · 엔진검사 ' + D.insp.count + (pq ? ' · 플러그 ' + pq : '');
    if (!list.length) {
      el.queueCards.innerHTML = '<article class="qcard qempty">✓ 오늘 조치 필요 없음 <small>기한 초과 0곳 · 다음 순회 예정대로</small></article>';
      return;
    }
    var out = [];
    list.forEach(function (it) {
      var cls = it.priority === 'P1' ? 'p1' : 'p2';
      if (it.type === 'site') {
        var o = it.info;
        var ocyc = o.cycle || siteCycle(o.site);
        var pill = o.priority === 'P1' ? '오늘 1순위 방문' : (o.warnUnits > 0 ? '전화 확인' : '이번 주 포함');
        var parts = [o.daysAgo + '일 경과 · ' + ocyc + '일 주기'];
        if (o.warnUnits > 0 && o.minLoad != null) parts.push('<span class="warn">부하전압 ' + fmt1(o.minLoad) + 'V · 배터리 주의</span>');
        else parts.push(ocyc + '일 주기 ' + o.over + '일 초과');
        if (String(o.site.memo || '').indexOf('2달') >= 0 && o.warnUnits === 0) parts.push('2달 주기 점검 미완');
        parts.push('지게차 ' + (o.site.units ? o.site.units.length : o.site.unitCount) + '대');
        out.push('<article class="qcard ' + cls + '" data-site-id="' + esc(o.site.id) + '" tabindex="0" role="button" aria-label="' + esc(o.site.name) + ' 상세 보기">'
          + '<div class="qc-r1"><span class="pbadge ' + cls + '">' + o.priority + '</span><span class="qd">D+' + o.over + '</span><span class="qcyc">' + ocyc + '일</span><span class="qname">' + esc(trunc(o.site.name, 8)) + '</span>'
          + '<span class="qpill ' + cls + '">' + pill + '</span></div>'
          + '<div class="qc-r2">'
          + (o.site.route && !o.doneToday ? '<span class="qroute">코스 ' + CIRCLED[o.site.route - 1] + '</span>' : '')
          + '<span class="qdet">' + parts.join(' · ') + '</span></div>'
          + '</article>');
      } else if (it.type === 'plug') {
        var p1 = it.plug === '파손';
        var pill3 = p1 ? '플러그 교체 필요' : '플러그 교체요망';
        var pcode = it.unit ? (it.unit.code || it.unit.id) : (it.visit.unitId ? String(it.visit.unitId).slice(0, 8) : '현장');
        var pAt = parseISO(it.visit.at);
        out.push('<article class="qcard ' + cls + '" data-site-id="' + esc(it.site.id) + '" tabindex="0" role="button" aria-label="' + esc(it.site.name) + ' 충전플러그 상세 보기">'
          + '<div class="qc-r1"><span class="pbadge ' + cls + '">' + it.priority + '</span><span class="qd">' + (p1 ? '파손' : '교체') + '</span><span class="qname">' + esc(trunc(it.site.name, 8)) + '</span>'
          + '<span class="qpill ' + cls + '">' + pill3 + '</span></div>'
          + '<div class="qc-r2"><span class="qroute qplug">플러그</span>'
          + '<span class="qdet">' + esc(pcode) + ' · 충전플러그 ' + esc(it.plug) + ' · ' + kstMD(pAt) + ' ' + kstHM(pAt) + ' 방문</span></div>'
          + '</article>');
      } else {
        var u = it.unit, ov = it.due < 0;
        var pill2 = ov ? '정기검사 초과' : '정기검사 임박';
        var dTxt = ov ? 'D+' + Math.abs(it.due) : 'D-' + it.due;
        out.push('<article class="qcard ' + cls + '" data-site-id="' + esc(it.site.id) + '" tabindex="0" role="button" aria-label="' + esc(it.site.name) + ' 정기검사 상세 보기">'
          + '<div class="qc-r1"><span class="pbadge ' + cls + '">' + it.priority + '</span><span class="qd">' + dTxt + '</span><span class="qname">' + esc(trunc(it.site.name, 8)) + '</span>'
          + '<span class="qpill ' + cls + '">' + pill2 + '</span></div>'
          + '<div class="qc-r2"><span class="qroute qeng">엔진</span>'
          + '<span class="qdet">정기검사 ' + esc(u.inspectDate) + ' · ' + esc(u.model) + ' · 번호판 ' + esc(u.plateNo || '-') + '</span></div>'
          + '</article>');
      }
    });
    el.queueCards.innerHTML = out.join('');
  }

  /* ─────────────── 렌더 : 월 누적 ─────────────── */
  function renderSummary(D) {
    el.msMonth.textContent = (+D.today.slice(5, 7)) + '월 누적';
    el.msVisits.textContent = fmtNum(D.month.visits) + '건';
    el.msCheck.textContent = D.month.checkRate + '%';
    el.msWater.textContent = fmtNum(D.month.water) + 'L';
    el.msWaterSub.textContent = '(' + fmtNum(D.month.bottles) + '통 · 5L 기준)';
    el.msPower.textContent = D.evUnits + ' / ' + D.engUnits + '대';
    el.msGap.textContent = D.month.avgGap + '일';
  }

  function renderAll() {
    var D = compute();
    window.__forkcareLastCompute = D;
    setModeBadge();
    renderCycleLegend();
    renderChips(D);
    renderPins(D);
    renderChart(D);
    renderKPIs(D);
    renderFeed(D);
    renderQueue(D);
    renderSummary(D);
    tick();
    if (ui.drawerSiteId) renderDrawer(D);
  }

  /* ─────────────── 드로어 ─────────────── */
  function findInfo(D, id) { return D ? D.byId[id] : compute().byId[id]; }

  function inspBadgeHTML(u, today) {
    var st = inspStatus(u.inspectDate, today);
    if (!st) return '';
    return '<span class="insp-badge ' + st.cls + '">정기검사 ' + esc(u.inspectDate) + '<b>' + st.label + '</b></span>';
  }

  function renderDrawer(D) {
    var id = ui.drawerSiteId;
    if (!id) return;
    D = D || compute();
    var info = D.byId[id];
    if (!info) { closeDrawer(); return; }
    var s = info.site;
    var c = info.cls;
    var dcyc = info.cycle || siteCycle(s);
    var dg = Math.round(dcyc * 0.67), dw = Math.round(dcyc * 1.5);
    var unitN = s.units ? s.units.length : (s.unitCount || 0);
    $('drDist').textContent = s.districtName + (s.route && !info.doneToday ? ' · 코스 ' + CIRCLED[s.route - 1] : '') + (info.doneToday ? ' · 오늘 방문 완료' : '');
    $('drName').textContent = s.name;
    var badge = $('drBadge');
    var noVisit = !info.visits || !info.visits.length;
    badge.className = 'dr-badge ' + (noVisit ? 'b' : c);
    badge.textContent = noVisit ? '방문 기록 없음 (신규)' : (c === 'g' ? '정상 (' + dg + '일 이내)' : c === 'b' ? '예정 (' + (dg + 1) + '–' + dcyc + '일)' : c === 'a' ? '주의 · D+' + info.over : dw + '일+ 초과 · D+' + info.over);
    var cycB = $('drCycle');
    if (cycB) cycB.textContent = dcyc + '일 주기';
    $('drAddr').textContent = (s.addr || '주소 미등록') + (s.phone ? ' · ☎ ' + s.phone : '');
    var daysBox = $('drDaysBox'), overBox = $('drOverBox');
    daysBox.className = c; overBox.className = c;
    var overLabel = overBox ? overBox.querySelector('span') : null;
    if (overLabel) overLabel.textContent = dcyc + '일 주기';
    $('drDays').textContent = noVisit ? '—' : info.daysAgo + '일';
    $('drOver').textContent = noVisit ? '신규' : (info.over <= 0 ? 'D-' + Math.abs(info.over) : 'D+' + info.over);
    $('drUnits').textContent = unitN + '대';
    $('drLast').textContent = info.lastMs ? kstMD(info.lastMs) : '-';

    // 기종 요약 (전동 · 엔진 · 엔진 정기검사)
    var pw = $('drPower');
    if (pw) {
      var ph = '<span class="pw-pill ev">전동 ' + info.evN + '대</span>';
      if (info.engN > 0) {
        ph += '<span class="pw-pill eng">엔진 ' + info.engN + '대</span>';
        if (info.inspOver > 0) ph += '<span class="pw-pill insp-over">정기검사 초과 ' + info.inspOver + '대 · D+' + Math.abs(info.inspMinDue) + '</span>';
        else if (info.inspSoon > 0) ph += '<span class="pw-pill insp-soon">정기검사 임박 ' + info.inspSoon + '대 · D-' + info.inspMinDue + '</span>';
        else ph += '<span class="pw-pill insp-ok">정기검사 정상</span>';
      }
      pw.innerHTML = ph;
    }

    var memo = esc(s.memo || '메모 없음');
    if (info.warnUnits > 0 && info.minLoad != null) memo += ' · <b>부하전압 ' + fmt1(info.minLoad) + 'V 배터리 주의 (' + info.warnUnits + '대)</b>';
    if (info.inspOver > 0) memo += ' · <b>엔진 정기검사 초과 ' + info.inspOver + '대</b>';
    if (info.plugP1 > 0) memo += ' · <b>충전플러그 파손 ' + info.plugP1 + '대</b>';
    if (info.plugP2 > 0) memo += ' · <b>충전플러그 교체요망 ' + info.plugP2 + '대</b>';
    $('drMemo').innerHTML = memo;

    // 최근 방문 이력 (최근 5건)
    var vout = [];
    var now = Date.now();
    var today = D.today;
    info.visits.slice(0, 5).forEach(function (v) {
      var t = parseISO(v.at);
      var isNew = (now - t) < 120000 && (now - t) >= -5000 && !v.seed;
      var warn = v.load != null && Number(v.load) < 47;
      var md = kstMD(t), hm = kstHM(t);
      var loadTxt = v.load != null ? fmt1(v.load) + 'V' : '—';
      var baseTxt = v.base != null ? '기본 ' + fmt1(v.base) + 'V' : '';
      var tags = [];
      var plugSerious = v.plug === '파손' || v.plug === '교체요망' || v.plug === '노후';
      if (plugSerious) tags.push({ t: '플러그 ' + v.plug, c: v.plug === '파손' ? 'red' : 'amber' });
      if (v.tire) tags.push({ t: '타이어 ' + v.tire, c: '' });
      if (v.grease && v.grease.length) tags.push({ t: '그리스 ' + v.grease.join('·'), c: '' });
      if (v.plug && !plugSerious) tags.push({ t: '플러그 ' + v.plug, c: 'green' });
      var engLine = '';
      if (v.eng) {
        engLine = '<div class="dv-eng-line">'
          + '<span class="eh">엔진 ' + v.eng.units + '대</span>'
          + '<span>엔진오일 <b>' + esc(v.eng.oil) + '</b></span>'
          + '<span>오일필터 <b>' + esc(v.eng.filter) + '</b></span>'
          + '<span>냉각수 <b>' + esc(v.eng.coolant) + '</b></span>'
          + '<span>에어클리너 <b>' + esc(v.eng.air) + '</b></span>'
          + '<span class="eh">' + fmtNum(v.eng.hours) + 'hr</span>'
          + '</div>';
      }
      var wZero = Number(v.water) === 0;
      var vMain, vSub;
      if (v.load != null) { vMain = '부하 ' + loadTxt; vSub = baseTxt + (v.by ? ' · ' + esc(v.by) : ''); }
      else { vMain = '엔진 점검'; vSub = v.eng ? '엔진오일 ' + esc(v.eng.oil) + (v.by ? ' · ' + esc(v.by) : '') : (v.by ? esc(v.by) : ''); }
      vout.push('<div class="dv-row' + (isNew ? ' new' : '') + '">'
        + '<div class="dv-date"><b>' + md + '</b><span>' + hm + '</span></div>'
        + '<div><span class="dv-water' + (wZero ? ' zero' : '') + '">' + esc((Number(v.water) || 0) + 'L') + '</span></div>'
        + '<div class="dv-v"><b class="' + (warn ? 'warn' : '') + '">' + esc(vMain) + '</b><span>' + vSub + '</span></div>'
        + '<div class="dv-tag"><b' + (tags[0] && tags[0].c ? ' class="' + tags[0].c + '"' : '') + '>' + esc(tags[0] ? tags[0].t : '') + '</b><span' + (tags[1] && tags[1].c ? ' class="' + tags[1].c + '"' : '') + '>' + esc(tags[1] ? tags[1].t : '') + '</span></div>'
        + engLine + '</div>');
    });
    if (!vout.length) vout.push('<div class="dv-row"><div class="dv-v"><b>방문 기록 없음</b></div></div>');
    $('drVisits').innerHTML = vout.join('');

    // 장비 목록 (전동 = 부하전압·2달점검 / 엔진 = 번호판·정기검사·가동시간·엔진 점검 4종)
    $('drUnitCount').textContent = unitN + '대';
    var uout = [];
    (s.units || []).forEach(function (u) {
      var ud = u.lastVisit ? Math.max(0, diffDays(u.lastVisit, today)) : info.daysAgo;
      var stale = ud > (info.cycle || CYCLE_DAYS);
      if (u.unregistered) {
        uout.push('<div class="du-row unreg"><div class="du-id"><div class="du-idline"><i class="pw-badge ev">전동</i><b>' + esc(u.code || u.id) + '</b></div><span>장비 미등록 · 현장 앱 첫 방문 저장 시 실서버에 자동 등록</span></div></div>');
        return;
      }
      if (pwrOf(u) === 'eng') {
        var st = inspStatus(u.inspectDate, today);
        var stCls = st ? st.cls : 'ok';
        var rowCls = 'du-row eng' + (stCls === 'over' ? ' warn stale' : stCls === 'soon' ? ' warn' : stale ? ' stale' : '');
        var lv = null;
        for (var lq = 0; lq < info.visits.length; lq++) { if (info.visits[lq].eng) { lv = info.visits[lq].eng; break; } }
        uout.push('<div class="' + rowCls + '">'
          + '<div class="du-top"><span class="pw-badge eng">엔진</span><b class="du-code">' + esc(u.code || u.id) + '</b>'
          + '<span class="du-model">' + esc(u.model || '지게차') + ' · ' + esc(u.fuel || '디젤') + '</span>'
          + inspBadgeHTML(u, today) + '</div>'
          + '<div class="du-mid">'
          + '<span class="plate"><em>번호판</em>' + esc(u.plateNo || '-') + '</span>'
          + '<span class="du-kv"><em>마지막 방문</em><b' + (stale ? ' style="color:#FCA5A5"' : '') + '>' + (u.lastVisit ? kstMD(parseISO(u.lastVisit)) + ' · ' + ud + '일' : '-') + '</b></span>'
          + '<span class="du-kv"><em>가동시간</em><b class="hr">' + (u.hourMeter != null ? fmtNum(u.hourMeter) + ' hr' : '—') + '</b></span>'
          + '</div>'
          + '<div class="du-eng-line">'
          + '<span><i>엔진오일</i><b>' + esc(lv ? lv.oil : '점검') + '</b></span>'
          + '<span><i>오일필터</i><b>' + esc(lv ? lv.filter : '점검') + '</b></span>'
          + '<span><i>냉각수</i><b class="' + (lv && lv.coolant !== '정상' ? '' : 'n') + '">' + esc(lv ? lv.coolant : '정상') + '</b></span>'
          + '<span><i>에어클리너</i><b>' + esc(lv ? lv.air : '청소') + '</b></span>'
          + '</div>'
          + '</div>');
      } else {
        var loadWarn = u.loadV != null && u.loadV < 47;
        var due = u.loadCheckedAt ? LOAD_CYCLE - diffDays(u.loadCheckedAt, today) : null;
        var tags = '';
        if (loadWarn) tags += '<i class="bat">배터리 주의</i>';
        if (due != null && due < 0) tags += '<i class="ov">2달 점검 초과</i>';
        else if (due != null && due <= 14) tags += '<i class="soon">2달 점검 D-' + due + '</i>';
        if (!tags) tags = '<i class="ok">정상</i>';
        uout.push('<div class="du-row' + (loadWarn ? ' warn' : stale ? ' stale' : '') + '">'
          + '<div class="du-id"><div class="du-idline"><i class="pw-badge ev">전동</i><b>' + esc(u.code || u.id) + '</b></div><span>' + esc(u.model || '지게차') + '</span></div>'
          + '<div class="du-last"><span>마지막 방문</span><b class="' + (stale ? 'stale' : '') + '">' + (u.lastVisit ? kstMD(parseISO(u.lastVisit)) + ' · ' + ud + '일' : '-') + '</b></div>'
          + '<div class="du-load"><span>부하전압</span><b class="' + (loadWarn ? 'warn' : '') + '">' + (u.loadV != null ? fmt1(u.loadV) + 'V' : '—') + '</b></div>'
          + '<div class="du-tag">' + tags + '</div>'
          + '</div>');
      }
    });
    if (!uout.length) uout.push('<div class="du-row"><div class="du-id"><b>등록된 장비 없음</b></div></div>');
    $('drUnitList').innerHTML = uout.join('');

    // 하단 : 보기 전용 안내 (수정 버튼 없음 — 사무실 TV에서 데이터 변경 0건)
    var note = $('drFootNote');
    if (note) {
      note.textContent = (info.doneToday ? '오늘 방문 완료 기록 있음 · ' : '') + '수정은 현장 앱에서만 · 방문 완료·5L 보충은 현장 QR 스캔으로 기록됩니다';
    }
  }

  function openDrawer(siteId) {
    ui.drawerSiteId = siteId;
    renderDrawer();
    el.drawer.classList.add('open');
    el.drawer.setAttribute('aria-hidden', 'false');
    el.drawerBackdrop.classList.add('show');
  }
  function closeDrawer() {
    ui.drawerSiteId = null;
    el.drawer.classList.remove('open');
    el.drawer.setAttribute('aria-hidden', 'true');
    el.drawerBackdrop.classList.remove('show');
  }

  /* ─────────────── 방문 완료 체크 — 보기 전용 TV에서는 잠금 ───────────────
   * 사무실 60인치 TV 관제판은 읽기 전용이다. 방문 완료·5L 보충 기록은
   * 현장 앱(/forkcare/)의 QR 스캔에서만 저장된다. (실수로 데이터가 바뀌는 일 0건)
   */
  function completeVisit(siteId) {
    toast('보기 전용 TV에서는 기록할 수 없습니다 · 방문 완료·5L 보충은 현장 앱에서 기록하세요', 'warn');
    return false;
  }

  /* ─────────────── 설정 모달 (관리자 · ?admin=1 에서만) ─────────────── */
  function openModal() {
    if (!ADMIN_MODE) { toast('설정/데이터는 관리자 모드(?admin=1)에서만 열 수 있습니다', 'warn'); return; }
    ui.modalOpen = true;
    $('sbUrl').value = cfg.url || SB_DEFAULT.url;
    $('sbKey').value = cfg.key || SB_DEFAULT.key;
    updateModalStatuses();
    el.modalBackdrop.classList.add('show');
  }
  function closeModal() {
    ui.modalOpen = false;
    el.modalBackdrop.classList.remove('show');
  }
  function updateModalStatuses() {
    var cs = $('csvStatus');
    if (state.mode === 'csv') cs.textContent = state.sites.length + '개 업체 · ' + compute().totalUnits + '대 주소록 반영 중 · "샘플로 초기화"로 되돌릴 수 있습니다';
    else if (state.mode === 'field') cs.textContent = '현장 앱 기록 ' + state.sites.length + '개 업체 반영 중';
    else if (state.mode === 'supabase') cs.textContent = '실서버(LIVE) 데이터 표시 중 · ' + (state.serverCounts ? 'sites ' + state.serverCounts.sites + ' · equipment ' + state.serverCounts.equipment + ' · visits ' + state.serverCounts.visits : '') + ' · 아래에서 주소록을 올리면 주소록 모드로 전환됩니다';
    else { cs.textContent = '아직 불러온 주소록 없음 · 현재 로컬 데모 샘플 (가상 45개 업체 · 440대 · 전동 364 · 엔진 76)'; cs.className = 'md-status'; }
    setModeBadge();
  }
  function setCsvStatus(txt, cls) { var e = $('csvStatus'); e.textContent = txt; e.className = 'md-status' + (cls ? ' ' + cls : ''); }
  function setSbStatus(txt, cls) { var e = $('sbStatus'); e.textContent = txt; e.className = 'md-status' + (cls ? ' ' + cls : ''); }
  function setFieldStatus(txt, cls) { var e = $('fieldStatus'); e.textContent = txt; e.className = 'md-status' + (cls ? ' ' + cls : ''); }

  var toastTimer = null;
  function toast(msg, kind) {
    var t = el.toast;
    t.textContent = msg;
    t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast' + (kind ? ' ' + kind : ''); }, 3200);
  }

  /* ─────────────── CSV / TSV 주소록 ─────────────── */
  function splitDelimitedLine(line, delim) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parseDelimited(text) {
    text = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var lines = text.split('\n').filter(function (l) { return l.trim() !== ''; });
    if (!lines.length) return [];
    var first = lines[0];
    var tabs = (first.match(/\t/g) || []).length, commas = (first.match(/,/g) || []).length;
    var delim = tabs > commas ? '\t' : ',';
    return lines.map(function (l) { return splitDelimitedLine(l, delim); });
  }
  var CSV_ALIASES = {
    name: ['업체명', '업체', '거래처명', '거래처', '상호', '회사명', 'company', 'name', 'site', 'sitename', 'site_name'],
    addr: ['주소', '소재지', 'address', 'addr'],
    region: ['지역', '구역', '권역', 'region', 'district', 'area'],
    units: ['대수', '대', '장비수', '보유대수', 'unit_count', 'units', 'unitcount', 'count'],
    last: ['마지막방문일', '마지막방문', '최근방문일', '최근방문', '방문일', 'lastvisit', 'last_visit', 'lastvisited', 'last_visit_date'],
    phone: ['전화번호', '전화', '연락처', 'tel', 'phone', 'phone_number'],
    memo: ['메모', '비고', 'note', 'memo'],
    lat: ['위도', 'lat', 'latitude'],
    lng: ['경도', 'lng', 'lon', 'longitude'],
    power: ['기종', '유형', '구분', '동력', '기종유형', '기종/유형', '파워', 'power', 'type', 'fuel_type', 'fueltype', 'enginetype', 'engine_type'],
    fuel: ['연료', '연료종류', 'fuel', '연료유형'],
    insp: ['검사일', '정기검사일', '검사만료일', '검사유효기간', '검사만료', 'inspection_date', 'inspectiondate', 'inspection', 'inspdate'],
    plate: ['번호판', '등록번호', '차량번호', '등록번호판', 'plate_no', 'plateno', 'plate'],
    hour: ['가동시간', '가동시간계', '시간계', 'hour_meter', 'hourmeter', 'hours', 'hmr']
  };
  function normHeader(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function mapColumns(header) {
    var norms = header.map(normHeader);
    var idx = {};
    Object.keys(CSV_ALIASES).forEach(function (key) {
      idx[key] = -1;
      for (var i = 0; i < norms.length; i++) {
        if (CSV_ALIASES[key].indexOf(norms[i]) >= 0) { idx[key] = i; break; }
      }
    });
    // 별칭이 하나도 안 맞으면 헤더 없는 표로 보고 기본 순서로 간주
    if (idx.name < 0 && idx.addr < 0 && idx.region < 0 && idx.units < 0) {
      return { name: 0, addr: 1, region: 2, units: 3, last: 4, phone: 5, memo: 6, lat: 7, lng: 8, power: -1, fuel: -1, insp: -1, plate: -1, hour: -1, headerless: true };
    }
    return idx;
  }
  function parseDateLoose(s) {
    var m = String(s || '').match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    m = String(s || '').match(/^(\d{1,2})[.\-\/](\d{1,2})$/);
    if (m) { var y = todayKST().slice(0, 4); return y + '-' + pad2(+m[1]) + '-' + pad2(+m[2]); }
    return null;
  }

  function buildSitesFromRows(rows, filename) {
    if (!rows.length) throw new Error('빈 파일입니다');
    var cols = mapColumns(rows[0]);
    var dataRows = cols.headerless ? rows : rows.slice(1);
    var today = todayKST();
    var now = Date.now();
    var defs = [];
    var seen = {};
    var distCount = {};
    dataRows.forEach(function (r) {
      var name = (r[cols.name] || '').trim();
      if (!name) return;
      var addr = cols.addr >= 0 ? (r[cols.addr] || '').trim() : '';
      var region = cols.region >= 0 ? (r[cols.region] || '').trim() : '';
      var unitN = parseInt(String(cols.units >= 0 ? r[cols.units] : '').replace(/[^\d]/g, ''), 10);
      if (!isFinite(unitN) || unitN < 1) unitN = 1;
      if (unitN > 200) unitN = 200;
      var lastDate = cols.last >= 0 ? parseDateLoose(r[cols.last]) : null;
      var daysAgo = lastDate ? Math.max(0, diffDays(lastDate, today)) : globalCycle();
      var phone = cols.phone >= 0 ? (r[cols.phone] || '').trim() : '';
      var memo = cols.memo >= 0 ? (r[cols.memo] || '').trim() : '';
      var lat = cols.lat >= 0 ? parseFloat(String(r[cols.lat] || '').replace(',', '.')) : NaN;
      var lng = cols.lng >= 0 ? parseFloat(String(r[cols.lng] || '').replace(',', '.')) : NaN;
      // 기종(전동/엔진) · 검사일 · 번호판 · 가동시간 (선택 컬럼, 없으면 전동)
      var powerRaw = (cols.power >= 0 ? String(r[cols.power] || '') : '') + ' ' + (cols.fuel >= 0 ? String(r[cols.fuel] || '') : '');
      var isEng = /엔진|디젤|lpg|가솔린|diesel|engine|\beng\b/i.test(powerRaw);
      var fuelF = /lpg|엘피지/i.test(powerRaw) ? 'LPG' : (/디젤|diesel/i.test(powerRaw) ? '디젤' : null);
      var inspDate = cols.insp >= 0 ? parseDateLoose(r[cols.insp]) : null;
      var plateNo = cols.plate >= 0 ? (r[cols.plate] || '').trim() : '';
      var hourRaw = cols.hour >= 0 ? parseFloat(String(r[cols.hour] || '').replace(/[^\d.]/g, '')) : NaN;
      var dKey = matchDistrict(region + ' ' + addr) || 'other';
      var pos;
      if (isFinite(lat) && isFinite(lng) && lat > 33 && lat < 39 && lng > 124 && lng < 132) pos = projectLatLng(lat, lng);
      else pos = placeInDistrict(dKey, distCount[dKey] || 0, name);
      var dIdx = distCount[dKey] || 0;
      distCount[dKey] = dIdx + 1;
      var baseId = name; while (seen[baseId]) baseId += '_';
      seen[baseId] = 1;
      defs.push({
        id: 'C-' + pad2(defs.length + 1),
        name: name, d: dKey,
        units: unitN, daysAgo: daysAgo,
        x: pos.x, y: pos.y, primary: false, lx: null, ly: 38, labelAbove: dIdx % 2 === 1,
        stale: 0, phone: phone, addr: addr, memo: memo,
        regionLabel: region || null,
        lastDate: lastDate,
        eng: isEng ? unitN : 0, fuel: fuelF,
        inspDate: inspDate || null, plateNo: plateNo || null,
        hourBase: isFinite(hourRaw) ? hourRaw : null
      });
    });
    if (!defs.length) throw new Error('업체명 열에서 읽을 수 있는 행이 없습니다 (헤더: 업체명, 주소, 지역, 대수, 마지막방문일, 전화번호, 메모 · 선택: 위도, 경도, 기종, 검사일, 번호판)');

    var sites = [], visits = [];
    defs.forEach(function (def, si) {
      var uv = makeUnitsAndVisits({
        id: def.id, name: def.name, d: def.d, units: def.units, daysAgo: def.daysAgo, stale: 0,
        eng: def.eng, fuel: def.fuel, inspDate: def.inspDate, plateNo: def.plateNo, hourBase: def.hourBase
      }, si + 40, today, now);
      // 최신 방문일을 마지막방문일 원본 날짜로 고정
      if (def.lastDate) {
        for (var k = 0; k < 5; k++) {
          var v = uv.visits[k];
          if (k === 0) v.at = def.lastDate + 'T09:00';
          else v.at = addDays(def.lastDate, -(28 + (si % 5)) * k) + 'T09:00';
        }
      }
      var site = {
        id: def.id, name: def.name,
        district: def.d,
        districtName: def.d !== 'other' ? distName(def.d) : (def.regionLabel || '기타 지역'),
        x: def.x, y: def.y,
        unitCount: def.units,
        primary: false, lx: null, ly: 38, labelAbove: !!def.labelAbove,
        route: 0,
        planToday: null,
        phone: def.phone, addr: def.addr, memo: def.memo,
        lastVisitDate: def.lastDate,
        units: uv.units
      };
      sites.push(site);
      Array.prototype.push.apply(visits, uv.visits);
    });
    return { sites: sites, visits: visits, filename: filename };
  }

  function applyCsvText(text, filename) {
    var rows = parseDelimited(text);
    var built = buildSitesFromRows(rows, filename);
    state = { version: 2, mode: 'csv', updatedAt: Date.now(), sites: built.sites, visits: built.visits };
    saveState();
    broadcast('state-changed');
    if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
    renderAll();
    var D = compute();
    setCsvStatus((filename || '주소록') + ' · ' + D.totalSites + '개 업체 · ' + D.totalUnits + '대 반영됨 (주소록 업로드 모드)', 'ok');
    updateModalStatuses();
    toast('주소록 ' + D.totalSites + '개 업체 불러옴 · 주소록 업로드 모드');
  }

  function handleCsvFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try { applyCsvText(String(reader.result || ''), file.name); }
      catch (e) { setCsvStatus('CSV 읽기 실패: ' + e.message, 'err'); toast('CSV를 읽지 못했습니다', 'err'); }
    };
    reader.onerror = function () { setCsvStatus('파일을 읽지 못했습니다', 'err'); };
    reader.readAsText(file, 'utf-8');
  }

  function sampleCsvText() {
    var today = todayKST();
    var rows = [
      ['업체명', '주소', '지역', '대수', '마지막방문일', '전화번호', '메모', '위도', '경도', '기종', '검사일', '번호판'],
      ['예시물류', '대구 달서구 성서공단로 00', '대구 성서·달서', '8', addDays(today, -5), '053-000-0001', '샘플 행', '35.84', '128.58', '전동', '', ''],
      ['예시정밀', '경북 구미시 1공단로 00', '구미', '5', addDays(today, -22), '054-000-0002', '샘플 행', '36.12', '128.35', '전동', '', ''],
      ['예시냉동', '경북 칠곡군 왜관읍 00', '왜관', '4', addDays(today, -37), '054-000-0003', '샘플 행', '35.95', '128.40', '전동', '', ''],
      ['예시스틸', '경북 포항시 철강공단로 00', '포항', '5', addDays(today, -2), '054-000-0006', '샘플 행', '36.05', '129.35', '엔진', addDays(today, 20), '경북04가0001'],
      ['예시바이오', '충북 청주시 흥덕구 오송읍 00', '오송', '6', addDays(today, -8), '043-000-0007', '샘플 행', '36.62', '127.33', '전동', '', ''],
      ['예시수도', '서울 강서구 공항대로 00', '서울', '9', addDays(today, -6), '02-000-0008', '샘플 행', '37.555', '126.905', '전동', '', ''],
      ['예시항만', '부산 사하구 감천항로 00', '부산', '7', addDays(today, -12), '051-000-0009', '샘플 행', '', '', '엔진', addDays(today, -5), '부산04나0002'],
      ['예시기계', '경남 함안군 칠원읍 00', '함안', '4', addDays(today, -35), '055-000-0010', '샘플 행', '', '', '전동', '', ''],
      ['예시조선', '경남 거제시 사등면 00', '거제', '5', addDays(today, -21), '055-000-0011', '샘플 행', '', '', '엔진', addDays(today, 45), '경남04다0003'],
      ['예시농산', '경남 산청군 금서면 00', '산청', '3', addDays(today, -48), '055-000-0012', '샘플 행', '', '', '엔진', addDays(today, 90), '경남04라0004']
    ];
    return '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n') + '\n';
  }
  function downloadSampleCsv() {
    var blob = new Blob([sampleCsvText()], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'forkcare-주소록-양식.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function resetDemo() {
    stopRealtime();
    TODAY_DONE_INDEX = null;
    state = buildSeedState();
    saveState();
    broadcast('state-changed');
    if (ui.drawerSiteId) closeDrawer();
    renderAll();
    setCsvStatus('로컬 데모 샘플로 초기화됨 · 가상 45개 업체 · 440대 (전동 364 · 엔진 76)', 'ok');
    updateModalStatuses();
    toast('로컬 데모 샘플로 초기화했습니다');
  }

  /* ─────────────── 현장 앱(/forkcare/) 기록 불러오기 ─────────────── */
  function importFieldApp(silent) {
    var raw = null;
    try { raw = localStorage.getItem(LS_FIELD); } catch (e) {}
    if (!raw) {
      setFieldStatus('이 브라우저에 현장 앱(/forkcare/) 기록이 없습니다 · 먼저 현장 앱을 열어 방문 기록을 만든 뒤 다시 시도하세요', 'err');
      if (!silent) toast('현장 앱 기록을 찾지 못했습니다', 'warn');
      return;
    }
    var ps;
    try { ps = JSON.parse(raw); } catch (e) { setFieldStatus('현장 앱 기록을 해석하지 못했습니다', 'err'); return; }
    if (!ps || !Array.isArray(ps.units) || !ps.units.length) { setFieldStatus('현장 앱에 장비 기록이 없습니다', 'err'); return; }

    var today = todayKST();
    var now = Date.now();
    var byCo = {}, order = [];
    var unitCo = {};
    ps.units.forEach(function (u) {
      var k = u.company || '이름 없는 업체';
      if (!byCo[k]) { byCo[k] = { name: k, units: [], area: u.area || '', lat: u.lat, lng: u.lng }; order.push(k); }
      byCo[k].units.push(u);
      unitCo[u.id] = k;
    });
    var visitsByCo = {};
    (ps.visits || []).forEach(function (v) {
      var k = unitCo[v.unitId];
      if (!k) return;
      (visitsByCo[k] = visitsByCo[k] || []).push(v);
    });

    var sites = [], visits = [];
    var distCountF = {};
    order.forEach(function (k, idx) {
      var g = byCo[k];
      var dKey = matchDistrict(g.area) || 'other';
      var dIdx = distCountF[dKey] || 0; distCountF[dKey] = dIdx + 1;
      var pos;
      if (typeof g.lat === 'number' && typeof g.lng === 'number' && isFinite(g.lat) && isFinite(g.lng)) pos = projectLatLng(g.lat, g.lng);
      else pos = placeInDistrict(dKey, dIdx, k);
      var cv = (visitsByCo[k] || []).map(function (v, i) { return { v: v, i: i }; })
        .sort(function (a, b) { return String(b.v.at).localeCompare(String(a.v.at)) || b.i - a.i; })
        .map(function (x) { return x.v; });   // 같은 분(分)에 저장한 기록은 나중에 저장된 것이 위로
      var siteId = 'FA-' + pad2(idx + 1);
      var units = g.units.map(function (u) {
        var uv = (ps.visits || []).filter(function (v) { return v.unitId === u.id; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
        var lv = null;
        for (var q = 0; q < uv.length; q++) { if (uv[q].load != null) { lv = Number(uv[q].load); break; } }
        var isEngF = u.power === 'eng';
        return {
          id: u.id, code: u.id, model: u.model || '지게차', qr: '',
          power: isEngF ? 'eng' : 'ev', fuel: u.fuel || null,
          loadV: isEngF ? null : lv, loadCheckedAt: u.loadCheckedAt || null,
          hourMeter: u.hourMeter != null ? u.hourMeter : null,
          plateNo: u.plateNo || null, inspectDate: u.inspectDate || null,
          lastVisit: uv.length ? String(uv[0].at).slice(0, 10) : null
        };
      });
      cv.forEach(function (v, vi) {
        var ev = null;
        if (v.eng && typeof v.eng === 'object') {
          ev = {
            units: 1,
            oil: v.eng.oil || '점검',
            filter: v.eng.filter || '점검',
            coolant: v.eng.coolant || '정상',
            air: v.eng.air || '점검',
            hours: Number(v.eng.hours != null ? v.eng.hours : (v.hours != null ? v.hours : 0)) || 0
          };
        }
        visits.push({
          id: 'fv-' + siteId + '-' + vi, siteId: siteId, unitId: v.unitId,
          at: String(v.at).slice(0, 16), water: v.water != null ? v.water : (ev ? 0 : 5),
          work: v.work || (ev ? ['정기점검'] : ['증류수 보충']), base: v.base != null ? v.base : null, load: v.load != null ? v.load : null,
          tire: v.tire || '', grease: v.grease || [], by: v.by || STAFF,
          plug: v.plug || parsePlugFromNote(v.note),
          eng: ev, inspectDate: v.inspectDate || null, plateNo: v.plateNo || null,
          seed: !!v.seed
        });
      });
      sites.push({
        id: siteId, name: k,
        district: dKey, districtName: dKey !== 'other' ? distName(dKey) : (g.area || '현장 앱'),
        x: pos.x, y: pos.y, unitCount: units.length,
        primary: false, lx: null, ly: 38, labelAbove: dIdx % 2 === 1, route: 0, planToday: null,
        phone: '', addr: g.area || '', memo: '현장 앱(/forkcare/) 기록에서 불러옴 · ' + units.length + '대',
        units: units
      });
    });

    state = { version: 2, mode: 'field', updatedAt: now, sites: sites, visits: visits };
    saveState();
    broadcast('state-changed');
    renderAll();
    setFieldStatus('현장 앱 기록 ' + sites.length + '개 업체 · ' + compute().totalUnits + '대를 불러왔습니다 (현장 앱 연동 모드 · 현장 앱 저장 시 자동 반영)', 'ok');
    updateModalStatuses();
    toast('현장 앱 기록 ' + sites.length + '개 업체 불러옴');
  }

  /* ─────────────── Supabase 어댑터 (REST + 선택적 WebSocket) ─────────────── */
  function normalizeUrl(u) {
    u = String(u || '').trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }
  function sbFetch(path, opts) {
    opts = opts || {};
    /* 새 sb_publishable_* 키는 JWT가 아니므로 apikey 헤더가 필수다(Bearer만 보내면 401). JWT(eyJ…) 키일 때만 Bearer를 함께 보낸다. */
    var h = { apikey: cfg.key, Accept: 'application/json' };
    if (/^eyJ/.test(cfg.key)) h.Authorization = 'Bearer ' + cfg.key;
    opts.headers = Object.assign(h, opts.headers || {});
    var ctl = null, to = null;
    try { ctl = new AbortController(); opts.signal = ctl.signal; to = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 9000); } catch (e) {}
    return fetch(cfg.url + path, opts).then(function (r) { if (to) clearTimeout(to); return r; }, function (e) { if (to) clearTimeout(to); throw new Error(e && e.name === 'AbortError' ? '응답 시간 초과(9초)' : (e.message || '네트워크 오류')); });
  }
  function sbJson(path, opts) {
    return sbFetch(path, opts).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 140) : '')); });
      return r.json();
    });
  }
  function fetchSupabaseAll() {
    var paths = ['/rest/v1/sites?select=*&order=created_at.asc&limit=500', '/rest/v1/equipment?select=*&order=created_at.asc&limit=3000', '/rest/v1/visits?select=*&order=visited_at.desc&limit=3000'];
    var names = ['sites', 'equipment', 'visits'];
    return Promise.all(paths.map(function (p) { return sbFetch(p); })).then(function (rs) {
      var http = { sites: rs[0].status, equipment: rs[1].status, visits: rs[2].status };
      for (var i = 0; i < rs.length; i++) {
        if (!rs[i].ok) {
          return rs[i].text().then(function (t) {
            var e = new Error(names[i] + ' HTTP ' + rs[i].status + (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 120) : ''));
            e.http = http; throw e;
          });
        }
      }
      return Promise.all(rs.map(function (r) { return r.json(); })).then(function (j) {
        return { sites: Array.isArray(j[0]) ? j[0] : [], equipment: Array.isArray(j[1]) ? j[1] : [], visits: Array.isArray(j[2]) ? j[2] : [], http: http };
      });
    });
  }

  function applySupabaseData(data) {
    var today = todayKST();
    var now = Date.now();
    var sRows = data.sites.filter(function (r) { return r && r.active !== false && r.name; });
    var eqBySite = {};
    data.equipment.forEach(function (e) { if (e && e.site_id) (eqBySite[e.site_id] = eqBySite[e.site_id] || []).push(e); });
    var visBySite = {};
    var visByEq = {};
    var allVisits = [];
    data.visits.forEach(function (v) {
      if (!v || !v.site_id) return;
      var ms = Date.parse(v.visited_at);
      if (!isFinite(ms)) return;
      var at = isoKST(ms);
      var grease = Array.isArray(v.grease) ? v.grease : String(v.grease || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      var mv = {
        id: v.id || ('sv-' + (allVisits.length + 1)), siteId: v.site_id, unitId: v.equipment_id || null,
        at: at, water: v.water_l != null ? Number(v.water_l) : 5,
        work: v.note && String(v.note).indexOf('정기점검') >= 0 ? ['정기점검', '증류수 보충'] : ['증류수 보충'],
        base: v.base_voltage != null ? Number(v.base_voltage) : null,
        load: v.load_voltage != null ? Number(v.load_voltage) : null,
        tire: v.tire || '', grease: grease,
        plug: parsePlugFromNote(v.note),
        by: v.engineer || STAFF, photo: v.photo_url || '', note: v.note || '',
        seed: (now - ms) > 120000
      };
      allVisits.push(mv);
      (visBySite[v.site_id] = visBySite[v.site_id] || []).push(mv);
      if (v.equipment_id) (visByEq[v.equipment_id] = visByEq[v.equipment_id] || []).push(mv);
    });
    allVisits.sort(function (a, b) { return parseISO(b.at) - parseISO(a.at); });

    var sites = [];
    var visits = allVisits.slice();
    var distCountS = {};
    sRows.forEach(function (r, si) {
      var dKey = matchDistrict([r.region, r.district, r.address, r.name].join(' ')) || 'other';
      var dIdx = distCountS[dKey] || 0; distCountS[dKey] = dIdx + 1;
      var pos;
      if (typeof r.lat === 'number' && typeof r.lng === 'number' && isFinite(r.lat) && isFinite(r.lng)) pos = projectLatLng(r.lat, r.lng);
      else pos = placeInDistrict(dKey, dIdx, String(r.name) + (r.id || ''));
      var eqs = eqBySite[r.id] || [];
      var units = eqs.map(function (e, i) {
        var ev = visByEq[e.id] || [];
        var lv = e.load_voltage != null ? Number(e.load_voltage) : (ev.length && ev[0].load != null ? ev[0].load : null);
        var ft = String(e.fuel_type || e.power || '').trim();
        var isEngS = /eng|diesel|lpg|디젤|엘피지|엔진/i.test(ft);
        var fuelS = /lpg|엘피지/i.test(ft) ? 'LPG' : (isEngS ? '디젤' : null);
        return {
          id: e.id, code: e.code || ('EQ-' + pad2(i + 1)), model: e.model || '지게차', qr: e.qr_code || '',
          power: isEngS ? 'eng' : 'ev', fuel: fuelS,
          loadV: isEngS ? null : lv, loadCheckedAt: e.load_checked_at || null,
          hourMeter: e.hour_meter != null ? Number(e.hour_meter) : null,
          plateNo: e.plate_no || null,
          inspectDate: e.inspection_date ? String(e.inspection_date).slice(0, 10) : null,
          lastVisit: ev.length ? kstDate(parseISO(ev[0].at)) : null
        };
      });
      if (!units.length) {
        var cnt = Math.max(0, parseInt(r.unit_count, 10) || 0);
        for (var k = 0; k < cnt; k++) units.push({ id: r.id + '-u' + (k + 1), code: '미등록 ' + pad2(k + 1), model: '장비 미등록', qr: '', power: 'ev', fuel: null, loadV: null, loadCheckedAt: null, hourMeter: null, plateNo: null, inspectDate: null, lastVisit: null, unregistered: true });
      } else if (units.length < (parseInt(r.unit_count, 10) || 0)) {
        // 등록된 장비가 관리 대수(unit_count)보다 적으면 남은 자리를 '미등록 호기'로 만든다 (현장 앱 첫 방문 저장 시 실서버에 등록됨)
        var cnt2 = Math.min(parseInt(r.unit_count, 10) || 0, 50);
        for (var k2 = units.length; k2 < cnt2; k2++) units.push({ id: r.id + '-u' + (k2 + 1), code: '미등록 ' + pad2(k2 + 1), model: '장비 미등록', qr: '', power: 'ev', fuel: null, loadV: null, loadCheckedAt: null, hourMeter: null, plateNo: null, inspectDate: null, lastVisit: null, unregistered: true });
      }
      // 실서버에 등록된 장비는 unit_count보다 적어도 그대로 표시하고, unit_count를 넘는 미등록 자리는 만들지 않는다
      var sv = visBySite[r.id] || [];
      if (sv.length) units.forEach(function (u) { if (!u.lastVisit) u.lastVisit = kstDate(parseISO(sv[0].at)); });
      sites.push({
        id: r.id, name: r.name,
        visit_cycle_days: r.visit_cycle_days != null && Number(r.visit_cycle_days) > 0 ? Number(r.visit_cycle_days) : null,
        district: dKey,
        districtName: r.region || r.district || (dKey !== 'other' ? distName(dKey) : '기타 지역'),
        x: pos.x, y: pos.y, unitCount: units.length,
        primary: false, lx: null, ly: 38, labelAbove: dIdx % 2 === 1, route: 0, planToday: null,
        phone: r.phone || '', addr: r.address || '', memo: r.memo || '',
        units: units
      });
    });
    state = { version: 2, mode: 'supabase', updatedAt: now, sites: sites, visits: visits, serverCounts: { sites: data.sites.length, equipment: data.equipment.length, visits: data.visits.length } };
  }

  /* 헤더 LIVE 배지 — 실제 GET 응답 코드(200)를 받았을 때만 'LIVE · 실서버 연결됨'을 표시한다 */
  function setLiveUi() {
    var chip = $('liveChip'), txt = $('liveTxt'), dot = $('liveDot');
    if (!chip || !txt) return;
    var cls = 'live', text = 'LIVE · 실서버 연결됨', ko = true, title = '';
    if (state && state.mode === 'supabase' && sbNet.status === 'ok') {
      cls = 'live'; text = 'LIVE · 실서버 연결됨';
      title = '실서버 연결됨' + (sbNet.http ? ' · HTTP ' + sbNet.http.sites + '/' + sbNet.http.equipment + '/' + sbNet.http.visits : '') + ' · ' + (rtMode === 'ws' ? 'WebSocket 실시간 + 5초 폴백 폴링' : '5초 폴백 폴링');
    } else if (cfg.url && cfg.key && cfg.enabled && (sbNet.status === 'connecting' || sbNet.status === 'idle')) {
      cls = 'live waiting'; text = '실서버 연결 확인 중…'; title = cfg.url;
    } else if (cfg.url && cfg.key && cfg.enabled) {
      cls = 'live off'; text = '오프라인 · 재연결 중';
      title = '연결 실패: ' + (sbNet.err || '-') + (sbNet.lastOkAt ? ' · 마지막 연결 ' + kstTime(sbNet.lastOkAt) : '');
    } else {
      cls = 'live local'; text = '로컬 모드'; ko = false; title = '실서버 연결 없음 (로컬 데모/주소록 데이터)';
    }
    chip.className = cls;
    chip.setAttribute('title', title);
    txt.textContent = text;
    txt.className = ko ? 'ko' : '';
    if (dot) dot.className = 'live-dot' + (cls === 'live' ? ' sm' : '');
  }

  function connectSupabase(silent, preset) {
    var urlEl = $('sbUrl'), keyEl = $('sbKey');
    var url = normalizeUrl(preset ? preset.url : (urlEl ? urlEl.value : cfg.url));
    var key = String(preset ? (preset.key || '') : (keyEl ? keyEl.value : cfg.key) || '').trim();
    if (!url || !key) {
      setSbStatus('Supabase URL과 Key를 모두 입력해 주세요.', 'err');
      if (!silent) toast('Supabase URL과 Key를 입력해 주세요', 'warn');
      return Promise.resolve(false);
    }
    if (!/^https:\/\//i.test(url)) { setSbStatus('Supabase URL은 https:// 로 시작해야 합니다.', 'err'); return Promise.resolve(false); }
    cfg.url = url; cfg.key = key; cfg.enabled = true;
    cfg.mode = (url === SB_DEFAULT.url && key === SB_DEFAULT.key) ? 'default' : 'custom';
    saveCfg();
    sbNet.status = 'connecting'; sbNet.lastTryAt = Date.now();
    setLiveUi();
    setSbStatus('연결 확인 중... · ' + cfg.url);
    if (urlEl) urlEl.value = cfg.url;
    if (keyEl) keyEl.value = cfg.key;
    return fetchSupabaseAll().then(function (data) {
      sbNet.status = 'ok'; sbNet.http = data.http; sbNet.lastOkAt = Date.now(); sbNet.err = '';
      applySupabaseData(data);
      rtMode = 'rest';
      setSbStatus('LIVE · 실서버 연결됨 · HTTP ' + data.http.sites + '/' + data.http.equipment + '/' + data.http.visits + ' · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length + ' · ' + (cfg.mode === 'default' ? '기본 실서버' : '직접 입력'), 'ok');
      if (!silent) toast('실서버 연결 완료 · ' + state.sites.length + '개 업체');
      if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
      renderAll();
      updateModalStatuses();
      startRealtime();
      saveCfg();
      setLiveUi();
      return true;
    }).catch(function (err) {
      sbNet.status = 'fail'; sbNet.err = (err && err.message) ? err.message : String(err);
      if (err && err.http) sbNet.http = err.http;
      setLiveUi();
      setSbStatus('연결 실패: ' + sbNet.err + ' — URL·Key와 supabase-schema.sql 실행 여부를 확인하세요.', 'err');
      if (!silent) toast('실서버 연결 실패', 'err');
      return false;
    });
  }

  function loadSupabaseJs() {
    return new Promise(function (resolve) {
      if (window.supabase && window.supabase.createClient) { resolve(window.supabase); return; }
      var done = false;
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
      s.async = true;
      var t = setTimeout(function () { if (done) return; done = true; resolve(null); }, 6000);
      s.onload = function () { if (done) return; done = true; clearTimeout(t); resolve(window.supabase || null); };
      s.onerror = function () { if (done) return; done = true; clearTimeout(t); resolve(null); };
      document.head.appendChild(s);
    });
  }

  function scheduleSync(delay) {
    if (state.mode !== 'supabase' || rtSyncBusy) return;
    clearTimeout(rtSyncTimer);
    rtSyncTimer = setTimeout(syncSupabase, delay == null ? 600 : delay);
  }
  function syncSupabase() {
    if (state.mode !== 'supabase' || rtSyncBusy || !cfg.url || !cfg.key) return;
    rtSyncBusy = true;
    sbNet.lastTryAt = Date.now();
    fetchSupabaseAll().then(function (data) {
      rtSyncBusy = false;
      sbNet.status = 'ok'; sbNet.http = data.http; sbNet.lastOkAt = Date.now(); sbNet.err = '';
      if (state.mode !== 'supabase') return;
      applySupabaseData(data);
      if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
      renderAll();
      setSbStatus('실시간 동기화됨 · HTTP ' + data.http.sites + '/' + data.http.equipment + '/' + data.http.visits + ' · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length + ' · ' + (rtMode === 'ws' ? 'WebSocket + 5초 안전 폴링' : 'REST 폴링 5초'), 'ok');
      setLiveUi();
    }).catch(function (err) {
      rtSyncBusy = false;
      sbNet.status = 'fail'; sbNet.err = (err && err.message) ? err.message : String(err);
      if (err && err.http) sbNet.http = err.http;
      setLiveUi();
      setSbStatus('동기화 실패: ' + sbNet.err + ' — 마지막으로 받은 데이터를 유지합니다 (5초마다 재시도)', 'err');
    });
  }

  function startRealtime() {
    stopRealtime();
    rtMode = 'rest';
    sbNet.ws = 'connecting';
    loadSupabaseJs().then(function (lib) {
      if (state.mode !== 'supabase') return;
      if (!lib || !lib.createClient) { rtMode = 'rest'; sbNet.ws = 'err'; return; }
      try {
        sbClient = lib.createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false } });
        ['sites', 'equipment', 'visits'].forEach(function (tbl) {
          sbClient.channel('forkcare-tv-' + tbl)
            .on('postgres_changes', { event: '*', schema: 'public', table: tbl }, function () { scheduleSync(300); })
            .subscribe(function (st) {
              if (st === 'SUBSCRIBED') { if (sbNet.ws !== 'ok') { sbNet.ws = 'ok'; rtMode = 'ws'; setLiveUi(); } }
              else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { sbNet.ws = 'err'; rtMode = 'rest'; setLiveUi(); }
            });
        });
      } catch (e) { rtMode = 'rest'; sbNet.ws = 'err'; }
    });
    // 폴백 주기 폴링 — 5초마다 REST로 전체를 다시 읽어 화면에 반영한다 (WebSocket이 막혀도 5초 내 반영)
    rtPollTimer = setInterval(function () {
      if (state.mode === 'supabase' && document.visibilityState !== 'hidden') scheduleSync(0);
    }, 5000);
  }
  function stopRealtime() {
    clearInterval(rtPollTimer); rtPollTimer = null;
    clearTimeout(rtSyncTimer); rtSyncTimer = null;
    rtSyncBusy = false;
    if (sbClient) { try { sbClient.removeAllChannels(); } catch (e) {} sbClient = null; }
    rtMode = '';
    sbNet.ws = 'none';
  }

  function disconnectSupabase() {
    stopRealtime();
    cfg.enabled = false;
    cfg.mode = 'local';
    saveCfg();
    sbNet.status = 'idle'; sbNet.http = null;
    var saved = loadSavedState();
    state = saved && saved.mode !== 'supabase' ? saved : buildSeedState();
    saveState();
    if (ui.drawerSiteId) closeDrawer();
    renderAll();
    setLiveUi();
    setSbStatus('로컬 모드로 되돌렸습니다 (실서버 연결 안 함 · 다시 연결하려면 "기본 실서버" 또는 "연결 테스트")', 'ok');
    updateModalStatuses();
    toast('로컬 모드로 되돌렸습니다');
  }
  function useDefaultSupabase() {
    var u = $('sbUrl'), k = $('sbKey');
    if (u) u.value = SB_DEFAULT.url;
    if (k) k.value = SB_DEFAULT.key;
    return connectSupabase(false, SB_DEFAULT);
  }

  function pushSupabaseVisit(site, visit) {
    if (state.mode !== 'supabase' || !cfg.url || !cfg.key || !isUUID(site.id)) return;
    var ms = parseISO(visit.at);
    var body = {
      site_id: site.id,
      visited_at: new Date(ms).toISOString(),
      water_l: visit.water,
      base_voltage: visit.base,
      load_voltage: visit.load,
      tire: visit.tire,
      grease: (visit.grease || []).join(','),
      engineer: visit.by,
      note: 'TV 관제판 방문완료 체크'
    };
    sbFetch('/rest/v1/visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' ' + String(t).slice(0, 80)); });
      setSbStatus('방문 기록을 Supabase visits 테이블에 저장했습니다 (' + site.name + ' · +5L)', 'ok');
    }).catch(function (e) {
      setSbStatus('Supabase 저장 실패: ' + e.message + ' — 화면에는 반영됐지만 새로고침하면 사라질 수 있습니다', 'err');
    });
  }

  /* ─────────────── BroadcastChannel / storage 동기화 ─────────────── */
  function broadcast(type, extra) {
    if (!bc) return;
    try {
      var msg = { type: type, from: TAB_ID, at: Date.now() };
      if (extra) Object.keys(extra).forEach(function (k) { msg[k] = extra[k]; });
      bc.postMessage(msg);
    } catch (e) {}
  }
  function reloadFromStorage() {
    if (state.mode === 'supabase') { scheduleSync(0); return; }
    var saved = loadSavedState();
    if (saved) {
      state = saved;
      if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
      renderAll();
    }
  }
  function initChannel() {
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel(CH_NAME);
        bc.onmessage = function (ev) {
          var m = ev.data || {};
          if (!m || m.from === TAB_ID) return;
          if (m.type === 'visit-complete' || m.type === 'state-changed') {
            reloadFromStorage();
            if (m.type === 'visit-complete' && m.siteId && state.mode !== 'supabase') {
              var s = state.sites.filter(function (x) { return x.id === m.siteId; })[0];
              if (s) toast('다른 탭에서 방문 완료 반영 · ' + s.name);
            }
          } else if (m.type === 'forkcare:state-saved') {
            // 현장 앱(/forkcare/)이 기록을 저장할 때마다 BroadcastChannel('forkcare-live')로 보내는 신호
            if (state.mode === 'supabase') scheduleSync(0);
            else importFieldApp(true);
          } else if (m.type === 'forkcare:cycle-changed') {
            // v1.6 : 현장 앱에서 방문 주기(전체 기본·업체별)를 바꾸면 즉시 반영
            renderAll();
            if (state.mode === 'supabase') scheduleSync(300);
          }
        };
      }
    } catch (e) { bc = null; }
    window.addEventListener('storage', function (e) {
      if (e.key === LS_TV) reloadFromStorage();
      if (e.key === LS_CYCLE_GLOBAL || e.key === LS_CYCLE_SITES) renderAll();   // v1.6 : 주기 변경 즉시 반영
    });
  }

  /* ─────────────── 스테이지 스케일 / 전체화면 ─────────────── */
  function fitStage() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    if (!isFinite(s) || s <= 0) s = 1;
    stage.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
  }
  function toggleFullscreen() {
    var de = document.documentElement;
    if (!document.fullscreenElement) {
      var p = de.requestFullscreen ? de.requestFullscreen() : null;
      if (p && p.catch) p.catch(function () { toast('이 브라우저에서는 전체화면을 쓸 수 없습니다', 'warn'); });
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }

  /* ─────────────── 이벤트 바인딩 ─────────────── */
  function bindEvents() {
    // 지도 핀/라벨 클릭 → 드로어
    function pinClick(ev) {
      var t = ev.target.closest ? ev.target.closest('[data-site-id],[data-action]') : null;
      if (!t) return;
      var act = t.getAttribute('data-action');
      if (act === 'to-dg') { applyMapMode('dg', true); return; }
      if (act === 'to-nation') { applyMapMode('nation', true); return; }
      openDrawer(t.getAttribute('data-site-id'));
    }
    el.pinsLayer.addEventListener('click', pinClick);
    el.pinsLayer.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pinClick(ev); }
    });
    el.queueCards.addEventListener('click', pinClick);
    el.queueCards.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pinClick(ev); }
    });

    $('drawerClose').addEventListener('click', closeDrawer);
    el.drawerBackdrop.addEventListener('click', closeDrawer);
    // 보기 전용 : 방문 완료 버튼은 존재하지 않는다 (수정은 현장 앱에서만)
    if ($('btnSettings')) $('btnSettings').addEventListener('click', openModal);
    $('modalClose').addEventListener('click', closeModal);
    el.modalBackdrop.addEventListener('click', function (ev) { if (ev.target === el.modalBackdrop) closeModal(); });

    $('btnFullscreen').addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', function () {
      $('btnFullscreenTxt').textContent = document.fullscreenElement ? '창 모드' : '전체화면';
      fitStage();
    });
    window.addEventListener('resize', fitStage);

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (ui.modalOpen) closeModal(); else if (ui.drawerSiteId) closeDrawer();
      }
    });

    // CSV 업로드
    var dz = $('dropzone');
    var fi = $('csvFile');
    fi.addEventListener('change', function () {
      if (fi.files && fi.files[0]) { handleCsvFile(fi.files[0]); fi.value = ''; }
    });
    ['dragenter', 'dragover'].forEach(function (evn) {
      dz.addEventListener(evn, function (ev) { ev.preventDefault(); ev.stopPropagation(); dz.classList.add('drag'); });
    });
    ['dragleave', 'dragend'].forEach(function (evn) {
      dz.addEventListener(evn, function (ev) { ev.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (ev) {
      ev.preventDefault(); ev.stopPropagation(); dz.classList.remove('drag');
      var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) handleCsvFile(f);
    });
    // 지도 범위 세그먼트(전국 ↔ 대구·경북) · 기종 필터(전체/전동/엔진)
    document.querySelectorAll('#mapMode button').forEach(function (b) {
      b.addEventListener('click', function () { applyMapMode(b.getAttribute('data-mode'), true); });
    });
    document.querySelectorAll('#pwrFilter button').forEach(function (b) {
      b.addEventListener('click', function () { setPowerFilter(b.getAttribute('data-pwr')); });
    });
    $('btnSampleCsv').addEventListener('click', downloadSampleCsv);
    $('btnResetDemo').addEventListener('click', resetDemo);

    // Supabase
    $('btnSbTest').addEventListener('click', function () { connectSupabase(false); });
    $('btnSbDisconnect').addEventListener('click', disconnectSupabase);
    if ($('btnSbDefault')) $('btnSbDefault').addEventListener('click', useDefaultSupabase);
    $('btnFieldImport').addEventListener('click', function () { importFieldApp(false); });
  }

  /* ─────────────── 초기화 ─────────────── */
  function cacheEls() {
    stage = $('stage');
    el = {
      clockDate: $('clockDate'), clockTime: $('clockTime'), dataTime: $('dataTime'), dataAgo: $('dataAgo'),
      chipUnitsB: $('chipUnitsB'), chipUnitsE: $('chipUnitsE'),
      chipTodayB: $('chipTodayB'), chipTodayE: $('chipTodayE'),
      chipOverdueB: $('chipOverdueB'), chipOverdueE: $('chipOverdueE'),
      chipBatteryB: $('chipBatteryB'),
      pinsLayer: $('pinsLayer'), routeLayer: $('routeLayer'),
      mapChipT: $('mapChipT'), mapChipR: $('mapChipR'), mapChipS: $('mapChipS'),
      mapFoot1: $('mapFoot1'), mapFoot2: $('mapFoot2'),
      chartSub: $('chartSub'), chartRows: $('chartRows'), chartNote: $('chartNote'),
      kpi1Num: $('kpi1Num'), kpi1Sub: $('kpi1Sub'),
      kpi2Num: $('kpi2Num'), kpi2Sub: $('kpi2Sub'), kpi2Cnt: $('kpi2Cnt'),
      kpi3Num: $('kpi3Num'), k3Over: $('k3Over'), k3Week: $('k3Week'), k3Later: $('k3Later'),
      k3b1: $('k3b1'), k3b2: $('k3b2'), k3b3: $('k3b3'), kpi3Foot: $('kpi3Foot'),
      kpi4Num: $('kpi4Num'), kpi4Den: $('kpi4Den'), kpi4Pct: $('kpi4Pct'), k4Arc: $('k4Arc'),
      kpi4FootL: $('kpi4FootL'), kpi4FootR: $('kpi4FootR'),
      feedList: $('feedList'),
      mapSvg: $('mapSvg'), mapTitle: $('mapTitle'), mapSub: $('mapSub'),
      mapScaleBar: $('mapScaleBar'), mapScaleTxt: $('mapScaleTxt'),
      chipEvBar: $('chipEvBar'), chipEngBar: $('chipEngBar'), msPower: $('msPower'),
      chartTotal: $('chartTotal'), kpi3Insp: $('kpi3Insp'), drPower: $('drPower'),
      queueCount: $('queueCount'), queueSub: $('queueSub'), queueCards: $('queueCards'),
      msMonth: $('msMonth'), msVisits: $('msVisits'), msCheck: $('msCheck'), msWater: $('msWater'), msWaterSub: $('msWaterSub'),
      msGap: $('msGap'),
      drawer: $('drawer'), drawerBackdrop: $('drawerBackdrop'),
      modalBackdrop: $('modalBackdrop'), toast: $('toast')
    };
  }

  /* ─────────────── v1.5 원격 접근 제어 (공용 비밀번호 · 장기 토큰 · 긴급 잠금) ───────────────
   *  - 처음 1회 공용 비밀번호 입력 → app_access_verify('forkcare','passcode') → localStorage['forkcare.tv.access.v1']
   *  - 한 번 인증하면 장기간 유지 (오프라인에서도 바로 켜짐) · 비밀번호·해시는 기기에 저장하지 않음
   *  - 서버에 forkcare 설정 행이 없으면 '원격 인증 설정 대기 중' + 다시 확인 버튼
   *  - 백그라운드 app_access_check 로 lock_all(긴급 잠금) · passcode_version(비번 변경) 반영 */
  var TV_AC_APP = 'forkcare';
  var TV_AC_KEY = 'forkcare.tv.access.v1';
  var TV_AC_DEV_KEY = 'forkcare.device.v1';
  var TV_AC_CFG_KEY = 'forkcare.tv.access.cfg.v1';
  var tvAcBusy = false, tvAcBgBusy = false, tvStarted = false;

  function tvAcBase() { return String((cfg && cfg.url) || SB_DEFAULT.url).replace(/\/+$/, ''); }
  function tvAcKey() { return (cfg && cfg.key) || SB_DEFAULT.key; }
  function tvAcNowSec() { return Math.floor(Date.now() / 1000); }
  function tvAcDevice() {
    try {
      var d = localStorage.getItem(TV_AC_DEV_KEY);
      if (!d) {
        var r = '';
        try { if (window.crypto && crypto.randomUUID) r = String(crypto.randomUUID()).replace(/-/g, '').slice(0, 8); } catch (e) {}
        if (!r) r = Math.random().toString(16).slice(2, 10);
        d = 'd-' + r;
        localStorage.setItem(TV_AC_DEV_KEY, d);
      }
      return d;
    } catch (e) { return 'd-unknown'; }
  }
  function tvAcLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(TV_AC_KEY) || 'null');
      if (o && o.v === 1 && typeof o.expires_at === 'number') return o;
    } catch (e) {}
    return null;
  }
  function tvAcSave(l) { try { localStorage.setItem(TV_AC_KEY, JSON.stringify(l)); } catch (e) {} }
  function tvAcClear() { try { localStorage.removeItem(TV_AC_KEY); } catch (e) {} }
  function tvAcCacheCfg(d) {
    if (!d) return;
    try {
      var cur = JSON.parse(localStorage.getItem(TV_AC_CFG_KEY) || '{}') || {};
      if (typeof d.notice_msg === 'string') cur.notice_msg = d.notice_msg;
      else if (d.notice_msg === null) cur.notice_msg = '';
      localStorage.setItem(TV_AC_CFG_KEY, JSON.stringify(cur));
    } catch (e) {}
  }
  function tvAcRpc(name, body, timeoutMs) {
    var h = { apikey: tvAcKey(), 'Content-Type': 'application/json' };
    if (/^eyJ/.test(tvAcKey())) h.Authorization = 'Bearer ' + tvAcKey();
    var ctl = null, timer = null;
    try { if (window.AbortController) ctl = new AbortController(); } catch (e) {}
    var opts = { method: 'POST', headers: h, body: JSON.stringify(body || {}) };
    if (ctl) opts.signal = ctl.signal;
    if (timeoutMs) timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) {} }, timeoutMs);
    return fetch(tvAcBase() + '/rest/v1/rpc/' + name, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (txt) {
        var data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
        return { status: r.status, ok: r.ok, data: data, net: false };
      });
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      return { status: 0, ok: false, net: true, error: String((err && err.message) || err) };
    });
  }
  function tvAcRpcState(res) {
    if (res.net) return 'network';
    if (res.status === 404) return 'not_ready';
    var c = res.data && res.data.code;
    if (c === 'PGRST202' || c === 'PGRST205' || c === '42P01' || c === '42883') return 'not_ready';
    if (!res.ok) return 'error';
    return 'ok';
  }
  function tvAcBuildLic(d, method) {
    var st = Number(d && d.server_time) || tvAcNowSec();
    var days = Number(d && d.valid_days) || 180;
    var prev = tvAcLoad();
    var last = Math.max(tvAcNowSec(), st, (prev && prev.last_seen_at) || 0);
    return {
      v: 1, granted_at: st, expires_at: st + days * 86400,
      passcode_version: Number(d && d.passcode_version) || 1,
      method: method, last_seen_at: last, device: tvAcDevice()
    };
  }
  function tvAcNow(lic) { return Math.max(tvAcNowSec(), (lic && lic.last_seen_at) || 0); }
  function tvAcBlocked() {
    var g = $('tvGate'), l = $('tvLock');
    return !!((g && !g.hidden) || (l && !l.hidden));
  }
  function tvAcHideAuth() {
    var ids = ['tvGate', 'tvLock'];
    for (var i = 0; i < ids.length; i++) { var e = $(ids[i]); if (e) { e.hidden = true; e.setAttribute('aria-hidden', 'true'); } }
    var st = $('stage'); if (st) st.style.visibility = '';
  }
  function tvAcShowScreen(id) {
    var ids = ['tvGate', 'tvLock'];
    for (var i = 0; i < ids.length; i++) { var e = $(ids[i]); if (e) { var on = (ids[i] === id); e.hidden = !on; e.setAttribute('aria-hidden', on ? 'false' : 'true'); } }
    var st = $('stage'); if (st) st.style.visibility = 'hidden';
  }
  function tvAcSetMsg(id, text, info) {
    var m = $(id); if (!m) return;
    m.textContent = text || '';
    if (info === true) m.classList.add('info'); else m.classList.remove('info');
  }
  function tvAcShake(id) { var row = $(id); if (!row) return; row.classList.remove('shake'); void row.offsetWidth; row.classList.add('shake'); }
  function tvAcPending(on) {
    var w = $('tvGateWait'); if (w) w.hidden = !on;
    var body = $('tvGateBody'); if (body) body.hidden = !!on;
    if (on) {
      var wt = $('tvGateWaitTxt');
      if (wt) wt.textContent = '관리자가 서버 설정(SQL)을 완료하면 인증할 수 있습니다 · ' + new Date().toLocaleTimeString('ko-KR', { hour12: false });
      tvAcSetMsg('tvGateMsg', '');
    }
  }
  function tvShowGate(expired) {
    tvAcShowScreen('tvGate');
    var pin = $('tvGatePass'); if (pin) pin.value = '';
    tvAcPending(false);
    var b = $('tvGateGo'); if (b) { b.disabled = false; b.textContent = '인증'; }
    var ttl = $('tvGateTitle'); if (ttl) ttl.textContent = expired ? '사용 기한이 만료되었습니다' : '리프트체크 관제판';
    var txt = $('tvGateText');
    if (txt) txt.innerHTML = expired
      ? '사용 기한이 지났습니다<br><b>공용 비밀번호를 다시 입력해 주세요</b>'
      : '공용 비밀번호를 입력해 주세요';
    tvAcSetMsg('tvGateMsg', '');
    tvAcProbe();
  }
  function tvAcProbe() {
    tvAcRpc('app_access_check', { p_app_id: TV_AC_APP }, 6000).then(function (res) {
      var st = tvAcRpcState(res);
      if (st === 'not_ready') { tvAcPending(true); return; }
      if (st !== 'ok') return;
      if (!res.data) { tvAcPending(true); return; }
      tvAcPending(false);
      if (res.data.lock_all === true) {
        var lic = tvAcLoad();
        if (!lic || lic.method !== 'admin') tvShowLock(res.data);
      }
    });
  }
  function tvGateSubmit() {
    if (tvAcBusy) return;
    var pin = $('tvGatePass');
    var pass = String((pin && pin.value) || '').trim();
    if (!pass) { tvAcSetMsg('tvGateMsg', '공용 비밀번호를 입력해 주세요.'); if (pin) pin.focus(); return; }
    tvAcBusy = true;
    var b = $('tvGateGo'); if (b) { b.disabled = true; b.textContent = '확인 중'; }
    tvAcSetMsg('tvGateMsg', '', true);
    tvAcRpc('app_access_verify', { p_app_id: TV_AC_APP, p_kind: 'passcode', p_code: pass, p_device: tvAcDevice() }, 10000).then(function (res) {
      tvAcBusy = false; if (b) { b.disabled = false; b.textContent = '인증'; }
      var st = tvAcRpcState(res);
      if (st === 'network') { tvAcSetMsg('tvGateMsg', '네트워크 연결을 확인해 주세요. 첫 인증은 인터넷 연결이 필요합니다.'); return; }
      if (st === 'not_ready') { tvAcPending(true); return; }
      if (st !== 'ok') { tvAcSetMsg('tvGateMsg', '서버 응답 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      if (d.ok === true) {
        tvAcCacheCfg(d);
        tvAcSave(tvAcBuildLic(d, 'passcode'));
        if (pin) pin.value = '';
        if (d.lock_all === true) { tvShowLock(d); return; }
        tvGranted();
        return;
      }
      if (d.error === 'too_many_attempts') tvAcSetMsg('tvGateMsg', '시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.');
      else if (d.error === 'app_not_found' || d.error === 'bad_kind') tvAcPending(true);
      else { tvAcSetMsg('tvGateMsg', '공용 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'); tvAcShake('tvGateRow'); if (pin) { pin.value = ''; pin.focus(); } }
    });
  }
  function tvGranted() { tvAcHideAuth(); tvStart(); }
  function tvShowLock(d) {
    tvAcShowScreen('tvLock');
    var nm = (d && typeof d.notice_msg === 'string' && d.notice_msg) ? d.notice_msg : '일시적으로 사용이 중지되었습니다';
    var t = $('tvLockTitle'); if (t) t.textContent = nm;
    var inp = $('tvLockCode'); if (inp) inp.value = '';
    tvAcSetMsg('tvLockMsg', '');
    var b = $('tvLockGo'); if (b) { b.disabled = false; b.textContent = '해제'; }
    var rb = $('tvLockRetry'); if (rb) { rb.disabled = false; rb.textContent = '다시 확인'; }
  }
  function tvLockSubmit() {
    if (tvAcBusy) return;
    var inp = $('tvLockCode');
    var code = String((inp && inp.value) || '').trim();
    if (!code) { tvAcSetMsg('tvLockMsg', '관리자 비밀번호를 입력해 주세요.'); return; }
    tvAcBusy = true;
    var b = $('tvLockGo'); if (b) { b.disabled = true; b.textContent = '확인 중'; }
    tvAcSetMsg('tvLockMsg', '', true);
    tvAcRpc('app_access_verify', { p_app_id: TV_AC_APP, p_kind: 'admin', p_code: code, p_device: tvAcDevice() }, 10000).then(function (res) {
      tvAcBusy = false; if (b) { b.disabled = false; b.textContent = '해제'; }
      var st = tvAcRpcState(res);
      if (st === 'network') { tvAcSetMsg('tvLockMsg', '관리자 인증은 인터넷 연결이 필요합니다.'); return; }
      if (st === 'not_ready') { tvAcSetMsg('tvLockMsg', '원격 인증 설정 대기 중'); return; }
      if (st !== 'ok') { tvAcSetMsg('tvLockMsg', '서버 응답 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      if (d.ok === true) {
        tvAcCacheCfg(d);
        tvAcSave(tvAcBuildLic(d, 'admin'));
        if (inp) inp.value = '';
        if (d.lock_all === true) { tvShowLock(d); return; }
        tvGranted();
        return;
      }
      if (d.error === 'too_many_attempts') tvAcSetMsg('tvLockMsg', '시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.');
      else if (d.error === 'app_not_found' || d.error === 'bad_kind') tvAcSetMsg('tvLockMsg', '원격 인증 설정 대기 중');
      else { tvAcSetMsg('tvLockMsg', '관리자 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'); tvAcShake('tvLockCode'); if (inp) { inp.value = ''; inp.focus(); } }
    });
  }
  function tvLockRetry() {
    var rb = $('tvLockRetry'); if (rb) { rb.disabled = true; rb.textContent = '확인 중'; }
    tvAcSetMsg('tvLockMsg', '', true);
    tvAcRpc('app_access_check', { p_app_id: TV_AC_APP }, 6000).then(function (res) {
      if (rb) { rb.disabled = false; rb.textContent = '다시 확인'; }
      var st = tvAcRpcState(res);
      if (st === 'network') { tvAcSetMsg('tvLockMsg', '네트워크 연결을 확인해 주세요.'); return; }
      if (st === 'not_ready') { tvAcSetMsg('tvLockMsg', '원격 인증 설정 대기 중'); return; }
      if (st !== 'ok') { tvAcSetMsg('tvLockMsg', '서버 응답 오류입니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      tvAcCacheCfg(d);
      if (d.lock_all === true) {
        var t = $('tvLockTitle'); if (t && d.notice_msg) t.textContent = d.notice_msg;
        tvAcSetMsg('tvLockMsg', '아직 잠금 상태입니다.', true); return;
      }
      var lic = tvAcLoad();
      if (!lic) { tvShowGate(false); return; }
      var now = tvAcNow(lic);
      if (now >= lic.expires_at) { tvShowGate(true); return; }
      if (typeof d.passcode_version === 'number' && d.passcode_version > (lic.passcode_version || 0) && lic.method !== 'admin') { tvAcClear(); tvShowGate(false); return; }
      lic.last_seen_at = Math.max(lic.last_seen_at || 0, now, Number(d.server_time) || 0);
      tvAcSave(lic);
      tvGranted();
    });
  }
  function tvAcBgCheck(lic) {
    if (!lic || tvAcBgBusy || tvAcBlocked()) return;
    if (navigator.onLine === false) return;
    tvAcBgBusy = true;
    tvAcRpc('app_access_check', { p_app_id: TV_AC_APP }, 4000).then(function (res) {
      tvAcBgBusy = false;
      if (tvAcRpcState(res) !== 'ok' || tvAcBlocked()) return;
      var cur = tvAcLoad(); if (!cur) return;
      var d = res.data || {};
      cur.last_seen_at = Math.max(cur.last_seen_at || 0, tvAcNowSec(), Number(d.server_time) || 0);
      tvAcCacheCfg(d);
      tvAcSave(cur);
      if (d.lock_all === true && cur.method !== 'admin') { tvShowLock(d); return; }
      if (typeof d.passcode_version === 'number' && d.passcode_version > (cur.passcode_version || 0) && cur.method !== 'admin') {
        tvAcClear(); tvShowGate(false); return;
      }
    });
  }
  function tvAcResume() {
    if (document.hidden) return;
    var lic = tvAcLoad();
    if (!lic) { if (!tvAcBlocked()) tvShowGate(false); return; }
    var now = tvAcNow(lic);
    if (now >= lic.expires_at) { var g = $('tvGate'); if (!(g && !g.hidden)) tvShowGate(true); return; }
    if (tvAcBlocked()) return;
    if (lic.last_seen_at !== now) { lic.last_seen_at = now; tvAcSave(lic); }
    tvAcBgCheck(lic);
  }
  function tvAcBind() {
    var p = $('tvGatePass'), g = $('tvGateGo'), r = $('tvGateRetry');
    if (p) {
      p.addEventListener('input', function () { if ($('tvGateMsg').textContent) tvAcSetMsg('tvGateMsg', ''); });
      p.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tvGateSubmit(); } });
    }
    if (g) g.addEventListener('click', function (e) { e.preventDefault(); tvGateSubmit(); });
    if (r) r.addEventListener('click', function (e) { e.preventDefault(); tvAcProbe(); });
    var l1 = $('tvLockCode'), lgo = $('tvLockGo'), lr = $('tvLockRetry');
    if (l1) {
      l1.addEventListener('input', function () { if ($('tvLockMsg').textContent) tvAcSetMsg('tvLockMsg', ''); });
      l1.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tvLockSubmit(); } });
    }
    if (lgo) lgo.addEventListener('click', function (e) { e.preventDefault(); tvLockSubmit(); });
    if (lr) lr.addEventListener('click', function (e) { e.preventDefault(); tvLockRetry(); });
  }

  function init() {
    cacheEls();
    document.body.classList.toggle('admin-mode', ADMIN_MODE);
    cfg = loadCfg();
    var savedUi = loadUi();
    ui.mapMode = savedUi.mapMode;
    ui.powerFilter = savedUi.powerFilter;
    if (el.mapSvg) {
      el.mapSvg.classList.toggle('m-nation', ui.mapMode === 'nation');
      el.mapSvg.classList.toggle('m-dg', ui.mapMode === 'dg');
      el.mapSvg.setAttribute('viewBox', MAP_VIEWS[ui.mapMode].vb.join(' '));
      curVB = MAP_VIEWS[ui.mapMode].vb.slice();
    }
    if (el.mapTitle) el.mapTitle.textContent = MAP_VIEWS[ui.mapMode].label;
    document.querySelectorAll('#mapMode button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === ui.mapMode); });
    document.querySelectorAll('#pwrFilter button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-pwr') === ui.powerFilter); });
    fitStage();
    bindEvents();
    tvAcBind();

    // 테스트/디버그 훅 (읽기 전용 상태 확인용 — 게이트 화면에서도 읽을 수 있게 먼저 만든다)
    window.__forkcareTV = {
      version: '1.8',
      getCycle: function () { return { global: globalCycle(), sites: siteCycleMap() }; },
      getNet: function () { return { status: sbNet.status, http: sbNet.http, lastOkAt: sbNet.lastOkAt, lastTryAt: sbNet.lastTryAt, err: sbNet.err, ws: sbNet.ws, rtMode: rtMode }; },
      liveText: function () { var t = $('liveTxt'); return t ? t.textContent : ''; },
      adminMode: ADMIN_MODE,
      readOnly: true,
      getState: function () { return state; },
      compute: function () { return compute(); },
      openDrawer: openDrawer,
      completeVisit: completeVisit,
      applyCsvText: applyCsvText,
      resetDemo: resetDemo,
      broadcastChannel: CH_NAME,
      importFieldApp: importFieldApp,
      setMapMode: applyMapMode,
      setPowerFilter: setPowerFilter,
      getUi: function () { return { mapMode: ui.mapMode, powerFilter: ui.powerFilter, viewBox: curVB.slice() }; },
      mapViews: MAP_VIEWS,
      access: function () {
        var lic = tvAcLoad();
        return { gated: tvAcBlocked(), hasLic: !!lic, expires_at: lic ? lic.expires_at : null, method: lic ? lic.method : null, passcode_version: lic ? lic.passcode_version : null, device: tvAcDevice() };
      }
    };

    document.addEventListener('visibilitychange', tvAcResume);
    setInterval(function () { var l = tvAcLoad(); if (l && !tvAcBlocked()) tvAcBgCheck(l); }, 60000);
    /* v1.5: 인증 전에는 관제판 데이터를 불러오지 않는다 (게이트 → 장기 토큰 → 실시간 관제) */
    var lic = tvAcLoad();
    if (lic) {
      var now = tvAcNow(lic);
      if (now >= lic.expires_at) { tvShowGate(true); return; }
      tvAcHideAuth();
      tvStart();
      tvAcBgCheck(lic);
    } else {
      tvShowGate(false);
    }
  }

  function tvStart() {
    if (tvStarted) return; tvStarted = true;
    activeEngine();
    initChannel();
    renderAll();
    tick();
    setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { tick(); if (state.mode === 'supabase') scheduleSync(0); }
    });

    // 자동 재연결 (저장된 설정이 없으면 내장 실서버 기본값으로 자동 연결)
    if (cfg.url && cfg.key && cfg.enabled) {
      if ($('sbUrl')) $('sbUrl').value = cfg.url;
      if ($('sbKey')) $('sbKey').value = cfg.key;
      connectSupabase(true);
    } else {
      setLiveUi();
    }
    // 실서버 연결이 끊기면 8초마다 조용히 다시 연결 시도
    clearInterval(sbRetryTimer);
    sbRetryTimer = setInterval(function () {
      if (cfg.url && cfg.key && cfg.enabled && state.mode !== 'supabase' && !rtSyncBusy) connectSupabase(true);
    }, 8000);
  }

  function activeEngine() {
    var saved = loadSavedState();
    if (saved && saved.mode !== 'supabase') {
      state = saved;
    } else if (cfg.url && cfg.key && cfg.enabled) {
      // 저장된 로컬 데이터가 없으면 일단 데모로 그린 뒤 자동 연결
      state = buildSeedState();
    } else {
      state = buildSeedState();
      saveState();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
