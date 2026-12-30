/* =========================================================================
 * 리프트체크 (LiftCheck) — 현장 정기 방문·증류수·점검 관리 PWA 프로토타입
 * 서버 비용 없음: localStorage(장비·방문기록 메타) + IndexedDB(압축 사진)
 * 디자인: work/care-app-v2 확정 v2 시안 (색상·폰트·레이아웃 계승)
 * v1.6: 방문 주기 사용자 설정 — 전체 기본(15/30/45/60/직접) + 업체별 개별 주기,
 *       하드코딩 30일/45일 제거·주기별 동적 임박 계산, sites.visit_cycle_days 연동
 * v1.7: TV 관제판 버튼 절대 URL + APK(네이티브)에서는 폰 기본 브라우저로 열기,
 *       게이트 안내 문구 정리
 * ========================================================================= */
(function () {
  'use strict';

  var APP_BASE = 'https://999poultry-hash.github.io/svc-x75skz/forkcare/';
  var TV_URL = APP_BASE + 'tv/';                     /* v1.7 : TV 관제판 절대 URL (APK WebView 밖 → 폰 기본 브라우저) */
  var LS_KEY = 'forkcare.state.v1';
  var CH_NAME = 'forkcare-live';                      // TV 관제판(/forkcare/tv/)과 같은 BroadcastChannel
  var LS_SB = 'forkcare.supabase.v1';                 // { url, key } — 비어 있으면 100% 로컬
  var LS_SB_QUEUE = 'forkcare.sync.queue.v1';         // 아직 Supabase로 못 보낸 방문 id 목록
  var LS_SB_CATALOG = 'forkcare.supabase.catalog.v1'; // sites·equipment id 매칭 캐시
  var DB_NAME = 'forkcare-photos';
  var DB_STORE = 'photos';
  var CYCLE_DAYS = 30;        // 전체 기본 방문 주기 (30일 · 설정에서 15/30/45/60/직접 변경 — v1.6)
  var LOAD_CHECK_DAYS = 56;   // 부하 전압 점검 주기 (약 2달)
  var SOON_DAYS = 7;          // 임박 기준 (D-7 이내 · 주기 30일일 때. v1.6부터 주기별 동적 계산)
  var INSP_SOON_DAYS = 30;    // 엔진 정기검사 임박 기준 (D-30 이내 — TV 관제판 v1.2와 동일)
  /* v1.6 : 방문 주기 사용자 설정 — 전체 기본(15/30/45/60/직접 1~365일) + 업체별 개별 주기 */
  var CYCLE_PRESETS = [15, 30, 45, 60];
  var LS_CYCLE_GLOBAL = 'forkcare.cycle.global.v1';   // 전체 기본 주기(일) — 없으면 30일
  var LS_CYCLE_SITES = 'forkcare.cycle.sites.v1';     // 업체별 개별 주기 {사이트키: 일수} (0 = 기본값 따름)
  var LS_CYCLE_SYNC = 'forkcare.cycle.sync.v1';       // 실서버 PATCH 대기 상태 { pending: n } — 컬럼 없을 때 폴백 표시
  var STATE_VERSION = 3;
  var SAMPLE_ID = 'nation-45x440';
  var ENG_OPTS = ['정상', '점검', '교환', '보충'];
  var ENG_ITEMS = [
    { k: 'oil', label: '엔진오일' },
    { k: 'filter', label: '오일필터' },
    { k: 'coolant', label: '냉각수' },
    { k: 'air', label: '에어클리너' }
  ];
  var STAFF = '김기사';
  /* v1.5: 담당자 명단 — 예) ['김민수','이준호'] 를 채우면 첫 화면 이름칸이 선택 드롭다운으로 바뀐다 (비어 있으면 직접 입력) */
  var STAFF_LIST = [];
  var WORK_TYPES = ['증류수 보충', '정기점검', '셀·충전기', '긴급수리'];
  var WORK_ORDER = ['정기점검', '증류수 보충', '셀·충전기', '긴급수리'];
  var WORK_SHORT = { '증류수 보충': '증류수', '정기점검': '정기점검', '셀·충전기': '셀·충전기', '긴급수리': '긴급수리' };
  var GREASE_PARTS = ['구동부', '엑슬', '마스트', '사이드쉬프트'];
  var TIRE_OPTS = ['양호', '주의', '교체임박'];
  var PLUG_OPTS = ['양호', '노후', '파손', '교체요망', '교체완료'];   // 충전플러그 점검 (단일 선택 · v1.5)
  var SLOTS = [
    { k: 'all', label: '전체 사진', ill: 'ill-forklift' },
    { k: 'before', label: '작업 전', ill: 'ill-bat-before' },
    { k: 'after', label: '작업 후', ill: 'ill-bat-after' },
    { k: 'tire', label: '타이어 사진', ill: 'ill-tire' }
  ];

  /* ---------------------------------------------------------------------
   * 1. 샘플 데이터 — TV 관제판 v1.2와 같은 전국 샘플 45개 업체 · 440대
   *    (전동 364 · 엔진 76 / 전부 가상 이름 · 가상 번호판 · 실제 거래처 아님)
   *    TV 관제판(forkcare/tv/app.js)의 SEED_DEFS · 생성 규칙을 그대로 이식해
   *    같은 업체·호기 코드·번호판·정기검사일·가동시간이 나온다.
   * ------------------------------------------------------------------- */
  var MODELS = ['도요타 8FBR15', '니찌유 FBR15', '두산 BR20S', '스미토모 1.5t', '클라크 C25', '도요타 7FBRS15', '니찌유 FBR18'];
  var ENGINE_MODELS = ['두산 D30S', '현대 30D', '도요타 8FD25', '도요타 8FGL15'];
  var ENGINE_FUELS = ['디젤', '디젤', '디젤', 'LPG'];
  var PLATE_PREFIX = { daegu: '대구', seoul: '서울', osong: '충북', busan: '부산', haman: '경남', geoje: '경남', sancheong: '경남' };
  var GREASE_SETS = [
    ['구동부', '엑슬'],
    ['구동부', '엑슬', '마스트'],
    ['엑슬', '마스트'],
    ['구동부', '엑슬', '마스트', '사이드쉬프트']
  ];
  var WATERS = [5, 5, 10, 5, 20, 5, 5, 10, 5, 15];
  var TODAY_WATERS = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 10, 10, 20, 20, 20, 5];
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
  /* 사이트 최저 부하전압 지정 */
  var MIN_LOAD_OVERRIDE = { 'F-04': 46.8, 'F-07': 46.4, 'F-10': 48.2 };
  /* 2달 주기 점검 대기 배정: [전동 호기idx, 잔여일] (음수=기한 초과) */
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
  /* 엔진 정기검사 만료일 오버라이드 (오늘 기준 일수, 음수=초과) */
  var INSPECT_OVERRIDE = { 'F-08': { 0: -9 }, 'F-41': { 0: 14 }, 'F-35': { 0: 22 }, 'F-05': { 2: 28 } };

  var _plateSeq = 0;
  function plateFor(def, j) {
    _plateSeq++;
    var pre = PLATE_PREFIX[def.d] || '경북';
    var ch = ['가', '나', '다', '라'][j % 4];
    return pre + '04' + ch + ('000' + _plateSeq).slice(-4);
  }
  function r1(n) { return Math.round(n * 10) / 10; }

  function seedState() {
    _plateSeq = 0;
    var today = todayISO();
    var nowAt = nowKST();
    var units = [], visits = [];
    SEED_DEFS.forEach(function (def, si) {
      var total = def.units, engN = def.eng != null ? Math.min(total, def.eng) : 0, evN = total - engN;
      var staleLeft = def.stale || 0;
      var minLoad = MIN_LOAD_OVERRIDE[def.id] != null ? MIN_LOAD_OVERRIDE[def.id] : r1(47.9 + (si % 8) * 0.1);
      var siteUnits = [];
      var i, j, k;
      for (i = 0; i < evN; i++) {
        var uDays = def.daysAgo;
        if (def.daysAgo <= CYCLE_DAYS && staleLeft > 0) { uDays = 33 + ((si * 7 + i * 13) % 26); staleLeft--; }
        var loadV = r1(minLoad + (i % 5) * 0.2);
        if (def.id === 'F-04' || def.id === 'F-07') loadV = i === 0 ? minLoad : r1(47.2 + ((si * 3 + i) % 12) * 0.15);
        var evCode = def.id + '-' + pad2(i + 1);
        var evModel = MODELS[(si * 3 + i) % MODELS.length];
        siteUnits.push({
          id: evCode, company: def.name, power: 'ev', fuel: null,
          model: evModel, histModel: evModel + ' · 전동', reportModel: evModel,
          battery: ['48V 320Ah', '48V 360Ah', '48V 400Ah', '48V 280Ah'][(si + i) % 4],
          area: def.addr, lat: def.lat, lng: def.lng,
          act: ((si + i) % 3 === 0) ? 'rec' : 'qr', qrDamaged: (si % 9 === 4 && i === 1),
          loadCheckedAt: null, loadV: loadV, hourMeter: null, plateNo: null, inspectDate: null, lastDays: uDays
        });
      }
      for (j = 0; j < engN; j++) {
        var gDays = def.daysAgo;
        if (def.daysAgo <= CYCLE_DAYS && staleLeft > 0) { gDays = 33 + ((si * 5 + j * 17) % 26); staleLeft--; }
        var mi = (si + j * 3 + 1) % ENGINE_MODELS.length;
        var insDue = (INSPECT_OVERRIDE[def.id] && INSPECT_OVERRIDE[def.id][j] != null) ? INSPECT_OVERRIDE[def.id][j] : (31 + ((si * 17 + j * 41) % 220));
        var insDate = addDays(today, insDue);
        var hr = 420 + ((si * 137 + j * 311) % 2600);
        var engCode = def.id + '-' + pad2(evN + j + 1);
        var engModel = ENGINE_MODELS[mi], engFuel = def.fuel || ENGINE_FUELS[mi];
        siteUnits.push({
          id: engCode, company: def.name, power: 'eng', fuel: engFuel,
          model: engModel, histModel: engModel + ' · ' + engFuel + ' 엔진', reportModel: engModel,
          battery: engFuel + ' 엔진',
          area: def.addr, lat: def.lat, lng: def.lng,
          act: ((si + j) % 3 === 1) ? 'rec' : 'qr', qrDamaged: false,
          loadCheckedAt: null, loadV: null, hourMeter: hr, plateNo: plateFor(def, j), inspectDate: insDate, lastDays: gDays
        });
      }
      // 2달 주기 부하전압 점검일 (전동만 — TV v1.2와 같은 배분)
      var pend = PENDING[def.id], evIdx = 0;
      siteUnits.forEach(function (u) {
        if (u.power !== 'ev') return;
        if (pend && pend[evIdx] != null) u.loadCheckedAt = addDays(today, -(LOAD_CHECK_DAYS - pend[evIdx]));
        else { var dueIn = 17 + ((si * 7 + evIdx * 3) % 40); u.loadCheckedAt = addDays(today, -(LOAD_CHECK_DAYS - dueIn)); }
        evIdx++;
      });
      var gap = 28 + (si % 5);
      siteUnits.forEach(function (u, ui) {
        var eng = u.power === 'eng';
        var lastDays = u.lastDays;
        delete u.lastDays;
        units.push(u);
        for (k = 0; k < 5; k++) {
          var dOff = lastDays + k * gap;
          var at = dOff === 0 ? addMinKST(nowAt, -10) : (addDays(today, -dOff) + 'T' + pad2(9 + ((si + k) % 8)) + ':' + pad2((si * 5 + ui * 3 + k * 11) % 60));
          var water = eng ? 0 : (k === 0 && lastDays === 0 ? TODAY_WATERS[(si + ui) % TODAY_WATERS.length] : WATERS[(si * 3 + k + 1) % WATERS.length]);
          var base = eng ? null : r1(48.3 + ((si + k) % 4) * 0.15);
          var load = eng ? null : (k === 0 ? u.loadV : r1(47.9 + ((si + k * 2) % 8) * 0.1));
          var ehr = eng ? Math.max(0, u.hourMeter - k * 42) : null;
          var lv = {
            id: 'v-' + u.id.toLowerCase() + '-' + (k + 1),
            unitId: u.id,
            at: at,
            water: water,
            work: eng ? ['정기점검'] : ((k === 0 && si % 3 === 0) ? ['정기점검', '증류수 보충'] : ['증류수 보충']),
            base: base, load: load,
            hours: eng ? ehr : null,
            tire: eng ? null : (((si + k) % 7 === 0) ? '주의' : '양호'),
            grease: eng ? [] : GREASE_SETS[(si + k) % GREASE_SETS.length].slice(),
            qrDamaged: false,
            photos: (k % 2 === 0) ? [{ slot: 'all', ill: 'ill-forklift' }] : [],
            by: STAFF, seed: true
          };
          if (eng) {
            lv.eng = {
              oil: (si + k) % 3 === 0 ? '교환' : '점검',
              filter: (si + k) % 2 === 0 ? '교환' : '점검',
              coolant: (si + k) % 4 === 0 ? '보충' : '정상',
              air: (si + k) % 3 === 1 ? '교환' : '점검',
              hours: ehr
            };
            lv.plateNo = u.plateNo;
            lv.inspectDate = u.inspectDate;
          }
          visits.push(lv);
        }
      });
    });
    return { version: STATE_VERSION, source: 'seed', sample: SAMPLE_ID, units: units, visits: visits };
  }

  /* ---------------------------------------------------------------------
   * 2. 유틸 (날짜는 항상 Asia/Seoul 기준)
   * ------------------------------------------------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateOnly(s) { return String(s || '').slice(0, 10); }
  function dateToUTC(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function diffDays(a, b) { return Math.round((dateToUTC(b) - dateToUTC(a)) / 86400000); }
  function addDays(iso, n) {
    var d = new Date(dateToUTC(iso) + n * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function addMinKST(at, mins) {
    var t = Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1, +at.slice(8, 10), +at.slice(11, 13), +at.slice(14, 16)) + mins * 60000;
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function md(iso) { var p = String(iso).split('-'); return (+p[1]) + '/' + (+p[2]); }
  function weekdayKOR(iso) { return '일월화수목금토'[new Date(dateToUTC(iso)).getUTCDay()]; }
  function todayISO() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function nowKST() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(' ', 'T').slice(0, 16);
  }
  function nowTimeKST() { return nowKST().slice(11, 16); }
  function fmtStamp(at) { return dateOnly(at).replace(/-/g, '.') + ' ' + (at.slice(11, 16) || '09:00'); }
  function fmtV(n) { return (Math.round(Number(n) * 10) / 10).toFixed(1); }
  function fmtNum(n) { return Number(n).toLocaleString('en-US'); }
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB';
    if (n >= 1024) return Math.max(1, Math.round(n / 1024)) + 'KB';
    return n + 'B';
  }
  function waterText(v) { return v.water === 20 ? '20L+' : v.water + 'L'; }
  function workText(work) {
    var arr = WORK_ORDER.filter(function (t) { return (work || []).indexOf(t) >= 0; });
    return arr.map(function (t) { return WORK_SHORT[t] || t; }).join('·');
  }
  function reportTitle(v) {
    var w = v.work || [];
    if (v.eng) return '엔진 정기점검 완료';
    if (w.indexOf('정기점검') >= 0) return '정기점검 완료';
    if (w.indexOf('긴급수리') >= 0) return '긴급수리 완료';
    if (w.indexOf('셀·충전기') >= 0) return '셀·충전기 점검 완료';
    return '증류수 보충 완료';
  }
  function parseNum(str) {
    var t = String(str == null ? '' : str).replace(/[,\s]/g, '');
    if (!t) return null;
    var n = Number(t);
    return isFinite(n) ? n : NaN;
  }
  function slotDef(k) {
    for (var i = 0; i < SLOTS.length; i++) if (SLOTS[i].k === k) return SLOTS[i];
    return { k: k, label: '사진' };
  }
  function badgeColor(cls) { return cls === 'red' ? 'red' : cls === 'amber' ? 'amber' : cls === 'green' ? 'green' : 'blue'; }
  function icon(id) { return '<svg class="ic"><use href="#' + id + '"/></svg>'; }

  /* ---------------------------------------------------------------------
   * 3. 저장 (localStorage + IndexedDB)
   * ------------------------------------------------------------------- */
  var state = null;
  var photoCache = {};

  function loadState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.version === STATE_VERSION && Array.isArray(s.units) && Array.isArray(s.visits) && s.units.length) return s;
      }
    } catch (e) {}
    var fresh = seedState();
    try { localStorage.setItem(LS_KEY, JSON.stringify(fresh)); } catch (e) {}
    return fresh;
  }
  function saveState() {
    var ok = false;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); ok = true; }
    catch (e) { toast('브라우저 저장 공간을 쓸 수 없어 이번 화면에만 유지돼요'); }
    if (ok) notifyStateSaved();
    return ok;
  }

  /* ---------------------------------------------------------------------
   * 3b. TV 실시간 연동 · Supabase 클라우드 동기화 (선택)
   *  - 저장 직후 BroadcastChannel('forkcare-live')로 forkcare:state-saved 전송 → TV 관제판 즉시 갱신
   *  - Supabase URL·Anon Key가 있으면 visits 테이블에 POST (sites·equipment는 없으면 자동 등록)
   *  - 전송 실패해도 로컬 저장은 절대 유지 · 실패 건은 큐에 쌓아 두고 다시 전송
   * ------------------------------------------------------------------- */
  var liveChannel = null;
  function notifyStateSaved() {
    try {
      if (!liveChannel && 'BroadcastChannel' in window) liveChannel = new BroadcastChannel(CH_NAME);
      if (liveChannel) liveChannel.postMessage({ type: 'forkcare:state-saved', ts: Date.now() });
    } catch (e) {}
  }

  /* 실서버 기본값 — 무료 Supabase 프로젝트(공개 클라이언트용 publishable 키, Secret 아님).
   * URL·키를 직접 넣지 않아도 이 실서버에 자동 연결된다. 설정 모달에서 다른 값으로 덮어쓰거나 로컬 모드로 되돌릴 수 있다. */
  var SB_DEFAULT = {
    url: 'https://evlzuvxdkkpisrvealxa.supabase.co',
    key: 'sb_publishable_CFyWVVilAxrOkNhL6asCLw_2GH_YcyL'
  };
  var cloud = { url: '', key: '', mode: 'default' };   // mode: 'default'(내장 실서버) · 'custom'(덮어쓰기) · 'local'(로컬로 되돌림)
  var cloudState = { status: 'local', msg: '', busy: false, conn: 'idle', http: null, lastOkAt: 0, lastTryAt: 0, err: '', server: null };
  var cloudCatalog = null;
  var cloudPending = [];

  function normalizeCloudUrl(u) {
    u = String(u || '').trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }
  function cloudOn() { return !!(cloud.url && cloud.key); }
  function loadCloudCfg() {
    try {
      var raw = localStorage.getItem(LS_SB);
      if (raw) {
        var c = JSON.parse(raw);
        if (c && c.mode === 'local') { cloud.mode = 'local'; cloud.url = ''; cloud.key = ''; return; }
        if (c && c.url && c.key) { cloud.mode = 'custom'; cloud.url = normalizeCloudUrl(c.url); cloud.key = String(c.key).trim(); return; }
      }
    } catch (e) {}
    cloud.mode = 'default';
    cloud.url = SB_DEFAULT.url;
    cloud.key = SB_DEFAULT.key;
  }
  function saveCloudCfg() {
    try {
      if (cloud.mode === 'local') localStorage.setItem(LS_SB, JSON.stringify({ mode: 'local' }));
      else if (cloudOn()) localStorage.setItem(LS_SB, JSON.stringify({ mode: cloud.mode === 'custom' ? 'custom' : 'default', url: cloud.url, key: cloud.key }));
      else localStorage.removeItem(LS_SB);
    } catch (e) {}
  }
  function loadCloudPending() {
    try {
      var raw = localStorage.getItem(LS_SB_QUEUE);
      var arr = raw ? JSON.parse(raw) : [];
      cloudPending = Array.isArray(arr) ? arr.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (e) { cloudPending = []; }
  }
  function saveCloudPending() {
    try {
      if (cloudPending.length) localStorage.setItem(LS_SB_QUEUE, JSON.stringify(cloudPending));
      else localStorage.removeItem(LS_SB_QUEUE);
    } catch (e) {}
  }
  function loadCloudCatalog() {
    try {
      var raw = localStorage.getItem(LS_SB_CATALOG);
      if (raw) {
        var c = JSON.parse(raw);
        if (c && Array.isArray(c.sites) && Array.isArray(c.equipment) && c.url === cloud.url) { cloudCatalog = c; return; }
      }
    } catch (e) {}
    cloudCatalog = null;
  }
  function saveCloudCatalog(cat) {
    cloudCatalog = cat;
    try { localStorage.setItem(LS_SB_CATALOG, JSON.stringify(cat)); } catch (e) {}
  }
  function cloudFetch(path, opts) {
    opts = opts || {};
    /* 새 sb_publishable_* 키는 JWT가 아니므로 apikey 헤더가 필수다(Bearer만 보내면 401). JWT(eyJ…) 키일 때만 Bearer를 함께 보낸다. */
    var h = { apikey: cloud.key, Accept: 'application/json' };
    if (/^eyJ/.test(cloud.key)) h.Authorization = 'Bearer ' + cloud.key;
    if (opts.headers) for (var k in opts.headers) h[k] = opts.headers[k];
    opts.headers = h;
    var ctl = null, to = null;
    try { ctl = new AbortController(); opts.signal = ctl.signal; to = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 9000); } catch (e) {}
    return fetch(cloud.url + path, opts).then(function (r) {
      if (to) clearTimeout(to);
      return r;
    }, function (e) {
      if (to) clearTimeout(to);
      throw new Error(e && e.name === 'AbortError' ? '응답 시간 초과(9초)' : ((e && e.message) || '네트워크 오류'));
    });
  }
  function cloudJson(path, opts) {
    return cloudFetch(path, opts).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 140) : '')); });
      return r.text().then(function (t) {
        if (!t) return null;
        try { return JSON.parse(t); } catch (e) { return null; }
      });
    });
  }
  function cloudFetchCatalog() {
    return Promise.all([
      cloudJson('/rest/v1/sites?select=*&limit=500'),
      cloudJson('/rest/v1/equipment?select=*&limit=3000')
    ]).then(function (j) {
      var cat = {
        at: Date.now(), url: cloud.url,
        sites: Array.isArray(j[0]) ? j[0] : [],
        equipment: Array.isArray(j[1]) ? j[1] : []
      };
      saveCloudCatalog(cat);
      return cat;
    });
  }

  /* ── 실서버 읽기: sites · equipment · visits를 실제 GET 응답 코드와 함께 가져온다 ── */
  function cloudGetAll() {
    return Promise.all([
      cloudFetch('/rest/v1/sites?select=*&order=created_at.asc&limit=500'),
      cloudFetch('/rest/v1/equipment?select=*&order=created_at.asc&limit=3000'),
      cloudFetch('/rest/v1/visits?select=*&order=visited_at.desc&limit=3000')
    ]).then(function (rs) {
      var names = ['sites', 'equipment', 'visits'];
      var http = { sites: rs[0].status, equipment: rs[1].status, visits: rs[2].status };
      for (var i = 0; i < rs.length; i++) {
        if (!rs[i].ok) {
          return rs[i].text().then(function (t) {
            var e = new Error(names[i] + ' HTTP ' + rs[i].status + (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 120) : ''));
            e.http = http; throw e;
          });
        }
      }
      return Promise.all(rs.map(function (r) {
        return r.text().then(function (t) { if (!t) return []; try { var j = JSON.parse(t); return Array.isArray(j) ? j : []; } catch (e) { return []; } });
      })).then(function (j) { return { sites: j[0], equipment: j[1], visits: j[2], http: http, at: Date.now() }; });
    });
  }
  function kstFromIso(iso) {
    var ms = Date.parse(iso);
    if (!isFinite(ms)) return nowKST();
    var d = new Date(ms + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function parseEngFromNote(note) {
    var t = String(note || '');
    if (t.indexOf('엔진오일') < 0) return null;
    function val(k) { var m = t.match(new RegExp(k + '\\s+([^ ·]+)')); return m ? m[1] : null; }
    var eng = { oil: val('엔진오일') || '점검', filter: val('오일필터') || '점검', coolant: val('냉각수') || '정상', air: val('에어클리너') || '점검', hours: null };
    var mh = t.match(/가동\s+([\d,]+)\s*hr/);
    if (mh) eng.hours = Number(mh[1].replace(/,/g, ''));
    return eng;
  }
  function parseHoursFromNote(note) {
    var m = String(note || '').match(/·\s+([\d,]+)\s*h(?:\s|·|$)/);
    return m ? Number(m[1].replace(/,/g, '')) : null;
  }
  function parseInspectFromNote(note) {
    var m = String(note || '').match(/정기검사\s+(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }
  function parsePlugFromNote(note) {
    var m = String(note || '').match(/충전플러그\s*(양호|노후|파손|교체요망|교체완료)/);
    return m ? m[1] : '';
  }
  function plugCls(p) { return (p === '양호' || p === '교체완료') ? 'green' : p === '노후' ? 'amber' : p ? 'red' : 'blue'; }
  function parseMemoFromNote(note) {
    var m = String(note || '').match(/메모\s+(.+)$/);
    return m ? m[1].trim() : '';
  }
  function serverWorkFromNote(note) {
    var t = String(note || '');
    var out = [];
    if (t.indexOf('정기점검') >= 0) out.push('정기점검');
    if (t.indexOf('셀·충전기') >= 0) out.push('셀·충전기');
    if (t.indexOf('긴급수리') >= 0) out.push('긴급수리');
    if (t.indexOf('증류수') >= 0 || !out.length) out.push('증류수 보충');
    return WORK_ORDER.filter(function (w) { return out.indexOf(w) >= 0; });
  }
  /* 실서버 rows(sites·equipment·visits) → 현장 앱 state.
   *  · 장비가 아직 없는 업체는 unit_count 만큼 '미등록 호기' 자리(placeholder)를 만든다 — 첫 방문 저장 시 실서버 equipment에 자동 등록.
   *  · 아직 못 보낸 로컬 방문(오프라인 큐 cloudPending)은 이어 붙여서 남긴다. */
  function buildStateFromServer(data, prev) {
    var sites = data.sites || [], eqs = data.equipment || [], vis = data.visits || [];
    var eqBySite = {};
    eqs.forEach(function (e) { if (e && e.site_id) (eqBySite[e.site_id] = eqBySite[e.site_id] || []).push(e); });
    var unitByEqId = {}, units = [];
    var siteRows = sites.filter(function (s) { return s && s.name && s.active !== false; })
      .sort(function (a, b) { return String(a.id || '').localeCompare(String(b.id || '')); });
    siteRows.forEach(function (s, si) {
      var list = (eqBySite[s.id] || []).slice().sort(function (a, b) { return String(a.code || '').localeCompare(String(b.code || '')); });
      var siteArr = [];
      list.forEach(function (e) {
        var ft = String(e.fuel_type || '').toLowerCase();
        var eng = /diesel|lpg|engine|eng|디젤|엘피지|엔진/.test(ft);
        var isLpg = /lpg|엘피지/.test(ft);
        var code = String(e.code || '').trim() || ('EQ-' + String(e.id || '').slice(0, 4));
        var model = e.model || '지게차';
        var u = {
          id: code, company: s.name, power: eng ? 'eng' : 'ev',
          fuel: eng ? (isLpg ? 'LPG' : '디젤') : null,
          model: model,
          histModel: model + (eng ? ' · ' + (isLpg ? 'LPG' : '디젤') + ' 엔진' : ' · 전동'),
          reportModel: model, battery: eng ? (isLpg ? 'LPG 엔진' : '디젤 엔진') : '',
          area: s.address || '', lat: typeof s.lat === 'number' ? s.lat : null, lng: typeof s.lng === 'number' ? s.lng : null,
          act: 'qr', qrDamaged: false,
          loadCheckedAt: e.load_checked_at ? String(e.load_checked_at).slice(0, 10) : null,
          loadV: e.load_voltage != null ? Number(e.load_voltage) : null,
          hourMeter: e.hour_meter != null ? Number(e.hour_meter) : null,
          plateNo: e.plate_no || null,
          inspectDate: e.inspection_date ? String(e.inspection_date).slice(0, 10) : null,
          visitCycleDays: s.visit_cycle_days != null && Number(s.visit_cycle_days) > 0 ? parseInt(s.visit_cycle_days, 10) : null,
          serverSiteId: s.id, serverEqId: e.id, server: true
        };
        siteArr.push(u); units.push(u);
        unitByEqId[e.id] = u;
      });
      if (!siteArr.length) {
        var cnt = Math.max(1, Math.min(20, parseInt(s.unit_count, 10) || 0));
        for (var k = 0; k < cnt; k++) {
          var ph = {
            id: 'S' + pad2(si + 1) + '-' + pad2(k + 1), company: s.name, power: 'ev', fuel: null,
            model: '미등록 호기 ' + pad2(k + 1), histModel: '미등록 호기 · 전동', reportModel: '미등록 호기', battery: '',
            area: s.address || '', lat: typeof s.lat === 'number' ? s.lat : null, lng: typeof s.lng === 'number' ? s.lng : null,
            act: 'qr', qrDamaged: false, loadCheckedAt: null, loadV: null, hourMeter: null, plateNo: null, inspectDate: null,
            visitCycleDays: s.visit_cycle_days != null && Number(s.visit_cycle_days) > 0 ? parseInt(s.visit_cycle_days, 10) : null,
            serverSiteId: s.id, serverEqId: null, placeholder: true, server: true
          };
          siteArr.push(ph); units.push(ph);
        }
      }
    });
    var visitItems = [];
    vis.forEach(function (v) {
      if (!v || !v.site_id) return;
      var u = v.equipment_id ? unitByEqId[v.equipment_id] : null;
      if (!u) { for (var q = 0; q < units.length; q++) if (units[q].serverSiteId === v.site_id) { u = units[q]; break; } }
      if (!u) return;
      var note = String(v.note || '');
      var eng = parseEngFromNote(note);
      var m = {
        id: 'sv-' + v.id, unitId: u.id, at: kstFromIso(v.visited_at),
        water: v.water_l != null ? Number(v.water_l) : 0,
        work: eng ? ['정기점검'] : serverWorkFromNote(note),
        base: v.base_voltage != null ? Number(v.base_voltage) : null,
        load: v.load_voltage != null ? Number(v.load_voltage) : null,
        hours: eng ? eng.hours : parseHoursFromNote(note),
        tire: v.tire || null,
        grease: Array.isArray(v.grease) ? v.grease : String(v.grease || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
        plug: parsePlugFromNote(note),
        qrDamaged: false, photos: [], by: v.engineer || STAFF, note: note,
        memo: parseMemoFromNote(note), serverId: v.id, server: true
      };
      if (eng) { m.eng = eng; m.inspectDate = parseInspectFromNote(note) || u.inspectDate || null; m.plateNo = u.plateNo || null; }
      visitItems.push(m);
    });
    // 같은 방문(serverId)의 로컬 사진·메모는 유지
    if (prev && prev.visits) {
      var prevBySid = {};
      prev.visits.forEach(function (pv) { if (pv && pv.serverId) prevBySid[pv.serverId] = pv; });
      visitItems.forEach(function (m) {
        var pv = prevBySid[m.serverId];
        if (!pv) return;
        if (pv.photos && pv.photos.length) m.photos = pv.photos;
        if (pv.id) m.id = pv.id;
        if (pv.work && pv.work.length) m.work = pv.work;
        if (pv.eng) m.eng = pv.eng;
        if (pv.memo) m.memo = pv.memo;
      });
    }
    // 아직 실서버로 못 보낸 로컬 방문(오프라인 큐)은 남겨 둔다
    if (prev && prev.visits && cloudPending.length) {
      var haveId = {}, haveUnit = {};
      visitItems.forEach(function (m) { haveId[m.id] = 1; });
      units.forEach(function (u) { haveUnit[u.id] = 1; });
      prev.visits.forEach(function (pv) {
        if (cloudPending.indexOf(pv.id) < 0 || haveId[pv.id]) return;
        if (!haveUnit[pv.unitId]) {
          var old = null;
          (prev.units || []).forEach(function (ou) { if (ou.id === pv.unitId) old = ou; });
          if (!old) return;
          units.push(old); haveUnit[old.id] = 1;
        }
        visitItems.push(pv); haveId[pv.id] = 1;
      });
    }
    visitItems.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return { version: STATE_VERSION, source: 'live', sample: 'live-server', serverAt: data.at || Date.now(), units: units, visits: visitItems };
  }
  function hayName(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function regionFromArea(area) {
    var t = String(area || '');
    var rules = [
      ['대구 성서·달서', ['성서', '달서', '달성', '다사', '대구']],
      ['구미', ['구미']], ['경산 진량', ['경산', '진량']], ['왜관', ['왜관', '칠곡']],
      ['포항', ['포항']], ['영천', ['영천']], ['김천', ['김천']], ['안동', ['안동']]
    ];
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i][1].length; j++) if (t.indexOf(rules[i][1][j]) >= 0) return rules[i][0];
    }
    return '';
  }
  function cloudEnsureSite(unit, cat) {
    var want = hayName(unit.company);
    for (var i = 0; i < cat.sites.length; i++) if (hayName(cat.sites[i].name) === want) return Promise.resolve(cat.sites[i]);
    var body = {
      name: unit.company || '이름 없는 업체',
      address: unit.area || '',
      region: regionFromArea(unit.area),
      district: '',
      lat: typeof unit.lat === 'number' ? unit.lat : null,
      lng: typeof unit.lng === 'number' ? unit.lng : null,
      unit_count: 1,
      memo: '리프트체크 현장 앱에서 자동 등록'
    };
    return cloudJson('/rest/v1/sites', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) })
      .then(function (rows) {
        var row = Array.isArray(rows) ? rows[0] : rows;
        if (!row || !row.id) throw new Error('업체 등록 응답에 id가 없습니다');
        cat.sites.push(row); saveCloudCatalog(cat);
        return row;
      });
  }
  function unitFuelType(u) {
    if (unitPower(u) !== 'eng') return 'electric';
    return /lpg|엘피지/i.test(String(u.fuel || '')) ? 'lpg' : 'diesel';
  }
  function cloudEquipmentBody(site, unit, visit) {
    var eng = unitPower(unit) === 'eng';
    var body = {
      site_id: site.id, code: unit.id, model: unit.placeholder ? ('지게차 · ' + unit.id) : (unit.model || '지게차'), qr_code: 'forkcare://' + unit.id,
      fuel_type: unitFuelType(unit),
      plate_no: unit.plateNo || '',
      inspection_date: unit.inspectDate ? dateOnly(unit.inspectDate) : null,
      hour_meter: eng && unit.hourMeter != null && isFinite(Number(unit.hourMeter)) ? Math.round(Number(unit.hourMeter)) : null
    };
    if (!eng) {
      var lv = visit && visit.load != null ? visit.load : (unit.loadV != null ? unit.loadV : null);
      body.load_voltage = lv != null && isFinite(Number(lv)) ? Number(lv) : null;
      body.load_checked_at = visit && visit.load != null ? dateOnly(visit.at) : (unit.loadCheckedAt || null);
    }
    return body;
  }
  function cloudEnsureEquipment(site, unit, visit, cat) {
    for (var i = 0; i < cat.equipment.length; i++) {
      var e = cat.equipment[i];
      if (e.site_id === site.id && String(e.code || '') === unit.id) {
        if (unitPower(unit) !== 'eng') return Promise.resolve(e);
        // 이미 등록된 엔진 장비: 번호판 · 정기검사일 · 가동시간 · 기종 최신값으로 갱신 (PATCH)
        var body = cloudEquipmentBody(site, unit, visit);
        var patch = { fuel_type: body.fuel_type, plate_no: body.plate_no, inspection_date: body.inspection_date, hour_meter: body.hour_meter, model: body.model };
        return cloudJson('/rest/v1/equipment?id=eq.' + encodeURIComponent(e.id), {
          method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(patch)
        }).then(function (rows) {
          var row = Array.isArray(rows) ? rows[0] : rows;
          if (row && row.id) { for (var k in row) e[k] = row[k]; }
          else { for (var q in patch) e[q] = patch[q]; }
          saveCloudCatalog(cat);
          return e;
        });
      }
    }
    var body = cloudEquipmentBody(site, unit, visit);
    return cloudJson('/rest/v1/equipment', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) })
      .then(function (rows) {
        var row = Array.isArray(rows) ? rows[0] : rows;
        if (!row || !row.id) throw new Error('장비 등록 응답에 id가 없습니다');
        cat.equipment.push(row); saveCloudCatalog(cat);
        return row;
      });
  }
  function cloudVisitBody(siteId, eqId, visit) {
    var ms = Date.parse(String(visit.at).slice(0, 16).replace(' ', 'T') + ':00+09:00');
    var eng = visit.eng;
    var note = '현장 앱 · ' + workText(visit.work);
    if (eng) {
      note += ' · 엔진오일 ' + eng.oil + ' · 오일필터 ' + eng.filter + ' · 냉각수 ' + eng.coolant + ' · 에어클리너 ' + eng.air;
      if (eng.hours != null) note += ' · 가동 ' + fmtNum(eng.hours) + 'hr';
      if (visit.inspectDate) note += ' · 정기검사 ' + visit.inspectDate;
    } else if (visit.hours != null) {
      note += ' · ' + fmtNum(visit.hours) + 'h';
    }
    if (visit.plug) note += ' · 충전플러그 ' + visit.plug;
    if (visit.memo) note += ' · 메모 ' + visit.memo;
    if (visit.id) note += ' · ID ' + visit.id;   /* v1.6 : 고객 보고서 링크(로컬 id)를 실서버에서도 찾을 수 있게 */
    return {
      site_id: siteId,
      equipment_id: eqId || null,
      visited_at: new Date(isFinite(ms) ? ms : Date.now()).toISOString(),
      water_l: Number(visit.water) || 0,
      base_voltage: visit.base != null ? Number(visit.base) : null,
      load_voltage: visit.load != null ? Number(visit.load) : null,
      tire: visit.tire || '',
      grease: (visit.grease || []).join(','),
      photo_url: '',
      engineer: visit.by || STAFF,
      note: note
    };
  }
  function markVisitSent(visit, row) {
    if (row && row.id) visit.serverId = row.id;
    visit.sent = true;
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function cloudPostVisit(siteId, eqId, visit) {
    return cloudJson('/rest/v1/visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(cloudVisitBody(siteId, eqId, visit))
    }).then(function (rows) { return Array.isArray(rows) ? rows[0] : rows; });
  }
  function cloudPushVisit(visitId) {
    var visit = null;
    for (var i = 0; i < state.visits.length; i++) if (state.visits[i].id === visitId) { visit = state.visits[i]; break; }
    if (!visit) return Promise.resolve(false);
    if (visit.serverId) return Promise.resolve(true);   // 이미 실서버에 저장된 방문 (중복 POST 방지)
    var x = unitById(visit.unitId);
    if (!x) return Promise.resolve(false);
    var u = x.u;
    if (u.serverSiteId && u.serverEqId) {
      return cloudPostVisit(u.serverSiteId, u.serverEqId, visit).then(function (row) { markVisitSent(visit, row); return true; });
    }
    var ready = cloudCatalog ? Promise.resolve(cloudCatalog) : cloudFetchCatalog();
    return ready.then(function (cat) {
      return cloudEnsureSite(u, cat).then(function (site) {
        return cloudEnsureEquipment(site, u, visit, cat).then(function (eq) {
          if (!u.serverSiteId) u.serverSiteId = site.id;
          if (eq && eq.id) u.serverEqId = eq.id;
          return cloudPostVisit(site.id, eq && eq.id ? eq.id : null, visit).then(function (row) {
            markVisitSent(visit, row);
            try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
            return true;
          });
        });
      });
    });
  }
  function queueCloudVisit(visitId) {
    if (cloudPending.indexOf(visitId) < 0) cloudPending.push(visitId);
    saveCloudPending();
    refreshCloudUi();
  }
  function cloudPushOrQueue(visitId) {
    if (!cloudOn()) return;
    setCloudStatus('syncing', '실서버로 전송 중...');
    cloudPushVisit(visitId).then(function () {
      var ix = cloudPending.indexOf(visitId);
      if (ix >= 0) { cloudPending.splice(ix, 1); saveCloudPending(); }
      cloudState.conn = 'ok'; cloudState.lastOkAt = Date.now(); cloudState.err = '';
      var vv = null; for (var q = 0; q < state.visits.length; q++) if (state.visits[q].id === visitId) { vv = state.visits[q]; break; }
      cloudState.msg = '방문 기록을 실서버 visits에 저장했습니다 (HTTP 201 · ' + nowTimeKST() + ')' + (vv && vv.serverId ? ' · id ' + String(vv.serverId).slice(0, 8) : '');
      setCloudStatus('connected', cloudState.msg);
      if (cloudPending.length && !cloudState.busy) cloudFlushQueue();
    }).catch(function (err) {
      queueCloudVisit(visitId);
      cloudState.conn = 'fail';
      setCloudStatus('error', '실서버 전송 실패: ' + (err && err.message ? err.message : err) + ' — 로컬에는 저장됨 · 오프라인 큐 대기');
    });
  }
  function cloudAfterSave(visit) {
    if (!cloudOn() || !visit) return;
    try { cloudPushOrQueue(visit.id); } catch (e) { queueCloudVisit(visit.id); }
  }
  function cloudFlushQueue() {
    if (!cloudOn() || cloudState.busy || !cloudPending.length) { refreshCloudUi(); return Promise.resolve(); }
    cloudState.busy = true;
    refreshCloudUi();
    var ids = cloudPending.slice();
    var chain = Promise.resolve();
    var sent = 0, failed = 0;
    ids.forEach(function (id) {
      chain = chain.then(function () {
        return cloudPushVisit(id).then(function (ok) {
          var ix = cloudPending.indexOf(id);
          if (ix >= 0) cloudPending.splice(ix, 1); // ok=false(로컬에 없는 기록)도 큐에서 제거
          if (ok) sent++;
        }).catch(function () { failed++; });
      });
    });
    return chain.then(function () {
      cloudState.busy = false;
      saveCloudPending();
      if (sent && !failed) { cloudState.conn = 'ok'; cloudState.lastOkAt = Date.now(); setCloudStatus('connected', '대기 중이던 ' + sent + '건을 실서버 visits에 저장했습니다 (' + nowTimeKST() + ')'); }
      else if (failed) setCloudStatus('error', '재전송 실패 ' + failed + '건 — 네트워크가 되면 다시 시도합니다');
      else refreshCloudUi();
    });
  }
  function setCloudStatus(status, msg) {
    cloudState.status = status; cloudState.msg = msg || '';
    if (status === 'error') cloudState.conn = 'fail';
    else if (status === 'connected' && cloudState.conn !== 'ok') cloudState.conn = 'ok';
    refreshCloudUi();
  }
  function cloudBadgeInfo() {
    if (!cloudOn()) return { cls: 'local', text: '로컬 모드' };
    if (cloudState.status === 'connected' && cloudState.conn === 'ok') return { cls: 'ok', text: 'LIVE · 실서버 연결됨' };
    if (cloudState.conn === 'fail') return { cls: 'off', text: cloudPending.length ? ('오프라인 큐 대기 · ' + cloudPending.length + '건') : '오프라인 · 재연결 대기' };
    return { cls: 'syncing', text: '실서버 연결 중…' };
  }
  function refreshCloudUi() {
    var dot = document.getElementById('cfgDot');
    if (dot) {
      dot.className = 'cfg-dot' + (cloudOn() ? (cloudState.conn === 'fail' ? ' err' : (cloudState.conn === 'ok' ? ' on' : '')) : '');
      dot.setAttribute('title', cloudOn() ? '실서버 연결됨' : '로컬 모드');
    }
    var lb = document.getElementById('liveBadge');
    if (lb) {
      var b = cloudBadgeInfo();
      lb.className = 'live-badge ' + b.cls;
      lb.innerHTML = '<i></i>' + esc(b.text);
      lb.setAttribute('title', cloudOn() ? (cloudState.msg || cloud.url) : '로컬 모드 — 이 폰에만 저장');
    }
    var st = document.getElementById('fSbStatus');
    if (st) {
      if (cloudState.msg) st.textContent = cloudState.msg;
      else if (cloudOn()) st.textContent = (cloud.mode === 'default' ? '기본 실서버(내장) 연결됨 · ' : '연결됨 · ') + cloud.url;
      else st.textContent = '로컬 모드 — 서버 없이 이 폰에만 저장됩니다.';
      st.className = 'set-status' + (cloudState.conn === 'fail' ? ' err' : (cloudState.conn === 'ok' ? ' ok' : ''));
    }
    var q = document.getElementById('fSbQueue');
    if (q) {
      if (cloudPending.length) {
        q.hidden = false;
        q.innerHTML = '<span>' + icon('i-cloud') + '미전송 <b>' + cloudPending.length + '건</b> 대기 중 · 연결되면 자동 재전송</span>' +
          (cloudOn() ? '<button type="button" class="set-retry" id="fSbRetry"' + (cloudState.busy ? ' disabled' : '') + '>지금 재전송</button>' : '');
        var rb = document.getElementById('fSbRetry');
        if (rb) rb.addEventListener('click', function () { cloudFlushQueue(); });
      } else {
        q.hidden = true; q.innerHTML = '';
      }
    }
  }
  /* 실서버에서 sites·equipment·visits를 읽어 상태를 다시 만든다. HTTP 응답 코드가 모두 200일 때만 연결됨으로 표시한다. */
  function cloudSyncNow(silent) {
    if (!cloudOn()) { refreshCloudUi(); return Promise.resolve(false); }
    if (cloudState.busy) return Promise.resolve(false);
    cloudState.busy = true; cloudState.conn = 'syncing'; cloudState.lastTryAt = Date.now();
    if (!silent) setCloudStatus('syncing', '실서버에서 불러오는 중...'); else refreshCloudUi();
    return cloudGetAll().then(function (data) {
      cloudState.busy = false;
      cloudState.http = data.http;
      cloudState.lastOkAt = Date.now();
      cloudState.conn = 'ok';
      cloudState.err = '';
      cloudState.server = { sites: data.sites.length, equipment: data.equipment.length, visits: data.visits.length };
      cloudCatalog = { at: Date.now(), url: cloud.url, sites: data.sites, equipment: data.equipment };
      try { localStorage.setItem(LS_SB_CATALOG, JSON.stringify(cloudCatalog)); } catch (e) {}
      if (data.sites.length) {
        state = buildStateFromServer(data, state);
        visitsByUnitCache = null;
        try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
      }
      retryPendingSiteCycles();   /* v1.6 : 주기 SQL 대기 건 재시도 */
      cloudState.status = 'connected';
      cloudState.msg = (data.sites.length ? 'LIVE · 실서버 연결됨' : '실서버 연결됨 · 업체 0곳(샘플 표시 중)') +
        ' · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length +
        ' (HTTP ' + data.http.sites + '/' + data.http.equipment + '/' + data.http.visits + ' · ' + nowTimeKST() + ')';
      render();
      refreshCloudUi();
      if (cloudPending.length) cloudFlushQueue();
      return true;
    }).catch(function (err) {
      cloudState.busy = false;
      cloudState.conn = 'fail';
      cloudState.lastTryAt = Date.now();
      cloudState.err = (err && err.message) ? err.message : String(err);
      if (err && err.http) cloudState.http = err.http;
      cloudState.status = 'error';
      cloudState.msg = '실서버 연결 실패: ' + cloudState.err + (cloudPending.length ? ' — 오프라인 큐 대기 ' + cloudPending.length + '건' : ' — 마지막 데이터 유지');
      refreshCloudUi();
      return false;
    });
  }
  function cloudTestFromUi() {
    var urlEl = document.getElementById('fSbUrl'), keyEl = document.getElementById('fSbKey');
    var url = normalizeCloudUrl(urlEl ? urlEl.value : '');
    var key = keyEl ? keyEl.value.trim() : '';
    if (!url || !key) { setCloudStatus('error', 'Supabase URL과 Key를 모두 입력해 주세요.'); return; }
    if (!/^https:\/\//i.test(url)) { setCloudStatus('error', 'Supabase URL은 https:// 로 시작해야 합니다.'); return; }
    var prev = { url: cloud.url, key: cloud.key, mode: cloud.mode };
    cloud.url = url; cloud.key = key;
    cloud.mode = (url === SB_DEFAULT.url && key === SB_DEFAULT.key) ? 'default' : 'custom';
    cloudCatalog = null;
    cloudState.conn = 'syncing'; cloudState.busy = false;
    setCloudStatus('syncing', '연결 확인 중...');
    return cloudGetAll().then(function (data) {
      saveCloudCfg();
      cloudState.http = data.http;
      cloudState.lastOkAt = Date.now(); cloudState.err = '';
      cloudState.server = { sites: data.sites.length, equipment: data.equipment.length, visits: data.visits.length };
      cloudCatalog = { at: Date.now(), url: cloud.url, sites: data.sites, equipment: data.equipment };
      saveCloudCatalog(cloudCatalog);
      if (data.sites.length) {
        state = buildStateFromServer(data, state);
        visitsByUnitCache = null;
        try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
        render();
      }
      retryPendingSiteCycles();   /* v1.6 : 주기 SQL 대기 건 재시도 */
      cloudState.conn = 'ok'; cloudState.status = 'connected';
      cloudState.msg = '연결 성공(HTTP ' + data.http.sites + '/' + data.http.equipment + '/' + data.http.visits + ') · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length;
      refreshCloudUi();
      toast('실서버 연결 완료 · ' + data.sites.length + '개 업체');
      if (cloudPending.length) cloudFlushQueue();
    }).catch(function (err) {
      cloud.url = prev.url; cloud.key = prev.key; cloud.mode = prev.mode;
      cloudState.conn = 'fail';
      setCloudStatus('error', '연결 실패: ' + (err && err.message ? err.message : err) + ' — URL·Key와 supabase-schema.sql 실행 여부를 확인하세요.');
      toast('실서버 연결 실패');
    });
  }
  function cloudDisconnect() {
    cloud.url = ''; cloud.key = ''; cloud.mode = 'local';
    saveCloudCfg();
    cloudState.status = 'local'; cloudState.conn = 'idle'; cloudState.busy = false; cloudState.http = null; cloudState.server = null;
    cloudState.msg = '로컬 모드로 되돌렸습니다 — 서버에 연결하지 않고 이 폰에만 저장합니다.';
    refreshCloudUi();
    toast('로컬 모드로 되돌렸습니다');
  }
  function cloudUseDefault() {
    cloud.url = SB_DEFAULT.url; cloud.key = SB_DEFAULT.key; cloud.mode = 'default';
    cloudCatalog = null; cloudState.busy = false;
    saveCloudCfg();
    cloudSyncNow(false).then(function (ok) { if (ok) toast('기본 실서버에 연결했습니다'); });
  }
  /* v1.6 : 방문 주기 칩 (설정 모달의 전체 기본 + 장비 상세의 업체별) */
  function cycChipsHTML(sel, scope) {
    var defs = scope === 'global'
      ? CYCLE_PRESETS.map(function (p) { return [String(p), p + '일']; })
      : [['0', '기본값(' + globalCycle() + '일)']].concat(CYCLE_PRESETS.map(function (p) { return [String(p), p + '일']; }));
    var isPreset = sel > 0 && CYCLE_PRESETS.indexOf(sel) >= 0;
    return defs.map(function (c) {
      return '<button type="button" class="cyc-chip' + (String(sel) === c[0] ? ' on' : '') + '" data-cyc="' + c[0] + '" data-cycscope="' + scope + '">' + c[1] + '</button>';
    }).join('') +
      '<button type="button" class="cyc-chip' + (!isPreset && sel > 0 ? ' on' : '') + '" data-cyc="custom" data-cycscope="' + scope + '">직접</button>';
  }
  function cycCustomHTML(sel, id) {
    var isPreset = sel > 0 && CYCLE_PRESETS.indexOf(sel) >= 0;
    return '<input type="number" id="' + id + '" class="cyc-custom" min="1" max="365" inputmode="numeric" placeholder="1~365일 직접 입력"' + (!isPreset && sel > 0 ? ' value="' + sel + '"' : ' hidden') + '>';
  }
  function cycleSyncHintText() {
    var st = cycleSyncState();
    return st.pending ? ' · 실서버 컬럼 추가 전까지 업체별 주기 ' + st.pending + '건은 이 폰에만 저장(주기 SQL 대기 · SQL 실행 후 자동 동기화)' : '';
  }
  function openSettingsModal() {
    var urlVal = cloud.url || SB_DEFAULT.url;
    var keyVal = cloud.key || SB_DEFAULT.key;
    var gsel = globalCycle();
    var html = '<div class="modal"><div class="modal-card set-card" role="dialog" aria-modal="true" aria-label="설정 · 연동">' +
      '<div class="modal-grab"></div>' +
      '<div class="modal-title">' + icon('i-gear') + '설정 · 연동</div>' +
      '<div class="modal-sub">현장 기록은 이 폰에 먼저 저장되고, 기본으로 <b>실서버(Supabase)</b>에 자동 연결됩니다. 저장하면 서버로 보내져 TV 관제판에 실시간 반영됩니다.</div>' +
      '<div class="set-sec">' +
        '<div class="set-h"><span>' + icon('i-clock') + '방문 주기 (전체 기본)</span><span class="set-tag" id="cycGlobalTag">' + gsel + '일</span></div>' +
        '<div class="cyc-chips" id="cycGlobalChips" role="group" aria-label="전체 기본 방문 주기">' + cycChipsHTML(gsel, 'global') + '</div>' +
        cycCustomHTML(gsel, 'cycGlobalCustom') +
        '<div class="set-hint">개별 주기가 정해지지 않은 업체는 이 기본 주기를 따릅니다. 임박 기준도 주기에 맞춰 자동 계산됩니다(15일 주기 → D-3, 30일 이상 → D-7). 업체별 개별 주기는 <b>장비 상세</b> 화면의 [방문 주기]에서 정합니다.' + esc(cycleSyncHintText()) + '</div>' +
      '</div>' +
      '<div class="set-sec">' +
        '<div class="set-h"><span>' + icon('i-tv') + 'TV 관제판</span><span class="set-tag">실시간</span></div>' +
        '<div class="set-desc">TV 관제판은 실서버를 통해 다른 기기와도 자동으로 이어집니다. 같은 브라우저에서는 <b>기록 저장 즉시</b> 반영됩니다.</div>' +
        '<a class="set-tv-link" id="openTvFromSet" href="' + TV_URL + '" target="_blank" rel="noopener">' + icon('i-tv') + 'TV 관제판 열기' + icon('i-chev') + '</a>' +
      '</div>' +
      '<div class="set-sec">' +
        '<div class="set-h"><span>' + icon('i-cloud') + 'Supabase 실서버 연동</span><span class="set-tag">' + (cloud.mode === 'default' ? '기본 실서버' : cloud.mode === 'custom' ? '직접 입력' : '로컬 모드') + '</span></div>' +
        '<label class="set-label"><span>Supabase URL</span><input type="text" id="fSbUrl" placeholder="https://xxxxx.supabase.co" autocomplete="off" spellcheck="false" value="' + esc(urlVal) + '"></label>' +
        '<label class="set-label"><span>Publishable Key (sb_publishable_… 또는 Anon Key)</span><input type="text" id="fSbKey" placeholder="sb_publishable_…" autocomplete="off" spellcheck="false" value="' + esc(keyVal) + '"></label>' +
        '<div class="set-status" id="fSbStatus"></div>' +
        '<div class="set-actions"><button type="button" class="btn-line" id="fSbDisconnect">로컬로 되돌리기</button><button type="button" class="btn-line" id="fSbDefault">기본 실서버</button><button type="button" class="btn-primary2" id="fSbTest">연결 테스트</button></div>' +
        '<div class="set-queue" id="fSbQueue" hidden></div>' +
        '<div class="set-hint">TV 관제판과 같은 테이블(<code>sites</code> · <code>equipment</code> · <code>visits</code>)을 씁니다. 위 입력값을 바꿔 <b>연결 테스트</b>를 누르면 다른 서버로 덮어쓸 수 있고, <b>기본 실서버</b>를 누르면 내장된 실서버로 되돌립니다. <b>로컬로 되돌리기</b>는 서버에 연결하지 않고 이 폰에만 저장합니다.</div>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn-line full" data-close="1">닫기</button></div>' +
      '</div></div>';
    showModal(html);
    refreshCloudUi();
    var t = document.getElementById('fSbTest');
    if (t) t.addEventListener('click', cloudTestFromUi);
    var d = document.getElementById('fSbDisconnect');
    if (d) d.addEventListener('click', cloudDisconnect);
    var df = document.getElementById('fSbDefault');
    if (df) df.addEventListener('click', cloudUseDefault);
    bindCycleChips(document.getElementById('cycGlobalChips'), document.getElementById('cycGlobalCustom'), function (n) {
      if (setGlobalCycle(n)) { refreshCycleGlobalUi(); render(); }
    });
    var cg = document.getElementById('cycGlobalCustom');
    if (cg) {
      var onG = function () {
        var n = parseInt(cg.value, 10);
        if (n >= 1 && n <= 365) { if (setGlobalCycle(n)) { refreshCycleGlobalUi(); render(); } }
      };
      cg.addEventListener('input', onG);
      cg.addEventListener('change', onG);
    }
  }
  /* 전체 기본 주기 칩·직접 입력 — 선택 즉시 저장·반영 */
  function bindCycleChips(box, customEl, apply) {
    if (!box) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cyc]') : null;
      if (!b) return;
      var v = b.getAttribute('data-cyc');
      if (v === 'custom') {
        if (customEl) { customEl.hidden = false; customEl.focus(); }
        return;
      }
      if (customEl) customEl.hidden = true;
      apply(parseInt(v, 10));
    });
  }
  function refreshCycleGlobalUi() {
    var tag = document.getElementById('cycGlobalTag');
    var g = globalCycle();
    if (tag) tag.textContent = g + '일';
    var box = document.getElementById('cycGlobalChips');
    if (box) {
      box.querySelectorAll('[data-cyc]').forEach(function (b) {
        var v = b.getAttribute('data-cyc');
        b.classList.toggle('on', v === String(g) || (v === 'custom' && CYCLE_PRESETS.indexOf(g) < 0));
      });
      var base = box.querySelector('[data-cyc="0"]');
      if (base) base.textContent = '기본값(' + g + '일)';
    }
  }

  var dbPromise = null;
  var idbLastError = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB 없음')); return; }
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      r.onsuccess = function () {
        var db = r.result;
        db.onversionchange = function () { try { db.close(); } catch (e) {} dbPromise = null; };
        resolve(db);
      };
      r.onerror = function () { dbPromise = null; idbLastError = r.error || new Error('IndexedDB 열기 실패'); reject(idbLastError); };
      r.onblocked = function () { dbPromise = null; idbLastError = new Error('IndexedDB 차단'); reject(idbLastError); };
    });
    return dbPromise;
  }
  function idbWait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function idbPut(photo, attempt) {
    attempt = attempt || 0;
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(photo);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB 쓰기 중단')); };
      });
    }).catch(function (err) {
      idbLastError = err || new Error('IndexedDB 쓰기 실패');
      if (attempt < 2) { dbPromise = null; return idbWait(120).then(function () { return idbPut(photo, attempt + 1); }); }
      throw err;
    });
  }
  function idbGetAll(attempt) {
    attempt = attempt || 0;
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var req = tx.objectStore(DB_STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    }).catch(function (err) {
      idbLastError = err || new Error('IndexedDB 읽기 실패');
      if (attempt < 2) { dbPromise = null; return idbWait(120).then(function () { return idbGetAll(attempt + 1); }); }
      throw err;
    });
  }
  function idbDelete(id) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).delete(id);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { reject(tx.error); };
          tx.onabort = function () { reject(tx.error); };
        } catch (e) { resolve(); }
      });
    });
  }
  function idbClear() {
    return openDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).clear();
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        } catch (e) { resolve(); }
      });
    });
  }

  /* ---------------------------------------------------------------------
   * 4. 상태 계산 (상태·카운트·기간)
   * ------------------------------------------------------------------- */
  function unitById(id) {
    for (var i = 0; i < state.units.length; i++) {
      if (state.units[i].id === id) return { u: state.units[i], info: unitInfo(state.units[i]) };
    }
    return null;
  }
  var visitsByUnitCache = null;
  function visitsOf(unitId) {
    if (!visitsByUnitCache) {
      visitsByUnitCache = {};
      state.visits.forEach(function (v) {
        (visitsByUnitCache[v.unitId] = visitsByUnitCache[v.unitId] || []).push(v);
      });
      Object.keys(visitsByUnitCache).forEach(function (k) {
        visitsByUnitCache[k].sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      });
    }
    return visitsByUnitCache[unitId] || [];
  }
  function lastVisitOf(unitId) {
    var arr = visitsOf(unitId);
    return arr.length ? arr[0] : null;
  }

  /* ── v1.6 : 방문 주기 — 전체 기본 + 업체별 개별 ─────────────────────────
   *  · 전체 기본 주기 : 설정 화면에서 15/30/45/60/직접(1~365일) · localStorage 저장
   *  · 업체별 개별 주기 : 장비 상세 [방문 주기]에서 '기본값 따름/15/30/45/60/직접'
   *    - 실서버 sites.visit_cycle_days 컬럼이 있으면 PATCH로 함께 저장 (기존 데이터 무손실)
   *    - 컬럼이 아직 없으면(PGRST204) 이 폰에 저장하고 '주기 SQL 대기' 힌트 — 앱은 절대 안 깨짐
   *  · 계산 통일 : cycleDays = 개별주기 || 서버주기 || 전체기본 || 30
   *    dueSoonWindow = cycleDays <= 15 ? 3 : min(7, floor(cycleDays * 0.25))
   * ------------------------------------------------------------------- */
  function globalCycle() {
    try {
      var n = parseInt(localStorage.getItem(LS_CYCLE_GLOBAL), 10);
      if (n >= 1 && n <= 365) return n;
    } catch (e) {}
    return CYCLE_DAYS;
  }
  function setGlobalCycle(n) {
    n = parseInt(n, 10);
    if (!(n >= 1 && n <= 365)) return false;
    try { localStorage.setItem(LS_CYCLE_GLOBAL, String(n)); } catch (e) {}
    notifyCycleChanged();
    return true;
  }
  function siteCycleMap() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_CYCLE_SITES) || '{}');
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    } catch (e) {}
    return {};
  }
  function saveSiteCycleMap(m) {
    try { localStorage.setItem(LS_CYCLE_SITES, JSON.stringify(m)); } catch (e) {}
    notifyCycleChanged();
  }
  function siteKeyOf(u) {
    return u && u.serverSiteId ? 'id:' + u.serverSiteId : 'name:' + hayName(u && u.company);
  }
  function siteCycleOfKey(key) {
    var m = siteCycleMap();
    if (Object.prototype.hasOwnProperty.call(m, key)) {
      var v = parseInt(m[key], 10);
      return v > 0 ? v : 0;   /* 0 = 기본값 따름 (명시 선택) */
    }
    return null;              /* 미설정 */
  }
  function cycleForUnit(u) {
    var local = siteCycleOfKey(siteKeyOf(u));
    if (local != null) return local > 0 ? local : globalCycle();
    var sv = u && u.visitCycleDays != null ? parseInt(u.visitCycleDays, 10) : 0;
    if (sv > 0) return sv;
    return globalCycle();
  }
  function dueSoonWin(c) {
    c = Number(c) > 0 ? Number(c) : 30;
    return c <= 15 ? 3 : Math.min(7, Math.floor(c * 0.25));
  }
  function cycleSyncState() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_CYCLE_SYNC) || '{}');
      if (o && typeof o === 'object') return { pending: Math.max(0, parseInt(o.pending, 10) || 0) };
    } catch (e) {}
    return { pending: 0 };
  }
  function saveCycleSyncState(st) {
    try { localStorage.setItem(LS_CYCLE_SYNC, JSON.stringify(st)); } catch (e) {}
  }
  function notifyCycleChanged() {
    try {
      if (!liveChannel && 'BroadcastChannel' in window) liveChannel = new BroadcastChannel(CH_NAME);
      if (liveChannel) liveChannel.postMessage({ type: 'forkcare:cycle-changed', global: globalCycle(), ts: Date.now() });
    } catch (e) {}
  }
  /* 업체별 주기를 실서버 sites.visit_cycle_days에 저장 (컬럼이 없으면 조용히 로컬 폴백) */
  function pushSiteCycle(u, n) {
    if (!cloudOn() || !u || !u.serverSiteId) return;
    var body = { visit_cycle_days: n > 0 ? n : null };
    cloudJson('/rest/v1/sites?id=eq.' + encodeURIComponent(u.serverSiteId), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body)
    }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        u.visitCycleDays = n > 0 ? n : null;
        if (cloudCatalog && Array.isArray(cloudCatalog.sites)) {
          for (var i = 0; i < cloudCatalog.sites.length; i++) {
            if (cloudCatalog.sites[i] && cloudCatalog.sites[i].id === u.serverSiteId) { cloudCatalog.sites[i].visit_cycle_days = body.visit_cycle_days; break; }
          }
          saveCloudCatalog(cloudCatalog);
        }
        var st = cycleSyncState();
        if (st.pending > 0) { st.pending = Math.max(0, st.pending - 1); saveCycleSyncState(st); refreshCloudUi(); }
      }
    }).catch(function (err) {
      var msg = String((err && err.message) || err || '');
      if (/PGRST204|Could not find the|visit_cycle_days/i.test(msg)) {
        var st = cycleSyncState(); st.pending += 1; saveCycleSyncState(st); refreshCloudUi();
      }
      /* 그 외 오류도 로컬 값은 그대로 유지 — 서버 저장은 다음 동기화 때 다시 시도 */
    });
  }
  /* 동기화 성공 뒤 '주기 SQL 대기' 건이 있으면 조용히 다시 시도 */
  function retryPendingSiteCycles() {
    var st = cycleSyncState();
    if (!st.pending || !cloudOn()) return;
    var m = siteCycleMap();
    var keys = Object.keys(m);
    if (!keys.length) return;
    state.units.forEach(function (u) {
      if (!u.serverSiteId) return;
      var k = siteKeyOf(u);
      if (Object.prototype.hasOwnProperty.call(m, k) && parseInt(m[k], 10) > 0) pushSiteCycle(u, parseInt(m[k], 10));
    });
  }
  function applySiteCycle(u, n) {
    var k = siteKeyOf(u);
    var m = siteCycleMap();
    n = parseInt(n, 10);
    if (!(n >= 1 && n <= 365)) { delete m[k]; n = 0; } else { m[k] = n; }
    saveSiteCycleMap(m);
    if (cloudOn() && u.serverSiteId) pushSiteCycle(u, n);
  }
  function unitInfo(u) {
    var arr = visitsOf(u.id);
    var last = arr.length ? arr[0] : null;
    var pw = unitPower(u);
    var insp = pw === 'eng' ? inspStatus(u.inspectDate) : null;
    if (!last) {
      return { code: 'none', cls: 'gray', badge: '기록 없음', daysLeft: null, last: null, due: null, count: 0, totalWater: 0, lastVoltage: null, doneToday: false, power: pw, insp: insp, cycle: cycleForUnit(u) };
    }
    var lastDate = dateOnly(last.at);
    var cyc = cycleForUnit(u);                 /* v1.6 : 업체별 주기 반영 */
    var win = dueSoonWin(cyc);
    var due = addDays(lastDate, cyc);
    var dLeft = diffDays(todayISO(), due);
    var code, badge, cls;
    if (dLeft < 0) { code = 'late'; cls = 'red'; badge = '지연 D+' + (-dLeft); }
    else if (dLeft <= win) { code = 'soon'; cls = 'amber'; badge = '임박 D-' + dLeft; }
    else { code = 'ok'; cls = 'green'; badge = '여유 D-' + dLeft; }
    var total = arr.reduce(function (a, v) { return a + (Number(v.water) || 0); }, 0);
    var lv = null;
    for (var i = 0; i < arr.length; i++) { if (arr[i].base != null) { lv = arr[i].base; break; } }
    return { code: code, cls: cls, badge: badge, daysLeft: dLeft, last: last, due: due, count: arr.length, totalWater: total, lastVoltage: lv, doneToday: lastDate === todayISO(), power: pw, insp: insp, cycle: cyc };
  }
  function counts() {
    var c = { all: state.units.length, late: 0, soon: 0, ok: 0, dmg: 0, todayNeed: 0, ev: 0, eng: 0, inspOver: 0, inspSoon: 0 };
    state.units.forEach(function (u) {
      var i = unitInfo(u);
      if (i.code === 'late') c.late++;
      else if (i.code === 'soon') c.soon++;
      else if (i.code === 'ok') c.ok++;
      if (u.qrDamaged) c.dmg++;
      if (unitPower(u) === 'eng') {
        c.eng++;
        if (i.insp && i.insp.cls === 'over') c.inspOver++;
        else if (i.insp && i.insp.cls === 'soon') c.inspSoon++;
      } else c.ev++;
    });
    c.todayNeed = c.late + c.soon;
    return c;
  }
  /* ── v1.5 : 장비 목록 시·군·구 구분 (지역 칩 + 접이식 폴더/아코디언) ── */
  var LS_UNITS_COLLAPSED = 'forkcare.units.collapsed.v1';
  var PROV_NAMES = '(서울특별시|서울시|서울|부산광역시|부산|대구광역시|대구|인천광역시|인천|광주광역시|광주|대전광역시|대전|울산광역시|울산|세종특별자치시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)';
  function shortProv(p) {
    p = String(p || '');
    var map = [['서울', '서울'], ['부산', '부산'], ['대구', '대구'], ['인천', '인천'], ['광주', '광주'], ['대전', '대전'], ['울산', '울산'], ['세종', '세종'], ['경기', '경기'], ['강원', '강원'], ['충청북', '충북'], ['충북', '충북'], ['충청남', '충남'], ['충남', '충남'], ['전북', '전북'], ['전라북', '전북'], ['전남', '전남'], ['전라남', '전남'], ['경상북', '경북'], ['경북', '경북'], ['경상남', '경남'], ['경남', '경남'], ['제주', '제주']];
    for (var i = 0; i < map.length; i++) if (p.indexOf(map[i][0]) === 0) return map[i][1];
    return p;
  }
  function parseDistrictFromAddr(addr) {
    var t = String(addr || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var prov = '', rest = t;
    var m = t.match(new RegExp('^(?:' + PROV_NAMES + ')\\s*(.*)$'));
    if (m) { prov = shortProv(m[1]); rest = String(m[2] || '').trim(); }
    var m2 = rest.match(/^([가-힣]+?(?:시|군|구))(?:\s|$)/);
    var city = m2 ? m2[1] : '';
    var out = (prov ? prov + ' ' : '') + city;
    if (city === '청주시' && /오송/.test(t)) out += '(오송)';
    return out.trim();
  }
  function districtKey(u) {
    var d = parseDistrictFromAddr(u && u.area);
    if (d) return d;
    var r = String((u && (u.region || u.district)) || '').trim();
    if (r) {
      var d2 = parseDistrictFromAddr(r);
      return d2 || r;
    }
    return '기타';
  }
  function loadCollapsedRegions() {
    try { var o = JSON.parse(localStorage.getItem(LS_UNITS_COLLAPSED) || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (e) { return {}; }
  }
  function saveCollapsedRegions() {
    try { localStorage.setItem(LS_UNITS_COLLAPSED, JSON.stringify(ui.unitsCollapsed || {})); } catch (e) {}
  }
  function regionCollapsed(key) {
    var m = ui.unitsCollapsed || {};
    if (Object.prototype.hasOwnProperty.call(m, key)) return !!m[key];
    return state.units.length >= 15;    // 장비가 많을 때(15대 이상)는 기본 접힘 · 적을 때는 전체 펼침
  }
  function regionCounts() {
    var map = {}, keys = [];
    state.units.forEach(function (u) {
      var k = districtKey(u);
      if (!map[k]) { map[k] = 0; keys.push(k); }
      map[k]++;
    });
    keys.sort(function (a, b) { return (map[b] - map[a]) || a.localeCompare(b, 'ko'); });
    return keys.map(function (k) { return { key: k, count: map[k] }; });
  }
  function regionGroups(items) {
    var map = {}, keys = [];
    items.forEach(function (x) {
      var k = districtKey(x.u);
      if (!map[k]) { map[k] = { key: k, items: [], late: 0 }; keys.push(k); }
      map[k].items.push(x);
      if (x.info.code === 'late') map[k].late++;
    });
    keys.sort(function (a, b) { return (map[b].items.length - map[a].items.length) || a.localeCompare(b, 'ko'); });
    return keys.map(function (k) { return map[k]; });
  }
  function unitsListHTML(items) {
    if (!items.length) return '<div class="empty-msg">조건에 맞는 장비가 없어요</div>';
    var searching = String(ui.unitsQuery || '').trim().length > 0;
    return regionGroups(items).map(function (g) {
      var collapsed = !searching && regionCollapsed(g.key);   // 검색 중에는 매칭 폴더 자동 펼침
      return '<div class="rg-group' + (collapsed ? ' collapsed' : '') + '">' +
        '<button type="button" class="rg-head" data-rg-toggle="' + esc(g.key) + '" aria-expanded="' + (!collapsed ? 'true' : 'false') + '" aria-label="' + esc(g.key) + ' 폴더 ' + (collapsed ? '펼치기' : '접기') + '">' +
          '<span class="rg-pin" aria-hidden="true">📍</span>' +
          '<span class="rg-name">' + esc(g.key) + '</span>' +
          '<span class="rg-cnt">· ' + g.items.length + '대</span>' +
          (g.late ? '<span class="rg-late"><i></i>지연 ' + g.late + '</span>' : '') +
          '<span class="rg-arrow" aria-hidden="true">' + (collapsed ? '▶' : '▼') + '</span>' +
        '</button>' +
        (collapsed ? '' : '<div class="rg-body">' + g.items.map(unitCardHTML).join('') + '</div>') +
        '</div>';
    }).join('');
  }
  function filterList(kind, q, region) {
    q = String(q || '').trim().toLowerCase();
    region = region || 'all';
    return state.units.map(function (u) { return { u: u, info: unitInfo(u) }; }).filter(function (x) {
      var i = x.info;
      if (kind === 'late' && i.code !== 'late') return false;
      if (kind === 'soon' && i.code !== 'soon') return false;
      if (kind === 'ok' && i.code !== 'ok') return false;
      if (kind === 'dmg' && !x.u.qrDamaged) return false;
      if (region !== 'all' && districtKey(x.u) !== region) return false;
      if (q) {
        var hay = (x.u.id + ' ' + x.u.company + ' ' + x.u.model + ' ' + x.u.area + ' ' + x.u.histModel + ' ' + (x.u.plateNo || '') + ' ' + (x.u.fuel || '') + ' ' + (unitPower(x.u) === 'eng' ? '엔진' : '전동') + ' ' + districtKey(x.u)).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function loadCheckDue(u) {
    if (!u.loadCheckedAt) return true;
    return diffDays(u.loadCheckedAt, todayISO()) >= LOAD_CHECK_DAYS;
  }
  function monthlyAvgHours(ascVisits) {
    var pts = ascVisits.filter(function (v) { return v.hours != null; });
    if (pts.length < 2) return null;
    var first = pts[0], last = pts[pts.length - 1];
    var days = diffDays(dateOnly(first.at), dateOnly(last.at));
    if (days <= 0) return null;
    return Math.round((last.hours - first.hours) / days * 30.44);
  }

  /* ---------------------------------------------------------------------
   * 4b. 기종(전동/엔진) · 엔진 정기검사 · 엔진 점검 항목
   * ------------------------------------------------------------------- */
  function unitPower(u) { return u && u.power === 'eng' ? 'eng' : 'ev'; }
  function pwBadgeHTML(u) {
    var eng = unitPower(u) === 'eng';
    return '<span class="pw-badge ' + (eng ? 'eng' : 'ev') + '">' + (eng ? '엔진' : '전동') + '</span>';
  }
  function inspStatus(iso) {
    if (!iso) return null;
    var d = dateOnly(iso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    var due = diffDays(todayISO(), d);
    var cls = due < 0 ? 'over' : due <= INSP_SOON_DAYS ? 'soon' : 'ok';
    var label = due < 0 ? 'D+' + Math.abs(due) + ' 초과' : (due <= INSP_SOON_DAYS ? 'D-' + due + ' 임박' : 'D-' + due);
    return { date: d, due: due, cls: cls, label: label };
  }
  function inspBadgeHTML(iso) {
    var st = inspStatus(iso);
    if (!st) return '<span class="insp-badge none">검사일 미입력</span>';
    return '<span class="insp-badge ' + st.cls + '">정기검사 ' + esc(st.date) + '<b>' + esc(st.label) + '</b></span>';
  }
  function inspMiniHTML(iso) {
    var st = inspStatus(iso);
    if (!st) return '';
    var short = st.due < 0 ? '검사 D+' + Math.abs(st.due) : '검사 D-' + st.due;
    return '<span class="insp-mini ' + st.cls + '">' + esc(short) + '</span>';
  }
  function engOptCls(val) {
    if (val === '정상') return 'green';
    if (val === '점검') return 'amber';
    if (val === '교환') return 'red';
    if (val === '보충') return 'blue';
    return 'gray';
  }
  function engDefaults(e) {
    e = e || {};
    return { oil: e.oil || '점검', filter: e.filter || '점검', coolant: e.coolant || '정상', air: e.air || '점검' };
  }
  function engSummary(v) {
    if (v && v.eng) return '엔진오일 ' + (v.eng.oil || '점검');
    return '엔진 점검';
  }
  function engLastHTML(e) {
    if (!e) return '<div class="chart-empty">아직 엔진 점검 기록이 없어요</div>';
    var cells = ENG_ITEMS.map(function (it) {
      var val = e[it.k] || '–';
      return '<div class="eng-last-cell"><span>' + esc(it.label) + '</span><span class="eng-val ' + engOptCls(val) + '">' + esc(val) + '</span></div>';
    }).join('');
    if (e.hours != null) cells += '<div class="eng-last-cell"><span>가동시간</span><span class="eng-val blue">' + fmtNum(e.hours) + ' hr</span></div>';
    return '<div class="eng-last-rows">' + cells + '</div>';
  }

  /* ---------------------------------------------------------------------
   * 5. UI 상태 · 토스트 · 모달 · 라우터
   * ------------------------------------------------------------------- */
  var ui = { mapFilter: 'all', mapSel: 'F-08-08', unitsFilter: 'all', unitsQuery: '', unitsRegion: 'all', unitsCollapsed: loadCollapsedRegions(), sheetSel: null };
  var form = null;
  var navStack = [];
  var modalOnClose = null;
  var toastTimer = null;

  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }
  function showModal(html, onClose) {
    modalOnClose = onClose || null;
    var root = document.getElementById('modal-root');
    root.innerHTML = html;
    var m = root.firstElementChild;
    if (m) {
      m.addEventListener('click', function (e) {
        if (e.target === m) { closeModal(); return; }
        var c = e.target.closest ? e.target.closest('[data-close]') : null;
        if (c) closeModal();
      });
    }
    document.body.classList.add('modal-open');
  }
  function closeModal() {
    var root = document.getElementById('modal-root');
    if (!root || !root.innerHTML) return;
    var cb = modalOnClose;
    modalOnClose = null;
    if (cb) { try { cb(); } catch (e) {} }
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function routeKey() { return (location.hash || '#/map'); }
  function parseRoute() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var qi = h.indexOf('?');
    if (qi >= 0) h = h.slice(0, qi);
    var seg = h.split('/').filter(Boolean).map(decodeURIComponent);
    var name = seg[0] || 'map';
    if (name === 'unit' && seg[1]) return { name: 'unit', id: seg[1] };
    if (name === 'form' && seg[1]) return { name: 'form', id: seg[1] };
    if (name === 'report' && seg[1]) return { name: 'report', id: seg[1] };
    if (name === 'units' || name === 'history' || name === 'sheet' || name === 'map') return { name: name };
    return { name: 'map' };
  }
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  function backTo(fallback) {
    if (navStack.length > 1) history.back();
    else go(fallback);
  }

  /* ---------------------------------------------------------------------
   * 6. QR 코드 (qrcode-generator: 실제로 스캔 가능한 QR)
   * ------------------------------------------------------------------- */
  function qrSvg(text) {
    try {
      var qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      var n = qr.getModuleCount();
      var pad = 2;
      var d = '';
      for (var r = 0; r < n; r++) {
        for (var c = 0; c < n; c++) {
          if (qr.isDark(r, c)) d += 'M' + (c + pad) + ' ' + (r + pad) + 'h1v1h-1z';
        }
      }
      return '<svg viewBox="0 0 ' + (n + pad * 2) + ' ' + (n + pad * 2) + '" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="QR 코드">' +
        '<rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#111827"/></svg>';
    } catch (e) {
      return '<div style="display:grid;place-items:center;height:100%;font-size:11px;color:#98A2B3;font-weight:700">QR 생성 실패</div>';
    }
  }
  function unitQRUrl(id) { return APP_BASE + '#/unit/' + id; }

  /* ---------------------------------------------------------------------
   * 7. 화면 조각들
   * ------------------------------------------------------------------- */
  function illSvg(sym) {
    return '<svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice"><use href="#' + sym + '" width="200" height="120"/></svg>';
  }
  function forkThumb() {
    return '<svg viewBox="42 16 112 98" preserveAspectRatio="xMidYMid slice"><use href="#ill-forklift" width="200" height="120"/></svg>';
  }
  function photoArtHTML(p) {
    if (p.id && photoCache[p.id]) return '<img src="' + photoCache[p.id].dataUrl + '" alt="">';
    if (p.ill) return illSvg(p.ill);
    return illSvg('ill-forklift');
  }
  function tabbar(active) {
    return '<nav class="tabbar" aria-label="하단 메뉴">' +
      '<button class="tab' + (active === 'map' ? ' on' : '') + '" data-nav="map">' + icon('i-map') + '<span>지도</span></button>' +
      '<button class="tab' + (active === 'units' ? ' on' : '') + '" data-nav="units">' + icon('i-grid') + '<span>장비</span></button>' +
      '<button class="tab qr" data-nav="scan"><span class="qr-fab">' + icon('i-qr') + '</span><span class="qr-lbl">QR 스캔</span></button>' +
      '<button class="tab' + (active === 'history' ? ' on' : '') + '" data-nav="history">' + icon('i-clock') + '<span>이력</span></button>' +
      '</nav>';
  }
  function notFound(msg) {
    return '<section class="screen">' +
      '<header class="topbar"><button class="icon-btn" data-back="#/map" aria-label="뒤로">' + icon('i-back') + '</button><div class="topbar-title">리프트체크</div></header>' +
      '<div class="notfound"><b>' + esc(msg || '장비를 찾을 수 없어요') + '</b><span>목록으로 돌아가 다시 선택해 주세요.</span>' +
      '<button data-goto="#/units">장비 목록으로</button></div>' + tabbar('units') + '</section>';
  }

  /* ---------- 7.1 지도 홈 ---------- */
  function selCardHTML(x) {
    var u = x.u, info = x.info, last = info.last;
    var meta = last
      ? '최근 방문 ' + md(dateOnly(last.at)) + ' · ' + waterText(last) + ' · ' + (last.base != null ? fmtV(last.base) + 'V' : '–') + ' · 담당 ' + STAFF
      : '방문 기록 없음 · 담당 ' + STAFF;
    return '<div class="sel-card st-' + info.cls + '">' +
      '<div class="sel-name">' + esc(u.company) + ' <span class="badge badge-' + badgeColor(info.cls) + '">' + info.badge + '</span>' +
      (u.qrDamaged ? ' <span class="badge badge-dmg">' + icon('i-alert') + 'QR 손상</span>' : '') + '</div>' +
      '<div class="sel-sub">' + u.id + ' · ' + esc(u.histModel) + '</div>' +
      '<div class="sel-meta">' + esc(meta) + '</div>' +
      '<div class="sel-actions">' +
      '<button class="btn btn-primary" data-form="' + u.id + '">' + icon('i-drop') + '방문 기록</button>' +
      '<button class="btn btn-soft" data-unit="' + u.id + '">' + icon('i-clock') + '이력</button>' +
      '</div></div>';
  }
  function viewMap() {
    var c = counts();
    var today = todayISO();
    var list = filterList(ui.mapFilter, '');
    if (!list.some(function (x) { return x.u.id === ui.mapSel; })) {
      ui.mapSel = list.length ? list[0].u.id : null;
    }
    var sel = selFromList(list);
    var chipDef = [
      ['all', '전체', c.all, ''],
      ['late', '지연', c.late, 'dot-red'],
      ['soon', '임박', c.soon, 'dot-amber'],
      ['ok', '여유', c.ok, 'dot-green']
    ];
    var chips = chipDef.map(function (d) {
      return '<button class="chip' + (ui.mapFilter === d[0] ? ' on' : '') + '" data-mf="' + d[0] + '" aria-pressed="' + (ui.mapFilter === d[0]) + '">' +
        (d[3] ? '<i class="dot ' + d[3] + '"></i>' : '') + d[1] + ' <b>' + d[2] + '</b></button>';
    }).join('');
    return '<section class="screen screen-map">' +
      '<header class="map-head"><div class="brand"><span class="brand-mark"><img src="./icon-192.png" alt=""></span>' +
      '<div><div class="brand-name">리프트체크</div><div class="brand-sub">전국 정기관리 · TV 관제판 연동</div></div></div>' +
      '<div class="head-right"><a class="tv-btn" id="tvOpenBtn" href="' + TV_URL + '" target="_blank" rel="noopener" aria-label="TV 관제판 열기" title="TV 관제판 열기">' + icon('i-tv') + 'TV 관제판</a>' +
      '<span class="today-chip">' + md(today) + ' ' + weekdayKOR(today) + '</span>' +
      '<button class="gear-btn" id="openSettings" type="button" aria-label="설정 · 연동" title="설정 · 연동">' + icon('i-gear') + '<i class="cfg-dot" id="cfgDot"></i></button></div></header>' +
      '<div class="map-summary"><div class="sum-left"><span class="sum-cap">오늘 챙길 곳</span><b class="sum-num">' + c.todayNeed + '</b><span class="sum-unit">곳</span></div>' +
      '<div class="sum-right">지연 <b class="r">' + c.late + '</b> · 임박 <b class="a">' + c.soon + '</b></div></div>' +
      '<div class="chips" role="group" aria-label="상태 필터">' + chips + '</div>' +
      '<div class="map-wrap">' +
      '<div id="leafletMap" class="leaflet-map" role="application" aria-label="전국 거래처 지도"></div>' +
      '<div class="map-meta"><span class="live-badge" id="liveBadge"><i></i>연결 확인 중…</span>전국 ' + c.all + '대 · 전동 ' + c.ev + ' · 엔진 ' + c.eng + ' · ' + nowTimeKST() + ' 기준</div>' +
      '<div class="map-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></div>' +
      '<div class="map-offline-tag" id="mapOfflineTag" hidden>오프라인 · 기본 배경</div>' +
      '<div class="map-ctl"><button class="ctl-btn" data-map-ctl="loc" aria-label="내 위치" title="내 위치">' + icon('i-locate') + '</button>' +
      '<button class="ctl-btn" data-map-ctl="fit" aria-label="전체 보기" title="전체 보기">' + icon('i-grid') + '</button>' +
      '<div class="ctl-group"><button data-map-ctl="in" aria-label="확대" title="확대">' + icon('i-plus') + '</button><button data-map-ctl="out" aria-label="축소" title="축소">' + icon('i-minus') + '</button></div></div>' +
      '<div id="selCardWrap">' + (sel ? selCardHTML(sel) : '<div class="sel-card st-gray"><div class="sel-name">표시할 장비가 없어요</div><div class="sel-meta">다른 상태 칩을 눌러 보세요</div></div>') + '</div>' +
      '</div>' + tabbar('map') + '</section>';
  }

  /* ---------- 7.1b 실제 인터랙티브 지도 (Leaflet + OpenStreetMap 타일) ---------- */
  var TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  var mapCtx = { map: null, tiles: null, layer: null, markers: {}, selId: null, onOnline: null, meMarker: null };

  function destroyMap() {
    if (mapCtx.onOnline) { try { window.removeEventListener('online', mapCtx.onOnline); } catch (e) {} }
    if (mapCtx.map) { try { mapCtx.map.remove(); } catch (e) {} }
    mapCtx.map = null; mapCtx.tiles = null; mapCtx.layer = null; mapCtx.markers = {}; mapCtx.selId = null; mapCtx.onOnline = null; mapCtx.meMarker = null;
  }
  function hasCoords(u) {
    return !!u && typeof u.lat === 'number' && typeof u.lng === 'number' && isFinite(u.lat) && isFinite(u.lng);
  }
  function selFromList(list) {
    for (var i = 0; i < list.length; i++) if (list[i].u.id === ui.mapSel) return list[i];
    return null;
  }
  function pinIconHTML(x, isSel) {
    var cls = x.info.cls;
    return '<div class="fc-pin pin-pt' + (isSel ? ' sel pin-' + cls : '') + '" data-pin="' + x.u.id + '" aria-label="' + esc(x.u.company + ' ' + x.u.id) + '">' +
      (isSel ? '<span class="pin-label"><i></i>' + esc(x.u.company) + '</span>' : '') +
      '<span class="pin ' + cls + '">' + icon('i-drop') + '</span></div>';
  }
  function pinIcon(x, isSel) {
    return L.divIcon({
      className: 'fc-marker' + (isSel ? ' sel' : ''),
      html: pinIconHTML(x, isSel),
      iconSize: [36, 36],
      iconAnchor: [18, 18]
    });
  }
  function bindSelCard(wrap) {
    wrap.querySelectorAll('[data-form]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); go('#/form/' + b.getAttribute('data-form')); });
    });
    wrap.querySelectorAll('[data-unit]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); go('#/unit/' + b.getAttribute('data-unit')); });
    });
  }
  function updateSelCard(view) {
    var wrap = view.querySelector('#selCardWrap');
    if (!wrap) return;
    var sel = selFromList(filterList(ui.mapFilter, ''));
    wrap.innerHTML = sel ? selCardHTML(sel)
      : '<div class="sel-card st-gray"><div class="sel-name">표시할 장비가 없어요</div><div class="sel-meta">다른 상태 칩을 눌러 보세요</div></div>';
    bindSelCard(wrap);
  }
  function fitVisible() {
    if (!mapCtx.map) return;
    var pts = [];
    filterList(ui.mapFilter, '').forEach(function (x) { if (hasCoords(x.u)) pts.push([x.u.lat, x.u.lng]); });
    if (!pts.length) return;
    if (pts.length === 1) mapCtx.map.setView(pts[0], 12, { animate: false });
    else mapCtx.map.fitBounds(L.latLngBounds(pts), {
      paddingTopLeft: [28, 52], paddingBottomRight: [28, 172], maxZoom: 11, animate: false
    });
  }
  function refreshMapMarkers(view, doFit) {
    if (!mapCtx.map || !mapCtx.layer) return;
    var list = filterList(ui.mapFilter, '');
    if (!selFromList(list)) ui.mapSel = list.length ? list[0].u.id : null;
    mapCtx.layer.clearLayers();
    mapCtx.markers = {};
    list.forEach(function (x) {
      if (!hasCoords(x.u)) return;
      var isSel = x.u.id === ui.mapSel;
      var m = L.marker([x.u.lat, x.u.lng], {
        icon: pinIcon(x, isSel), keyboard: false, riseOnHover: true,
        zIndexOffset: isSel ? 1000 : 0
      });
      m.on('click', function () { selectPin(view, x.u.id); });
      m.addTo(mapCtx.layer);
      mapCtx.markers[x.u.id] = m;
    });
    mapCtx.selId = ui.mapSel;
    updateSelCard(view);
    view.querySelectorAll('[data-mf]').forEach(function (b) {
      var on = b.getAttribute('data-mf') === ui.mapFilter;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (doFit) fitVisible();
  }
  function selectPin(view, id) {
    if (!unitById(id)) return;
    ui.mapSel = id;
    if (mapCtx.map) {
      var list = filterList(ui.mapFilter, '');
      Object.keys(mapCtx.markers).forEach(function (k) {
        var lx = null;
        for (var i = 0; i < list.length; i++) if (list[i].u.id === k) lx = list[i];
        if (!lx) return;
        var m = mapCtx.markers[k];
        m.setIcon(pinIcon(lx, k === id));
        m.setZIndexOffset(k === id ? 1000 : 0);
      });
      if (mapCtx.markers[id]) {
        mapCtx.map.panInside(mapCtx.markers[id].getLatLng(), {
          paddingTopLeft: [30, 78], paddingBottomRight: [30, 200], animate: false
        });
      }
    }
    mapCtx.selId = id;
    updateSelCard(view);
  }
  function initMap(view) {
    var el = view.querySelector('#leafletMap');
    if (!el) return;
    if (typeof L === 'undefined') {
      el.classList.add('map-offline');
      el.innerHTML = '<div class="map-offline-msg">지도 라이브러리를 불러오지 못했어요.<br>장비 탭에서 목록을 확인해 주세요.</div>';
      return;
    }
    var map = L.map(el, {
      zoomControl: false,
      attributionControl: false,
      minZoom: 6,
      maxZoom: 17,
      zoomSnap: 1,
      wheelPxPerZoomLevel: 90
    });
    mapCtx.map = map;
    // 오프라인(navigator.onLine=false)이면 타일을 요구하지 않고 기본 배경색 + 마커만 보여준다
    var offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var offTag = view.querySelector('#mapOfflineTag');
    function attachTiles() {
      if (mapCtx.tiles || !mapCtx.map) return;
      mapCtx.tiles = L.tileLayer(TILE_URL, {
        subdomains: 'abc',
        minZoom: 6,
        maxZoom: 19,
        errorTileUrl: './vendor/tile-fallback.png',
        attribution: '© OpenStreetMap contributors'
      }).addTo(mapCtx.map);
      el.classList.remove('map-is-offline');
      if (offTag) offTag.hidden = true;
    }
    if (offline) {
      mapCtx.tiles = null;
      el.classList.add('map-is-offline');
      if (offTag) offTag.hidden = false;
      mapCtx.onOnline = function () {
        window.removeEventListener('online', mapCtx.onOnline);
        mapCtx.onOnline = null;
        attachTiles();
      };
      window.addEventListener('online', mapCtx.onOnline);
    } else {
      attachTiles();
    }
    mapCtx.layer = L.layerGroup().addTo(map);
    refreshMapMarkers(view, false);
    fitVisible();
    // 컨테이너 크기 확정 후 타일·마커 위치 재계산
    setTimeout(function () { if (mapCtx.map) mapCtx.map.invalidateSize(); }, 60);
    setTimeout(function () { if (mapCtx.map) mapCtx.map.invalidateSize(); }, 350);
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { if (mapCtx.map) mapCtx.map.invalidateSize(); });
      ro.observe(el);
      map.on('unload', function () { try { ro.disconnect(); } catch (e) {} });
    }
  }

  /* ---------- 7.2 장비 목록 ---------- */
  function unitCardHTML(x) {
    var u = x.u, info = x.info, last = info.last;
    var eng = unitPower(u) === 'eng';
    var rec = last
      ? (eng
        ? '최근 ' + md(dateOnly(last.at)) + ' · ' + engSummary(last) + ' · ' + (u.hourMeter != null ? fmtNum(u.hourMeter) + 'hr' : '–')
        : '최근 ' + md(dateOnly(last.at)) + ' · ' + waterText(last) + ' · ' + (last.base != null ? fmtV(last.base) + 'V' : '–'))
      : '방문 기록 없음';
    var act = u.act === 'qr' ? 'qr' : 'rec';
    var actCls = act === 'qr' ? (u.qrDamaged ? 'unit-act dmg' : 'unit-act') : 'unit-act rec';
    var actLabel = act === 'qr' ? 'QR' : '기록';
    var actIcon = act === 'qr' ? 'i-qr' : 'i-doc';
    return '<article class="unit-card st-' + info.cls + '" data-open-unit="' + u.id + '">' +
      '<div class="unit-main"><div class="unit-r1"><span class="unit-id">' + u.id + '</span>' + pwBadgeHTML(u) +
      '<span class="badge badge-' + badgeColor(info.cls) + '">' + info.badge + '</span>' +
      (eng ? inspMiniHTML(u.inspectDate) : '') +
      (u.qrDamaged ? '<span class="badge badge-dmg">' + icon('i-alert') + 'QR 손상</span>' : '') +
      '</div><div class="unit-co"><b>' + esc(u.company) + '</b><i>·</i>' + esc(u.model) + (eng && u.plateNo ? '<i>·</i>' + esc(u.plateNo) : '') + '</div>' +
      '<div class="unit-recent">' + icon('i-clock') + esc(rec) + '</div></div>' +
      '<button class="' + actCls + '" data-unit-act="' + act + '" data-id="' + u.id + '" aria-label="' + u.id + ' ' + (act === 'qr' ? 'QR 스티커' : '방문 기록') + '">' + icon(actIcon) + '<span>' + actLabel + '</span></button>' +
      '</article>';
  }
  function viewUnits() {
    var c = counts();
    var regions = regionCounts();
    if (ui.unitsRegion !== 'all' && !regions.some(function (r) { return r.key === ui.unitsRegion; })) ui.unitsRegion = 'all';
    var list = filterList(ui.unitsFilter, ui.unitsQuery, ui.unitsRegion);
    var rchips = '<button type="button" class="rg-chip' + (ui.unitsRegion === 'all' ? ' on' : '') + '" data-ur="all" aria-pressed="' + (ui.unitsRegion === 'all' ? 'true' : 'false') + '">전체 <b>' + c.all + '</b></button>' +
      regions.map(function (r) {
        return '<button type="button" class="rg-chip' + (ui.unitsRegion === r.key ? ' on' : '') + '" data-ur="' + esc(r.key) + '" aria-pressed="' + (ui.unitsRegion === r.key ? 'true' : 'false') + '">' + esc(r.key) + ' <b>' + r.count + '</b></button>';
      }).join('');
    var defs = [
      ['all', '전체', c.all, '', ''],
      ['late', '지연', c.late, 'dot-red', ''],
      ['soon', '임박', c.soon, 'dot-amber', ''],
      ['ok', '여유', c.ok, 'dot-green', ''],
      ['dmg', 'QR손상', c.dmg, 'dot-amber', ' warn']
    ];
    var chips = defs.map(function (d) {
      return '<button class="uc-chip' + d[4] + (ui.unitsFilter === d[0] ? ' on' : '') + '" data-uf="' + d[0] + '" aria-pressed="' + (ui.unitsFilter === d[0]) + '">' +
        (d[3] ? '<i class="dot ' + d[3] + '"></i>' : '') + d[1] + ' <b>' + d[2] + '</b></button>';
    }).join('');
    return '<section class="screen screen-units">' +
      '<header class="units-head"><div class="units-title">장비 목록 <small>전국 ' + c.all + '대 · 전동 ' + c.ev + ' · 엔진 ' + c.eng + '</small></div>' +
      '<button class="head-qr-btn" data-goto="#/sheet">' + icon('i-qr') + 'QR 시트</button></header>' +
      '<label class="searchbar" role="search">' + icon('i-search') + '<input id="unitSearch" type="search" autocomplete="off" placeholder="업체명 · 장비번호 · 모델 검색" value="' + esc(ui.unitsQuery) + '" aria-label="업체명 · 장비번호 · 모델 검색"></label>' +
      '<div class="region-chips" id="regionChips" role="group" aria-label="시·군·구 지역 필터">' + rchips + '</div>' +
      '<div class="uc-chips" role="group" aria-label="건수 필터">' + chips + '</div>' +
      '<div class="unit-list">' + unitsListHTML(list) + '</div>' +
      tabbar('units') + '</section>';
  }

  /* ---------- 7.3 장비별 이력 ---------- */
  /* v1.6 : 이 업체(사업장)만의 개별 방문 주기 카드 — 장비 상세 화면 */
  function cycleCardHTML(u) {
    var k = siteKeyOf(u);
    var local = siteCycleOfKey(k);
    var serverC = u.visitCycleDays != null ? parseInt(u.visitCycleDays, 10) : 0;
    var sel = local != null ? local : (serverC > 0 ? serverC : 0);   /* 0 = 기본값 따름 */
    var eff = cycleForUnit(u);
    var hint;
    if (local != null) hint = '이 업체 개별 주기 ' + eff + '일 · 임박 D-' + dueSoonWin(eff);
    else if (serverC > 0) hint = '실서버 개별 주기 ' + eff + '일 · 임박 D-' + dueSoonWin(eff);
    else hint = '전체 기본 주기 ' + eff + '일 따름 · 임박 D-' + dueSoonWin(eff);
    if (u.serverSiteId && cycleSyncState().pending) hint += ' · 주기 SQL 대기(이 폰 저장 우선)';
    return '<div class="cyc-card"><div class="cc-head"><h3>' + icon('i-clock') + '방문 주기 <small>' + esc(u.company) + '</small></h3><span class="cc-hint">이 업체만 다르게</span></div>' +
      '<div class="cyc-chips" id="cycChips" role="group" aria-label="이 업체의 방문 주기">' + cycChipsHTML(sel, 'site') + '</div>' +
      cycCustomHTML(sel, 'cycCustom') +
      '<div class="cyc-hint" id="cycHint">' + esc(hint) + '</div></div>';
  }
  function voltageChart(ascVisits) {
    var pts = ascVisits.filter(function (v) { return v.base != null && !isNaN(Number(v.base)); }).slice(-6);
    if (!pts.length) return '<div class="chart-empty">아직 전압 기록이 없어요</div>';
    var vals = pts.map(function (v) { return Number(v.base); });
    var minV = Math.min(48.0, Math.min.apply(null, vals)) - 0.4;
    var maxV = Math.max.apply(null, vals) + 0.4;
    if (maxV - minV < 1.2) maxV = minV + 1.2;
    var X0 = 36, X1 = 298, YT = 22, YB = 78;
    function Y(v) { return YB - (v - minV) / (maxV - minV) * (YB - YT); }
    function X(i) { return pts.length === 1 ? 167 : X0 + (X1 - X0) * i / (pts.length - 1); }
    var coords = pts.map(function (v, i) { return { x: X(i), y: Y(Number(v.base)), v: Number(v.base), d: dateOnly(v.at) }; });
    var line = coords.map(function (c, i) { return (i ? 'L' : 'M') + c.x.toFixed(1) + ' ' + c.y.toFixed(1); }).join(' ');
    var area = line + ' L' + coords[coords.length - 1].x.toFixed(1) + ' 84 L' + coords[0].x.toFixed(1) + ' 84 Z';
    var thY = Y(48.0);
    var dots = coords.map(function (c, i) {
      var last = i === coords.length - 1;
      return '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + (last ? 5.6 : 4.2) + '" fill="' + (last ? '#1B5CE5' : '#fff') + '" stroke="' + (last ? '#fff' : '#1B5CE5') + '" stroke-width="' + (last ? 2.2 : 2.6) + '"/>';
    }).join('');
    var labels = coords.map(function (c, i) {
      var last = i === coords.length - 1;
      var ty = Math.max(11, c.y - 10);
      return '<text x="' + c.x.toFixed(1) + '" y="' + ty.toFixed(1) + '"' + (last ? ' fill="#1548BC"' : '') + '>' + c.v.toFixed(1) + 'V</text>';
    }).join('');
    var xl = coords.map(function (c, i) {
      var last = i === coords.length - 1;
      return '<text x="' + c.x.toFixed(1) + '" y="101"' + (last ? ' fill="#1548BC"' : '') + '>' + md(c.d) + '</text>';
    }).join('');
    return '<svg class="chart" viewBox="0 0 334 108" role="img" aria-label="전압 추이">' +
      '<defs><linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1B5CE5" stop-opacity=".22"/><stop offset="1" stop-color="#1B5CE5" stop-opacity="0"/></linearGradient></defs>' +
      '<line x1="14" y1="20" x2="318" y2="20" stroke="#EEF1F5" stroke-width="1"/>' +
      '<line x1="14" y1="50" x2="318" y2="50" stroke="#EEF1F5" stroke-width="1"/>' +
      '<line x1="14" y1="' + thY.toFixed(1) + '" x2="318" y2="' + thY.toFixed(1) + '" stroke="#9AD4B4" stroke-width="1.2" stroke-dasharray="4 4"/>' +
      '<line x1="14" y1="84" x2="318" y2="84" stroke="#D9E0E8" stroke-width="1"/>' +
      '<path d="' + area + '" fill="url(#gArea)"/>' +
      '<path d="' + line + '" fill="none" stroke="#1B5CE5" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      dots +
      '<g font-size="10.5" font-weight="800" fill="#1F2937" text-anchor="middle">' + labels + '</g>' +
      '<g font-size="10" font-weight="700" fill="#74808F" text-anchor="middle">' + xl + '</g>' +
      '</svg>';
  }
  function tlItemHTML(v, idx, total) {
    var photos = v.photos || [];
    var thumbs = photos.slice(0, 2).map(function (p, pi) {
      return '<button class="tl-thumb" data-thumb="1" data-visit="' + v.id + '" data-pi="' + pi + '" aria-label="사진 확대">' + photoArtHTML(p) + '</button>';
    }).join('');
    var pills, desc;
    if (v.eng) {
      pills = ENG_ITEMS.map(function (it) {
        var val = v.eng[it.k] || '–';
        return '<span class="pill eng-pill">' + esc(it.label) + ' ' + esc(val) + '</span>';
      }).join('') +
        (v.eng.hours != null ? '<span class="pill">' + fmtNum(v.eng.hours) + 'h</span>' : '') +
        (v.inspectDate ? '<span class="pill">검사 ' + esc(v.inspectDate) + '</span>' : '');
      desc = '엔진 정기점검 · 번호판 ' + (v.plateNo || '–') + ' · 사진 ' + photos.length + '장 · ' + (v.by || STAFF);
    } else {
      pills = '<span class="pill blue">' + waterText(v) + '</span>' +
        (v.base != null ? '<span class="pill green">' + fmtV(v.base) + 'V</span>' : '') +
        (v.load != null ? '<span class="pill">부하 ' + fmtV(v.load) + 'V</span>' : '') +
        (v.hours != null ? '<span class="pill">' + fmtNum(v.hours) + 'h</span>' : '') +
        (v.plug ? '<span class="pill ' + (plugCls(v.plug) === 'green' ? 'green' : plugCls(v.plug) === 'amber' ? 'amber' : 'red') + '">플러그 ' + esc(v.plug) + '</span>' : '');
      desc = workText(v.work) + (v.tire ? ' · 타이어 ' + v.tire : '') + (v.plug ? ' · 충전플러그 ' + v.plug : '') + ' · 사진 ' + photos.length + '장 · ' + (v.by || STAFF);
    }
    return '<div class="tl-item"><div class="tl-rail"><span class="tl-dot"></span>' + (idx < total - 1 ? '<span class="tl-line"></span>' : '') + '</div>' +
      '<div class="tl-card" data-visit="' + v.id + '"><div class="tl-main"><div class="tl-date">' + md(dateOnly(v.at)) +
      (dateOnly(v.at) === todayISO() ? ' <small>오늘</small>' : '') + '</div>' +
      '<div class="tl-chips">' + pills + '</div><div class="tl-desc">' + esc(desc) + '</div></div>' +
      '<div class="tl-thumbs">' + thumbs + '</div></div></div>';
  }
  function viewUnit(id) {
    var x = unitById(id);
    if (!x) return notFound();
    var u = x.u, info = x.info;
    var eng = unitPower(u) === 'eng';
    var visits = visitsOf(id);
    var latest = visits.length ? visits[0] : null;
    var hours = latest && latest.hours != null ? latest.hours : (u.hourMeter != null ? u.hourMeter : null);
    var avg = eng ? null : monthlyAvgHours(visits.slice().reverse());
    var lastV = info.lastVoltage;
    var insp = eng ? inspStatus(u.inspectDate) : null;
    var statsHTML = eng
      ? '<div class="stat-row">' +
        '<div class="stat"><span>가동시간</span><b>' + (hours != null ? fmtNum(hours) + '<small>hr</small>' : '–') + '</b></div>' +
        '<div class="stat"><span>정기검사</span><b>' + (insp ? '<span class="insp-stat ' + insp.cls + '">' + esc(insp.label.split(' ')[0]) + '</span>' : '–') + '</b></div>' +
        '<div class="stat"><span>최근 방문</span><b>' + (latest ? md(dateOnly(latest.at)) : '–') + '</b></div>' +
        '</div>'
      : '<div class="stat-row">' +
        '<div class="stat"><span>누적 보충</span><b>' + info.totalWater + '<small>L</small></b></div>' +
        '<div class="stat"><span>최근 전압</span><b>' + (lastV != null ? fmtV(lastV) + '<small>V</small>' : '–') + '</b></div>' +
        '<div class="stat"><span>최근 방문</span><b>' + (latest ? md(dateOnly(latest.at)) : '–') + '</b></div>' +
        '</div>';
    return '<section class="screen screen-history">' +
      '<header class="topbar"><button class="icon-btn" data-back="#/units" aria-label="뒤로">' + icon('i-back') + '</button>' +
      '<div class="topbar-title">장비 이력 <small>' + esc(u.company) + '</small></div><span class="topbar-pill">' + u.id + '</span></header>' +
      '<div class="hist-body">' +
      '<div class="profile-card"><div class="pf-thumb">' + forkThumb() + '</div><div class="pf-info">' +
      '<div class="pf-top"><span class="pf-id">' + u.id + '</span>' + pwBadgeHTML(u) + '<span class="badge badge-' + badgeColor(info.cls) + '">' + info.badge + '</span></div>' +
      '<div class="pf-model">' + esc(u.histModel) + '</div>' +
      (eng
        ? '<div class="pf-plate"><span class="plate-badge"><em>번호판</em><b>' + esc(u.plateNo || '-') + '</b></span>' + inspBadgeHTML(u.inspectDate) + '</div>'
        : '<div class="pf-sub">배터리 ' + esc(u.battery) + (hours != null ? ' · ' + fmtNum(hours) + 'h' : '') + '</div>') +
      '<div class="pf-co">' + icon('i-map') + esc(u.company) + ' · ' + esc(u.area) + (u.qrDamaged ? ' <span class="badge badge-dmg">' + icon('i-alert') + 'QR 손상</span>' : '') + '</div>' +
      '</div></div>' +
      '<div class="quick-row">' +
      '<button class="qbtn hl" data-form="' + u.id + '">' + icon('i-drop') + '방문 기록</button>' +
      '<button class="qbtn" data-qr="' + u.id + '">' + icon('i-qr') + 'QR 스티커</button>' +
      '<button class="qbtn" data-report="' + (latest ? latest.id : '') + '">' + icon('i-doc') + '고객 보고</button>' +
      '</div>' +
      statsHTML +
      cycleCardHTML(u) +
      (eng
        ? '<div class="chart-card eng-last"><div class="cc-head"><h3>최근 엔진 점검</h3><span class="cc-hint">' + (latest ? fmtStamp(latest.at) : '기록 없음') + '</span></div>' + engLastHTML(latest && latest.eng) + '</div>'
        : (avg != null ? '<div class="hours-avg">' + icon('i-gauge') + '월평균 가동 <b>' + fmtNum(avg) + 'h</b> · 최근 계기판 <b>' + fmtNum(hours) + 'h</b></div>' : '') +
          '<div class="chart-card"><div class="cc-head"><h3>최근 전압 추이</h3><span class="cc-hint">정상 48.0V 이상</span></div>' + voltageChart(visits.slice().reverse()) + '</div>') +
      '<div class="tl">' + (visits.length ? visits.map(function (v, i) { return tlItemHTML(v, i, visits.length); }).join('') : '<div class="empty-msg">아직 방문 기록이 없어요</div>') + '</div>' +
      '</div></section>';
  }

  /* ---------- 7.4 방문 입력 폼 ---------- */
  function newForm(unitId) {
    var x = unitById(unitId);
    var u = x ? x.u : null;
    var eng = !!(u && unitPower(u) === 'eng');
    return {
      unitId: unitId, water: eng ? 0 : 10, work: ['정기점검'], qrDamaged: !!(u && u.qrDamaged),
      base: '', load: '', hours: eng && u && u.hourMeter != null ? String(u.hourMeter) : '', tire: null, plug: null, grease: [],
      eng: eng ? engDefaults(null) : null,
      inspectDate: eng && u && u.inspectDate ? u.inspectDate : '',
      memo: '',
      photos: { all: [], before: [], after: [], tire: [] }
    };
  }
  function slotHTML(s) {
    var list = form.photos[s.k];
    var has = list.length > 0;
    var latest = has ? list[list.length - 1] : null;
    var art = has ? '<img src="' + latest.dataUrl + '" alt="' + esc(s.label) + '">' : illSvg(s.ill);
    var sizeChip = has ? '<span class="slot-size">' + fmtBytes(latest.orig) + '→' + fmtBytes(latest.bytes) + '</span>' : '';
    var badges = has
      ? '<span class="slot-ok">' + icon('i-check') + '</span><span class="slot-n">' + list.length + '</span>' +
        '<span class="slot-x" data-slot-del="' + s.k + '" role="button" aria-label="' + esc(s.label) + ' 지우기">' + '<svg class="ic"><use href="#i-plus"/></svg></span>'
      : '';
    return '<div class="slot' + (has ? ' has' : '') + '" data-slot="' + s.k + '">' +
      '<div class="slot-img" data-slot-view="' + s.k + '">' + art + sizeChip + '</div>' + badges +
      '<label class="slot-label"><input type="file" accept="image/*" capture="environment" data-slot-add="' + s.k + '" hidden>' +
      (has ? '' : '<svg class="ic add-ic"><use href="#i-plus"/></svg>') + s.label + '</label></div>';
  }
  function engFormCardHTML(u) {
    var rows = ENG_ITEMS.map(function (it) {
      var cur = form.eng ? form.eng[it.k] : null;
      return '<div class="eng-row"><div class="eng-row-label"><b>' + esc(it.label) + '</b></div>' +
        '<div class="eng-opts" role="group" aria-label="' + esc(it.label) + '" data-eng-item="' + it.k + '">' +
        ENG_OPTS.map(function (o) {
          return '<button type="button" class="eng-opt' + (cur === o ? ' on' : '') + '" data-eng="' + it.k + '" data-val="' + o + '" aria-pressed="' + (cur === o ? 'true' : 'false') + '">' + o + '</button>';
        }).join('') + '</div></div>';
    }).join('');
    return '<section class="eng-card" id="engCard" aria-label="엔진 점검">' +
      '<div class="eng-head"><div class="eng-title"><span class="pw-badge eng">엔진</span> 엔진 점검 <small>정기점검 항목</small></div>' +
      '<span class="plate-badge" id="engPlateBadge"><em>번호판</em><b>' + esc(u.plateNo || '-') + '</b></span></div>' +
      '<div class="eng-meta">' + esc(u.model) + ' · ' + esc(u.fuel || '디젤') + '</div>' +
      '<div class="pt-grid eng-top">' +
        '<div class="pt-cell"><div class="pt-label"><b>정기검사일</b></div>' +
          '<div class="pt-box date"><input id="fInspectDate" type="date" value="' + esc(form.inspectDate || u.inspectDate || '') + '" aria-label="정기검사일 (YYYY-MM-DD)"></div>' +
          '<div class="insp-live" id="inspLive">' + inspBadgeHTML(form.inspectDate || u.inspectDate) + '</div></div>' +
        '<div class="pt-cell"><div class="pt-label"><b>가동시간 (hr)</b></div>' +
          '<div class="pt-box hours"><input id="fHours" type="text" inputmode="numeric" autocomplete="off" placeholder="2,650" value="' + esc(form.hours) + '" aria-label="가동시간 계기판"><span>hr</span></div></div>' +
      '</div>' +
      rows + '</section>';
  }
  function viewForm(unitId) {
    var x = unitById(unitId);
    if (!x) return notFound();
    if (!form || form.unitId !== unitId) form = newForm(unitId);
    var u = x.u;
    var eng = unitPower(u) === 'eng';
    var prev = lastVisitOf(unitId);
    var loadDue = loadCheckDue(u);
    var prevLine = prev
      ? md(dateOnly(prev.at)) + ' · ' + (prev.eng ? engSummary(prev) + ' · ' + (prev.eng.hours != null ? fmtNum(prev.eng.hours) + 'h' : '–') : waterText(prev) + ' · ' + (prev.base != null ? fmtV(prev.base) + 'V' : '–')) + ' · ' + workText(prev.work)
      : '이전 방문 기록이 없어요';
    var wtypes = eng ? WORK_TYPES.filter(function (t) { return t !== '증류수 보충'; }) : WORK_TYPES;
    var workSection = '<section class="fsec"><div class="fsec-head"><h3>작업 유형</h3><span class="req">복수 선택</span></div>' +
      '<div class="type-chips" id="typeChips" role="group" aria-label="작업 유형">' +
      wtypes.map(function (t) { return '<button class="tchip" data-work="' + t + '" aria-pressed="false">' + t + '</button>'; }).join('') +
      '</div></section>';
    var evSections =
      '<section class="fsec"><div class="fsec-head"><h3>' + icon('i-drop') + '증류수 보충량</h3><span class="fsec-val" id="waterVal"></span></div>' +
      '<div class="water-chips" id="waterChips" role="group" aria-label="증류수 보충량">' +
      [0, 5, 10, 15, 20].map(function (w) {
        return '<button class="wchip" data-water="' + w + '" aria-pressed="false">' + (w === 20 ? '20L+' : w + 'L') + '</button>';
      }).join('') + '</div></section>' +
      workSection +
      '<section class="care-card" aria-label="정기점검"><div class="care-head"><div class="care-title">' + icon('i-wrench') + '정기점검 <small>선택 항목</small></div><span class="badge-cycle">2달 주기 · 선택</span></div>' +
      '<div class="pt-grid">' +
      '<div class="pt-cell"><div class="pt-label"><b>배터리 기본 전압</b></div><div class="pt-box"><input id="fBase" type="text" inputmode="decimal" autocomplete="off" placeholder="48.6" value="' + esc(form.base) + '" aria-label="배터리 기본 전압"><span>V</span></div></div>' +
      '<div class="pt-cell' + (loadDue ? ' due' : '') + '" id="loadCell"><div class="pt-label"><b>부하 전압</b>' + (loadDue ? '<span class="mini-due">이번 달 체크!</span>' : '') + '</div>' +
      '<div class="pt-box"><input id="fLoad" type="text" inputmode="decimal" autocomplete="off" placeholder="46.4" value="' + esc(form.load) + '" aria-label="부하 전압"><span>V</span></div></div></div>' +
      '<div class="pt-row"><div class="pt-row-label"><b>사용시간 (계기판)</b><small>선택 입력</small></div>' +
      '<div class="pt-box hours"><input id="fHours" type="text" inputmode="numeric" autocomplete="off" placeholder="8,420" value="' + esc(form.hours) + '" aria-label="사용시간 계기판"><span>h</span></div></div>' +
      '<div class="pt-sub" id="plugSub"><div class="pt-sub-head"><b>충전플러그 점검</b><span class="pt-hint">단일 선택 · 5단계</span></div>' +
      '<div class="plug-chips" id="plugChips" role="group" aria-label="충전플러그 점검">' +
      PLUG_OPTS.map(function (p) { return '<button type="button" class="plchip" data-plug="' + p + '" aria-pressed="false">' + icon('i-check') + p + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="pt-sub"><div class="pt-sub-head"><b>타이어 마모도</b><span class="pt-hint">3단계</span></div>' +
      '<div class="tire-chips" id="tireChips" role="group" aria-label="타이어 마모도">' +
      TIRE_OPTS.map(function (t) { return '<button class="trchip" data-tire="' + t + '" aria-pressed="false">' + icon('i-check') + t + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="pt-sub"><div class="pt-sub-head"><b>그리스 주입 체크</b><span class="pt-hint">복수 선택</span></div>' +
      '<div class="grease-chips" id="greaseChips" role="group" aria-label="그리스 주입 체크">' +
      GREASE_PARTS.map(function (g) {
        return '<button class="gchip" data-grease="' + g + '" aria-pressed="false"><span class="gck">' + icon('i-check') + '</span>' + g + '</button>';
      }).join('') + '</div></div></section>';
    var engSections = workSection + engFormCardHTML(u);
    return '<section class="screen screen-formfull">' +
      '<header class="topbar"><button class="icon-btn" data-back="#/unit/' + u.id + '" aria-label="뒤로">' + icon('i-back') + '</button>' +
      '<div class="topbar-title">방문 기록 <small>' + fmtStamp(nowKST()) + '</small></div><span class="topbar-pill">자동 저장</span></header>' +
      '<div class="ff-body">' +
      '<div class="scan-card"><div class="scan-thumb">' + forkThumb() + '</div><div class="scan-info">' +
      '<span class="scan-tag">' + icon('i-check') + 'QR 스캔 완료</span> <span class="scan-tag pw-tag ' + (eng ? 'eng' : 'ev') + '" id="formPowerTag">' + (eng ? '엔진' : '전동') + '</span>' +
      '<div class="scan-id">' + u.id + '</div><div class="scan-model">' + esc(u.model) + '</div>' +
      '<div class="scan-co">' + esc(u.company) + ' · ' + esc(u.area) + '</div></div>' +
      '<button class="btn-rescan" data-nav="scan" aria-label="재스캔">' + icon('i-refresh') + '재스캔</button></div>' +

      '<button class="quick-copy" id="quickCopy"' + (prev ? '' : ' disabled') + '><span class="qc-ic">' + icon('i-copy') + '</span>' +
      '<span class="qc-txt"><b>지난 방문 그대로 불러오기</b><small>' + esc(prevLine) + '</small></span>' + icon('i-chev') + '</button>' +

      '<div class="toggle-row"><div class="tg-text"><b>' + icon('i-tag') + 'QR 라벨 손상됨</b><small>스티커 재출력 목록에 자동 등록</small></div>' +
      '<span class="switch" id="dmgSwitch" role="switch" tabindex="0" aria-checked="' + (form.qrDamaged ? 'true' : 'false') + '" aria-label="QR 라벨 손상됨"></span></div>' +

      (eng ? engSections : evSections) +

      '<section class="fsec"><div class="fsec-head"><h3>' + icon('i-doc') + '현장 메모</h3><span class="req">선택</span></div>' +
      '<input class="memo-input" id="fMemo" type="text" autocomplete="off" spellcheck="false" placeholder="현장 특이사항 · 메모 (선택)" value="' + esc(form.memo || '') + '" aria-label="현장 메모"></section>' +

      '<section class="fsec"><div class="fsec-head"><h3>' + icon('i-camera') + '사진</h3><span class="req" id="photoCount">4칸 중 0칸</span></div>' +
      '<div class="photo-grid" id="photoGrid">' + SLOTS.map(slotHTML).join('') + '</div>' +
      '<div class="photo-note" id="photoNote">' + icon('i-cloud') + '업로드 시 자동 압축 (~300KB)</div></section>' +
      '</div>' +
      '<div class="savebar"><button class="btn-save" id="saveBtn">' + icon('i-check') + '기록 저장</button></div>' +
      '</section>';
  }

  /* ---------- 7.5 고객 완료보고서 ---------- */
  function reportChecklist(v) {
    var rows = [];
    if (v.eng) {
      ENG_ITEMS.forEach(function (it) {
        var val = v.eng[it.k] || '–';
        rows.push({ name: it.label, badge: val, cls: engOptCls(val) });
      });
      if (v.inspectDate) rows.push({ name: '정기검사일', sub: v.inspectDate, badge: '확인', cls: 'blue' });
      return rows;
    }
    rows.push({ name: '증류수 수위', badge: v.water > 0 ? '정상' : '확인', cls: v.water > 0 ? 'green' : 'blue' });
    if (v.base != null) rows.push({ name: '전압 측정', badge: '완료', cls: 'blue' });
    if (v.load != null) rows.push({ name: '부하 전압 측정', badge: '완료', cls: 'blue' });
    rows.push({ name: '케이블·커넥터', badge: '양호', cls: 'green' });
    rows.push({ name: '누유·외관', badge: '이상없음', cls: 'green' });
    if (v.tire) rows.push({ name: '타이어 마모도', badge: v.tire, cls: v.tire === '양호' ? 'green' : (v.tire === '주의' ? 'amber' : 'red') });
    if (v.plug) rows.push({ name: '충전플러그', badge: v.plug, cls: plugCls(v.plug) });
    if (v.grease && v.grease.length) rows.push({ name: '그리스 주입', sub: v.grease.join('·'), badge: '완료', cls: 'green' });
    return rows;
  }
  function reportDocNo(v, u) {
    var d = dateOnly(v.at);
    var num = String(parseInt(u.id.replace(/^F-/, ''), 10) || 0);
    while (num.length < 3) num = '0' + num;
    return 'FC-' + d.slice(0, 4) + '-' + d.slice(5, 7) + d.slice(8, 10) + '-' + num;
  }
  function viewReport(visitId) {
    var v = null;
    for (var i = 0; i < state.visits.length; i++) if (state.visits[i].id === visitId) { v = state.visits[i]; break; }
    if (!v) return notFound('보고서를 찾을 수 없어요');
    var x = unitById(v.unitId);
    if (!x) return notFound('보고서를 찾을 수 없어요');
    return reportBodyHTML(v, x.u, false);
  }
  function reportBodyHTML(v, u, pub) {
    var d = dateOnly(v.at);
    var cells;
    if (v.eng) {
      cells = [
        ['업체명', u.company],
        ['장비', u.id + ' · ' + u.reportModel],
        ['번호판', v.plateNo || u.plateNo || '–'],
        ['방문일시', fmtStamp(v.at)],
        ['담당자', v.by || STAFF],
        ['작업유형', workText(v.work)],
        ['가동시간', v.eng.hours != null ? fmtNum(v.eng.hours) + 'hr' : '–'],
        ['정기검사일', v.inspectDate || u.inspectDate || '–'],
        ['다음예정', addDays(d, cycleForUnit(u))]
      ];
    } else {
      cells = [
        ['업체명', u.company],
        ['장비', u.id + ' · ' + u.reportModel],
        ['방문일시', fmtStamp(v.at)],
        ['담당자', v.by || STAFF],
        ['작업유형', workText(v.work)],
        ['보충량', waterText(v)],
        ['측정전압', v.base != null ? fmtV(v.base) + 'V' : '–'],
        ['다음예정', addDays(d, cycleForUnit(u))]
      ];
      if (v.load != null || v.hours != null) {
        cells.push(['부하 전압', v.load != null ? fmtV(v.load) + 'V' : '–']);
        cells.push(['사용시간', v.hours != null ? fmtNum(v.hours) + 'h' : '–']);
      }
    }
    var infoHTML = cells.map(function (c) {
      return '<div class="rp-cell"><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>';
    }).join('');
    var checks = reportChecklist(v);
    var checksHTML = checks.map(function (r) {
      return '<div class="rp-check-row"><span class="ck-ic">' + icon('i-check') + '</span>' +
        '<span class="ck-name">' + esc(r.name) + (r.sub ? '<small>' + esc(r.sub) + '</small>' : '') + '</span>' +
        '<span class="rp-badge badge-' + r.cls + '">' + esc(r.badge) + '</span></div>';
    }).join('');
    var photos = v.photos || [];
    var photosHTML = photos.length
      ? '<div class="rp-photos">' + photos.map(function (p, pi) {
        return '<div class="rp-photo" data-visit="' + v.id + '" data-pi="' + pi + '"><div class="ph-img">' + photoArtHTML(p) + '</div><div class="ph-cap">' + esc(slotDef(p.slot).label) + '</div></div>';
      }).join('') + '</div>'
      : '<div class="chart-empty">촬영된 증빙 사진이 없습니다</div>';
    return '<section class="screen screen-report">' +
      '<header class="rp-top">' + (pub ? '' : '<button class="icon-btn rp-back no-print" data-back="#/unit/' + u.id + '" aria-label="뒤로">' + icon('i-back') + '</button>') +
      '<div class="rp-brand"><span class="brand-mark"><img src="./icon-192.png" alt=""></span><span>리프트체크 · 정기점검 완료보고서</span></div>' +
      '<span class="rp-doc">' + reportDocNo(v, u) + '</span></header>' +
      '<div class="rp-body">' +
      '<div class="rp-hero"><span class="rp-check">' + icon('i-check') + '</span><div class="rp-hero-txt"><h1>' + esc(reportTitle(v)) + '</h1>' +
      '<p>' + d.replace(/-/g, '.') + ' 방문 · ' + esc(u.company) + '</p></div><span class="rp-share-pill">무로그인 열람</span></div>' +
      '<div class="rp-info">' + infoHTML + '</div>' +
      '<div class="rp-title">점검 체크리스트 <small>' + checks.length + '개 항목 확인</small></div>' +
      '<div class="rp-checks">' + checksHTML + '</div>' +
      '<div class="rp-title">증빙 사진 <small>' + photos.length + '장</small></div>' + photosHTML +
      '<p class="rp-note">이 보고서는 방문 당시 확인·촬영한 내용만 담았습니다.<br>링크를 받은 고객은 앱 설치 없이 바로 열람할 수 있습니다.</p>' +
      '</div>' +
      (pub ? '' : '<div class="rp-actions no-print">' +
      '<button class="btn-kakao" id="copyReport">' + icon('i-chat') + '보고서 내용 복사</button>' +
      '<button class="btn-pdf" id="printReport">' + icon('i-pdf') + '인쇄 / PDF</button>' +
      '</div>') + '</section>';
  }
  function reportText(v) {
    var x = unitById(v.unitId);
    var u = x.u;
    var d = dateOnly(v.at);
    var lines = [];
    lines.push('[리프트체크] ' + reportTitle(v) + ' 보고서');
    lines.push('업체: ' + u.company);
    lines.push('장비: ' + u.id + ' · ' + u.histModel);
    if (v.eng) {
      lines.push('번호판: ' + (v.plateNo || u.plateNo || '–'));
      lines.push('방문일시: ' + fmtStamp(v.at));
      lines.push('작업유형: ' + workText(v.work) + ' / 가동시간: ' + (v.eng.hours != null ? fmtNum(v.eng.hours) + 'hr' : '–') + ' / 정기검사일: ' + (v.inspectDate || u.inspectDate || '–'));
    } else {
      lines.push('방문일시: ' + fmtStamp(v.at));
      lines.push('작업유형: ' + workText(v.work) + ' / 보충량: ' + waterText(v) + (v.base != null ? ' / 전압: ' + fmtV(v.base) + 'V' : ''));
    }
    reportChecklist(v).forEach(function (r) {
      lines.push('- ' + r.name + (r.sub ? ' (' + r.sub + ')' : '') + ': ' + r.badge);
    });
    lines.push('다음 예정: ' + addDays(d, cycleForUnit(u)));
    /* v1.6 : 실서버에 저장된 방문은 서버 UUID 링크로 공유 — 고객(비인증) 기기에서도 열림 */
    lines.push('보고서 링크: ' + APP_BASE + '#/report/' + (v.serverId || v.id));
    return lines.join('\n');
  }

  /* ---------- 7.6 전체 이력 ---------- */
  function viewAllHistory() {
    var all = state.visits.slice().sort(function (a, b) { return b.at.localeCompare(a.at); });
    var AH_LIMIT = 200;
    var items = all.slice(0, AH_LIMIT).map(function (v) {
      var x = unitById(v.unitId);
      var u = x ? x.u : { company: '?', id: v.unitId };
      var photos = v.photos || [];
      var thumbs = photos.slice(0, 2).map(function (p) { return '<span class="tl-thumb">' + photoArtHTML(p) + '</span>'; }).join('');
      return '<button class="ah-item" data-report="' + v.id + '"><div class="ah-main">' +
        '<div class="ah-r1">' + md(dateOnly(v.at)) + '<span class="ah-time">' + (v.at.slice(11, 16) || '') + '</span>' +
        (dateOnly(v.at) === todayISO() ? '<small class="pill blue">오늘</small>' : '') + '</div>' +
        '<div class="ah-r1"><span class="ah-co">' + esc(u.company) + '</span><span>' + u.id + '</span></div>' +
        '<div class="tl-chips" style="margin-top:5px">' +
        (v.eng
          ? '<span class="pill eng-pill">엔진 ' + esc(v.eng.oil) + '</span>' + (v.eng.hours != null ? '<span class="pill">' + fmtNum(v.eng.hours) + 'h</span>' : '')
          : '<span class="pill blue">' + waterText(v) + '</span>' + (v.base != null ? '<span class="pill green">' + fmtV(v.base) + 'V</span>' : '') + (v.load != null ? '<span class="pill">부하 ' + fmtV(v.load) + 'V</span>' : '') + (v.hours != null ? '<span class="pill">' + fmtNum(v.hours) + 'h</span>' : '') + (v.plug ? '<span class="pill ' + (plugCls(v.plug) === 'green' ? 'green' : plugCls(v.plug) === 'amber' ? 'amber' : 'red') + '">플러그 ' + esc(v.plug) + '</span>' : '')) +
        '</div>' +
        '<div class="ah-desc">' + esc(workText(v.work)) + ' · 사진 ' + photos.length + '장 · ' + esc(v.by || STAFF) + '</div></div>' +
        '<div class="tl-thumbs">' + thumbs + '</div></button>';
    }).join('');
    return '<section class="screen screen-allhist">' +
      '<header class="units-head"><div class="units-title">전체 이력 <small>' + (all.length > AH_LIMIT ? '최근 ' + AH_LIMIT + '건 / 전체 ' + all.length + '건' : '최근 ' + all.length + '건') + '</small></div></header>' +
      '<div class="ah-body">' + (all.length ? items : '<div class="ah-empty">아직 방문 기록이 없어요</div>') +
      '<div class="reset-wrap"><button class="reset-btn" id="resetBtn">' + icon('i-refresh') + '샘플 데이터 초기화</button>' +
      '<span class="reset-help">저장된 기록·사진을 지우고 샘플로 되돌립니다</span></div></div>' +
      tabbar('history') + '</section>';
  }

  /* ---------- 7.7 QR 스티커 시트 ---------- */
  function defaultSheetIds() {
    return state.units.slice(0, 8).map(function (u) { return u.id; });
  }
  function sheetIds() {
    if (!ui.sheetSel) ui.sheetSel = defaultSheetIds();
    return ui.sheetSel.filter(function (id) { return !!unitById(id); });
  }
  function qsPageHTML(list) {
    var cells = list.map(function (u) {
      var shortModel = u.model.replace(/\s*\([^)]*\)\s*/, '');
      return '<div class="qs-cell"><div class="qs-qr">' + qrSvg(unitQRUrl(u.id)) + '</div><div class="qs-body">' +
        '<div class="qs-brandrow"><span class="brand-mark"><img src="./icon-192.png" alt=""></span>리프트체크</div>' +
        '<div class="qs-id">' + u.id + '</div>' +
        '<div class="qs-model">' + esc(shortModel) + ' · ' + esc(u.company) + '</div>' +
        '<div class="qs-scan">' + icon('i-qr') + '스캔하면 방문 기록 · 이력 확인</div>' +
        '<span class="qs-code">관리코드 FC-' + u.id.replace('F-', '') + '</span>' +
        '</div></div>';
    }).join('');
    return '<div class="qs-head"><span class="brand-mark"><img src="./icon-192.png" alt=""></span><div class="qs-title">리프트체크 · 방수 QR 스티커 시트 <small>(A4 · 8칸)</small></div></div>' +
      '<div class="qs-info"><span>' + icon('i-map') + '부착 위치 권장: 운전석 안쪽 철판 / 배터리 커버 안쪽</span><i></i>' +
      '<span>' + icon('i-cloud') + '기름·스크래치 방지 유포지 코팅 권장</span></div>' +
      '<div class="qs-grid">' + cells + '</div>' +
      '<div class="qs-foot">※ 스캔하면 리프트체크의 해당 장비 방문 기록 화면이 바로 열립니다. · 여백 없이 실제 크기로 인쇄하세요.</div>';
  }
  function viewSheet() {
    var ids = sheetIds();
    var units = ids.map(function (id) { var x = unitById(id); return x ? x.u : null; }).filter(Boolean);
    var chips = state.units.map(function (u) {
      return '<button class="qs-selchip' + (ids.indexOf(u.id) >= 0 ? ' on' : '') + '" data-sheet-toggle="' + u.id + '">' + u.id + '</button>';
    }).join('');
    var pages = [];
    if (!units.length) pages.push('<div class="qs-empty">선택된 장비가 없어요. 위에서 장비를 눌러 선택하세요.</div>');
    for (var i = 0; i < units.length; i += 8) {
      pages.push('<div class="qs-page">' + qsPageHTML(units.slice(i, i + 8)) + '</div>');
    }
    return '<section class="screen screen-sheet">' +
      '<header class="topbar no-print"><button class="icon-btn" data-back="#/units" aria-label="뒤로">' + icon('i-back') + '</button>' +
      '<div class="topbar-title">QR 스티커 시트 <small>A4 · 8칸</small></div><span class="topbar-pill">' + units.length + '장</span></header>' +
      '<div class="qs-toolbar no-print"><div class="qs-hint">인쇄할 장비를 고르고 <b>인쇄 / PDF 저장</b>을 누르면 점선 절취선 그대로 A4로 출력됩니다. (8칸마다 한 장)</div>' +
      '<div class="qs-selchips">' + chips + '</div>' +
      '<div class="qs-tools-row"><button class="qs-tool" data-sheet-preset="default">기본 8대</button>' +
      '<button class="qs-tool" data-sheet-preset="all">전체 ' + state.units.length + '대</button>' +
      '<button class="qs-tool pri" id="sheetPrint">' + icon('i-pdf') + ' 인쇄 / PDF 저장</button></div></div>' +
      '<div class="qs-scroll">' + pages.join('') + '</div>' +
      '</section>';
  }

  /* ---------------------------------------------------------------------
   * 8. 모달: QR 팝업 / QR 스캔 / 초기화 확인 / 사진 확대
   * ------------------------------------------------------------------- */
  function openQRModal(unitId) {
    var x = unitById(unitId);
    if (!x) return;
    var u = x.u;
    var html = '<div class="modal"><div class="modal-card qr-pop" role="dialog" aria-modal="true" aria-label="장비 QR 스티커">' +
      '<div class="modal-grab"></div>' +
      '<div class="modal-title" style="justify-content:center">' + icon('i-qr') + '장비 QR 스티커</div>' +
      '<div class="qr-box" id="qrBox">' + qrSvg(unitQRUrl(u.id)) + '</div>' +
      '<div class="qr-unit">' + u.id + '</div>' +
      '<div class="qr-meta">' + esc(u.company) + ' · ' + esc(u.model) + '</div>' +
      '<span class="qr-code">관리코드 FC-' + u.id.replace('F-', '') + '</span>' +
      (u.qrDamaged ? '<div><span class="qr-warn">' + icon('i-alert') + 'QR 라벨 손상됨 · 재출력이 필요해요</span></div>' : '') +
      '<div class="qr-note">스티커를 스캔하면 이 장비의 방문 기록 화면이 바로 열립니다.<br>인쇄하면 A4 8칸 스티커 시트로 나옵니다.</div>' +
      '<div class="modal-actions"><button class="btn-primary2" id="qrPrintSingle">' + icon('i-pdf') + '이 스티커 인쇄</button>' +
      '<button class="btn-line" data-close="1">닫기</button></div>' +
      '</div></div>';
    showModal(html);
    var pb = document.getElementById('qrPrintSingle');
    if (pb) pb.addEventListener('click', function () {
      closeModal();
      ui.sheetSel = [u.id];
      go('#/sheet');
      setTimeout(function () { window.print(); }, 450);
    });
  }

  var scanStream = null, scanTimer = null;
  function stopCameraScan() {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    if (scanStream) {
      try { scanStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      scanStream = null;
    }
  }
  function unitIdFromQR(raw) {
    if (!raw) return null;
    var s = String(raw);
    var m = s.match(/\/unit\/(F-\d+(?:-\d+)?)/) || s.match(/FORKCARE:(F-\d+(?:-\d+)?)/i) || s.match(/\b(F-\d{2,4}(?:-\d{2})?)\b/);
    return m ? m[1].toUpperCase() : null;
  }
  function finishScan(id) {
    var x = unitById(id);
    if (!x) { toast('등록되지 않은 장비예요'); return; }
    closeModal();
    toast('QR 스캔 완료 · ' + x.u.company + ' ' + x.u.id);
    go('#/form/' + id);
  }
  function onScanDetected(raw) {
    stopCameraScan();
    var id = unitIdFromQR(raw);
    if (id && unitById(id)) finishScan(id);
    else toast('리프트체크 장비 QR이 아니에요');
  }
  function startCameraScan() {
    var stateEl = document.getElementById('scanState');
    var view = document.getElementById('scanView');
    var video = document.getElementById('scanVideo');
    var sub = document.getElementById('scanSub');
    if (!stateEl || !view || !video) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      stateEl.textContent = '이 브라우저는 카메라 스캔을 지원하지 않아요. 아래 목록에서 장비를 선택해 주세요.';
      return;
    }
    var BD = window.BarcodeDetector;
    stateEl.textContent = '카메라 권한을 확인하는 중…';
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (stream) {
      scanStream = stream;
      view.hidden = false;
      video.srcObject = stream;
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      if (sub) sub.textContent = BD ? 'QR 코드를 네모 칸 안에 비춰 주세요.' : '이 브라우저는 QR 자동 인식을 지원하지 않아요. 카메라 화면을 보며 아래 목록에서 장비를 선택해 주세요.';
      if (BD) {
        stateEl.textContent = 'QR을 찾는 중…';
        var detector = new BD({ formats: ['qr_code'] });
        scanTimer = setInterval(function () {
          if (!document.getElementById('scanVideo')) { stopCameraScan(); return; }
          detector.detect(video).then(function (codes) {
            if (codes && codes.length && codes[0].rawValue) onScanDetected(codes[0].rawValue);
          }).catch(function () {});
        }, 400);
      } else {
        stateEl.textContent = '카메라 연결됨 · 자동 인식은 지원되지 않아 아래 목록에서 장비를 선택해 주세요.';
      }
    }).catch(function (err) {
      stateEl.textContent = '카메라를 사용할 수 없어요(' + ((err && err.name) || '권한 거부') + '). 아래 목록에서 장비를 눌러 스캔 완료 처리해 주세요.';
      if (sub) sub.textContent = '목록에서 장비를 선택하면 QR 스캔 완료로 처리됩니다.';
    });
  }
  function openScanModal() {
    var list = state.units.map(function (u) {
      var info = unitInfo(u);
      return '<button class="scan-unit" data-scan="' + u.id + '"><i class="scan-dot dot-' + (info.cls === 'red' ? 'red' : info.cls === 'amber' ? 'amber' : 'green') + '"></i>' +
        '<span><b>' + u.id + ' · ' + esc(u.company) + '</b><small>' + esc(u.model) + ' · ' + info.badge + '</small></span>' + icon('i-chev') + '</button>';
    }).join('');
    var html = '<div class="modal"><div class="modal-card" role="dialog" aria-modal="true" aria-label="QR 스캔">' +
      '<div class="modal-grab"></div>' +
      '<div class="modal-title">' + icon('i-qr') + 'QR 스캔</div>' +
      '<div class="modal-sub" id="scanSub">카메라로 장비 스티커의 QR을 비춰 주세요. 카메라가 없으면 아래 목록에서 장비를 눌러 스캔 완료 처리할 수 있어요.</div>' +
      '<div class="scan-view" id="scanView" hidden><video id="scanVideo" playsinline muted></video><div class="scan-frame"><span class="scan-line"></span></div></div>' +
      '<div class="scan-state" id="scanState"></div>' +
      '<div class="scan-list" id="scanList">' + list + '</div>' +
      '<div class="modal-actions"><button class="btn-primary2" id="scanCamBtn">' + icon('i-camera') + '카메라로 스캔</button>' +
      '<button class="btn-line" data-close="1">닫기</button></div>' +
      '</div></div>';
    showModal(html, stopCameraScan);
    var root = document.getElementById('modal-root');
    root.querySelectorAll('[data-scan]').forEach(function (b) {
      b.addEventListener('click', function () { finishScan(b.getAttribute('data-scan')); });
    });
    var cb = document.getElementById('scanCamBtn');
    if (cb) cb.addEventListener('click', startCameraScan);
  }

  function openConfirmReset() {
    var html = '<div class="modal center"><div class="modal-card" role="dialog" aria-modal="true" aria-label="샘플 데이터 초기화">' +
      '<div class="modal-title">샘플 데이터 초기화</div>' +
      '<div class="modal-sub">이 폰에 저장된 방문 기록·사진·QR 손상 표시가 모두 지워지고 처음 샘플 데이터로 되돌아갑니다. 되돌릴 수 없어요.</div>' +
      '<div class="modal-actions"><button class="btn-line danger" id="resetOk">초기화</button><button class="btn-line" data-close="1">취소</button></div>' +
      '</div></div>';
    showModal(html);
    var ok = document.getElementById('resetOk');
    if (ok) ok.addEventListener('click', function () {
      resetAll().then(function () {
        closeModal();
        render();
        toast('샘플 데이터로 초기화했어요');
      });
    });
  }
  function resetAll() {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    return idbClear().catch(function () {}).then(function () {
      photoCache = {};
      state = seedState();
      visitsByUnitCache = null;
      form = null;
      ui.mapFilter = 'all'; ui.unitsFilter = 'all'; ui.unitsQuery = ''; ui.unitsRegion = 'all'; ui.unitsCollapsed = {}; saveCollapsedRegions(); ui.sheetSel = null; ui.mapSel = 'F-08-08';
      saveState();
    });
  }

  function openLightbox(visitId, pi) {
    var v = null;
    for (var i = 0; i < state.visits.length; i++) if (state.visits[i].id === visitId) { v = state.visits[i]; break; }
    if (!v) return;
    var p = (v.photos || [])[pi];
    if (!p) return;
    var x = unitById(v.unitId);
    var slot = slotDef(p.slot);
    var inner, sub;
    if (p.id && photoCache[p.id]) {
      var ph = photoCache[p.id];
      inner = '<img src="' + ph.dataUrl + '" alt="' + esc(slot.label) + '">';
      sub = fmtBytes(ph.orig) + ' → ' + fmtBytes(ph.bytes) + ' · ' + ph.w + '×' + ph.h + 'px';
    } else {
      inner = '<div class="lb-art">' + illSvg(p.ill || 'ill-forklift') + '</div>';
      sub = md(dateOnly(v.at)) + ' 방문 기록의 샘플 이미지';
    }
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="lightbox" id="lightbox"><button class="lb-close" aria-label="닫기">' + icon('i-plus') + '</button>' +
      inner + '<div class="lb-cap">' + esc(slot.label) + ' · ' + esc(x ? x.u.company : '') + ' ' + (x ? x.u.id : '') + ' · ' + md(dateOnly(v.at)) + '</div>' +
      '<div class="lb-sub">' + esc(sub) + '</div></div>';
    var lb = document.getElementById('lightbox');
    lb.addEventListener('click', function (e) {
      if (e.target === lb || (e.target.closest && e.target.closest('.lb-close'))) root.innerHTML = '';
    });
  }

  /* ---------------------------------------------------------------------
   * 9. 사진 압축 · IndexedDB 저장
   * ------------------------------------------------------------------- */
  function compressFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('이미지 파일만 추가할 수 있어요')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var maxSide = 1200;
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했어요')); return; }
        var scale = Math.min(1, maxSide / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var c = document.createElement('canvas');
        c.width = cw; c.height = ch;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(url);
        c.toBlob(function (blob) {
          if (!blob) { reject(new Error('사진 압축에 실패했어요')); return; }
          var fr = new FileReader();
          fr.onload = function () {
            resolve({ dataUrl: fr.result, w: cw, h: ch, bytes: blob.size, orig: file.size || 0, name: file.name || 'photo' });
          };
          fr.onerror = function () { reject(new Error('사진을 저장 형식으로 바꾸지 못했어요')); };
          fr.readAsDataURL(blob);
        }, 'image/jpeg', 0.7);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('브라우저에서 열 수 없는 사진 형식이에요')); };
      img.src = url;
    });
  }
  function refreshPhotoGrid() {
    var grid = document.getElementById('photoGrid');
    if (!grid) return;
    grid.innerHTML = SLOTS.map(slotHTML).join('');
    var all = [];
    var filled = 0;
    SLOTS.forEach(function (s) {
      var arr = form.photos[s.k];
      if (arr.length) filled++;
      Array.prototype.push.apply(all, arr);
    });
    var cnt = document.getElementById('photoCount');
    if (cnt) cnt.textContent = '4칸 중 ' + filled + '칸';
    var note = document.getElementById('photoNote');
    if (note) {
      var bytes = all.reduce(function (a, p) { return a + p.bytes; }, 0);
      var orig = all.reduce(function (a, p) { return a + p.orig; }, 0);
      note.innerHTML = icon('i-cloud') + '업로드 시 자동 압축 (~300KB)' + (all.length ? ' · ' + all.length + '장 ' + fmtBytes(bytes) + (orig ? ' (원본 ' + fmtBytes(orig) + ')' : '') : '');
    }
  }
  function handlePhotoPick(slotKey, input) {
    var files = input.files ? Array.prototype.slice.call(input.files) : [];
    if (!files.length) return;
    var slotEl = document.querySelector('.slot[data-slot="' + slotKey + '"]');
    if (slotEl) slotEl.classList.add('compressing');
    var chain = Promise.resolve();
    var added = 0;
    files.forEach(function (file) {
      chain = chain.then(function () {
        return compressFile(file).then(function (res) {
          var id = 'ph-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
          var photo = { id: id, dataUrl: res.dataUrl, w: res.w, h: res.h, bytes: res.bytes, orig: res.orig, name: res.name, at: nowKST() };
          return idbPut(photo).catch(function (err) {
            idbLastError = err || idbLastError;
            toast('사진을 기기에 저장하지 못했어요 (이번 화면에만 유지돼요)');
          }).then(function () {
            photoCache[id] = photo;
            form.photos[slotKey].push(photo);
            added++;
          });
        });
      }).catch(function (err) {
        toast((err && err.message) || '사진을 처리하지 못했어요');
      });
    });
    chain.then(function () {
      input.value = '';
      refreshPhotoGrid();
      if (added) toast('사진 ' + added + '장을 ~1200px·JPEG로 압축해 저장했어요');
    });
  }
  function deleteSlotPhoto(slotKey) {
    var arr = form.photos[slotKey];
    if (!arr || !arr.length) return;
    var p = arr.pop();
    if (p.id) { delete photoCache[p.id]; idbDelete(p.id).catch(function () {}); }
    refreshPhotoGrid();
    toast('사진을 지웠어요');
  }

  /* ---------------------------------------------------------------------
   * 10. 폼 동작
   * ------------------------------------------------------------------- */
  function syncFormUI() {
    var body = document.querySelector('.ff-body');
    if (!body) return;
    body.querySelectorAll('#waterChips .wchip').forEach(function (b) {
      var on = Number(b.getAttribute('data-water')) === form.water;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var wv = document.getElementById('waterVal');
    if (wv) wv.innerHTML = form.water === 20 ? '20<small>L+</small>' : form.water + '<small>L</small>';
    body.querySelectorAll('#typeChips .tchip').forEach(function (b) {
      var on = form.work.indexOf(b.getAttribute('data-work')) >= 0;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    body.querySelectorAll('#plugChips .plchip').forEach(function (b) {
      var on = form.plug === b.getAttribute('data-plug');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    body.querySelectorAll('#tireChips .trchip').forEach(function (b) {
      var on = form.tire === b.getAttribute('data-tire');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    body.querySelectorAll('#greaseChips .gchip').forEach(function (b) {
      var on = form.grease.indexOf(b.getAttribute('data-grease')) >= 0;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    body.querySelectorAll('.eng-opt[data-eng]').forEach(function (b) {
      if (!form.eng) return;
      var on = form.eng[b.getAttribute('data-eng')] === b.getAttribute('data-val');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var il = document.getElementById('inspLive');
    if (il) il.innerHTML = inspBadgeHTML(form.inspectDate);
    var sw = document.getElementById('dmgSwitch');
    if (sw) sw.setAttribute('aria-checked', form.qrDamaged ? 'true' : 'false');
  }
  function loadPrevVisit() {
    var prev = lastVisitOf(form.unitId);
    if (!prev) { toast('불러올 지난 방문이 없어요'); return; }
    form.water = prev.water;
    form.work = (prev.work || []).slice();
    form.tire = prev.tire || null;
    form.plug = prev.plug || null;
    form.grease = (prev.grease || []).slice();
    if (prev.base != null) form.base = String(prev.base);
    if (prev.load != null) form.load = String(prev.load);
    if (form.eng) {
      form.eng = engDefaults(prev.eng);
      if (prev.eng && prev.eng.hours != null) form.hours = String(prev.eng.hours);
      if (prev.inspectDate) form.inspectDate = prev.inspectDate;
      var idt = document.getElementById('fInspectDate');
      if (idt) idt.value = form.inspectDate;
    }
    syncFormUI();
    var b = document.getElementById('fBase'), l = document.getElementById('fLoad'), fh = document.getElementById('fHours');
    if (b) b.value = form.base;
    if (l) l.value = form.load;
    if (fh) fh.value = form.hours;
    var fmemo = document.getElementById('fMemo');
    if (fmemo && prev.memo) { form.memo = prev.memo; fmemo.value = prev.memo; }
    toast('지난 방문(' + md(dateOnly(prev.at)) + ') 값을 불러왔어요');
  }
  function buildVisitPhotos() {
    var out = [];
    SLOTS.forEach(function (s) {
      form.photos[s.k].forEach(function (p) { out.push({ slot: s.k, id: p.id }); });
    });
    return out;
  }
  function saveVisit() {
    if (!form) return;
    if (!form.work.length) { toast('작업 유형을 하나 이상 선택해 주세요'); return; }
    var x = unitById(form.unitId);
    if (!x) return;
    var u = x.u;
    var eng = unitPower(u) === 'eng';
    var base = eng ? null : parseNum(form.base);
    var load = eng ? null : parseNum(form.load);
    var hours = parseNum(form.hours);
    if (!eng && base != null && (isNaN(base) || base < 20 || base > 80)) { toast('배터리 기본 전압을 숫자로 입력해 주세요 (예: 48.6)'); return; }
    if (!eng && load != null && (isNaN(load) || load < 20 || load > 80)) { toast('부하 전압을 숫자로 입력해 주세요 (예: 46.4)'); return; }
    if (hours != null && (isNaN(hours) || hours < 0 || hours > 999999)) { toast(eng ? '가동시간을 숫자로 입력해 주세요 (예: 2650)' : '사용시간을 숫자로 입력해 주세요 (예: 8420)'); return; }
    var inspDate = eng ? dateOnly(form.inspectDate || u.inspectDate || '') : '';
    if (eng && inspDate && !/^\d{4}-\d{2}-\d{2}$/.test(inspDate)) { toast('정기검사일을 YYYY-MM-DD 형식으로 입력해 주세요'); return; }
    var at = nowKST();
    var visit = {
      id: 'v-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      unitId: form.unitId,
      at: at,
      water: eng ? 0 : form.water,
      work: WORK_ORDER.filter(function (t) { return form.work.indexOf(t) >= 0; }),
      base: base, load: load, hours: hours,
      tire: eng ? null : form.tire,
      plug: eng ? null : form.plug,
      grease: eng ? [] : GREASE_PARTS.filter(function (g) { return form.grease.indexOf(g) >= 0; }),
      qrDamaged: !!form.qrDamaged,
      photos: buildVisitPhotos(),
      memo: String(form.memo || '').trim(),
      by: STAFF
    };
    if (eng) {
      visit.eng = { oil: form.eng.oil, filter: form.eng.filter, coolant: form.eng.coolant, air: form.eng.air, hours: hours };
      visit.inspectDate = inspDate || null;
      visit.plateNo = u.plateNo || null;
      if (hours != null) u.hourMeter = hours;
      if (inspDate) u.inspectDate = inspDate;
    }
    state.visits.push(visit);
    visitsByUnitCache = null;
    u.qrDamaged = !!form.qrDamaged;
    if (!eng && load != null) { u.loadCheckedAt = dateOnly(at); u.loadV = load; }
    saveState();
    cloudAfterSave(visit);
    var info = unitInfo(u);
    form = null;
    toast('기록 저장 완료 · ' + u.company + ' ' + u.id + ' → ' + info.badge);
    go('#/unit/' + visit.unitId);
  }

  /* ---------------------------------------------------------------------
   * 11. 화면별 이벤트 바인딩
   * ------------------------------------------------------------------- */
  function bindCommon(view) {
    view.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var n = b.getAttribute('data-nav');
        if (n === 'scan') openScanModal();
        else go('#/' + n);
      });
    });
    view.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-goto')); });
    });
    view.querySelectorAll('[data-form]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); go('#/form/' + b.getAttribute('data-form')); });
    });
    view.querySelectorAll('[data-unit]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); go('#/unit/' + b.getAttribute('data-unit')); });
    });
    view.querySelectorAll('[data-back]').forEach(function (b) {
      b.addEventListener('click', function () { backTo(b.getAttribute('data-back')); });
    });
    view.querySelectorAll('[data-qr]').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); openQRModal(b.getAttribute('data-qr')); });
    });
    view.querySelectorAll('[data-report]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-report');
        if (id) go('#/report/' + id);
        else toast('아직 방문 기록이 없어 보고서를 만들 수 없어요');
      });
    });
  }

  function bindMap(view) {
    bindCommon(view);
    initMap(view);
    var gs = document.getElementById('openSettings');
    if (gs) gs.addEventListener('click', openSettingsModal);
    refreshCloudUi();
    view.querySelectorAll('[data-mf]').forEach(function (b) {
      b.addEventListener('click', function () {
        ui.mapFilter = b.getAttribute('data-mf');
        refreshMapMarkers(view, true);
      });
    });
    view.querySelectorAll('[data-map-ctl]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-map-ctl');
        if (!mapCtx.map) return;
        if (k === 'in') mapCtx.map.zoomIn();
        else if (k === 'out') mapCtx.map.zoomOut();
        else if (k === 'fit') { fitVisible(); toast('전체 보기로 맞췄어요'); }
        else if (k === 'loc') showMyLocation();
      });
    });
  }

  /* ── v1.6 : 내 위치 버튼 — GPS 1회 갱신 · 파란 펄스 마커 · 실패 시 토스트 안내 ── */
  function showMyLocation() {
    if (!mapCtx.map) return;
    if (!('geolocation' in navigator) || !navigator.geolocation) { toast('이 기기에서는 위치를 사용할 수 없어요'); return; }
    toast('현재 위치를 찾는 중…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (!mapCtx.map) return;   /* 대기 중 화면이 바뀌면 무시 */
      var ll = [pos.coords.latitude, pos.coords.longitude];
      if (mapCtx.meMarker) mapCtx.meMarker.setLatLng(ll);
      else {
        var me = L.divIcon({ className: 'me-pin', html: '<span class="me-ring"></span><span class="me-dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });
        mapCtx.meMarker = L.marker(ll, { icon: me, zIndexOffset: 2000, interactive: false, keyboard: false }).addTo(mapCtx.map);
      }
      mapCtx.map.flyTo(ll, Math.max(mapCtx.map.getZoom(), 15), { animate: true, duration: 0.6 });
      var acc = pos.coords && pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null;
      toast('내 위치 표시' + (acc ? ' · 정확도 약 ' + acc + 'm' : ''));
    }, function (err) {
      var code = err && err.code;
      toast(code === 1 ? '위치 권한을 허용해 주세요' : code === 3 ? 'GPS 신호를 못 잡았어요 · 잠시 후 다시 시도해 주세요' : 'GPS 신호를 못 잡았어요');
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  }

  function bindUnits(view) {
    bindCommon(view);
    view.querySelectorAll('[data-uf]').forEach(function (b) {
      b.addEventListener('click', function () { ui.unitsFilter = b.getAttribute('data-uf'); render(); });
    });
    view.querySelectorAll('[data-ur]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-ur');
        ui.unitsRegion = k;
        if (k !== 'all') { ui.unitsCollapsed = ui.unitsCollapsed || {}; ui.unitsCollapsed[k] = false; saveCollapsedRegions(); }   // 해당 지역 폴더 자동 펼침
        render();
      });
    });
    var input = document.getElementById('unitSearch');
    if (input) input.addEventListener('input', function () {
      ui.unitsQuery = input.value;
      var box = view.querySelector('.unit-list');
      if (!box) return;
      box.innerHTML = unitsListHTML(filterList(ui.unitsFilter, ui.unitsQuery, ui.unitsRegion));
    });
    var list = view.querySelector('.unit-list');
    if (list) list.addEventListener('click', function (e) {
      var tg = e.target.closest('[data-rg-toggle]');
      if (tg) {
        e.stopPropagation();
        var k = tg.getAttribute('data-rg-toggle');
        ui.unitsCollapsed = ui.unitsCollapsed || {};
        ui.unitsCollapsed[k] = !regionCollapsed(k);
        saveCollapsedRegions();
        list.innerHTML = unitsListHTML(filterList(ui.unitsFilter, ui.unitsQuery, ui.unitsRegion));
        return;
      }
      var act = e.target.closest('[data-unit-act]');
      if (act) {
        e.stopPropagation();
        var id = act.getAttribute('data-id');
        if (act.getAttribute('data-unit-act') === 'qr') openQRModal(id);
        else go('#/form/' + id);
        return;
      }
      var card = e.target.closest('[data-open-unit]');
      if (card) go('#/unit/' + card.getAttribute('data-open-unit'));
    });
  }

  function bindUnit(view) {
    bindCommon(view);
    /* v1.6 : 업체별 개별 방문 주기 */
    var r0 = parseRoute();
    var xu = r0.name === 'unit' ? (unitById(r0.id) || {}).u : null;
    if (xu) {
      bindCycleChips(document.getElementById('cycChips'), document.getElementById('cycCustom'), function (n) {
        applySiteCycle(xu, n);
        render();
      });
      var cc = document.getElementById('cycCustom');
      if (cc) {
        var onC = function () {
          var n = parseInt(cc.value, 10);
          if (n >= 1 && n <= 365) { applySiteCycle(xu, n); render(); }
        };
        cc.addEventListener('input', onC);
        cc.addEventListener('change', onC);
      }
    }
    view.querySelectorAll('.tl-thumb').forEach(function (t) {
      t.addEventListener('click', function (e) {
        e.stopPropagation();
        openLightbox(t.getAttribute('data-visit'), Number(t.getAttribute('data-pi')));
      });
    });
    view.querySelectorAll('.tl-card').forEach(function (c) {
      c.addEventListener('click', function () { go('#/report/' + c.getAttribute('data-visit')); });
    });
  }

  function bindAllHistory(view) {
    bindCommon(view);
    var rb = document.getElementById('resetBtn');
    if (rb) rb.addEventListener('click', openConfirmReset);
  }

  function bindForm(view) {
    bindCommon(view);
    var body = view.querySelector('.ff-body');
    if (!body) return;
    syncFormUI();
    refreshPhotoGrid();

    var wc = document.getElementById('waterChips');
    if (wc) wc.addEventListener('click', function (e) {
      var b = e.target.closest('[data-water]');
      if (!b) return;
      form.water = Number(b.getAttribute('data-water'));
      syncFormUI();
    });
    var tc = document.getElementById('typeChips');
    if (tc) tc.addEventListener('click', function (e) {
      var b = e.target.closest('[data-work]');
      if (!b) return;
      var t = b.getAttribute('data-work');
      var i = form.work.indexOf(t);
      if (i >= 0) form.work.splice(i, 1); else form.work.push(t);
      syncFormUI();
    });
    var pc = document.getElementById('plugChips');
    if (pc) pc.addEventListener('click', function (e) {
      var b = e.target.closest('[data-plug]');
      if (!b) return;
      var p = b.getAttribute('data-plug');
      form.plug = form.plug === p ? null : p;
      syncFormUI();
    });
    var tr = document.getElementById('tireChips');
    if (tr) tr.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tire]');
      if (!b) return;
      var t = b.getAttribute('data-tire');
      form.tire = form.tire === t ? null : t;
      syncFormUI();
    });
    var gc = document.getElementById('greaseChips');
    if (gc) gc.addEventListener('click', function (e) {
      var b = e.target.closest('[data-grease]');
      if (!b) return;
      var g = b.getAttribute('data-grease');
      var i = form.grease.indexOf(g);
      if (i >= 0) form.grease.splice(i, 1); else form.grease.push(g);
      syncFormUI();
    });
    var sw = document.getElementById('dmgSwitch');
    if (sw) {
      var toggleDmg = function () {
        form.qrDamaged = !form.qrDamaged;
        sw.setAttribute('aria-checked', form.qrDamaged ? 'true' : 'false');
      };
      sw.addEventListener('click', toggleDmg);
      sw.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleDmg(); } });
    }
    var qc = document.getElementById('quickCopy');
    if (qc) qc.addEventListener('click', loadPrevVisit);
    var fb = document.getElementById('fBase');
    if (fb) fb.addEventListener('input', function () { form.base = fb.value; });
    var fl = document.getElementById('fLoad');
    if (fl) fl.addEventListener('input', function () { form.load = fl.value; });
    var fh = document.getElementById('fHours');
    if (fh) fh.addEventListener('input', function () { form.hours = fh.value; });
    var fm = document.getElementById('fMemo');
    if (fm) fm.addEventListener('input', function () { form.memo = fm.value; });
    body.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-eng]') : null;
      if (!b || !form.eng) return;
      form.eng[b.getAttribute('data-eng')] = b.getAttribute('data-val');
      syncFormUI();
    });
    var idt = document.getElementById('fInspectDate');
    if (idt) {
      var onInsp = function () { form.inspectDate = idt.value; syncFormUI(); };
      idt.addEventListener('input', onInsp);
      idt.addEventListener('change', onInsp);
    }

    var grid = document.getElementById('photoGrid');
    if (grid) {
      grid.addEventListener('change', function (e) {
        var inp = e.target.closest ? e.target.closest('input[data-slot-add]') : null;
        if (inp) handlePhotoPick(inp.getAttribute('data-slot-add'), inp);
      });
      grid.addEventListener('click', function (e) {
        var del = e.target.closest ? e.target.closest('[data-slot-del]') : null;
        if (del) {
          e.preventDefault(); e.stopPropagation();
          deleteSlotPhoto(del.getAttribute('data-slot-del'));
          return;
        }
        var v = e.target.closest ? e.target.closest('[data-slot-view]') : null;
        if (v) {
          var k = v.getAttribute('data-slot-view');
          var arr = form.photos[k];
          if (arr && arr.length) {
            var p = arr[arr.length - 1];
            openPendingPhoto(k, p);
          } else {
            var inp = grid.querySelector('input[data-slot-add="' + k + '"]');
            if (inp) inp.click();
          }
        }
      });
    }
    var sb = document.getElementById('saveBtn');
    if (sb) sb.addEventListener('click', saveVisit);
  }

  function openPendingPhoto(slotKey, ph) {
    var slot = slotDef(slotKey);
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="lightbox" id="lightbox"><button class="lb-close" aria-label="닫기">' + icon('i-plus') + '</button>' +
      '<img src="' + ph.dataUrl + '" alt="' + esc(slot.label) + '">' +
      '<div class="lb-cap">' + esc(slot.label) + ' · 저장 대기</div>' +
      '<div class="lb-sub">' + esc(fmtBytes(ph.orig) + ' → ' + fmtBytes(ph.bytes) + ' · ' + ph.w + '×' + ph.h + 'px') + '</div></div>';
    var lb = document.getElementById('lightbox');
    lb.addEventListener('click', function (e) {
      if (e.target === lb || (e.target.closest && e.target.closest('.lb-close'))) root.innerHTML = '';
    });
  }

  function bindReport(view) {
    bindCommon(view);
    view.querySelectorAll('.rp-photo').forEach(function (p) {
      p.addEventListener('click', function () { openLightbox(p.getAttribute('data-visit'), Number(p.getAttribute('data-pi'))); });
    });
    var r = parseRoute();
    var cp = document.getElementById('copyReport');
    if (cp) cp.addEventListener('click', function () {
      var v = null;
      for (var i = 0; i < state.visits.length; i++) if (state.visits[i].id === r.id) { v = state.visits[i]; break; }
      if (!v) return;
      copyText(reportText(v)).then(function (ok) {
        toast(ok ? '보고서 내용이 복사되었어요' : '복사가 막혀 있어요. 길게 눌러 직접 복사해 주세요');
      });
    });
    var pr = document.getElementById('printReport');
    if (pr) pr.addEventListener('click', function () { window.print(); });
  }

  function bindSheet(view) {
    bindCommon(view);
    view.querySelectorAll('[data-sheet-toggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-sheet-toggle');
        var cur = sheetIds().slice();
        var i = cur.indexOf(id);
        if (i >= 0) cur.splice(i, 1); else cur.push(id);
        ui.sheetSel = cur;
        render();
      });
    });
    view.querySelectorAll('[data-sheet-preset]').forEach(function (b) {
      b.addEventListener('click', function () {
        ui.sheetSel = b.getAttribute('data-sheet-preset') === 'all' ? state.units.map(function (u) { return u.id; }) : defaultSheetIds();
        render();
      });
    });
    var sp = document.getElementById('sheetPrint');
    if (sp) sp.addEventListener('click', function () { window.print(); });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* ---------------------------------------------------------------------
   * 12. 라우팅 · 초기화
   * ------------------------------------------------------------------- */
  function render() {
    var r = parseRoute();
    destroyMap();
    document.body.classList.toggle('print-report', r.name === 'report');
    document.body.classList.toggle('print-sheet', r.name === 'sheet');
    var view = document.getElementById('view');
    var html;
    if (r.name === 'units') html = viewUnits();
    else if (r.name === 'unit') html = viewUnit(r.id);
    else if (r.name === 'form') html = viewForm(r.id);
    else if (r.name === 'report') html = viewReport(r.id);
    else if (r.name === 'history') html = viewAllHistory();
    else if (r.name === 'sheet') html = viewSheet();
    else html = viewMap();
    view.innerHTML = html;
    view.scrollTop = 0;
    if (r.name === 'map') bindMap(view);
    else if (r.name === 'units') bindUnits(view);
    else if (r.name === 'unit') bindUnit(view);
    else if (r.name === 'form') bindForm(view);
    else if (r.name === 'report') bindReport(view);
    else if (r.name === 'history') bindAllHistory(view);
    else if (r.name === 'sheet') bindSheet(view);
    refreshCloudUi();
  }

  function onHashChange() {
    /* 앱이 아직 부팅 전(게이트 잠금 상태)이면 아무 것도 그리지 않는다 — 게이트 유지 */
    if (!publicMode && !appBooted) return;
    /* v1.6 : 공개 보고서 화면에서 다른 경로로 나가면 다시 직원 게이트로 잠근다 */
    if (publicMode) {
      var pr = parseRoute();
      if (pr.name !== 'report') {
        publicMode = false;
        publicVisitId = null;
        document.body.classList.remove('public-report');
        acShowGate(false);
        return;
      }
      if (pr.id !== publicVisitId) { startPublicReport(pr.id); return; }   /* 보고서 → 보고서 전환도 공개 경로로 */
    }
    var cur = routeKey();
    if (navStack.length >= 2 && navStack[navStack.length - 2] === cur) navStack.pop();
    else if (navStack[navStack.length - 1] !== cur) navStack.push(cur);
    render();
  }

  /* ---------------------------------------------------------------------
   * 13. v1.5 원격 접근 제어 — 공용 비밀번호 + 담당자 이름 (장기 오프라인 토큰)
   *  - 첫 실행: 공용 비밀번호 + 본인 이름 → RPC app_access_verify('forkcare','passcode')
   *    → localStorage['forkcare.access.v1'] 에 장기 토큰 저장 (비밀번호·해시는 기기에 저장하지 않음)
   *  - 인증 후 기간 동안은 오프라인에서도 바로 열린다.
   *  - 서버에 forkcare 설정 행이 아직 없으면(app_not_found/null) '원격 인증 설정 대기 중' + 재시도 버튼
   *  - 백그라운드 app_access_check 로 lock_all(긴급 잠금) · passcode_version(비번 변경) 반영
   * ------------------------------------------------------------------- */
  var AC_APP = 'forkcare';
  var AC_KEY = 'forkcare.access.v1';
  var AC_DEV_KEY = 'forkcare.device.v1';
  var AC_WORKER_KEY = 'forkcare.worker.v1';
  var AC_CFG_KEY = 'forkcare.access.cfg.v1';
  var acBusy = false;
  var acBgBusy = false;
  var appBooted = false;

  /* ── v1.6 : 고객 보고서 링크(#/report/…) 공개 열람 ─────────────────────
   *  · 인증 토큰이 없어도 #/report/{id} 는 비번 게이트 없이 그 1건의 읽기 전용 보고서만 렌더링
   *    (탭바·지도·장비 목록·설정·뒤로·복사 버튼 일절 없음 — 다른 데이터 노출 0)
   *  · 로컬에 없는 보고서는 실서버에서 찾는다: 서버 UUID 링크면 id=eq.{uuid},
   *    로컬 id 링크면 visits note 말미의 ' · ID {id}' 표시로 검색
   *  · 못 찾으면 "보고서를 찾을 수 없습니다" 안내만 표시 (게이트로 튀지 않음)
   *  · #/report/ 외의 모든 경로는 직원용 비번 게이트 그대로 유지
   * ------------------------------------------------------------------- */
  var publicMode = false;
  var publicVisitId = null;
  function publicNotFoundHTML() {
    return '<section class="screen screen-report"><header class="rp-top"><div class="rp-brand"><span class="brand-mark"><img src="./icon-192.png" alt=""></span><span>리프트체크 · 정기점검 완료보고서</span></div></header>' +
      '<div class="rp-body"><div class="pub-empty"><b>보고서를 찾을 수 없습니다</b>' +
      '<p>링크가 잘못되었거나 만료된 보고서입니다.<br>담당자에게 다시 공유를 요청해 주세요.</p></div></div></section>';
  }
  function pseudoUnitFromServer(site, eq) {
    return {
      id: eq && eq.code ? String(eq.code) : '장비',
      company: site && site.name ? site.name : '(업체 정보 없음)',
      reportModel: eq && eq.model ? eq.model : '지게차',
      plateNo: eq && eq.plate_no ? String(eq.plate_no) : null,
      inspectDate: eq && eq.inspection_date ? String(eq.inspection_date).slice(0, 10) : null
    };
  }
  function pseudoVisitFromServer(row) {
    var note = String(row.note || '');
    var eng = parseEngFromNote(note);
    var m = {
      id: row.id, unitId: row.equipment_id || '', at: kstFromIso(row.visited_at),
      water: row.water_l != null ? Number(row.water_l) : 0,
      work: eng ? ['정기점검'] : serverWorkFromNote(note),
      base: row.base_voltage != null ? Number(row.base_voltage) : null,
      load: row.load_voltage != null ? Number(row.load_voltage) : null,
      hours: eng ? eng.hours : parseHoursFromNote(note),
      tire: row.tire || null,
      grease: Array.isArray(row.grease) ? row.grease : String(row.grease || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
      plug: parsePlugFromNote(note),
      by: row.engineer || STAFF, note: note, memo: parseMemoFromNote(note), photos: []
    };
    if (eng) { m.eng = eng; m.inspectDate = parseInspectFromNote(note) || null; }
    return m;
  }
  function fetchPublicVisit(visitId) {
    var isUuid = isUUIDLike(visitId);
    var get = function (path) { return cloudJson(path).catch(function () { return null; }); };
    var visitP = isUuid
      ? get('/rest/v1/visits?id=eq.' + encodeURIComponent(visitId) + '&select=*').then(function (rows) { return rows && rows.length ? rows[0] : null; })
      : get('/rest/v1/visits?select=*&order=visited_at.desc&limit=2000').then(function (rows) {
        var hit = null;
        (rows || []).forEach(function (r) { if (!hit && String(r.note || '').indexOf('ID ' + visitId) >= 0) hit = r; });
        return hit;
      });
    return visitP.then(function (row) {
      if (!row) return null;
      return Promise.all([
        row.site_id ? get('/rest/v1/sites?id=eq.' + encodeURIComponent(row.site_id) + '&select=*') : Promise.resolve(null),
        row.equipment_id ? get('/rest/v1/equipment?id=eq.' + encodeURIComponent(row.equipment_id) + '&select=*') : Promise.resolve(null)
      ]).then(function (r) {
        var site = Array.isArray(r[0]) && r[0][0], eq = Array.isArray(r[1]) && r[1][0];
        return { visit: pseudoVisitFromServer(row), unit: pseudoUnitFromServer(site, eq) };
      });
    });
  }
  function isUUIDLike(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || '')); }
  function renderPublicReport(visitId, html) {
    if (!publicMode) return;
    var r = parseRoute();
    if (r.name !== 'report' || r.id !== visitId) return;   /* 이미 다른 화면으로 넘어갔으면 무시 */
    var view = document.getElementById('view');
    view.innerHTML = html;
    view.scrollTop = 0;
  }
  var publicHashBound = false;
  function startPublicReport(visitId) {
    publicMode = true;
    publicVisitId = visitId;
    if (!publicHashBound) {
      publicHashBound = true;
      window.addEventListener('hashchange', onHashChange);   /* 공개 화면에서도 주소 변경 감지 */
    }
    document.body.classList.add('public-report');
    var g = document.getElementById('fcGate'); if (g) g.hidden = true;
    var l = document.getElementById('fcLock'); if (l) l.hidden = true;
    var a = document.getElementById('app'); if (a) a.hidden = false;
    /* 1) 이 기기(직원 폰)에 기록이 있으면 그대로 렌더 */
    var v = null;
    if (!state) { try { state = loadState(); } catch (e) { state = null; } }
    if (state && Array.isArray(state.visits)) {
      for (var i = 0; i < state.visits.length; i++) if (state.visits[i].id === visitId) { v = state.visits[i]; break; }
      if (v) { var x = unitById(v.unitId); if (x) { renderPublicReport(visitId, reportBodyHTML(v, x.u, true)); return; } }
    }
    /* 2) 없으면(고객 기기) 실서버에서 그 1건만 찾는다 */
    var view = document.getElementById('view');
    view.innerHTML = '<div class="pub-loading">보고서를 불러오는 중…</div>';
    fetchPublicVisit(visitId).then(function (r) {
      renderPublicReport(visitId, r && r.visit && r.unit ? reportBodyHTML(r.visit, r.unit, true) : publicNotFoundHTML());
    }).catch(function () { renderPublicReport(visitId, publicNotFoundHTML()); });
  }

  function acBase() { return String(cloud.url || SB_DEFAULT.url).replace(/\/+$/, ''); }
  function acKeyVal() { return cloud.key || SB_DEFAULT.key; }
  function acNowSec() { return Math.floor(Date.now() / 1000); }
  function acDevice() {
    try {
      var d = localStorage.getItem(AC_DEV_KEY);
      if (!d) {
        var r = '';
        try { if (window.crypto && crypto.randomUUID) r = String(crypto.randomUUID()).replace(/-/g, '').slice(0, 8); } catch (e) {}
        if (!r) r = Math.random().toString(16).slice(2, 10);
        d = 'd-' + r;
        localStorage.setItem(AC_DEV_KEY, d);
      }
      return d;
    } catch (e) { return 'd-unknown'; }
  }
  function acLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(AC_KEY) || 'null');
      if (o && o.v === 1 && typeof o.expires_at === 'number') return o;
    } catch (e) {}
    return null;
  }
  function acSave(l) { try { localStorage.setItem(AC_KEY, JSON.stringify(l)); if (l && l.worker_name) localStorage.setItem(AC_WORKER_KEY, String(l.worker_name)); } catch (e) {} }
  function acSavedWorker() { try { return String(localStorage.getItem(AC_WORKER_KEY) || '').trim(); } catch (e) { return ''; } }
  function acClear() { try { localStorage.removeItem(AC_KEY); } catch (e) {} }
  function acCfg() { try { return JSON.parse(localStorage.getItem(AC_CFG_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function acCacheCfg(d) {
    if (!d) return;
    try {
      var cur = acCfg();
      if (typeof d.notice_msg === 'string') cur.notice_msg = d.notice_msg;
      else if (d.notice_msg === null) cur.notice_msg = '';
      localStorage.setItem(AC_CFG_KEY, JSON.stringify(cur));
    } catch (e) {}
  }
  function acRpc(name, body, timeoutMs) {
    var h = { apikey: acKeyVal(), 'Content-Type': 'application/json' };
    if (/^eyJ/.test(acKeyVal())) h.Authorization = 'Bearer ' + acKeyVal();
    var ctl = null, timer = null;
    try { if (window.AbortController) ctl = new AbortController(); } catch (e) {}
    var opts = { method: 'POST', headers: h, body: JSON.stringify(body || {}) };
    if (ctl) opts.signal = ctl.signal;
    if (timeoutMs) timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) {} }, timeoutMs);
    return fetch(acBase() + '/rest/v1/rpc/' + name, opts).then(function (r) {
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
  function acRpcState(res) {
    if (res.net) return 'network';
    if (res.status === 404) return 'not_ready';
    var c = res.data && res.data.code;
    if (c === 'PGRST202' || c === 'PGRST205' || c === '42P01' || c === '42883') return 'not_ready';
    if (!res.ok) return 'error';
    return 'ok';
  }
  function acBuildLic(d, method, name) {
    var st = Number(d && d.server_time) || acNowSec();
    var days = Number(d && d.valid_days) || 180;
    var prev = acLoad();
    var last = Math.max(acNowSec(), st, (prev && prev.last_seen_at) || 0);
    return {
      v: 1, granted_at: st, expires_at: st + days * 86400,
      passcode_version: Number(d && d.passcode_version) || 1,
      method: method, last_seen_at: last, device: acDevice(),
      worker_name: name || (prev && prev.worker_name) || ''
    };
  }
  function acNow(lic) { return Math.max(acNowSec(), (lic && lic.last_seen_at) || 0); }
  function acEl(id) { return document.getElementById(id); }
  function acBlocked() {
    var g = acEl('fcGate'), l = acEl('fcLock');
    return !!((g && !g.hidden) || (l && !l.hidden));
  }
  function acHideScreens() {
    var ids = ['fcGate', 'fcLock'];
    for (var i = 0; i < ids.length; i++) { var e = acEl(ids[i]); if (e) { e.hidden = true; e.setAttribute('aria-hidden', 'true'); } }
    document.documentElement.classList.remove('ac-lock');
    var app = acEl('app'); if (app) app.hidden = false;
  }
  function acShowScreen(id) {
    var ids = ['fcGate', 'fcLock'];
    for (var i = 0; i < ids.length; i++) { var e = acEl(ids[i]); if (e) { var on = (ids[i] === id); e.hidden = !on; e.setAttribute('aria-hidden', on ? 'false' : 'true'); } }
    document.documentElement.classList.add('ac-lock');
    var app = acEl('app'); if (app) app.hidden = true;
    var t = acEl('toast'); if (t) t.classList.remove('show');
  }
  function acSetMsg(id, text, info) {
    var m = acEl(id); if (!m) return;
    m.textContent = text || '';
    if (info === true) m.classList.add('info'); else m.classList.remove('info');
  }
  function acShake(id) { var row = acEl(id); if (!row) return; row.classList.remove('shake'); void row.offsetWidth; row.classList.add('shake'); }

  function acBuildNameField() {
    var row = acEl('fcGateNameRow'); if (!row) return;
    if (row.getAttribute('data-built') === '1') return;
    var list = (window.FORKCARE_STAFF_LIST && window.FORKCARE_STAFF_LIST.length) ? window.FORKCARE_STAFF_LIST : STAFF_LIST;
    var html = '';
    if (list && list.length) {
      html += '<select class="authin" id="fcGateNameSel" aria-label="담당자 이름 선택"><option value="">담당자 이름 선택</option>';
      for (var i = 0; i < list.length; i++) html += '<option value="' + esc(list[i]) + '">' + esc(list[i]) + '</option>';
      html += '<option value="__custom__">직접 입력</option></select>';
      html += '<input class="authin" id="fcGateNameCustom" type="text" maxlength="20" autocomplete="off" placeholder="담당자 이름 (직접 입력)" aria-label="담당자 이름" hidden>';
    } else {
      html += '<input class="authin" id="fcGateName" type="text" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="담당자 이름 (예: 홍길동)" aria-label="담당자 이름">';
    }
    row.innerHTML = html;
    row.setAttribute('data-built', '1');
    var sel = acEl('fcGateNameSel'), cus = acEl('fcGateNameCustom'), inp = acEl('fcGateName');
    function clearMsg() { var mm = acEl('fcGateMsg'); if (mm && mm.textContent) acSetMsg('fcGateMsg', ''); }
    if (sel && cus) sel.addEventListener('change', function () {
      clearMsg();
      var custom = sel.value === '__custom__';
      cus.hidden = !custom;
      if (custom) cus.focus();
    });
    function onEnter(e) { if (e.key === 'Enter') { e.preventDefault(); acGateSubmit(); } }
    if (inp) { inp.addEventListener('input', clearMsg); inp.addEventListener('keydown', onEnter); }
    if (cus) { cus.addEventListener('input', clearMsg); cus.addEventListener('keydown', onEnter); }
  }
  function acGateName() {
    var sel = acEl('fcGateNameSel');
    if (sel) {
      if (sel.value === '__custom__') return String((acEl('fcGateNameCustom') || {}).value || '').trim();
      return String(sel.value || '').trim();
    }
    var inp = acEl('fcGateName');
    return String((inp && inp.value) || '').trim();
  }
  function acResetNameField(name) {
    var inp = acEl('fcGateName'); if (inp) inp.value = name || '';
    var sel = acEl('fcGateNameSel');
    var cus = acEl('fcGateNameCustom');
    if (cus) { cus.value = ''; cus.hidden = true; }
    if (sel) {
      sel.value = '';
      if (name) {
        var opt = null;
        for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === name) opt = sel.options[i];
        if (opt) sel.value = name;
        else { sel.value = '__custom__'; if (cus) { cus.hidden = false; cus.value = name; } }
      }
    }
  }
  function acGatePending(on) {
    var w = acEl('fcGateWait'); if (w) w.hidden = !on;
    var body = acEl('fcGateBody'); if (body) body.hidden = !!on;
    if (on) {
      var wt = acEl('fcGateWaitTxt');
      if (wt) wt.textContent = '관리자가 서버 설정(SQL)을 완료하면 인증할 수 있습니다 · ' + nowTimeKST();
      acSetMsg('fcGateMsg', '');
    }
  }
  function acShowGate(expired) {
    acShowScreen('fcGate');
    acBuildNameField();
    var prev = acLoad();
    var pin = acEl('fcGatePass'); if (pin) pin.value = '';
    acResetNameField((prev && prev.worker_name) ? prev.worker_name : acSavedWorker());
    acGatePending(false);
    var b = acEl('fcGateGo'); if (b) { b.disabled = false; b.textContent = '인증'; }
    var ttl = acEl('fcGateTitle'); if (ttl) ttl.textContent = expired ? '사용 기한이 만료되었습니다' : '사용 권한 인증';
    var txt = acEl('fcGateText');
    if (txt) txt.innerHTML = expired
      ? '사용 기한이 지났습니다<br><b>공용 비밀번호를 다시 입력해 주세요</b>'
      : '공용 비밀번호와 담당자 이름을 입력해 주세요';
    acSetMsg('fcGateMsg', '');
    acProbeConfig();
  }
  function acProbeConfig() {
    acRpc('app_access_check', { p_app_id: AC_APP }, 6000).then(function (res) {
      var st = acRpcState(res);
      if (st === 'not_ready') { acGatePending(true); return; }
      if (st !== 'ok') return;                    /* 네트워크 오류면 입력 폼을 그대로 둔다 */
      if (!res.data) { acGatePending(true); return; }   /* forkcare 설정 행 없음 → 설정 대기 */
      acGatePending(false);                        /* 행이 생겼으면 입력 폼으로 전환 */
      if (res.data.lock_all === true) {
        var lic = acLoad();
        if (!lic || lic.method !== 'admin') acShowLock(res.data);
      }
    });
  }
  function acGateSubmit() {
    if (acBusy) return;
    var pin = acEl('fcGatePass');
    var pass = String((pin && pin.value) || '').trim();
    if (!pass) { acSetMsg('fcGateMsg', '공용 비밀번호를 입력해 주세요.'); if (pin) pin.focus(); return; }
    var name = acGateName();
    if (!name) { acSetMsg('fcGateMsg', '담당자 이름을 입력해 주세요.'); var nf = acEl('fcGateName') || acEl('fcGateNameSel'); if (nf) nf.focus(); return; }
    if (name.length > 20) { acSetMsg('fcGateMsg', '담당자 이름은 20자 이내로 입력해 주세요.'); return; }
    acBusy = true;
    var b = acEl('fcGateGo'); if (b) { b.disabled = true; b.textContent = '확인 중'; }
    acSetMsg('fcGateMsg', '', true);
    acRpc('app_access_verify', { p_app_id: AC_APP, p_kind: 'passcode', p_code: pass, p_device: acDevice() }, 10000).then(function (res) {
      acBusy = false; if (b) { b.disabled = false; b.textContent = '인증'; }
      var st = acRpcState(res);
      if (st === 'network') { acSetMsg('fcGateMsg', '네트워크 연결을 확인해 주세요. 첫 인증은 인터넷 연결이 필요합니다.'); return; }
      if (st === 'not_ready') { acGatePending(true); return; }
      if (st !== 'ok') { acSetMsg('fcGateMsg', '서버 응답 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      if (d.ok === true) {
        acCacheCfg(d);
        acSave(acBuildLic(d, 'passcode', name));
        if (pin) pin.value = '';
        if (d.lock_all === true) { acShowLock(d); return; }
        acGranted();
        return;
      }
      if (d.error === 'too_many_attempts') acSetMsg('fcGateMsg', '시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.');
      else if (d.error === 'app_not_found' || d.error === 'bad_kind') acGatePending(true);
      else { acSetMsg('fcGateMsg', '공용 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'); acShake('fcGateBody'); if (pin) { pin.value = ''; pin.focus(); } }
    });
  }
  function acGranted() {
    acHideScreens();
    applyWorkerName();
    startApp();
  }
  function acShowLock(d) {
    acShowScreen('fcLock');
    var nm = (d && typeof d.notice_msg === 'string' && d.notice_msg) ? d.notice_msg : '일시적으로 사용이 중지되었습니다';
    var t = acEl('fcLockTitle'); if (t) t.textContent = nm;
    var inp = acEl('fcLockCode'); if (inp) inp.value = '';
    acSetMsg('fcLockMsg', '');
    var b = acEl('fcLockGo'); if (b) { b.disabled = false; b.textContent = '해제'; }
    var rb = acEl('fcLockRetry'); if (rb) { rb.disabled = false; rb.textContent = '다시 확인'; }
  }
  function acLockSubmit() {
    if (acBusy) return;
    var inp = acEl('fcLockCode');
    var code = String((inp && inp.value) || '').trim();
    if (!code) { acSetMsg('fcLockMsg', '관리자 비밀번호를 입력해 주세요.'); return; }
    acBusy = true;
    var b = acEl('fcLockGo'); if (b) { b.disabled = true; b.textContent = '확인 중'; }
    acSetMsg('fcLockMsg', '', true);
    acRpc('app_access_verify', { p_app_id: AC_APP, p_kind: 'admin', p_code: code, p_device: acDevice() }, 10000).then(function (res) {
      acBusy = false; if (b) { b.disabled = false; b.textContent = '해제'; }
      var st = acRpcState(res);
      if (st === 'network') { acSetMsg('fcLockMsg', '관리자 인증은 인터넷 연결이 필요합니다.'); return; }
      if (st === 'not_ready') { acSetMsg('fcLockMsg', '원격 인증 설정 대기 중'); return; }
      if (st !== 'ok') { acSetMsg('fcLockMsg', '서버 응답 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      if (d.ok === true) {
        acCacheCfg(d);
        acSave(acBuildLic(d, 'admin', ''));
        if (inp) inp.value = '';
        if (d.lock_all === true) { acShowLock(d); return; }
        acGranted();
        return;
      }
      if (d.error === 'too_many_attempts') acSetMsg('fcLockMsg', '시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.');
      else if (d.error === 'app_not_found' || d.error === 'bad_kind') acSetMsg('fcLockMsg', '원격 인증 설정 대기 중');
      else { acSetMsg('fcLockMsg', '관리자 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'); acShake('fcLockPinRow'); if (inp) { inp.value = ''; inp.focus(); } }
    });
  }
  function acLockRetry() {
    var rb = acEl('fcLockRetry'); if (rb) { rb.disabled = true; rb.textContent = '확인 중'; }
    acSetMsg('fcLockMsg', '', true);
    acRpc('app_access_check', { p_app_id: AC_APP }, 6000).then(function (res) {
      if (rb) { rb.disabled = false; rb.textContent = '다시 확인'; }
      var st = acRpcState(res);
      if (st === 'network') { acSetMsg('fcLockMsg', '네트워크 연결을 확인해 주세요.'); return; }
      if (st === 'not_ready') { acSetMsg('fcLockMsg', '원격 인증 설정 대기 중'); return; }
      if (st !== 'ok') { acSetMsg('fcLockMsg', '서버 응답 오류입니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      acCacheCfg(d);
      if (d.lock_all === true) {
        var t = acEl('fcLockTitle'); if (t && d.notice_msg) t.textContent = d.notice_msg;
        acSetMsg('fcLockMsg', '아직 잠금 상태입니다.', true); return;
      }
      var lic = acLoad();
      if (!lic) { acShowGate(false); return; }
      var now = acNow(lic);
      if (now >= lic.expires_at) { acShowGate(true); return; }
      if (typeof d.passcode_version === 'number' && d.passcode_version > (lic.passcode_version || 0) && lic.method !== 'admin') { acClear(); acShowGate(false); return; }
      lic.last_seen_at = Math.max(lic.last_seen_at || 0, now, Number(d.server_time) || 0);
      acSave(lic);
      acGranted();
    });
  }
  function acBgCheck(lic) {
    if (!lic || acBgBusy || acBlocked()) return;
    if (navigator.onLine === false) return;
    acBgBusy = true;
    acRpc('app_access_check', { p_app_id: AC_APP }, 4000).then(function (res) {
      acBgBusy = false;
      if (acRpcState(res) !== 'ok' || acBlocked()) return;
      var cur = acLoad(); if (!cur) return;
      var d = res.data || {};
      cur.last_seen_at = Math.max(cur.last_seen_at || 0, acNowSec(), Number(d.server_time) || 0);
      acCacheCfg(d);
      acSave(cur);
      if (d.lock_all === true && cur.method !== 'admin') { acShowLock(d); return; }
      if (typeof d.passcode_version === 'number' && d.passcode_version > (cur.passcode_version || 0) && cur.method !== 'admin') {
        acClear(); acShowGate(false); return;
      }
    });
  }
  function acResume() {
    if (document.hidden) return;
    var lic = acLoad();
    if (!lic) { if (!acBlocked()) acShowGate(false); return; }
    var now = acNow(lic);
    if (now >= lic.expires_at) { var g = acEl('fcGate'); if (!(g && !g.hidden)) acShowGate(true); return; }
    if (acBlocked()) return;
    if (lic.last_seen_at !== now) { lic.last_seen_at = now; acSave(lic); }
    acBgCheck(lic);
  }
  function acBindUi() {
    var p = acEl('fcGatePass'), g = acEl('fcGateGo'), r = acEl('fcGateRetry');
    if (p) {
      p.addEventListener('input', function () { if (acEl('fcGateMsg').textContent) acSetMsg('fcGateMsg', ''); });
      p.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); acGateSubmit(); } });
    }
    if (g) g.addEventListener('click', function (e) { e.preventDefault(); acGateSubmit(); });
    if (r) r.addEventListener('click', function (e) { e.preventDefault(); acProbeConfig(); });
    var l1 = acEl('fcLockCode'), lgo = acEl('fcLockGo'), lr = acEl('fcLockRetry');
    if (l1) {
      l1.addEventListener('input', function () { if (acEl('fcLockMsg').textContent) acSetMsg('fcLockMsg', ''); });
      l1.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); acLockSubmit(); } });
    }
    if (lgo) lgo.addEventListener('click', function (e) { e.preventDefault(); acLockSubmit(); });
    if (lr) lr.addEventListener('click', function (e) { e.preventDefault(); acLockRetry(); });
  }
  function applyWorkerName() {
    var lic = acLoad();
    var nm = (lic && lic.worker_name) ? String(lic.worker_name).trim() : acSavedWorker();
    if (nm) STAFF = nm;
  }

  function startApp() {
    if (appBooted) return; appBooted = true;
    state = loadState();
    applyWorkerName();
    if (cloudOn()) { cloudState.status = 'connecting'; cloudState.conn = 'syncing'; }
    window.addEventListener('online', function () {
      if (!cloudOn()) return;
      if (cloudPending.length && !cloudState.busy) cloudFlushQueue();
      if (cloudState.conn !== 'ok' && !cloudState.busy) cloudSyncNow(true);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && cloudOn() && cloudState.conn !== 'ok' && !cloudState.busy) cloudSyncNow(true);
    });
    // 실서버 연결이 끊폴거나 미전송 큐가 남아 있으면 15초마다 다시 시도한다
    setInterval(function () {
      if (!cloudOn() || cloudState.busy) return;
      if (cloudState.conn !== 'ok') cloudSyncNow(true);
      else if (cloudPending.length) cloudFlushQueue();
      else if (cycleSyncState().pending) retryPendingSiteCycles();   /* v1.6 : 주기 SQL 대기 건 주기 재시도 */
    }, 15000);
    navStack = [routeKey()];
    window.addEventListener('hashchange', onHashChange);
    // 방어: 앱 안에서 route 이름이 아닌 해시(#u=...)로 들어오면 지도로 보낸다
    render();
    // 기본 내장 실서버에서 sites·equipment·visits를 바로 읽어온다 (응답 코드 확인 후 LIVE 표시)
    if (cloudOn()) setTimeout(function () { cloudSyncNow(true); }, 30);
    // IndexedDB에 저장된 압축 사진을 메모리 캐시로 올린 뒤 다시 그린다 (실패 시 짧게 재시도)
    (function restorePhotos(attempt) {
      idbGetAll().then(function (list) {
        if (list && list.length) {
          list.forEach(function (p) { photoCache[p.id] = p; });
          render();
        } else if (attempt < 2) {
          setTimeout(function () { restorePhotos(attempt + 1); }, 350);
        }
      }).catch(function () {
        if (attempt < 2) setTimeout(function () { restorePhotos(attempt + 1); }, 350);
      });
    })(0);
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
      });
    }
  }

  /* ── v1.7 : TV 관제판 버튼 — 절대 URL · APK(네이티브)에서는 폰 기본 브라우저로 열기 ──
   *  - 웹 PWA : <a href="…/forkcare/tv/" target="_blank"> 기본 동작(새 탭)
   *  - APK(Capacitor WebView) : 상대경로 ./tv/ 는 https://localhost/tv/ 로 풀려 웹뷰 안에서 열리려다 실패했다.
   *      1) MainActivity @JavascriptInterface ForkCareNative.openExternal(url) → Intent.ACTION_VIEW (기본 브라우저)
   *      2) 없으면 window.open(url, '_system') → 안 되면 location.href = url
   *         → Capacitor BridgeWebViewClient.shouldOverrideUrlLoading → Bridge.launchIntent
   *           (appUrl https://localhost 와 다른 호스트 → Intent.ACTION_VIEW 로 시스템 브라우저 열림) */
  function tvIsNative() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }
  function openTvDashboard(e) {
    if (!tvIsNative()) return false;                 /* 웹: 기본 새 탭 링크 */
    if (e && e.preventDefault) { e.preventDefault(); e.stopPropagation(); }
    try {
      if (window.ForkCareNative && typeof window.ForkCareNative.openExternal === 'function') {
        window.ForkCareNative.openExternal(TV_URL);
        return true;
      }
    } catch (err) {}
    try {
      var w = window.open(TV_URL, '_system');
      if (w) return true;
    } catch (err2) {}
    location.href = TV_URL;                          /* shouldOverrideUrlLoading → 외부 브라우저 */
    return true;
  }
  function onDocClickTv(e) {
    var t = e.target;
    var a = (t && t.closest) ? t.closest('#tvOpenBtn, #openTvFromSet') : null;
    if (a) openTvDashboard(e);
  }

  function init() {
    loadCloudCfg(); loadCloudPending(); loadCloudCatalog();
    acBindUi();
    document.addEventListener('click', onDocClickTv, true);   /* v1.7 : TV 관제판 버튼 (APK에서 외부 브라우저) */
    document.addEventListener('visibilitychange', acResume);
    setInterval(function () {
      var l = acLoad();
      if (l && !acBlocked()) acBgCheck(l);
    }, 60000);
    /* v1.5: 인증 전에는 앱 화면을 그리지 않는다 (게이트 → 장기 토큰 → 앱) */
    var lic = acLoad();
    /* v1.6: 인증 토큰이 없어도 #/report/{id} 는 공개 열람 — 게이트 없이 그 1건만 */
    var bootRoute = parseRoute();
    if (bootRoute.name === 'report' && !lic) { startPublicReport(bootRoute.id); return; }
    if (lic) {
      var now = acNow(lic);
      if (now >= lic.expires_at) { acShowGate(true); return; }
      acHideScreens();
      startApp();
      acBgCheck(lic);
    } else {
      acShowGate(false);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // 테스트용 훅 (콘솔·검증 스크립트에서 상태를 읽을 수 있게)
  window.__forkcare = {
    version: '1.8.0',
    tvUrl: TV_URL,
    getAccess: function () {
      var lic = acLoad();
      return {
        gated: acBlocked(), hasLic: !!lic, worker: STAFF,
        workerName: lic ? lic.worker_name : '', expires_at: lic ? lic.expires_at : null,
        method: lic ? lic.method : null, passcode_version: lic ? lic.passcode_version : null,
        device: acDevice(), staffList: STAFF_LIST.slice()
      };
    },
    getState: function () { return state; },
    getPhotoCache: function () { return photoCache; },
    getCloud: function () {
      return {
        url: cloud.url, connected: cloudOn(), mode: cloud.mode, status: cloudState.status, msg: cloudState.msg,
        conn: cloudState.conn, http: cloudState.http, lastOkAt: cloudState.lastOkAt, err: cloudState.err, server: cloudState.server,
        badge: cloudBadgeInfo(),
        pending: cloudPending.slice(), busy: cloudState.busy,
        catalog: cloudCatalog ? { sites: cloudCatalog.sites.length, equipment: cloudCatalog.equipment.length } : null,
        channel: CH_NAME
      };
    },
    openSettings: openSettingsModal,
    cloudSync: cloudSyncNow,
    cloudFlush: cloudFlushQueue,
    getIDBError: function () { return idbLastError ? String(idbLastError.name || idbLastError.message || idbLastError) : null; },
    todayISO: todayISO,
    counts: counts,
    unitPower: unitPower,
    inspStatus: inspStatus,
    getCycle: function () { return { global: globalCycle(), sites: siteCycleMap(), sync: cycleSyncState() }; },
    setGlobalCycle: function (n) { if (setGlobalCycle(n)) render(); return globalCycle(); },
    setSiteCycle: function (unitId, n) { var x = unitById(unitId); if (x) { applySiteCycle(x.u, n); render(); } return x ? cycleForUnit(x.u) : null; },
    cycleForUnit: cycleForUnit,
    getUnit: function (id) { var x = unitById(id); return x ? x.u : null; },
    unitInfo: function (id) { var x = unitById(id); return x ? x.info : null; },
    qrSvg: qrSvg,
    render: render,
    getMapInfo: function () {
      if (!mapCtx.map) return null;
      var c = mapCtx.map.getCenter();
      var tiles = document.querySelectorAll('img.leaflet-tile');
      var loaded = 0;
      for (var i = 0; i < tiles.length; i++) if (tiles[i].complete && tiles[i].naturalWidth > 0) loaded++;
      return {
        zoom: mapCtx.map.getZoom(), lat: c.lat, lng: c.lng,
        markers: Object.keys(mapCtx.markers).length,
        tiles: tiles.length, tilesLoaded: loaded,
        sel: ui.mapSel, filter: ui.mapFilter,
        dragging: mapCtx.map.dragging ? mapCtx.map.dragging.enabled() : false,
        touchZoom: mapCtx.map.touchZoom ? mapCtx.map.touchZoom.enabled() : false,
        tileUrl: mapCtx.tiles ? mapCtx.tiles._url : ''
      };
    },
    map: function () { return mapCtx.map; }
  };
})();
