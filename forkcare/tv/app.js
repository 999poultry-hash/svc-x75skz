/* =========================================================================
 * 포크케어 (ForkCare) — 실시간 TV 웹 관제판  (svc-x75skz/forkcare/tv/)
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
  var CYCLE_DAYS = 30;                      // 정기 방문 주기(일)
  var LOAD_CYCLE = 56;                      // 2달 주기 부하전압 점검(일)
  var BILL_PER_UNIT = 20000;                // 대당 월 청구(가상 샘플 기준)
  var STAFF = '김기사';
  var KST_OFF = 9 * 3600 * 1000;
  var DAY_MS = 86400000;
  var TAB_ID = 't-' + Math.random().toString(36).slice(2, 8);

  var DISTRICTS = [
    { key: 'daegu',      name: '대구 성서·달서', ax: 330, ay: 612 },
    { key: 'gumi',       name: '구미',          ax: 210, ay: 470 },
    { key: 'gyeongsan',  name: '경산 진량',      ax: 505, ay: 590 },
    { key: 'waegwan',    name: '왜관',           ax: 225, ay: 560 },
    { key: 'pohang',     name: '포항',           ax: 700, ay: 490 },
    { key: 'yeongcheon', name: '영천',           ax: 548, ay: 512 },
    { key: 'gimcheon',   name: '김천',           ax: 105, ay: 440 },
    { key: 'andong',     name: '안동',           ax: 432, ay: 252 }
  ];
  var DIST_BY_KEY = {};
  DISTRICTS.forEach(function (d) { DIST_BY_KEY[d.key] = d; });

  var MODELS = ['도요타 8FBR15', '니찌유 FBR15', '두산 BR20S', '스미토모 1.5t', '클라크 C25', '도요타 7FBRS15', '니찌유 FBR18'];
  var GREASE_SETS = [
    ['구동부', '엑슬'],
    ['구동부', '엑슬', '마스트'],
    ['엑슬', '마스트'],
    ['구동부', '엑슬', '마스트', '사이드쉬프트']
  ];
  var WATERS = [5, 5, 10, 5, 20, 5, 5, 10, 5, 15];
  var TODAY_WATERS = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 10, 10, 20, 20, 20]; // 18곳 합 145L = 29통
  var CIRCLED = ['①', '②', '③', '④', '⑤'];

  /* ─────────────── 가상 샘플 (실제 업체·개인정보 없음) ─────────────── */
  /* 대수 합 320대 · 34개 업체 · 8개 구역 (전부 가상 이름/가상 연락처) */
  var SEED_DEFS = [
    /* ── 대표 핀 9곳 (지도에 큰 핀 + 라벨) ── */
    { id: 'F-01', name: '김천물류', d: 'gimcheon',   units: 8,  daysAgo: 9,  x: 95,  y: 438, primary: true, lx: -85, ly: -86, stale: 2, phone: '054-000-0001', addr: '경북 김천시 공단로 00 (가상)', memo: '증류수 5L 정기 보충 · 30일 주기' },
    { id: 'F-02', name: '구미정밀', d: 'gumi',       units: 14, daysAgo: 22, x: 195, y: 470, primary: true, lx: -41, ly: -86, stale: 3, phone: '054-000-0002', addr: '경북 구미시 1공단로 00 (가상)', memo: '2달 주기 점검(부하전압) 진행 중' },
    { id: 'F-03', name: '왜관정밀', d: 'waegwan',    units: 2,  daysAgo: 64, x: 215, y: 548, primary: true, lx: -207, ly: 10, stale: 0, route: 1, phone: '054-000-0003', addr: '경북 칠곡군 왜관읍 공단로 00 (가상)', memo: '30일 주기 34일 초과 · 오늘 1순위' },
    { id: 'F-04', name: '칠곡냉동', d: 'waegwan',    units: 6,  daysAgo: 37, x: 332, y: 428, primary: true, lx: 36,  ly: -26, stale: 0, route: 2, phone: '054-000-0004', addr: '경북 칠곡군 왜관읍 냉동로 00 (가상)', memo: '부하전압 46.8V · 배터리 주의' },
    { id: 'F-05', name: '성서물류', d: 'daegu',      units: 18, daysAgo: 5,  x: 352, y: 612, primary: true, lx: -70, ly: 38, stale: 2, phone: '053-000-0005', addr: '대구 달서구 성서공단로 00 (가상)', memo: '성서공단 대형 창고 · 18대' },
    { id: 'F-06', name: '경산푸드', d: 'gyeongsan',  units: 12, daysAgo: 14, x: 498, y: 588, primary: true, lx: -20, ly: 36, stale: 2, phone: '053-000-0006', addr: '경북 경산시 진량읍 공단로 00 (가상)', memo: '식품 냉장 창고 · 월 2회' },
    { id: 'F-07', name: '영천제지', d: 'yeongcheon', units: 9,  daysAgo: 27, x: 548, y: 512, primary: true, lx: -30, ly: -86, stale: 2, phone: '054-000-0007', addr: '경북 영천시 공단로 00 (가상)', memo: '부하전압 46.4V · 배터리 주의' },
    { id: 'F-08', name: '포항스틸', d: 'pohang',     units: 12, daysAgo: 26, x: 708, y: 492, primary: true, lx: -68, ly: 38, stale: 5, phone: '054-000-0008', addr: '경북 포항시 철강공단로 00 (가상)', memo: '대형 3톤 포함 · 중량물' },
    { id: 'F-09', name: '안동농산', d: 'andong',     units: 5,  daysAgo: 41, x: 432, y: 252, primary: true, lx: 38,  ly: -26, stale: 0, route: 3, phone: '054-000-0009', addr: '경북 안동시 농공단지로 00 (가상)', memo: '2달 주기 점검 미완 · 30일 주기 11일 초과' },

    /* ── 그 외 업체 25곳 (작은 핀, 클릭 시 동일 드로어) ── */
    { id: 'F-10', name: '다사금속',  d: 'daegu',      units: 12, daysAgo: 0,  x: 296, y: 540, stale: 0, phone: '053-000-0010', addr: '대구 달성군 다사읍 문산공단 00 (가상)', memo: '증류수 5L · 부하전압 정상' },
    { id: 'F-11', name: '성서포장',  d: 'daegu',      units: 10, daysAgo: 0,  x: 425, y: 600, stale: 2, phone: '053-000-0011', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-12', name: '달서기계',  d: 'daegu',      units: 14, daysAgo: 0,  x: 388, y: 646, stale: 1, phone: '053-000-0012', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-13', name: '월배물류',  d: 'daegu',      units: 14, daysAgo: 0,  x: 205, y: 606, stale: 1, phone: '053-000-0013', addr: '대구 달서구 월배로 00 (가상)', memo: '' },
    { id: 'F-14', name: '죽전금속',  d: 'daegu',      units: 12, daysAgo: 0,  x: 446, y: 548, stale: 1, phone: '053-000-0014', addr: '대구 달서구 죽전로 00 (가상)', memo: '' },
    { id: 'F-15', name: '화원정밀',  d: 'daegu',      units: 10, daysAgo: 0,  x: 256, y: 642, stale: 1, phone: '053-000-0015', addr: '대구 달성군 화원읍 00 (가상)', memo: '' },
    { id: 'F-16', name: '대구신소재', d: 'daegu',     units: 12, daysAgo: 19, x: 390, y: 568, stale: 1, phone: '053-000-0016', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-17', name: '성주물류',  d: 'daegu',      units: 12, daysAgo: 24, x: 350, y: 540, stale: 0, phone: '053-000-0017', addr: '대구 달서구 성서공단로 00 (가상)', memo: '' },
    { id: 'F-18', name: '구미산업',  d: 'gumi',       units: 10, daysAgo: 0,  x: 130, y: 505, stale: 2, phone: '054-000-0018', addr: '경북 구미시 2공단로 00 (가상)', memo: '' },
    { id: 'F-19', name: '구미정공',  d: 'gumi',       units: 8,  daysAgo: 0,  x: 265, y: 475, stale: 2, phone: '054-000-0019', addr: '경북 구미시 1공단로 00 (가상)', memo: '' },
    { id: 'F-20', name: '금오금속',  d: 'gumi',       units: 8,  daysAgo: 16, x: 128, y: 430, stale: 1, phone: '054-000-0020', addr: '경북 구미시 3공단로 00 (가상)', memo: '' },
    { id: 'F-21', name: '구미전자',  d: 'gumi',       units: 6,  daysAgo: 0,  x: 112, y: 550, stale: 1, phone: '054-000-0021', addr: '경북 구미시 4공단로 00 (가상)', memo: '' },
    { id: 'F-22', name: '경산물류',  d: 'gyeongsan',  units: 8,  daysAgo: 29, x: 560, y: 600, stale: 0, planToday: true, phone: '053-000-0022', addr: '경북 경산시 진량읍 공단로 00 (가상)', memo: '오늘 남은 4곳 중 1곳 (예정)' },
    { id: 'F-23', name: '진량산업',  d: 'gyeongsan',  units: 8,  daysAgo: 0,  x: 590, y: 560, stale: 2, phone: '053-000-0023', addr: '경북 경산시 진량읍 00 (가상)', memo: '' },
    { id: 'F-24', name: '압량기계',  d: 'gyeongsan',  units: 6,  daysAgo: 0,  x: 450, y: 655, stale: 1, phone: '053-000-0024', addr: '경북 경산시 압량읍 00 (가상)', memo: '' },
    { id: 'F-25', name: '경산금속',  d: 'gyeongsan',  units: 6,  daysAgo: 0,  x: 630, y: 600, stale: 1, phone: '053-000-0025', addr: '경북 경산시 진량읍 00 (가상)', memo: '' },
    { id: 'F-26', name: '칠곡산업',  d: 'waegwan',    units: 14, daysAgo: 0,  x: 170, y: 592, stale: 1, phone: '054-000-0026', addr: '경북 칠곡군 왜관읍 00 (가상)', memo: '' },
    { id: 'F-27', name: '북삼포장',  d: 'waegwan',    units: 12, daysAgo: 0,  x: 262, y: 590, stale: 0, phone: '054-000-0027', addr: '경북 칠곡군 북삼읍 00 (가상)', memo: '' },
    { id: 'F-28', name: '포항제강',  d: 'pohang',     units: 7,  daysAgo: 0,  x: 682, y: 428, stale: 2, phone: '054-000-0028', addr: '경북 포항시 철강공단로 00 (가상)', memo: '' },
    { id: 'F-29', name: '영일금속',  d: 'pohang',     units: 6,  daysAgo: 0,  x: 650, y: 610, stale: 2, phone: '054-000-0029', addr: '경북 포항시 남구 00 (가상)', memo: '' },
    { id: 'F-30', name: '포항금속',  d: 'pohang',     units: 5,  daysAgo: 0,  x: 665, y: 390, stale: 2, phone: '054-000-0030', addr: '경북 포항시 북구 00 (가상)', memo: '' },
    { id: 'F-31', name: '영천기계',  d: 'yeongcheon', units: 9,  daysAgo: 7,  x: 620, y: 520, stale: 1, phone: '054-000-0031', addr: '경북 영천시 공단로 00 (가상)', memo: '' },
    { id: 'F-32', name: '청통물류',  d: 'yeongcheon', units: 8,  daysAgo: 0,  x: 480, y: 520, stale: 1, phone: '054-000-0032', addr: '경북 영천시 청통면 00 (가상)', memo: '' },
    { id: 'F-33', name: '김천산업',  d: 'gimcheon',   units: 10, daysAgo: 3,  x: 62,  y: 486, stale: 1, phone: '054-000-0033', addr: '경북 김천시 공단로 00 (가상)', memo: '' },
    { id: 'F-34', name: '안동산업',  d: 'andong',     units: 7,  daysAgo: 12, x: 390, y: 200, stale: 0, phone: '054-000-0034', addr: '경북 안동시 농공단지로 00 (가상)', memo: '' }
  ];
  /* 오늘 방문 계획(22곳) = 오늘 완료 18곳(F-10~F-15, F-18, F-19, F-21, F-23~F-30, F-32) + 남은 4곳(F-03, F-04, F-09, F-22) */
  var PLAN_REMAIN = { 'F-03': 1, 'F-04': 1, 'F-09': 1, 'F-22': 1 };

  /* 사이트 최저 부하전압 지정 (배터리 주의 2건: F-04 46.8V · F-07 46.4V) */
  var MIN_LOAD_OVERRIDE = { 'F-04': 46.8, 'F-07': 46.4, 'F-10': 48.2 };
  /* 2달 주기 점검 대기 14대 배정: [사이트id, 호기idx, 잔여일] (음수=기한 초과) */
  var PENDING = {
    'F-02': { 1: 2, 4: 6, 7: -3 },
    'F-04': { 0: 0 },
    'F-03': { 0: 5 },
    'F-09': { 1: 8 },
    'F-05': { 2: 3, 6: 10 },
    'F-06': { 1: 11 },
    'F-07': { 0: 7 },
    'F-08': { 3: 12, 8: -1 },
    'F-01': { 0: 13 },
    'F-10': { 0: 14 }
  };

  /* ─────────────── DOM ─────────────── */
  function $(id) { return document.getElementById(id); }
  var stage, el = {};
  var state = null, cfg = { url: '', key: '', enabled: false };
  var bc = null;
  var ui = { drawerSiteId: null, modalOpen: false };
  var rtPollTimer = null, rtSyncBusy = false, rtSyncTimer = null, sbClient = null, rtMode = '';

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
      ['daegu', ['성서', '달서', '달성', '다사', '대구']],
      ['gumi', ['구미']],
      ['gyeongsan', ['경산', '진량']],
      ['waegwan', ['왜관', '칠곡']],
      ['pohang', ['포항']],
      ['yeongcheon', ['영천']],
      ['gimcheon', ['김천']],
      ['andong', ['안동']]
    ];
    for (var i = 0; i < rules.length; i++) {
      for (var j = 0; j < rules[i][1].length; j++) if (t.indexOf(rules[i][1][j]) >= 0) return rules[i][0];
    }
    return null;
  }
  function projectLatLng(lat, lng) {
    // 스타일화된 지도(대구 ~330,600 · 안동 ~432,252 · 포항 ~708,492)에 맞춘 근사 선형 투영
    var x = 95 + (lng - 128.1) * 500;
    var y = 600 + (35.82 - lat) * 464;
    return { x: Math.round(Math.max(34, Math.min(790, x))), y: Math.round(Math.max(84, Math.min(736, y))) };
  }
  function jitterPos(dKey, seedText) {
    var d = DIST_BY_KEY[dKey] || { ax: 400, ay: 420 };
    var h = hashStr(seedText);
    var dx = ((h % 97) - 48) * 1.15;
    var dy = (((h >> 8) % 97) - 48) * 0.9;
    return { x: Math.round(d.ax + dx), y: Math.round(d.ay + dy) };
  }
  /* 업로드·연동 데이터: 같은 구역에 여러 곳이면 겹치지 않게 슬롯 오프셋으로 배치 */
  var SLOT_OFFSETS = [[0, 0], [108, -52], [108, 52], [-108, -52], [-108, 52], [0, -98], [0, 98], [178, 0], [-178, 0], [178, -92], [178, 92], [-178, -92], [-178, 92], [0, -152], [0, 152], [255, -46], [255, 46], [-255, -46], [-255, 46]];
  function placeInDistrict(dKey, idx, seedText) {
    var d = DIST_BY_KEY[dKey] || { ax: 400, ay: 420 };
    var off = SLOT_OFFSETS[idx % SLOT_OFFSETS.length];
    var ring = Math.floor(idx / SLOT_OFFSETS.length);
    var h = hashStr(seedText);
    var jx = (h % 15) - 7, jy = ((h >> 7) % 15) - 7;
    var x = d.ax + off[0] + ring * 42 + jx;
    var y = d.ay + off[1] + ring * 30 + jy;
    return { x: Math.round(Math.max(40, Math.min(780, x))), y: Math.round(Math.max(96, Math.min(720, y))) };
  }
  function isUUID(s) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || '')); }

  /* ─────────────── 시드 생성 ─────────────── */
  function makeUnitsAndVisits(def, si, today, nowMs) {
    var minLoad = MIN_LOAD_OVERRIDE[def.id] != null ? MIN_LOAD_OVERRIDE[def.id] : round1(47.9 + (si % 8) * 0.1);
    var units = [];
    var staleLeft = def.stale || 0;
    var i;
    for (i = 0; i < def.units; i++) {
      var uDays = def.daysAgo;
      if (def.daysAgo <= CYCLE_DAYS && staleLeft > 0) {
        uDays = 33 + ((si * 7 + i * 13) % 26);
        staleLeft--;
      }
      var loadV = round1(minLoad + (i % 5) * 0.2);
      if (def.id === 'F-04' || def.id === 'F-07') loadV = i === 0 ? minLoad : round1(47.2 + ((si * 3 + i) % 12) * 0.15);
      units.push({
        id: def.id + '-' + pad2(i + 1),
        code: def.id + '-' + pad2(i + 1),
        model: MODELS[(si * 3 + i) % MODELS.length],
        qr: 'forkcare://' + def.id + '-' + pad2(i + 1),
        loadV: loadV,
        loadCheckedAt: null,
        lastVisit: addDays(today, -uDays),
        lastVisitDays: uDays
      });
    }
    // 2달 주기 부하전압 점검 일정 배정
    var pend = PENDING[def.id];
    for (i = 0; i < units.length; i++) {
      if (pend && pend[i] != null) {
        units[i].loadCheckedAt = addDays(today, -(LOAD_CYCLE - pend[i]));
      } else {
        var dueIn = 17 + ((si * 7 + i * 3) % 40);
        units[i].loadCheckedAt = addDays(today, -(LOAD_CYCLE - dueIn));
      }
    }
    // 방문 이력 (최근 5회, 약 30일 간격)
    var visits = [];
    var doneIdx = TODAY_DONE_INDEX[def.id];
    var latestMs;
    if (def.daysAgo === 0) {
      latestMs = doneIdx != null ? todayVisitTime(doneIdx) : nowMs - 3600 * 1000;
    } else {
      latestMs = parseISO(addDays(today, -def.daysAgo) + 'T' + pad2(9 + (si % 8)) + ':' + pad2((si * 7) % 60));
    }
    var gap = 28 + (si % 5);
    for (var k = 0; k < 5; k++) {
      var atMs = latestMs - k * gap * DAY_MS;
      var water;
      if (k === 0 && def.daysAgo === 0 && doneIdx != null) water = TODAY_WATERS[doneIdx % TODAY_WATERS.length];
      else water = WATERS[(si * 3 + k + 1) % WATERS.length];
      var base = round1(48.3 + ((si + k) % 4) * 0.15);
      var load;
      if (k === 0) load = minLoad;
      else load = round1(47.9 + ((si + k * 2) % 8) * 0.1);
      visits.push({
        id: 'v-' + def.id + '-' + k,
        siteId: def.id,
        at: isoKST(atMs),
        water: water,
        work: (k === 0 && si % 3 === 0) ? ['정기점검', '증류수 보충'] : ['증류수 보충'],
        base: base,
        load: load,
        tire: ((si + k) % 7 === 0) ? '주의' : '양호',
        grease: GREASE_SETS[(si + k) % GREASE_SETS.length].slice(),
        by: STAFF,
        seed: true
      });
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
    if (endMs - startMs < 18 * 60000) { startMs = todayStart + 5 * 60000; endMs = Math.max(now, startMs + 18 * 60000); }
    var arr = [];
    for (var i = 0; i < 18; i++) arr.push(Math.round(startMs + (endMs - startMs) * (i + 1) / 18));
    return arr;
  }

  var TODAY_DONE_INDEX = null;
  function buildSeedState() {
    _doneTimes = computeDoneTimes();
    TODAY_DONE_INDEX = {};
    var di = 0;
    SEED_DEFS.forEach(function (d) { if (d.daysAgo === 0) TODAY_DONE_INDEX[d.id] = di++; });
    var now = Date.now();
    var today = todayKST();
    var sites = [], visits = [];
    SEED_DEFS.forEach(function (def, si) {
      var uv = makeUnitsAndVisits(def, si, today, now);
      var site = {
        id: def.id, name: def.name,
        district: def.d, districtName: distName(def.d),
        x: def.x, y: def.y,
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
    return { version: 1, mode: 'demo', updatedAt: now, sites: sites, visits: visits };
  }

  /* ─────────────── 상태 저장/로드 ─────────────── */
  function loadSavedState() {
    try {
      var raw = localStorage.getItem(LS_TV);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && s.version === 1 && Array.isArray(s.sites) && Array.isArray(s.visits) && s.sites.length) return s;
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
        return { url: c.url || '', key: c.key || '', enabled: !!c.enabled };
      }
    } catch (e) {}
    return { url: '', key: '', enabled: false };
  }
  function saveCfg() {
    try { localStorage.setItem(LS_CFG, JSON.stringify(cfg)); } catch (e) {}
  }

  /* ─────────────── 계산(파생) ─────────────── */
  function compute() {
    var now = Date.now();
    var today = kstDate(now);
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
    var totalUnits = 0, onTimeUnits = 0;
    var overdueList = [];
    var batteryList = [];
    var loadCheck = { over: 0, week: 0, later: 0, total: 0, weekSites: [] };
    var todayDone = 0, todayPlanned = 0, todayWater = 0, todayVisits = 0;
    var weekDone = 0;

    for (i = 0; i < state.sites.length; i++) {
      var s = state.sites[i];
      var sv = visitsBySite[s.id] || [];
      sv.sort(function (a, b) { return parseISO(b.at) - parseISO(a.at); });
      var lastMs = sv.length ? parseISO(sv[0].at) : (s.lastVisitDate ? parseISO(s.lastVisitDate + 'T09:00') : NaN);
      var daysAgo = isFinite(lastMs) ? Math.max(0, diffDays(kstDate(lastMs), today)) : CYCLE_DAYS;
      var over = daysAgo - CYCLE_DAYS;
      var cls = daysAgo <= 20 ? 'g' : daysAgo <= 29 ? 'b' : daysAgo <= 44 ? 'a' : 'r';
      var units = s.units || [];
      var warnUnits = 0, minLoad = null, pendingCount = 0, overCheck = 0, weekCheck = 0;
      for (j = 0; j < units.length; j++) {
        var u = units[j];
        if (u.loadV != null) {
          if (u.loadV < 47) { warnUnits++; batteryList.push({ site: s, unit: u, loadV: u.loadV }); }
          if (minLoad == null || u.loadV < minLoad) minLoad = u.loadV;
        }
        var due = u.loadCheckedAt ? LOAD_CYCLE - diffDays(u.loadCheckedAt, today) : 999;
        u._due = due;
        if (due <= 14) {
          pendingCount++;
          if (due < 0) { overCheck++; loadCheck.over++; }
          else if (due <= 7) { weekCheck++; loadCheck.week++; }
          else loadCheck.later++;
        }
      }
      if (pendingCount > 0 && weekCheck > 0 && loadCheck.weekSites.indexOf(s) < 0) loadCheck.weekSites.push(s);
      loadCheck.total += pendingCount;
      var planned = s.planToday === true || (s.planToday == null && (daysAgo === 0 || daysAgo >= CYCLE_DAYS - 1));
      var doneToday = daysAgo === 0;
      if (planned) { todayPlanned++; if (doneToday) todayDone++; }
      if (daysAgo <= 7) weekDone++;
      totalUnits += units.length;

      // 구역 집계 (단위별 마지막 방문 경과일 기준)
      var agg = districtAgg[s.district] || (districtAgg[s.district] = { key: s.district, name: s.districtName, units: 0, onTime: 0, sites: 0 });
      agg.units += units.length;
      agg.sites++;
      for (j = 0; j < units.length; j++) {
        var ud = units[j].lastVisit ? diffDays(units[j].lastVisit, today) : daysAgo;
        if (ud <= CYCLE_DAYS) { agg.onTime++; onTimeUnits++; }
      }

      var info = {
        site: s, visits: sv, lastMs: isFinite(lastMs) ? lastMs : null,
        daysAgo: daysAgo, over: over, cls: cls,
        doneToday: doneToday, planned: planned,
        warnUnits: warnUnits, minLoad: minLoad,
        pendingCount: pendingCount, overCheck: overCheck, weekCheck: weekCheck,
        priority: over >= 15 ? 'P1' : over >= 1 ? 'P2' : null
      };
      siteInfos.push(info);
      byId[s.id] = info;
      if (over >= 1) overdueList.push(info);
    }
    overdueList.sort(function (a, b) { return b.over - a.over || b.daysAgo - a.daysAgo; });

    var todayDate = today;
    for (i = 0; i < allVisits.length; i++) {
      var av = allVisits[i];
      var ad = kstDate(parseISO(av.at));
      if (ad === todayDate) {
        todayVisits++;
        todayWater += Number(av.water) || 0;
      }
    }
    batteryList.sort(function (a, b) { return a.loadV - b.loadV; });

    // 구역 목록 (8개 구역 고정 순서 + 업로드 시 추가 구역)
    var distStats = [];
    DISTRICTS.forEach(function (d) {
      var a = districtAgg[d.key];
      if (!a || !a.units) return;
      distStats.push({ key: d.key, name: d.name, units: a.units, pct: Math.round(a.onTime / a.units * 100) });
    });
    Object.keys(districtAgg).forEach(function (k) {
      if (DIST_BY_KEY[k]) return;
      var a = districtAgg[k];
      distStats.push({ key: k, name: k === 'other' ? '기타 지역' : a.name, units: a.units, pct: Math.round(a.onTime / a.units * 100) });
    });
    var overallPct = totalUnits ? Math.round(onTimeUnits / totalUnits * 1000) / 10 : 0;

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
      todayPlanned: todayPlanned, todayDone: todayDone,
      todayPct: todayPlanned ? Math.round(todayDone / todayPlanned * 1000) / 10 : 0,
      todayWater: todayWater, todayBottles: Math.round(todayWater / 5), todayVisits: todayVisits,
      overdue: { list: overdueList, count: overdueList.length, p1: p1, p2: p2 },
      battery: { list: batteryList, count: batteryList.length },
      loadCheck: loadCheck,
      week: { done: weekDone, total: state.sites.length, pct: state.sites.length ? Math.round(weekDone / state.sites.length * 1000) / 10 : 0 },
      districtStats: distStats, overallPct: overallPct,
      month: { visits: monthVisits, water: monthWater, bottles: Math.round(monthWater / 5), avgGap: avgGap, bill: totalUnits * BILL_PER_UNIT, checkRate: checkRate },
      allVisits: allVisits
    };
  }

  /* ─────────────── 렌더 : 헤더/시계/모드 ─────────────── */
  function setModeBadge() {
    var m = state.mode;
    var map = {
      demo: ['demo', '로컬 데모(가상 샘플)'],
      csv: ['csv', '주소록 업로드'],
      supabase: ['supabase', 'Supabase 실시간'],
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
    if (fr) fr.textContent = (m === 'supabase' ? '최근 6건 · Supabase 실시간 동기화' : m === 'csv' ? '최근 6건 · 주소록 업로드 데이터' : m === 'field' ? '최근 6건 · 현장 앱 기록 연동' : '최근 6건 · 현장 모바일 QR 스캔 즉시 반영');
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
    el.chipUnitsE.textContent = D.totalSites + '개 업체 · ' + D.districtStats.length + '개 구역';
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

  /* ─────────────── 렌더 : 지도 핀/경로 ─────────────── */
  var COLOR = { g: '#22C55E', b: '#3B82F6', a: '#F59E0B', r: '#EF4444' };
  var GRAD = { g: 'url(#gGreen)', b: 'url(#gBlue)', a: 'url(#gAmber)', r: 'url(#gRed)' };
  var META_COL = { g: '#86EFAC', b: '#93C5FD', a: '#FCD34D', r: '#FCA5A5' };
  var STATUS_TXT = { g: '정상', b: '예정', a: '주의', r: '초과' };

  function isLabeled(s) {
    if (s.primary) return true;
    return state.sites.length <= 14 && state.mode !== 'demo';
  }
  function siteMetaText(info) {
    var o = info.over;
    return (o <= 0 ? 'D-' + Math.abs(o) : 'D+' + o) + ' · ' + (info.site.units ? info.site.units.length : info.site.unitCount) + '대';
  }
  function renderPins(D) {
    var out = [];
    for (var i = 0; i < D.siteInfos.length; i++) {
      var info = D.siteInfos[i], s = info.site, c = info.cls;
      var col = COLOR[c], grad = GRAD[c];
      var unitN = s.units ? s.units.length : (s.unitCount || 0);
      var title = s.name + ' · ' + info.daysAgo + '일 경과 · ' + unitN + '대';
      var showRoute = s.route && !info.doneToday;
      if (isLabeled(s)) {
        var x = s.x, y = s.y;
        out.push('<g class="pin big" data-site-id="' + esc(s.id) + '" transform="translate(' + x + ',' + y + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(title) + '</title>');
        if (c === 'r') {
          out.push('<circle class="pulsering" r="46" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="3"/><circle r="58" fill="none" stroke="#EF4444" stroke-opacity=".26" stroke-width="2"/><circle r="48" fill="#EF4444" opacity=".13"/>');
        }
        out.push('<circle class="pin-body" r="41" fill="' + col + '" opacity=".10"/>');
        out.push('<circle class="pin-body" r="33" fill="none" stroke="' + col + '" stroke-opacity=".38" stroke-width="2"/>');
        out.push('<circle class="pin-body" r="27" fill="' + grad + '" stroke="#0B1120" stroke-width="4" filter="url(#softShadow)"/>');
        var dTxt = info.daysAgo + '일';
        out.push('<text y="7" text-anchor="middle" class="pdays"' + (dTxt.length > 4 ? ' style="font-size:17px"' : '') + '>' + dTxt + '</text>');
        if (info.warnUnits > 0) out.push('<circle cx="20" cy="-20" r="8" fill="#F59E0B" stroke="#0B1020" stroke-width="2.6"/>');
        if (showRoute) out.push('<g><circle cx="-21" cy="-21" r="14" fill="#0B1424" stroke="#93C5FD" stroke-width="2.2"/><text x="-21" y="-15.5" text-anchor="middle" class="rnum">' + s.route + '</text></g>');
        out.push('</g>');
        // 라벨 카드
        var name = trunc(s.name, 9);
        var w = Math.max(138, Math.min(236, name.length * 22 + 30));
        var lx = s.lx != null ? x + s.lx : Math.round(x - w / 2);
        // 샘플 대표 핀은 시안 좌표 그대로, 업로드/연동 사이트는 구역 내 순번에 따라 핀 위/아래 번갈아 라벨
        var above = s.labelAbove != null ? s.labelAbove : y > 380;
        var ly = s.lx != null ? y + s.ly : (above ? y - 96 : y + 38);
        var meta = siteMetaText(info);
        var strokeOp = c === 'r' ? '.7' : c === 'a' ? '.62' : (c === 'b' ? '.55' : '.5');
        out.push('<g class="pin-label" data-site-id="' + esc(s.id) + '" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기">'
          + '<rect class="pl-rect" x="' + lx + '" y="' + ly + '" width="' + w + '" height="50" rx="11" fill="#0B1424" fill-opacity=".94" stroke="' + col + '" stroke-opacity="' + strokeOp + '" stroke-width="1.7"/>'
          + '<text x="' + (lx + 12) + '" y="' + (ly + 22) + '" class="pname">' + esc(name) + '</text>'
          + '<text x="' + (lx + 12) + '" y="' + (ly + 44) + '" class="pmeta" style="fill:' + META_COL[c] + '">' + esc(meta) + '</text>'
          + '</g>');
      } else {
        var x2 = s.x, y2 = s.y;
        out.push('<g class="pin small" data-site-id="' + esc(s.id) + '" transform="translate(' + x2 + ',' + y2 + ')" tabindex="0" role="button" aria-label="' + esc(s.name) + ' 상세 보기"><title>' + esc(title) + '</title>');
        if (c === 'r') out.push('<circle class="pulsering" r="22" fill="none" stroke="#F87171" stroke-opacity=".7" stroke-width="2.4"/>');
        out.push('<circle class="pin-body" r="24" fill="' + col + '" opacity=".12"/>');
        out.push('<circle class="pin-body" r="12" fill="' + grad + '" stroke="#0B1120" stroke-width="3" filter="url(#softShadow)"/>');
        if (info.warnUnits > 0) out.push('<circle cx="11" cy="-11" r="5.5" fill="#F59E0B" stroke="#0B1020" stroke-width="2.2"/>');
        if (showRoute) out.push('<g><circle cx="-12" cy="-12" r="9.5" fill="#0B1424" stroke="#93C5FD" stroke-width="2"/><text x="-12" y="-8" text-anchor="middle" class="rnum" style="font-size:12px">' + s.route + '</text></g>');
        out.push('</g>');
      }
    }
    el.pinsLayer.innerHTML = out.join('');
  }

  function renderRoute(D) {
    var rs = D.siteInfos.filter(function (i) { return i.site.route && !i.doneToday; })
      .sort(function (a, b) { return a.site.route - b.site.route; });
    var html = '';
    if (rs.length >= 2) {
      var d = 'M' + rs[0].site.x + ' ' + rs[0].site.y;
      for (var k = 1; k < rs.length; k++) {
        var x1 = rs[k - 1].site.x, y1 = rs[k - 1].site.y, x2 = rs[k].site.x, y2 = rs[k].site.y;
        d += ' C' + Math.round(x1 + (x2 - x1) * 0.33) + ' ' + Math.round(y1 + (y2 - y1) * 0.22) + ',' +
          Math.round(x1 + (x2 - x1) * 0.66) + ' ' + Math.round(y1 + (y2 - y1) * 0.78) + ',' + x2 + ' ' + y2;
      }
      html = '<g fill="none" stroke-linecap="round"><path d="' + d + '" stroke="#0B1120" stroke-opacity=".6" stroke-width="7.5"/>'
        + '<path d="' + d + '" stroke="#E2E8F0" stroke-opacity=".88" stroke-width="3.4" stroke-dasharray="11 9"/></g>';
    }
    el.routeLayer.innerHTML = html;

    // 지도 상단 칩 / 하단 문구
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
    var labeled = D.siteInfos.filter(function (i) { return isLabeled(i.site); }).length;
    el.mapFoot1.innerHTML = '<b>원 안 = 마지막 방문 후 경과일</b>(30일 주기) · 핀 ' + D.totalSites + '곳 = 전체 ' + D.totalSites + '개 업체 · ' + D.totalUnits + '대' +
      (D.totalSites > labeled ? ' (큰 핀 ' + labeled + '곳 대표)' : '') + ' · 작은 점 = 배터리 주의 ' + D.battery.count + '건';
    var footNote = state.mode === 'demo' ? '※ 가상 샘플 데이터 (실제 업체 아님) · ' : state.mode === 'csv' ? '※ 주소록 업로드 데이터 · ' : state.mode === 'supabase' ? '※ Supabase 실시간 데이터 · ' : '※ 현장 앱(/forkcare/) 기록 · ';
    el.mapFoot2.innerHTML = footNote + '<b>데이터 기준 ' + kstDate(state.updatedAt) + ' ' + kstTime(state.updatedAt) + '</b> · 파란 번호 = 오늘 순회 코스';
  }

  /* ─────────────── 렌더 : 구역 차트 ─────────────── */
  function renderChart(D) {
    el.chartSub.textContent = D.districtStats.length + '개 구역 · ' + D.totalUnits + '대';
    var out = [];
    D.districtStats.forEach(function (d) {
      var col, bg;
      if (d.pct >= 85) { col = '#4ADE80'; bg = 'linear-gradient(90deg,#16A34A,#4ADE80)'; }
      else if (d.pct >= 70) { col = '#FBBF24'; bg = 'linear-gradient(90deg,#D97706,#FBBF24)'; }
      else { col = '#F87171'; bg = 'linear-gradient(90deg,#DC2626,#F87171)'; }
      out.push('<div class="crow"><div class="crow-top"><span class="crow-name">' + esc(d.name) + '</span><span class="crow-cnt">' + d.units + '대</span><span class="crow-pct" style="color:' + col + '">' + d.pct + '%</span></div><div class="crow-bar"><i style="width:' + Math.max(2, Math.min(100, d.pct)) + '%;background:' + bg + '"></i></div></div>');
    });
    el.chartRows.innerHTML = out.join('');
    el.chartNote.textContent = '주기 진행률 = 최근 30일 내 방문 완료 비중 · 전체 가중평균 ' + D.overallPct.toFixed(1) + '%';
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
      var det;
      if (warn) det = '부하전압 ' + fmt1(v.load) + 'V · 배터리 주의';
      else if ((v.work || []).indexOf('정기점검') >= 0) det = model + ' · 증류수 ' + v.water + 'L · 2달 점검';
      else det = model + ' · 증류수 ' + v.water + 'L 보충';
      evs.push({
        t: t, kind: warn ? 'warn' : 'done', cls: warn ? 'a' : 'g',
        stat: warn ? '주의' : '완료', statCls: warn ? 'a' : 'g',
        site: info.site.name, det: det, isNew: (now - t) < 120000 && (now - t) >= -5000 && !v.seed
      });
    }
    // 상태 알림(기한 초과 · 배터리 주의 · 2달 점검 진행)은 최근 방문 3건 바로 뒤 시각으로 끼워 넣어
    // 피드가 "방문 + 조치 알림"이 섞인 관제 피드로 보이게 한다.
    evs.sort(function (a, b) { return b.t - a.t; });
    var anchor = evs.length >= 3 ? evs[2].t : (evs.length ? evs[evs.length - 1].t : now) - 60000;
    var conds = [];
    if (D.overdue.list.length) {
      var o = D.overdue.list[0];
      conds.push({
        t: anchor - 60000, kind: 'alert', cls: 'r', stat: '초과', statCls: 'r',
        site: o.site.name, det: o.daysAgo + '일 경과 · D+' + o.over + ' · ' + (o.cls === 'r' ? '45일+ 초과' : '30일 주기 초과'), isNew: false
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
    var out = [];
    evs.forEach(function (e) {
      var rowCls = 'frow' + (e.isNew ? ' new' : e.kind === 'alert' ? ' alert' : e.kind === 'warn' ? ' warn' : '');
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

  /* ─────────────── 렌더 : 조치 필요 큐 ─────────────── */
  function renderQueue(D) {
    var list = D.overdue.list.slice(0, 3);
    el.queueCount.textContent = D.overdue.count + '건';
    el.queueSub.textContent = 'P1 ' + D.overdue.p1 + ' · P2 ' + D.overdue.p2;
    if (!list.length) {
      el.queueCards.innerHTML = '<article class="qcard qempty">✓ 오늘 조치 필요 없음 <small>기한 초과 0곳 · 다음 순회 예정대로</small></article>';
      return;
    }
    var out = [];
    list.forEach(function (o, k) {
      var cls = o.priority === 'P1' ? 'p1' : 'p2';
      var pill = o.priority === 'P1' ? '오늘 1순위 방문' : (o.warnUnits > 0 ? '전화 확인' : '이번 주 포함');
      var parts = [o.daysAgo + '일 경과'];
      if (o.warnUnits > 0 && o.minLoad != null) parts.push('<span class="warn">부하전압 ' + fmt1(o.minLoad) + 'V · 배터리 주의</span>');
      else parts.push('30일 주기 ' + o.over + '일 초과');
      if (String(o.site.memo || '').indexOf('2달') >= 0 && o.warnUnits === 0) parts.push('2달 주기 점검 미완');
      parts.push('지게차 ' + (o.site.units ? o.site.units.length : o.site.unitCount) + '대');
      out.push('<article class="qcard ' + cls + '" data-site-id="' + esc(o.site.id) + '" tabindex="0" role="button" aria-label="' + esc(o.site.name) + ' 상세 보기">'
        + '<div class="qc-r1"><span class="pbadge ' + cls + '">' + o.priority + '</span><span class="qd">D+' + o.over + '</span><span class="qname">' + esc(trunc(o.site.name, 8)) + '</span>'
        + '<span class="qpill ' + cls + '">' + pill + '</span></div>'
        + '<div class="qc-r2">'
        + (o.site.route && !o.doneToday ? '<span class="qroute">코스 ' + CIRCLED[o.site.route - 1] + '</span>' : '')
        + '<span class="qdet">' + parts.join(' · ') + '</span></div>'
        + '</article>');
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
    el.msGap.textContent = D.month.avgGap + '일';
    el.msBill.textContent = fmtNum(D.month.bill) + '원';
    el.msBillSub.textContent = '(' + (state.mode === 'demo' ? '가상 샘플 · ' : '') + D.totalUnits + '대 × 2만 원)';
  }

  function renderAll() {
    var D = compute();
    window.__forkcareLastCompute = D;
    setModeBadge();
    renderChips(D);
    renderPins(D);
    renderRoute(D);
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

  function renderDrawer(D) {
    var id = ui.drawerSiteId;
    if (!id) return;
    D = D || compute();
    var info = D.byId[id];
    if (!info) { closeDrawer(); return; }
    var s = info.site;
    var c = info.cls;
    var unitN = s.units ? s.units.length : (s.unitCount || 0);
    $('drDist').textContent = s.districtName + (s.route && !info.doneToday ? ' · 코스 ' + CIRCLED[s.route - 1] : '') + (info.doneToday ? ' · 오늘 방문 완료' : '');
    $('drName').textContent = s.name;
    var badge = $('drBadge');
    badge.className = 'dr-badge ' + c;
    badge.textContent = c === 'g' ? '정상 (20일 이내)' : c === 'b' ? '예정 (21–29일)' : c === 'a' ? '주의 · D+' + info.over : '45일+ 초과 · D+' + info.over;
    $('drAddr').textContent = (s.addr || '주소 미등록') + (s.phone ? ' · ☎ ' + s.phone : '');
    var daysBox = $('drDaysBox'), overBox = $('drOverBox');
    daysBox.className = c; overBox.className = c;
    $('drDays').textContent = info.daysAgo + '일';
    $('drOver').textContent = info.over <= 0 ? 'D-' + Math.abs(info.over) : 'D+' + info.over;
    $('drUnits').textContent = unitN + '대';
    $('drLast').textContent = info.lastMs ? kstMD(info.lastMs) : '-';
    var memo = esc(s.memo || '메모 없음');
    if (info.warnUnits > 0 && info.minLoad != null) memo += ' · <b>부하전압 ' + fmt1(info.minLoad) + 'V 배터리 주의 (' + info.warnUnits + '대)</b>';
    $('drMemo').innerHTML = memo;

    // 최근 방문 이력 (최근 5건)
    var vout = [];
    var now = Date.now();
    info.visits.slice(0, 5).forEach(function (v) {
      var t = parseISO(v.at);
      var isNew = (now - t) < 120000 && (now - t) >= -5000 && !v.seed;
      var warn = v.load != null && Number(v.load) < 47;
      var md = kstMD(t), hm = kstHM(t);
      var loadTxt = v.load != null ? fmt1(v.load) + 'V' : '—';
      var baseTxt = v.base != null ? '기본 ' + fmt1(v.base) + 'V' : '';
      var tags = [];
      if (v.tire) tags.push('타이어 ' + v.tire);
      if (v.grease && v.grease.length) tags.push('그리스 ' + v.grease.join('·'));
      vout.push('<div class="dv-row' + (isNew ? ' new' : '') + '">'
        + '<div class="dv-date"><b>' + md + '</b><span>' + hm + '</span></div>'
        + '<div><span class="dv-water">' + esc(v.water + 'L') + '</span></div>'
        + '<div class="dv-v"><b class="' + (warn ? 'warn' : '') + '">부하 ' + loadTxt + '</b><span>' + baseTxt + (v.by ? ' · ' + esc(v.by) : '') + '</span></div>'
        + '<div class="dv-tag"><b>' + esc(tags[0] || '') + '</b><span>' + esc(tags[1] || '') + '</span></div>'
        + '</div>');
    });
    if (!vout.length) vout.push('<div class="dv-row"><div class="dv-v"><b>방문 기록 없음</b></div></div>');
    $('drVisits').innerHTML = vout.join('');

    // 장비 목록
    $('drUnitCount').textContent = unitN + '대';
    var uout = [];
    var today = D.today;
    (s.units || []).forEach(function (u) {
      var ud = u.lastVisit ? Math.max(0, diffDays(u.lastVisit, today)) : info.daysAgo;
      var stale = ud > CYCLE_DAYS;
      var loadWarn = u.loadV != null && u.loadV < 47;
      var due = u.loadCheckedAt ? LOAD_CYCLE - diffDays(u.loadCheckedAt, today) : null;
      var tags = '';
      if (loadWarn) tags += '<i class="bat">배터리 주의</i>';
      if (due != null && due < 0) tags += '<i class="ov">2달 점검 초과</i>';
      else if (due != null && due <= 14) tags += '<i class="soon">2달 점검 D-' + due + '</i>';
      if (!tags) tags = '<i class="ok">정상</i>';
      uout.push('<div class="du-row' + (loadWarn ? ' warn' : stale ? ' stale' : '') + '">'
        + '<div class="du-id"><b>' + esc(u.code || u.id) + '</b><span>' + esc(u.model || '지게차') + '</span></div>'
        + '<div class="du-last"><span>마지막 방문</span><b class="' + (stale ? 'stale' : '') + '">' + (u.lastVisit ? kstMD(parseISO(u.lastVisit)) + ' · ' + ud + '일' : '-') + '</b></div>'
        + '<div class="du-load"><span>부하전압</span><b class="' + (loadWarn ? 'warn' : '') + '">' + (u.loadV != null ? fmt1(u.loadV) + 'V' : '—') + '</b></div>'
        + '<div class="du-tag">' + tags + '</div>'
        + '</div>');
    });
    if (!uout.length) uout.push('<div class="du-row"><div class="du-id"><b>등록된 장비 없음</b></div></div>');
    $('drUnitList').innerHTML = uout.join('');

    // 하단 버튼
    var btn = $('btnVisitDone');
    var note = $('drFootNote');
    if (info.doneToday) {
      btn.disabled = true;
      btn.textContent = '✓ 오늘 방문 완료됨 (0일 · +5L 기록)';
      note.textContent = '오늘 방문 기록이 저장되어 있습니다 · 이 피드는 다음 방문 때 다시 갱신됩니다';
    } else {
      btn.disabled = false;
      btn.textContent = '✓ 방문 완료 체크 (+5L)';
      note.textContent = '방문 완료 체크 → 오늘 방문 기록 + 증류수 5L 보충이 즉시 반영됩니다';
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

  /* ─────────────── 방문 완료 체크 (+5L) ─────────────── */
  function completeVisit(siteId) {
    var D = compute();
    var info = D.byId[siteId];
    if (!info) return;
    if (info.doneToday) { toast('오늘 방문은 이미 완료되었습니다', 'warn'); return; }
    var now = Date.now();
    var s = info.site;
    var loadV = info.minLoad != null ? info.minLoad : 48.2;
    var visit = {
      id: 'v-' + now.toString(36) + Math.random().toString(36).slice(2, 5),
      siteId: s.id,
      at: isoKST(now),
      water: 5,
      work: ['정기점검', '증류수 보충'],
      base: 48.4,
      load: loadV,
      tire: '양호',
      grease: ['구동부', '엑슬'],
      by: STAFF,
      tv: true
    };
    state.visits.push(visit);
    (s.units || []).forEach(function (u) { u.lastVisit = kstDate(now); });
    if (s.lastVisitDate) s.lastVisitDate = kstDate(now);
    // 샘플 메모의 '초과/1순위' 문구는 방문 완료 후 정리
    if (s.memo && /초과|1순위/.test(s.memo)) {
      s.memo = s.memo.replace(/\s*·?\s*30일 주기 \d+일 초과/g, '').replace(/오늘 1순위/g, '오늘 방문 완료').replace(/^\s*·\s*|\s*·\s*$/g, '').trim() || '오늘 방문 완료';
    }
    state.updatedAt = now;
    saveState();
    broadcast('visit-complete', { siteId: s.id, visitId: visit.id });
    if (state.mode === 'supabase') pushSupabaseVisit(s, visit);
    renderAll();
    var D2 = compute();
    toast('방문 완료 · ' + s.name + ' +5L (오늘 ' + D2.todayDone + '/' + D2.todayPlanned + '곳 · ' + D2.todayPct.toFixed(1) + '%)');
  }

  /* ─────────────── 설정 모달 ─────────────── */
  function openModal() {
    ui.modalOpen = true;
    $('sbUrl').value = cfg.url || '';
    $('sbKey').value = cfg.key || '';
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
    else if (state.mode === 'supabase') cs.textContent = 'Supabase 실시간 데이터 표시 중 · 아래에서 주소록을 올리면 주소록 모드로 전환됩니다';
    else { cs.textContent = '아직 불러온 주소록 없음 · 현재 로컬 데모 샘플 (가상 34개 업체 · 320대)'; cs.className = 'md-status'; }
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
    lng: ['경도', 'lng', 'lon', 'longitude']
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
      return { name: 0, addr: 1, region: 2, units: 3, last: 4, phone: 5, memo: 6, lat: 7, lng: 8, headerless: true };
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
      var daysAgo = lastDate ? Math.max(0, diffDays(lastDate, today)) : CYCLE_DAYS;
      var phone = cols.phone >= 0 ? (r[cols.phone] || '').trim() : '';
      var memo = cols.memo >= 0 ? (r[cols.memo] || '').trim() : '';
      var lat = cols.lat >= 0 ? parseFloat(String(r[cols.lat] || '').replace(',', '.')) : NaN;
      var lng = cols.lng >= 0 ? parseFloat(String(r[cols.lng] || '').replace(',', '.')) : NaN;
      var dKey = matchDistrict(region + ' ' + addr) || 'other';
      var pos;
      if (isFinite(lat) && isFinite(lng) && lat > 33 && lat < 39 && lng > 124 && lng < 132) pos = projectLatLng(lat, lng);
      else pos = placeInDistrict(dKey === 'other' ? 'daegu' : dKey, distCount[dKey] || 0, name);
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
        lastDate: lastDate
      });
    });
    if (!defs.length) throw new Error('업체명 열에서 읽을 수 있는 행이 없습니다 (헤더: 업체명, 주소, 지역, 대수, 마지막방문일, 전화번호, 메모)');

    var sites = [], visits = [];
    defs.forEach(function (def, si) {
      var uv = makeUnitsAndVisits({
        id: def.id, name: def.name, d: def.d, units: def.units, daysAgo: def.daysAgo, stale: 0
      }, si + 40, today, now);
      // 최신 방문일을 마지막방문일 원본 날짜로 고정
      if (def.lastDate) {
        for (var k = 0; k < 5; k++) {
          var v = uv.visits[k];
          var t = parseISO(v.at) - (k * 0);
          // 가장 최근 방문(k=0)을 마지막방문일 09:00 KST로
          if (k === 0) v.at = def.lastDate + 'T09:00';
          else {
            var newDate = addDays(def.lastDate, -(28 + (si % 5)) * k);
            v.at = newDate + 'T09:00';
          }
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
    state = { version: 1, mode: 'csv', updatedAt: Date.now(), sites: built.sites, visits: built.visits };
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
      ['업체명', '주소', '지역', '대수', '마지막방문일', '전화번호', '메모'],
      ['예시물류', '대구 달서구 성서공단로 00', '대구 성서·달서', '8', addDays(today, -5), '053-000-0001', '샘플 행'],
      ['예시정밀', '경북 구미시 1공단로 00', '구미', '5', addDays(today, -22), '054-000-0002', '샘플 행'],
      ['예시냉동', '경북 칠곡군 왜관읍 00', '왜관', '4', addDays(today, -37), '054-000-0003', '샘플 행'],
      ['예시푸드', '경북 경산시 진량읍 00', '경산 진량', '6', addDays(today, -12), '053-000-0004', '샘플 행'],
      ['예시제지', '경북 영천시 공단로 00', '영천', '3', addDays(today, -47), '054-000-0005', '샘플 행'],
      ['예시스틸', '경북 포항시 철강공단로 00', '포항', '5', addDays(today, -2), '054-000-0006', '샘플 행']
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
    setCsvStatus('로컬 데모 샘플로 초기화됨 · 가상 34개 업체 · 320대', 'ok');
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
      else pos = placeInDistrict(dKey === 'other' ? 'daegu' : dKey, dIdx, k);
      var cv = (visitsByCo[k] || []).slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      var siteId = 'FA-' + pad2(idx + 1);
      var units = g.units.map(function (u) {
        var uv = (ps.visits || []).filter(function (v) { return v.unitId === u.id; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
        var lv = null;
        for (var q = 0; q < uv.length; q++) { if (uv[q].load != null) { lv = Number(uv[q].load); break; } }
        return {
          id: u.id, code: u.id, model: u.model || '지게차', qr: '',
          loadV: lv, loadCheckedAt: u.loadCheckedAt || null,
          lastVisit: uv.length ? String(uv[0].at).slice(0, 10) : null
        };
      });
      cv.forEach(function (v, vi) {
        visits.push({
          id: 'fv-' + siteId + '-' + vi, siteId: siteId, unitId: v.unitId,
          at: String(v.at).slice(0, 16), water: v.water != null ? v.water : 5,
          work: v.work || ['증류수 보충'], base: v.base != null ? v.base : null, load: v.load != null ? v.load : null,
          tire: v.tire || '', grease: v.grease || [], by: v.by || STAFF, seed: true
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

    state = { version: 1, mode: 'field', updatedAt: now, sites: sites, visits: visits };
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
    opts.headers = Object.assign({ apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, Accept: 'application/json' }, opts.headers || {});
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
    return Promise.all([
      sbJson('/rest/v1/sites?select=*&limit=500'),
      sbJson('/rest/v1/equipment?select=*&limit=3000'),
      sbJson('/rest/v1/visits?select=*&order=visited_at.desc&limit=3000')
    ]).then(function (j) {
      return { sites: Array.isArray(j[0]) ? j[0] : [], equipment: Array.isArray(j[1]) ? j[1] : [], visits: Array.isArray(j[2]) ? j[2] : [] };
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
      else pos = placeInDistrict(dKey === 'other' ? 'daegu' : dKey, dIdx, String(r.name) + (r.id || ''));
      var eqs = eqBySite[r.id] || [];
      var units = eqs.map(function (e, i) {
        var ev = visByEq[e.id] || [];
        var lv = e.load_voltage != null ? Number(e.load_voltage) : (ev.length && ev[0].load != null ? ev[0].load : null);
        return {
          id: e.id, code: e.code || ('EQ-' + pad2(i + 1)), model: e.model || '지게차', qr: e.qr_code || '',
          loadV: lv, loadCheckedAt: e.load_checked_at || null,
          lastVisit: ev.length ? kstDate(parseISO(ev[0].at)) : null
        };
      });
      if (!units.length) {
        var cnt = Math.max(0, parseInt(r.unit_count, 10) || 0);
        for (var k = 0; k < cnt; k++) units.push({ id: r.id + '-u' + (k + 1), code: 'EQ-' + pad2(k + 1), model: '지게차', qr: '', loadV: null, loadCheckedAt: null, lastVisit: null });
      }
      var sv = visBySite[r.id] || [];
      if (sv.length) units.forEach(function (u) { if (!u.lastVisit) u.lastVisit = kstDate(parseISO(sv[0].at)); });
      sites.push({
        id: r.id, name: r.name,
        district: dKey,
        districtName: r.region || r.district || (dKey !== 'other' ? distName(dKey) : '기타 지역'),
        x: pos.x, y: pos.y, unitCount: units.length,
        primary: false, lx: null, ly: 38, labelAbove: dIdx % 2 === 1, route: 0, planToday: null,
        phone: r.phone || '', addr: r.address || '', memo: r.memo || '',
        units: units
      });
    });
    state = { version: 1, mode: 'supabase', updatedAt: now, sites: sites, visits: visits };
  }

  function connectSupabase(silent) {
    var url = normalizeUrl($('sbUrl').value);
    var key = $('sbKey').value.trim();
    if (!url || !key) {
      setSbStatus('Supabase URL과 Anon Key를 모두 입력해 주세요.', 'err');
      if (!silent) toast('Supabase URL과 Anon Key를 입력해 주세요', 'warn');
      return;
    }
    if (!/^https:\/\//i.test(url)) { setSbStatus('Supabase URL은 https:// 로 시작해야 합니다.', 'err'); return; }
    cfg.url = url; cfg.key = key; cfg.enabled = true;
    saveCfg();
    setSbStatus('연결 확인 중...');
    fetchSupabaseAll().then(function (data) {
      applySupabaseData(data);
      rtMode = 'rest';
      setSbStatus('연결 성공 · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length + ' · REST 폴링 대기', 'ok');
      toast('Supabase 연결 완료 · ' + state.sites.length + '개 업체');
      if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
      renderAll();
      updateModalStatuses();
      startRealtime();
      saveCfg();
    }).catch(function (err) {
      setSbStatus('연결 실패: ' + (err && err.message ? err.message : err) + ' — URL·Anon Key와 supabase-schema.sql 실행 여부를 확인하세요.', 'err');
      if (!silent) toast('Supabase 연결 실패', 'err');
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
    fetchSupabaseAll().then(function (data) {
      rtSyncBusy = false;
      if (state.mode !== 'supabase') return;
      applySupabaseData(data);
      if (ui.drawerSiteId && !state.sites.some(function (s) { return s.id === ui.drawerSiteId; })) closeDrawer();
      renderAll();
      setSbStatus('실시간 동기화됨 · sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length + ' · ' + (rtMode === 'ws' ? 'WebSocket + 10초 안전 폴링' : 'REST 폴링 10초'), 'ok');
    }).catch(function (err) {
      rtSyncBusy = false;
      setSbStatus('동기화 실패: ' + (err && err.message ? err.message : err) + ' — 마지막으로 받은 데이터를 유지합니다', 'err');
    });
  }

  function startRealtime() {
    stopRealtime();
    rtMode = 'rest';
    loadSupabaseJs().then(function (lib) {
      if (state.mode !== 'supabase') return;
      if (!lib || !lib.createClient) { rtMode = 'rest'; return; }
      try {
        sbClient = lib.createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false } });
        ['sites', 'equipment', 'visits'].forEach(function (tbl) {
          sbClient.channel('forkcare-tv-' + tbl)
            .on('postgres_changes', { event: '*', schema: 'public', table: tbl }, function () { scheduleSync(300); })
            .subscribe();
        });
        rtMode = 'ws';
      } catch (e) { rtMode = 'rest'; }
    });
    rtPollTimer = setInterval(function () {
      if (state.mode === 'supabase' && document.visibilityState !== 'hidden') scheduleSync(0);
    }, 10000);
  }
  function stopRealtime() {
    clearInterval(rtPollTimer); rtPollTimer = null;
    clearTimeout(rtSyncTimer); rtSyncTimer = null;
    rtSyncBusy = false;
    if (sbClient) { try { sbClient.removeAllChannels(); } catch (e) {} sbClient = null; }
    rtMode = '';
  }

  function disconnectSupabase() {
    stopRealtime();
    cfg.enabled = false;
    saveCfg();
    var saved = loadSavedState();
    state = saved && saved.mode !== 'supabase' ? saved : buildSeedState();
    saveState();
    if (ui.drawerSiteId) closeDrawer();
    renderAll();
    setSbStatus('로컬 모드로 되돌렸습니다 (입력한 키는 남아 있음 · 다시 "연결 테스트"로 연결)', 'ok');
    updateModalStatuses();
    toast('로컬 모드로 되돌렸습니다');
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
          }
        };
      }
    } catch (e) { bc = null; }
    window.addEventListener('storage', function (e) {
      if (e.key === LS_TV) reloadFromStorage();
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
      var t = ev.target.closest ? ev.target.closest('[data-site-id]') : null;
      if (!t) return;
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
    $('btnVisitDone').addEventListener('click', function () {
      if (ui.drawerSiteId) completeVisit(ui.drawerSiteId);
    });

    $('btnSettings').addEventListener('click', openModal);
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
    $('btnSampleCsv').addEventListener('click', downloadSampleCsv);
    $('btnResetDemo').addEventListener('click', resetDemo);

    // Supabase
    $('btnSbTest').addEventListener('click', function () { connectSupabase(false); });
    $('btnSbDisconnect').addEventListener('click', disconnectSupabase);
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
      queueCount: $('queueCount'), queueSub: $('queueSub'), queueCards: $('queueCards'),
      msMonth: $('msMonth'), msVisits: $('msVisits'), msCheck: $('msCheck'), msWater: $('msWater'), msWaterSub: $('msWaterSub'),
      msGap: $('msGap'), msBill: $('msBill'), msBillSub: $('msBillSub'),
      drawer: $('drawer'), drawerBackdrop: $('drawerBackdrop'),
      modalBackdrop: $('modalBackdrop'), toast: $('toast')
    };
  }

  function init() {
    cacheEls();
    cfg = loadCfg();
    activeEngine();
    fitStage();
    bindEvents();
    initChannel();
    renderAll();
    tick();
    setInterval(tick, 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { tick(); if (state.mode === 'supabase') scheduleSync(0); }
    });

    // 자동 재연결 (이전에 Supabase 연결 상태였고 키가 저장돼 있으면)
    if (cfg.url && cfg.key && cfg.enabled) {
      $('sbUrl').value = cfg.url;
      $('sbKey').value = cfg.key;
      connectSupabase(true);
    }

    // 테스트/디버그 훅 (읽기 전용 상태 확인용)
    window.__forkcareTV = {
      version: '1.0',
      getState: function () { return state; },
      compute: function () { return compute(); },
      openDrawer: openDrawer,
      completeVisit: completeVisit,
      applyCsvText: applyCsvText,
      resetDemo: resetDemo,
      broadcastChannel: CH_NAME,
      importFieldApp: importFieldApp
    };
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
