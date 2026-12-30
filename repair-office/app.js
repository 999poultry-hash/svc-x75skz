/* ==========================================================================
 * 정비관제 — 출장·수리 이력 · 정산 관제 · 사무실 PC 입력 프로토타입 (app.js)
 *  - 전부 가상 샘플 데이터 (실거래처·실인물·실연락처 0건)
 *  - 저장: localStorage('repair-office-v1')
 *  - 시드 날짜는 "오늘" 기준 상대 오프셋으로 생성 → 언제 열어도 오늘 의뢰·장기 입고가 살아 있음
 *  - 금액 자동계산(원 단위 정수 반올림) · 감사 로그 · 권한(admin/office/tech)
 * ========================================================================== */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'repair-office-v1';
  var SCHEMA = 'repair-office-v1';

  /* ───────────────────────── 공통 유틸 ───────────────────────── */
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function pad3(n) { return n < 100 ? ('00' + n).slice(-3) : '' + n; }
  var KST_MS = 9 * 3600 * 1000;
  function kstParts(dt) {
    var d = dt instanceof Date ? dt : new Date(dt);
    var k = new Date(d.getTime() + KST_MS);
    return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1, d: k.getUTCDate(), hh: k.getUTCHours(), mm: k.getUTCMinutes(), ss: k.getUTCSeconds() };
  }
  function dateOf(dt) {
    if (!dt) return null;
    if (typeof dt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dt)) return dt;
    var p = kstParts(dt);
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.d);
  }
  function todayStr() { var p = kstParts(new Date()); return p.y + '-' + pad2(p.m) + '-' + pad2(p.d); }
  function nowIsoKst() {
    var p = kstParts(new Date());
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.d) + 'T' + pad2(p.hh) + ':' + pad2(p.mm) + ':' + pad2(p.ss) + '+09:00';
  }
  function isoAt(dayStr, hh, mm) { return dayStr + 'T' + pad2(hh) + ':' + pad2(mm) + ':00+09:00'; }
  function dateToUTC(s) { var p = String(s).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function daysBetween(a, b) { return Math.round((dateToUTC(b) - dateToUTC(a)) / 86400000); }
  function addDays(s, n) {
    var d = new Date(dateToUTC(s) + n * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function mmdd(dt) { var s = dateOf(dt); return s ? s.slice(5, 7) + '/' + s.slice(8, 10) : '—'; }
  function mmddhm(dt) { if (!dt) return '—'; var p = kstParts(dt); return pad2(p.m) + '-' + pad2(p.d) + ' ' + pad2(p.hh) + ':' + pad2(p.mm); }
  function fmtWon(n) {
    n = Math.round(Number(n) || 0);
    var neg = n < 0; n = Math.abs(n);
    var s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }
  function won(n) { return '₩' + fmtWon(n); }
  function fmtMan(n) {
    n = Math.round(Number(n) || 0);
    if (Math.abs(n) < 10000) return fmtWon(n);
    var r = Math.round(n / 1000) / 10; // 만원 단위 소수 1자리
    var s = (r % 1 === 0) ? String(r) : r.toFixed(1);
    return s + '만';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var seq = 0;
  function uid(p) { seq += 1; return (p || 'id') + '-' + Date.now().toString(36) + '-' + seq.toString(36); }
  function toInt(v) { var n = parseInt(String(v == null ? '' : v).replace(/[^\d-]/g, ''), 10); return isNaN(n) ? 0 : n; }
  function normPartName(n) { return String(n || '').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase(); }
  function $(id) { return document.getElementById(id); }

  /* ───────────────────────── 상수 · 라벨 ───────────────────────── */
  var STEPS = [
    { key: 'requested', label: '접수' }, { key: 'assigned', label: '배정' }, { key: 'en_route', label: '출장중' },
    { key: 'checked_in', label: '입고수리' }, { key: 'completed', label: '완료' }, { key: 'billed', label: '청구' }, { key: 'paid', label: '입금완료' }
  ];
  var ORDER = STEPS.map(function (s) { return s.key; });
  var STATUS_LABEL = { requested: '접수', assigned: '배정', en_route: '출장중', checked_in: '입고수리', completed: '완료', billed: '청구', paid: '입금완료', warranty: '보증·무상', cancelled: '취소' };
  var STATUS_TONE = { requested: 'slate', assigned: 'slate', en_route: 'amber', checked_in: 'blue', completed: 'green', billed: 'cyan', paid: 'green', warranty: 'violet', cancelled: 'slate' };
  var PAY_METHODS = [
    { key: 'invoice_monthly', short: '계산서 월말', label: '세금계산서(월말)' },
    { key: 'invoice_immediate', short: '계산서 즉시', label: '세금계산서(즉시)' },
    { key: 'cash', short: '현금', label: '현금' },
    { key: 'card', short: '카드', label: '카드' },
    { key: 'credit', short: '외상(미수)', label: '외상(미수)' },
    { key: 'warranty', short: '보증·무상', label: '보증·무상' }
  ];
  var PAY_LABEL = {}, PAY_SHORT = {};
  PAY_METHODS.forEach(function (m) { PAY_LABEL[m.key] = m.label; PAY_SHORT[m.key] = m.short; });
  var INVOICE_METHODS = ['invoice_monthly', 'invoice_immediate', 'credit'];
  var VAT_LABEL = { excluded: '별도 10%', included: '포함', exempt: '면세' };
  var PAY_STATUS_LABEL = { not_billed: '청구 전', unpaid: '청구 후 미수', partial: '부분 입금', paid: '입금완료', warranty: '보증·무상' };
  var MAKERS = ['도요타', '니찌유', '두산', '현대', '코마츠', 'TCM', '클라크', '미상'];
  var ERROR_QUICK = ['A5', 'C1', 'E0', 'A9'];
  var REGION_GROUPS = ['대구', '경북', '경남', '부산울산', '수도권', '충청', '호남', '기타'];
  var SIGUNGU_REGION = {
    '달서구': '대구', '북구': '대구', '수성구': '대구', '달성군': '대구', '동구': '대구',
    '경산시': '경북', '칠곡군': '경북', '구미시': '경북', '안동시': '경북', '성주군': '경북', '포항시': '경북', '김천시': '경북',
    '전주시': '호남', '청주시': '충청', '사하구': '부산울산', '시흥시': '수도권', '함안군': '경남', '거제시': '경남', '산청군': '경남', '창원시': '경남'
  };
  var AUDIT_CAT = { insert: '신규', status: '상태', edit: '수정', parts: '부품', payment: '결제', batch: '일괄', delete: '삭제' };
  var ROLE_LABEL = { admin: '대표', office: '경리', tech: '기사' };

  /* 원터치 부품 카탈로그 (카톡 TOP 부품 · 가격은 가상 기본단가 · 정수 원) */
  var PARTS_CATALOG = [
    { code: 'EPS-01', name: 'EPS 모터', spec: 'ACM 48V', price: 520000, top: true },
    { code: 'SEN-01', name: '핸들 센서', spec: '각도 0-5V', price: 88000, top: true },
    { code: 'PKT-01', name: '틸트 패킹', spec: '실린더 45Ø', price: 46000, top: true },
    { code: 'HOS-01', name: '유압호스', spec: '1/2" 1.2m', price: 38000, top: true },
    { code: 'BAT-400', name: '밧데리 400Ah', spec: '48V 400Ah', price: 3300000, top: true },
    { code: 'TIR-01', name: '타이어', spec: '18×7-8', price: 55000, top: true },
    { code: 'WHL-LD', name: '로드휠', spec: '125×60', price: 45000, top: true },
    { code: 'BRK-PD', name: '브레이크 패드', spec: '전륜', price: 38000, top: true },
    { code: 'SW-MAG', name: '마그네트 스위치', spec: '후진 48V', price: 110000 },
    { code: 'MCY-01', name: '마스터실린더', spec: '전륜 3/4"', price: 60000 },
    { code: 'OIL-BRK', name: '브레이크액', spec: 'DOT4 500ml', price: 14000 },
    { code: 'CON-01', name: '배선 커넥터', spec: '2P 250V', price: 16000 },
    { code: 'CHG-BD', name: '충전기 기판', spec: '48V 30A', price: 320000 },
    { code: 'WHL-FK', name: '포크 휠', spec: 'Ø80', price: 63000 },
    { code: 'CHN-LT', name: '리프트 체인', spec: '3단 LH', price: 50000 },
    { code: 'CAB-BT', name: '배터리 케이블', spec: '50SQ 1m', price: 75000 },
    { code: 'SW-LMT', name: '리미트 스위치', spec: '상승 정지', price: 42000 },
    { code: 'PLG-05', name: '5P 플러그', spec: '배터리 5P', price: 12000 }
  ];
  function catalogByCode(code) {
    var c = String(code || '').trim().toUpperCase();
    for (var i = 0; i < PARTS_CATALOG.length; i++) if (PARTS_CATALOG[i].code === c) return PARTS_CATALOG[i];
    return null;
  }
  function catalogByName(name) {
    var n = normPartName(name);
    for (var i = 0; i < PARTS_CATALOG.length; i++) if (normPartName(PARTS_CATALOG[i].name) === n) return PARTS_CATALOG[i];
    return null;
  }

  /* ───────────────────────── 금액 자동계산 (원 단위 · 정수 반올림) ───────────────────────── */
  // 공급가액 = 부품대 + 공임 + 운임 − DC
  // 부가세 = 별도: round(공급가 × 10%) · 포함: round(공급가 × 10/110) · 면세: 0
  // 합계 = 별도: 공급가 + 부가세 · 포함/면세: 공급가
  function partAmount(p, jobIsWarranty) {
    if (jobIsWarranty || p.is_warranty) return 0;
    var q = Number(p.qty) || 0;
    var u = Math.round(Number(p.unit_price) || 0);
    return Math.round(q * u);
  }
  function calcAmounts(job) {
    var isW = !!job.is_warranty || job.payment_method === 'warranty' || job.status === 'warranty';
    if (isW) return { parts_amount: 0, labor_fee: 0, freight_fee: 0, base: 0, discount_amount: 0, supply_amount: 0, vat_amount: 0, total_amount: 0 };
    var parts_amount = 0;
    (job.parts || []).forEach(function (p) { parts_amount += partAmount(p, false); });
    var labor = Math.round(Number(job.labor_fee) || 0);
    var freight = Math.round(Number(job.freight_fee) || 0);
    var base = Math.max(parts_amount + labor + freight, 0);
    var disc = 0;
    if (job.discount_mode === 'amount') {
      disc = Math.min(Math.max(Math.round(Number(job.discount_value) || 0), 0), base);
    } else if (job.discount_mode === 'percent') {
      var pct100 = Math.min(Math.max(Math.round((Number(job.discount_value) || 0) * 100), 0), 10000);
      disc = Math.floor((base * pct100 + 5000) / 10000);
    }
    var supply = Math.max(base - disc, 0);
    var vat = 0;
    if (job.vat_mode === 'excluded') vat = Math.floor((supply * 10 + 50) / 100);
    else if (job.vat_mode === 'included') vat = Math.floor((supply * 10 + 55) / 110);
    var total = (job.vat_mode === 'excluded') ? supply + vat : supply;
    return { parts_amount: parts_amount, labor_fee: labor, freight_fee: freight, base: base, discount_amount: disc, supply_amount: supply, vat_amount: vat, total_amount: total };
  }
  function withAmounts(job) {
    var c = calcAmounts(job);
    job.parts_amount = c.parts_amount;
    job.discount_amount = c.discount_amount;
    job.supply_amount = c.supply_amount;
    job.vat_amount = c.vat_amount;
    job.total_amount = c.total_amount;
    return job;
  }
  function isWarrantyJob(j) { return !!j.is_warranty || j.payment_method === 'warranty' || j.status === 'warranty'; }

  /* ───────────────────────── 시드 데이터 (가상 20건) ───────────────────────── */
  var SEED_CLIENTS = [
    ['c01', '성서물류 A사', '대구', '달서구', '대구'],
    ['c02', '경산포장 B사', '경북', '경산시', '경북'],
    ['c03', '왜관금속 C사', '경북', '칠곡군', '경북'],
    ['c04', '구미전자 D사', '경북', '구미시', '경북'],
    ['c05', '안동식품 E사', '경북', '안동시', '경북'],
    ['c06', '성주섬유 F사', '경북', '성주군', '경북'],
    ['c07', '포항스틸 G사', '경북', '포항시', '경북'],
    ['c08', '김천물산 H사', '경북', '김천시', '경북'],
    ['c09', '북구물류 I사', '대구', '북구', '대구'],
    ['c10', '달성기계 J사', '대구', '달성군', '대구'],
    ['c11', '대구수성 K사', '대구', '수성구', '대구'],
    ['c12', '동구금속 L사', '대구', '동구', '대구'],
    ['c13', '부산항만 M사', '부산', '사하구', '부산울산'],
    ['c14', '시흥정밀 N사', '경기', '시흥시', '수도권'],
    ['c15', '함안정공 O사', '경남', '함안군', '경남'],
    ['c16', '거제조선기재 P사', '경남', '거제시', '경남'],
    ['c17', '산청제재 Q사', '경남', '산청군', '경남'],
    ['c18', '오송바이오 R사', '충북', '청주시', '충청'],
    ['c19', '전주기계 S사', '전북', '전주시', '호남'],
    ['c20', '창원기계 T사', '경남', '창원시', '경남']
  ];
  var SEED_EQUIP = [
    ['e01', 'c01', 'electric', '도요타', '7FB15', 1.5, '호기 02', '32B-1A4', 3920],
    ['e02', 'c02', 'electric', '도요타', '7FB15', 1.5, '호기 03', '32B-1F2', 4820],
    ['e03', 'c03', 'electric', '도요타', '6FB', 1.5, '호기 01', '31A-2C7', 6240],
    ['e04', 'c04', 'electric', '도요타', '7FBR15', 1.5, '호기 05', '32B-3D1', 5100],
    ['e05', 'c05', 'diesel', '도요타', '8FD25', 2.5, '호기 02', '33C-1E8', 7860],
    ['e06', 'c06', 'electric', '도요타', '5FB', 1.5, '호기 04', '30A-4F2', 8340],
    ['e07', 'c07', 'electric', '두산', 'BR20S', 2.0, '호기 07', '32D-2G6', 2780],
    ['e08', 'c08', 'electric', '니찌유', 'FBRW15', 1.5, '호기 01', '31B-1H5', 4190],
    ['e09', 'c09', 'electric', '니찌유', 'FB50', 2.0, '호기 02', '30C-3I9', 5600],
    ['e10', 'c10', 'electric', '도요타', '7FB', 1.5, '호기 06', '31D-4J1', 3350],
    ['e11', 'c11', 'electric', '도요타', '7FB', 1.5, '호기 03', '31D-2K8', 4020],
    ['e12', 'c12', 'electric', '코마츠', '11형', 1.5, '호기 01', '30E-1L3', 6700],
    ['e13', 'c13', 'diesel', 'TCM', 'FD25', 2.5, '호기 08', '33F-2M4', 9120],
    ['e14', 'c14', 'electric', 'TCM', '7형', 1.5, '호기 02', '31F-3N7', 4460],
    ['e15', 'c15', 'electric', '도요타', '6FBR', 1.5, '호기 04', '31G-1O2', 5880],
    ['e16', 'c16', 'electric', '니찌유', 'FB75', 2.0, '호기 05', '32G-4P6', 3610],
    ['e17', 'c17', 'diesel', '니찌유', 'FHD25', 2.5, '호기 01', '33H-2Q9', 8050],
    ['e18', 'c18', 'electric', '도요타', '8FBE15', 1.5, '호기 01', '32H-4R1', 2940],
    ['e19', 'c19', 'electric', '도요타', '7FB15', 1.5, '호기 03', '32H-1S5', 4320],
    ['e20', 'c20', 'diesel', '현대', '25D-9', 2.5, '호기 02', '33J-3T8', 6150]
  ];
  // [id, dayOff, hh, mm] 기반 잡 시드 (오프셋 0 = 오늘)
  var SEED_JOBS = [
    { id: 'j01', c: 'c11', e: 'e11', st: 'checked_in', r: [-7, 9, 10], a: [-7, 9, 40], d: [-7, 11, 0], ci: [-7, 13, 20], tech: 'u-t03', hm: 4020, err: [], sym: '마스터실린더 누유 · 브레이크 밀림', tags: ['브레이크/베어링'], parts: [['마스터실린더', 1, 60000], ['브레이크액', 2, 14000]], labor: 130000, freight: 30000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [-7, 13, 20], memo: '부품 입고 대기 · 장기 입고' },
    { id: 'j02', c: 'c03', e: 'e03', st: 'checked_in', r: [-1, 9, 20], a: [-1, 9, 35], d: [-1, 9, 50], ci: [-1, 10, 40], tech: 'u-t01', hm: 6240, err: ['C1'], sym: '후진 불가 · 마그네트 접점 불량', tags: ['스위치/배선'], parts: [['마그네트 스위치', 1, 110000], ['배선 커넥터', 2, 16000]], labor: 120000, freight: 30000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [-1, 10, 40], memo: '후진 마그네트 접점 불량' },
    { id: 'j03', c: 'c16', e: 'e16', st: 'checked_in', r: [-6, 10, 5], a: [-6, 10, 20], d: [-6, 11, 0], ci: [-6, 14, 5], tech: 'u-t07', hm: 3610, err: [], sym: '틸트 실린더 누유 · 하강', tags: ['유압'], parts: [['틸트 패킹', 1, 46000], ['유압호스', 1, 38000]], labor: 110000, freight: 70000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [-6, 14, 5], memo: '거제 원거리 출장 · 실린더 패킹 입고 대기' },
    { id: 'j04', c: 'c18', e: 'e18', st: 'checked_in', r: [-2, 8, 40], a: [-2, 8, 55], d: [-2, 9, 10], ci: [-2, 11, 30], tech: 'u-t06', hm: 2940, err: ['E0'], sym: '충전 표시 없음 · 충전 불가', tags: ['충전기'], parts: [['충전기 기판', 1, 320000]], labor: 120000, freight: 110000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [-2, 11, 30], memo: '충전기 기판 발주 · 오송 원거리' },
    { id: 'j05', c: 'c02', e: 'e02', st: 'billed', parent: 'j13', r: [-5, 8, 50], a: [-5, 9, 5], d: [-5, 9, 30], ci: [-5, 13, 10], cm: [-3, 15, 0], co: [-3, 15, 30], b: [-3, 15, 40], tech: 'u-t01', hm: 4820, err: ['A5'], sym: '핸들 무감각 · EPS 경고등 · 주행 중 좌우 쏠림', tags: ['핸들/EPS'], parts: [['EPS 모터', 1, 520000], ['핸들 센서', 1, 88000]], labor: 180000, freight: 40000, dm: 'percent', dv: 5, pm: 'invoice_immediate', ps: 'unpaid', inv: true, invAt: -3, due: 2, by: 'u-t01', upd: [-3, 15, 40], memo: 'DC 5% — 단골 재방문 조정 · 계산서 즉시 발행' },
    { id: 'j06', c: 'c07', e: 'e07', st: 'billed', r: [-11, 9, 0], a: [-11, 9, 15], d: [-11, 9, 40], ci: [-11, 11, 10], cm: [-9, 13, 30], co: [-9, 14, 0], b: [-9, 14, 20], tech: 'u-t05', hm: 2780, err: [], sym: '포크 마모 · 소음', tags: ['마스트'], parts: [['포크 휠', 2, 63000], ['리프트 체인', 2, 50000]], labor: 140000, freight: 40000, pm: 'credit', ps: 'unpaid', inv: true, invAt: -9, due: -2, by: 'u-t05', upd: [-9, 14, 20], memo: '외상 14일 · 만기 초과' },
    { id: 'j07', c: 'c15', e: 'e15', st: 'billed', r: [-13, 13, 30], a: [-13, 13, 45], d: [-13, 14, 0], ci: [-13, 15, 20], cm: [-12, 14, 30], co: [-12, 15, 0], b: [-12, 15, 10], tech: 'u-t09', hm: 5880, err: [], sym: '브레이크 드럼 소음 · 타이어 편마모', tags: ['브레이크', '타이어'], parts: [['브레이크 패드', 2, 38000], ['타이어', 2, 55000]], labor: 100000, freight: 50000, pm: 'credit', ps: 'partial', inv: true, invAt: -12, due: -3, paid: 200000, by: 'u-t09', upd: [-9, 11, 0], memo: '계좌 부분 입금 200,000 · 잔액 미수' },
    { id: 'j08', c: 'c05', e: 'e05', st: 'completed', r: [-3, 10, 15], a: [-3, 10, 30], d: [-3, 10, 45], ci: [-3, 14, 0], cm: [-1, 16, 20], co: [-1, 16, 40], tech: 'u-t08', hm: 7860, err: [], sym: '유압 리프트 약함 · 호스 누유', tags: ['유압'], parts: [['유압호스', 2, 38000], ['브레이크 패드', 1, 38000]], labor: 150000, freight: 60000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-t08', upd: [-1, 16, 40], memo: '부품 조달 완료 · 계산서 월말 일괄 예정' },
    { id: 'j09', c: 'c14', e: 'e14', st: 'completed', r: [-2, 14, 0], a: [-2, 14, 15], d: [-2, 14, 30], ci: [-2, 16, 0], cm: [-1, 11, 0], co: [-1, 11, 20], tech: 'u-t10', hm: 4460, err: ['A9'], sym: '리미트 스위치 접점 불량 · 상승 정지 안 됨', tags: ['스위치'], parts: [['리미트 스위치', 2, 42000]], labor: 90000, freight: 110000, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-t10', upd: [-1, 11, 20], memo: '수도권 원정 출장 · 계산서 월말 일괄 예정' },
    { id: 'j10', c: 'c04', e: 'e04', st: 'paid', r: [-7, 11, 0], a: [-7, 11, 15], d: [-7, 11, 30], ci: [-7, 13, 0], cm: [-6, 15, 0], co: [-6, 15, 20], b: [-6, 15, 25], p: [-6, 15, 30], tech: 'u-t03', hm: 5100, err: [], sym: '배터리 방전 · 셀 저하', tags: ['배터리'], parts: [['밧데리 400Ah', 1, 3300000], ['배터리 케이블', 2, 75000]], labor: 150000, freight: 80000, dm: 'percent', dv: 2, pm: 'card', ps: 'paid', paid: 3967040, by: 'u-t03', upd: [-6, 15, 30], memo: '400Ah 신품 교체 · 카드 즉시 결제' },
    { id: 'j11', c: 'c06', e: 'e06', st: 'paid', parent: 'j14', r: [-2, 9, 40], a: [-2, 9, 50], d: [-2, 10, 5], ci: [-2, 13, 30], cm: [0, 10, 20], co: [0, 10, 40], b: [0, 10, 45], p: [0, 11, 0], tech: 'u-t04', hm: 8340, err: [], sym: '타이어 마모 · 로드휠 소음', tags: ['타이어'], parts: [['타이어', 4, 55000], ['로드휠', 2, 45000]], labor: 80000, freight: 30000, dm: 'amount', dv: 10000, pm: 'cash', ps: 'paid', paid: 451000, by: 'u-t04', upd: [0, 11, 0], memo: '로드휠 재교체 — DC 1만원 조정 · 현금 수령' },
    { id: 'j12', c: 'c01', e: 'e01', st: 'paid', r: [-3, 9, 30], a: [-3, 9, 45], d: [-3, 10, 0], ci: [-3, 11, 20], cm: [-2, 13, 50], co: [-2, 14, 10], b: [-1, 9, 0], p: [-1, 16, 0], tech: 'u-t02', hm: 3920, err: [], sym: '틸트 실린더 누유', tags: ['유압'], parts: [['틸트 패킹', 1, 46000], ['유압호스', 1, 38000], ['리프트 체인', 2, 50000]], labor: 150000, freight: 50000, pm: 'invoice_monthly', ps: 'paid', inv: true, invAt: -1, due: -1, paid: 422400, by: 'u-t02', upd: [-1, 16, 0], memo: '월말 계산서 발행 · 입금 완료' },
    { id: 'j13', c: 'c02', e: 'e02', st: 'paid', r: [-42, 14, 0], a: [-42, 14, 10], d: [-42, 14, 30], ci: [-42, 16, 0], cm: [-41, 13, 0], co: [-41, 13, 20], b: [-31, 9, 0], p: [-31, 10, 30], tech: 'u-t01', hm: 4610, err: ['A5'], sym: '핸들 센서 단선 · EPS 경고', tags: ['핸들/EPS'], parts: [['핸들 센서', 1, 88000]], labor: 90000, freight: 30000, pm: 'invoice_monthly', ps: 'paid', inv: true, invAt: -31, due: -31, paid: 228800, by: 'u-t01', upd: [-31, 10, 30], memo: '핸들 센서 교체 — 최근 재입고 건의 직전 이력' },
    { id: 'j14', c: 'c06', e: 'e06', st: 'paid', r: [-85, 10, 0], a: [-85, 10, 10], d: [-85, 10, 30], ci: [-85, 13, 0], cm: [-84, 11, 10], co: [-84, 11, 30], b: [-84, 11, 40], p: [-84, 14, 0], tech: 'u-t04', hm: 8010, err: [], sym: '로드휠 마모 · 주행 소음', tags: ['타이어'], parts: [['로드휠', 2, 45000]], labor: 80000, freight: 30000, pm: 'card', ps: 'paid', paid: 220000, by: 'u-t04', upd: [-84, 14, 0], memo: '로드휠 교체 — 최근 재교체 건의 직전 이력' },
    { id: 'j15', c: 'c09', e: 'e09', st: 'warranty', w: true, r: [-17, 10, 0], a: [-17, 10, 15], d: [-17, 10, 30], ci: [-17, 13, 0], cm: [-16, 11, 0], co: [-16, 11, 30], tech: 'u-t04', hm: 5600, err: [], sym: '리프트 실린더 누유 (A/S)', tags: ['유압', '보증'], parts: [['틸트 패킹', 1, 46000, true]], labor: 0, freight: 0, vat: 'exempt', pm: 'warranty', ps: 'warranty', by: 'u-t04', upd: [-16, 11, 30], memo: '보증 처리 — 청구 없음' },
    { id: 'j16', c: 'c13', e: 'e13', st: 'en_route', r: [0, 8, 15], a: [0, 8, 30], d: [0, 9, 5], tech: 'u-t08', hm: 9120, err: ['F7'], sym: '엔진 시동 지연 · 출력 저하', tags: ['기타'], parts: [], labor: 0, freight: 0, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [0, 9, 5], memo: '부산 사하구 · 엔진(디젤) 2.5톤 · 현장 출발' },
    { id: 'j17', c: 'c20', e: 'e20', st: 'en_route', r: [-1, 16, 40], a: [-1, 16, 55], d: [0, 8, 30], tech: 'u-t07', hm: 6150, err: [], sym: '유압 실린더 누유 · 포크 하강', tags: ['유압'], parts: [], labor: 0, freight: 0, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [0, 8, 30], memo: '창원 원거리 · 엔진(디젤) 2.5톤' },
    { id: 'j18', c: 'c08', e: 'e08', st: 'assigned', r: [-1, 15, 10], a: [0, 8, 40], tech: 'u-t09', hm: 4190, err: [], sym: '핸들 유격 · 조향 무거움', tags: ['핸들/EPS'], parts: [], labor: 0, freight: 0, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', upd: [0, 8, 40], memo: '오전 출장 예정' },
    { id: 'j19', c: 'c19', e: 'e19', st: 'requested', r: [0, 8, 5], tech: null, hm: 4320, err: ['A5'], sym: '경고등 점등 · 주행 불가', tags: ['핸들/EPS'], parts: [], labor: 0, freight: 0, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', memo: '전화 접수 · 전주 원정 출장 견적' },
    { id: 'j20', c: 'c17', e: 'e17', st: 'requested', r: [0, 9, 20], tech: null, hm: 8050, err: [], sym: '리프트 간헐 하강 · 유압 누유', tags: ['유압'], parts: [], labor: 0, freight: 0, pm: 'invoice_monthly', ps: 'not_billed', by: 'u-office', memo: '전화 접수 · 산청 원거리 방문 견적 필요' }
  ];

  function seedState() {
    var today = todayStr();
    // 오늘(오프셋 0) 시드 시각은 "지금"보다 앞 시간으로 당겨 배치 → 언제 열어도 시각 순서가 자연스럽고 미래 시각이 없음
    var SEED_DAY0_MAX = 11 * 60; // 11:00 이 오늘 시드의 마지막 시각
    function seedTime(dayOff, hh, mm) {
      if (dayOff !== 0) return [addDays(today, dayOff), hh, mm];
      var nowTs = Date.now();
      var ago = Math.max(0, (SEED_DAY0_MAX - (hh * 60 + mm)) + 15); // 분 전
      var q = kstParts(nowTs - ago * 60000);
      if (q.y + '-' + pad2(q.m) + '-' + pad2(q.d) !== today) {
        return [today, 0, 5 + Math.min(50, Math.floor(Math.max(0, (hh * 60 + mm) - 480) / 10))];
      }
      return [today, q.hh, q.mm];
    }
    function seedIso(dayOff, hh, mm) { var t = seedTime(dayOff, hh, mm); return isoAt(t[0], t[1], t[2]); }
    var users = [
      { id: 'u-admin', name: '김대표', role: 'admin', employee_no: 'E001' },
      { id: 'u-office', name: '이경리', role: 'office', employee_no: 'E002' },
      { id: 'u-t01', name: '김민수', role: 'tech', employee_no: 'T01' },
      { id: 'u-t02', name: '이준호', role: 'tech', employee_no: 'T02' },
      { id: 'u-t03', name: '박성훈', role: 'tech', employee_no: 'T03' },
      { id: 'u-t04', name: '최동욱', role: 'tech', employee_no: 'T04' },
      { id: 'u-t05', name: '정현우', role: 'tech', employee_no: 'T05' },
      { id: 'u-t06', name: '강태양', role: 'tech', employee_no: 'T06' },
      { id: 'u-t07', name: '윤지훈', role: 'tech', employee_no: 'T07' },
      { id: 'u-t08', name: '장재민', role: 'tech', employee_no: 'T08' },
      { id: 'u-t09', name: '한승우', role: 'tech', employee_no: 'T09' },
      { id: 'u-t10', name: '오세진', role: 'tech', employee_no: 'T10' }
    ];
    var userById = {}; users.forEach(function (u) { userById[u.id] = u; });

    var clients = SEED_CLIENTS.map(function (r) {
      return {
        id: r[0], name: r[1], biz_no: '000-00-' + pad3(parseInt(r[0].slice(1), 10)), contact_name: '담당 ' + r[1].slice(-2, -1),
        contact_phone: '010-XXXX-XXXX', sido: r[2], sigungu: r[3], address: r[2] + ' ' + r[3] + ' 일대(가상)', region_group: r[4]
      };
    });
    var equipment = SEED_EQUIP.map(function (r) {
      return { id: r[0], client_id: r[1], fuel_type: r[2], maker: r[3], model: r[4], ton_class: r[5], unit_no: r[6], serial_no: r[7], hour_meter: r[8] };
    });
    var eqById = {}; equipment.forEach(function (e) { eqById[e.id] = e; });

    function mkPart(jobId, n, a) {
      var name = a[0], qty = a[1], price = a[2], w = !!a[3];
      var cat = catalogByName(name);
      return { id: 'p-' + jobId + '-' + n, line_no: n, code: cat ? cat.code : '', name: cat ? cat.name : name, spec: cat ? cat.spec : '', qty: qty, unit_price: price, is_warranty: w };
    }
    var jobs = SEED_JOBS.map(function (o) {
      var eq = eqById[o.e];
      var j = {
        id: o.id, client_id: o.c, equipment_id: o.e, status: o.st, priority: 2, is_warranty: !!o.w, parent_job_id: o.parent || null,
        received_at: seedIso(o.r[0], o.r[1], o.r[2]),
        assigned_at: o.a ? seedIso(o.a[0], o.a[1], o.a[2]) : null,
        departed_at: o.d ? seedIso(o.d[0], o.d[1], o.d[2]) : null,
        checked_in_at: o.ci ? seedIso(o.ci[0], o.ci[1], o.ci[2]) : null,
        completed_at: o.cm ? seedIso(o.cm[0], o.cm[1], o.cm[2]) : null,
        checked_out_at: o.co ? seedIso(o.co[0], o.co[1], o.co[2]) : null,
        billed_at: o.b ? seedIso(o.b[0], o.b[1], o.b[2]) : null,
        paid_at: o.p ? seedIso(o.p[0], o.p[1], o.p[2]) : null,
        assigned_tech_id: o.tech || null, helper_tech_ids: o.helpers || [],
        fuel_type: eq.fuel_type, hour_meter: o.hm, error_codes: o.err || [],
        symptom: o.sym, tags: o.tags || [], parts: (o.parts || []).map(function (p, i) { return mkPart(o.id, i + 1, p); }),
        labor_fee: o.labor || 0, freight_fee: o.freight || 0,
        discount_mode: o.dm || 'none', discount_value: o.dv || 0, vat_mode: o.vat || 'excluded',
        payment_method: o.pm, payment_status: o.ps, invoice_issued: !!o.inv,
        invoice_issued_at: (o.invAt != null) ? addDays(today, o.invAt) : null,
        due_date: (o.due != null) ? addDays(today, o.due) : null,
        paid_amount: o.paid || 0, memo: o.memo || '',
        created_by: o.by || 'u-office', updated_by: o.by || 'u-office',
        created_at: seedIso(o.r[0], o.r[1], o.r[2]),
        updated_at: seedIso(o.upd ? o.upd[0] : o.r[0], o.upd ? o.upd[1] : o.r[1], o.upd ? o.upd[2] : o.r[2]),
        version: 1
      };
      withAmounts(j);
      return j;
    });

    // 접수번호 (R-YYMMDD-NNN) — 받은 시각 오름차순 날짜별 시퀀스
    var sorted = jobs.slice().sort(function (a, b) { return new Date(a.received_at) - new Date(b.received_at); });
    var seqByDay = {};
    sorted.forEach(function (j) {
      var d = dateOf(j.received_at);
      seqByDay[d] = (seqByDay[d] || 0) + 1;
      j.job_no = 'R-' + d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10) + '-' + pad3(seqByDay[d]);
    });

    // 시드 감사 로그
    var logs = [];
    function pushLog(at, userId, cat, text, job) {
      var u = userById[userId] || userById['u-office'];
      logs.push({ at: at, user_id: u.id, user_name: u.name, role: u.role, job_id: job ? job.id : null, job_no: job ? job.job_no : '', cat: cat, text: text });
    }
    jobs.forEach(function (j) {
      pushLog(j.created_at, j.created_by, 'insert', '샘플 시드 적립 · ' + j.symptom, j);
      var tu = j.assigned_tech_id || 'u-office';
      if (j.checked_in_at) pushLog(j.checked_in_at, tu, 'status', '입고수리 등록 (입고일 ' + dateOf(j.checked_in_at) + ')', j);
      if (j.billed_at) pushLog(j.billed_at, tu, 'status', '상태 ' + (j.status === 'warranty' ? '보증·무상' : '완료 → 청구') + ' · ' + (j.invoice_issued ? '계산서 ' + dateOf(j.invoice_issued_at) : (j.payment_method === 'cash' || j.payment_method === 'card' ? '계산서 없음(' + PAY_SHORT[j.payment_method] + ')' : '계산서 미발행')), j);
      if (j.paid_amount > 0 && j.paid_at) pushLog(j.paid_at, 'u-office', 'payment', (j.payment_status === 'partial' ? '부분 입금 ' : '입금완료 ') + won(j.paid_amount) + (j.payment_status === 'partial' ? ' · 잔액 미수' : ''), j);
    });
    logs.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    var auditLogs = logs.map(function (l, i) { l.id = i + 1; return l; });

    return {
      schema: SCHEMA, sample: true, rev: 1, seededOn: today, currentUserId: 'u-admin',
      users: users, clients: clients, equipment: equipment, jobs: jobs,
      auditLogs: auditLogs, nextAuditId: auditLogs.length + 1
    };
  }

  /* ───────────────────────── 상태 · 파생 ───────────────────────── */
  var S = null, D = null;
  var ui = {
    filter: { status: 'all', tech: 'all', region: 'all', sigungu: 'all', pay: 'all', q: '', inv: false, unpaid: false, long: false },
    selectedId: null, checked: {}, helperOpen: false, pasteRows: null, auditFilter: 'all', baseline: null
  };

  function loadState() {
    var raw = null;
    try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (raw) { try { S = JSON.parse(raw); } catch (e) { S = null; } }
    if (!S || S.schema !== SCHEMA || !S.jobs) S = seedState();
    S.jobs.forEach(withAmounts);
  }
  function saveState() {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) { /* quota */ }
  }
  function currentUser() {
    for (var i = 0; i < S.users.length; i++) if (S.users[i].id === S.currentUserId) return S.users[i];
    return S.users[0];
  }
  function perms() {
    var r = currentUser().role;
    return { role: r, editMoney: r !== 'tech', canInvoice: r !== 'tech', canPay: r !== 'tech', canDelete: r === 'admin', canBatchPay: r !== 'tech' };
  }
  function jobById(id) { for (var i = 0; i < S.jobs.length; i++) if (S.jobs[i].id === id) return S.jobs[i]; return null; }
  function techs() { return S.users.filter(function (u) { return u.role === 'tech'; }); }

  function invoicePending(j) {
    return !isWarrantyJob(j) && j.status !== 'cancelled' && (j.status === 'completed' || j.status === 'billed') &&
      !j.invoice_issued && INVOICE_METHODS.indexOf(j.payment_method) >= 0;
  }
  function outstandingOf(j, c) {
    if (isWarrantyJob(j) || j.status === 'cancelled') return 0;
    if (j.status !== 'billed' && j.status !== 'paid') return 0;
    if (j.payment_status !== 'unpaid' && j.payment_status !== 'partial') return 0;
    return Math.max((c ? c.total_amount : j.total_amount) - (Number(j.paid_amount) || 0), 0);
  }
  function canBatchInvoice(j) {
    if (isWarrantyJob(j) || j.invoice_issued) return false;
    if (INVOICE_METHODS.indexOf(j.payment_method) < 0) return false;
    return j.status === 'completed' || j.status === 'billed';
  }
  function canBatchPay(j) { return outstandingOf(j, D.calc[j.id]) > 0; }

  function computeRepeatAlerts() {
    var byEq = {};
    S.jobs.forEach(function (j) { if (j.status === 'cancelled' || !j.equipment_id) return; (byEq[j.equipment_id] = byEq[j.equipment_id] || []).push(j); });
    var map = {};
    S.jobs.forEach(function (cur) {
      if (cur.status === 'cancelled' || !cur.equipment_id) return;
      var curRec = dateOf(cur.received_at);
      (cur.parts || []).forEach(function (p) {
        if (p.is_warranty) return;
        var pname = normPartName(p.name);
        if (!pname) return;
        var best = null;
        (byEq[cur.equipment_id] || []).forEach(function (prev) {
          if (prev.id === cur.id) return;
          var done = prev.completed_at || prev.checked_out_at;
          if (!done) return;
          var dd = dateOf(done);
          if (dd >= curRec) return;
          var days = daysBetween(dd, curRec);
          if (days > 90) return;
          var has = (prev.parts || []).some(function (q) { return !q.is_warranty && normPartName(q.name) === pname; });
          if (!has) return;
          if (!best || dd > best.doneDate) best = { prev: prev, doneDate: dd, days: days };
        });
        if (best) {
          (map[cur.id] = map[cur.id] || []).push({ part_name: p.name, prev_job_no: best.prev.job_no, prev_id: best.prev.id, prev_done: best.doneDate, days: best.days });
        }
      });
    });
    return map;
  }

  function recompute() {
    var today = todayStr(), ym = today.slice(0, 7);
    var clientById = {}, eqById = {}, userById = {};
    S.clients.forEach(function (c) { clientById[c.id] = c; });
    S.equipment.forEach(function (e) { eqById[e.id] = e; });
    S.users.forEach(function (u) { userById[u.id] = u; });

    var calc = {};
    S.jobs.forEach(function (j) { withAmounts(j); calc[j.id] = calcAmounts(j); });

    var k = {
      todayCnt: 0, todayRecv: 0, todayAssigned: 0, todayDeparted: 0,
      checkedIn: 0, longWaitCount: 0, longWaitMax: 0,
      monthCount: 0, monthSupply: 0, monthVat: 0, monthTotal: 0,
      invPendCount: 0, invPendAmount: 0,
      recvTotal: 0, recvCount: 0, overdueCount: 0, overdueAmount: 0
    };
    var checkedDays = {}, invPendIds = [], recvIds = [];
    S.jobs.forEach(function (j) {
      if (j.status === 'cancelled') return;
      var c = calc[j.id];
      var rd = dateOf(j.received_at), ad = j.assigned_at ? dateOf(j.assigned_at) : null, dd = j.departed_at ? dateOf(j.departed_at) : null;
      var any = false;
      if (rd === today) { k.todayRecv++; any = true; }
      if (ad === today) { k.todayAssigned++; any = true; }
      if (dd === today) { k.todayDeparted++; any = true; }
      if (any) k.todayCnt++;
      if (j.status === 'checked_in') {
        k.checkedIn++;
        var cd = dateOf(j.checked_in_at || j.received_at);
        var days = daysBetween(cd, today);
        checkedDays[j.id] = days;
        if (days >= 5) { k.longWaitCount++; if (days > k.longWaitMax) k.longWaitMax = days; }
      }
      if (['completed', 'billed', 'paid'].indexOf(j.status) >= 0 && dateOf(j.received_at).slice(0, 7) === ym) {
        k.monthCount++; k.monthSupply += c.supply_amount; k.monthVat += c.vat_amount; k.monthTotal += c.total_amount;
      }
      if (invoicePending(j)) { k.invPendCount++; k.invPendAmount += c.total_amount; invPendIds.push(j.id); }
      var out = outstandingOf(j, c);
      if (out > 0) {
        k.recvTotal += out; k.recvCount++; recvIds.push(j.id);
        if (j.due_date && j.due_date < today) { k.overdueCount++; k.overdueAmount += out; }
      }
    });

    var clientStats = {}, eqStats = {};
    S.clients.forEach(function (c) { clientStats[c.id] = { id: c.id, job_count: 0, total: 0, last_date: null }; });
    S.equipment.forEach(function (e) { eqStats[e.id] = { id: e.id, job_count: 0, total: 0, last_date: null }; });
    S.jobs.forEach(function (j) {
      if (j.status === 'cancelled') return;
      var cs = clientStats[j.client_id];
      if (cs) { cs.job_count += 1; cs.total += calc[j.id].total_amount; var d = dateOf(j.checked_out_at || j.checked_in_at || j.received_at); if (!cs.last_date || d > cs.last_date) cs.last_date = d; }
      var es = eqStats[j.equipment_id];
      if (es) { es.job_count += 1; es.total += calc[j.id].total_amount; var d2 = dateOf(j.checked_out_at || j.checked_in_at || j.received_at); if (!es.last_date || d2 > es.last_date) es.last_date = d2; }
    });

    var repeatAlerts = computeRepeatAlerts();
    var repeatCount = 0;
    Object.keys(repeatAlerts).forEach(function (jid) { repeatCount += repeatAlerts[jid].length; });

    D = {
      today: today, calc: calc, clientById: clientById, eqById: eqById, userById: userById,
      kpi: k, clientStats: clientStats, eqStats: eqStats, repeatAlerts: repeatAlerts, repeatCount: repeatCount,
      checkedDays: checkedDays, invPendIds: invPendIds, recvIds: recvIds
    };
    return D;
  }

  /* ───────────────────────── 필터 ───────────────────────── */
  function filteredJobs() {
    var f = ui.filter;
    var q = f.q.trim().toLowerCase();
    var list = S.jobs.filter(function (j) {
      if (f.status !== 'all' && j.status !== f.status) return false;
      if (f.tech !== 'all') {
        if (f.tech === 'none') { if (j.assigned_tech_id) return false; }
        else if (j.assigned_tech_id !== f.tech) return false;
      }
      var cl = D.clientById[j.client_id], eq = D.eqById[j.equipment_id];
      if (f.region !== 'all' && (!cl || cl.region_group !== f.region)) return false;
      if (f.sigungu !== 'all' && (!cl || cl.sigungu !== f.sigungu)) return false;
      if (f.pay !== 'all' && j.payment_method !== f.pay) return false;
      if (f.inv && !invoicePending(j)) return false;
      if (f.unpaid && !(outstandingOf(j, D.calc[j.id]) > 0)) return false;
      if (f.long && !(j.status === 'checked_in' && (D.checkedDays[j.id] || 0) >= 5)) return false;
      if (q) {
        var hay = [j.job_no, cl ? cl.name : '', cl ? cl.sigungu : '', cl ? cl.region_group : '', eq ? eq.maker : '', eq ? eq.model : '', eq ? eq.serial_no : '', eq ? eq.unit_no : '',
          j.symptom, j.memo, (j.parts || []).map(function (p) { return p.code + ' ' + p.name + ' ' + p.spec; }).join(' '),
          (j.tags || []).join(' '), (j.error_codes || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    list.sort(function (a, b) { var d = new Date(b.received_at) - new Date(a.received_at); if (d) return d; return a.job_no < b.job_no ? 1 : -1; });
    return list;
  }

  /* ───────────────────────── 감사 로그 ───────────────────────── */
  function logAudit(cat, text, job) {
    var u = currentUser();
    S.nextAuditId = S.nextAuditId || 1;
    S.auditLogs.push({ id: S.nextAuditId++, at: nowIsoKst(), user_id: u.id, user_name: u.name, role: u.role, job_id: job ? job.id : null, job_no: job ? job.job_no : '', cat: cat, text: text });
  }

  /* ───────────────────────── 렌더: 상단 · KPI ───────────────────────── */
  function updateTodayLabel() {
    var t = todayStr();
    var wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(dateToUTC(t)).getUTCDay()];
    $('todayLabel').textContent = t.replace(/-/g, '.') + ' (' + wd + ')';
  }
  function renderRoles() {
    var cur = currentUser();
    Array.prototype.forEach.call(document.querySelectorAll('.rolebtn'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-uid') === cur.id);
    });
  }
  function renderKpi() {
    var k = D.kpi;
    var cards = [
      { key: 'today', tone: 'blue', lab: '오늘 의뢰·배정', val: String(k.todayCnt), unit: '건', sub: '접수 ' + k.todayRecv + ' · 배정 ' + k.todayAssigned + ' · 출장 ' + k.todayDeparted },
      { key: 'checkedin', tone: 'amber', lab: '입고 수리중 (장기 D+5↑)', val: String(k.checkedIn), unit: '건', sub: '장기 D+5↑ ' + k.longWaitCount + '건' + (k.longWaitMax ? ' · 최장 D+' + k.longWaitMax : ' · 장기 없음') },
      { key: 'sales', tone: 'green', lab: '당월 매출 (공급가+VAT)', val: '₩' + fmtWon(k.monthTotal), unit: '', sub: '공급가 ' + fmtWon(k.monthSupply) + ' + 부가세 ' + fmtWon(k.monthVat) + ' · ' + k.monthCount + '건' },
      { key: 'invoice', tone: k.invPendCount ? 'amber' : 'green', lab: '세금계산서 미발행', val: String(k.invPendCount), unit: '건', sub: '₩' + fmtWon(k.invPendAmount) + ' · 완료·청구 건 중' },
      { key: 'receivable', tone: k.recvTotal ? 'red' : 'green', lab: '미수금 합계', val: '₩' + fmtWon(k.recvTotal), unit: '', sub: k.recvCount + '건 · 연체 ' + k.overdueCount + '건 ₩' + fmtWon(k.overdueAmount) }
    ];
    $('kpis').innerHTML = cards.map(function (c) {
      return '<div class="kpi ' + c.tone + '" data-kpi="' + c.key + '">' +
        '<span class="k-lab">' + esc(c.lab) + '</span>' +
        '<div class="k-val"><b>' + esc(c.val) + '</b>' + (c.unit ? '<span>' + c.unit + '</span>' : '') + '</div>' +
        '<span class="k-sub">' + esc(c.sub) + '</span></div>';
    }).join('');
  }

  /* ───────────────────────── 렌더: 필터 툴바 ───────────────────────── */
  function countBy(fn) {
    var n = 0; S.jobs.forEach(function (j) { if (fn(j)) n++; }); return n;
  }
  function fillSelect(el, items, cur) {
    el.innerHTML = items.map(function (it) { return '<option value="' + esc(it[0]) + '">' + esc(it[1]) + '</option>'; }).join('');
    var ok = items.some(function (it) { return it[0] === cur; });
    el.value = ok ? cur : items[0][0];
    return el.value;
  }
  function populateFilters() {
    var f = ui.filter;
    var sItems = [['all', '전체 (' + S.jobs.length + ')']];
    STEPS.forEach(function (s) { sItems.push([s.key, s.label + ' (' + countBy(function (j) { return j.status === s.key; }) + ')']); });
    sItems.push(['warranty', '보증·무상 (' + countBy(function (j) { return j.status === 'warranty'; }) + ')']);
    f.status = fillSelect($('fStatus'), sItems, f.status);

    var tItems = [['all', '담당 전체']];
    var none = countBy(function (j) { return !j.assigned_tech_id; });
    if (none) tItems.push(['none', '미배정 (' + none + ')']);
    techs().forEach(function (u) { tItems.push([u.id, u.name + ' (' + countBy(function (j) { return j.assigned_tech_id === u.id; }) + ')']); });
    f.tech = fillSelect($('fTech'), tItems, f.tech);

    var regCount = {};
    S.jobs.forEach(function (j) { var cl = D.clientById[j.client_id]; if (cl) regCount[cl.region_group] = (regCount[cl.region_group] || 0) + 1; });
    var rItems = [['all', '권역 전체']];
    REGION_GROUPS.forEach(function (g) { if (regCount[g]) rItems.push([g, g + ' (' + regCount[g] + ')']); });
    f.region = fillSelect($('fRegion'), rItems, f.region);

    var sgCount = {};
    S.jobs.forEach(function (j) {
      var cl = D.clientById[j.client_id]; if (!cl) return;
      if (f.region !== 'all' && cl.region_group !== f.region) return;
      sgCount[cl.sigungu] = (sgCount[cl.sigungu] || 0) + 1;
    });
    var sgItems = [['all', '시군구 전체']];
    Object.keys(sgCount).sort().forEach(function (sg) { sgItems.push([sg, sg + ' (' + sgCount[sg] + ')']); });
    f.sigungu = fillSelect($('fSigungu'), sgItems, f.sigungu);

    var pItems = [['all', '결제 전체']];
    PAY_METHODS.forEach(function (m) { pItems.push([m.key, m.short + ' (' + countBy(function (j) { return j.payment_method === m.key; }) + ')']); });
    f.pay = fillSelect($('fPay'), pItems, f.pay);

    $('tgInvN').textContent = D.kpi.invPendCount;
    $('tgUnpaidN').textContent = D.kpi.recvCount;
    $('tgLongN').textContent = D.kpi.longWaitCount;
    $('tgInv').classList.toggle('on', !!f.inv);
    $('tgUnpaid').classList.toggle('on', !!f.unpaid);
    $('tgLong').classList.toggle('on', !!f.long);
    $('tgInv').classList.toggle('zero', !D.kpi.invPendCount);
    $('tgUnpaid').classList.toggle('zero', !D.kpi.recvCount);
    $('tgLong').classList.toggle('zero', !D.kpi.longWaitCount);
    if ($('qInput').value !== f.q) $('qInput').value = f.q;
  }

  /* ───────────────────────── 렌더: 목록 ───────────────────────── */
  function settlementTags(j, c, out) {
    var tags = [];
    if (isWarrantyJob(j)) return [{ tone: 'violet', text: '보증·무상' }];
    if (j.status === 'paid') {
      tags.push({ tone: 'green', text: '입금완료' });
      if (j.payment_method === 'cash' || j.payment_method === 'card') tags.push({ tone: 'slate', text: PAY_SHORT[j.payment_method] });
      return tags;
    }
    if (out > 0) {
      tags.push({ tone: 'red', text: '미수 ' + fmtMan(out) });
      var od = j.due_date ? daysBetween(j.due_date, todayStr()) : 0;
      if (od > 0) tags.push({ tone: 'red', text: '연체 D+' + od });
      else if (j.payment_status === 'partial') tags.push({ tone: 'amber', text: '부분입금' });
      else if (j.invoice_issued) tags.push({ tone: 'cyan', text: '계산서 발행' });
    } else if (invoicePending(j)) {
      tags.push({ tone: 'amber', text: '계산서 미발행' });
    } else if (j.invoice_issued) {
      tags.push({ tone: 'cyan', text: '계산서 발행' });
    } else if (j.payment_method === 'cash' || j.payment_method === 'card') {
      tags.push({ tone: 'slate', text: PAY_SHORT[j.payment_method] });
    } else if (j.status === 'billed') {
      tags.push({ tone: 'cyan', text: '청구' });
    } else {
      tags.push({ tone: 'slate', text: '청구 전' });
    }
    return tags;
  }
  function rowHtml(j) {
    var c = D.calc[j.id], cl = D.clientById[j.client_id], eq = D.eqById[j.equipment_id];
    var sel = ui.selectedId === j.id, chk = !!ui.checked[j.id];
    var rep = D.repeatAlerts[j.id];
    var out = outstandingOf(j, c);
    var tech = j.assigned_tech_id ? D.userById[j.assigned_tech_id] : null;
    var tags = settlementTags(j, c, out);
    return '<div class="grow' + (sel ? ' sel' : '') + (chk ? ' checked' : '') + '" data-id="' + j.id + '" role="row">' +
      '<span class="c-chk"><label title="일괄 처리 선택"><input type="checkbox" class="rowchk" data-id="' + j.id + '"' + (chk ? ' checked' : '') + '><span class="cbox"></span></label></span>' +
      '<div class="g-no"><b>' + esc(j.job_no) + '</b><small>' + mmdd(j.received_at) + ' 접수</small></div>' +
      '<span class="badge ' + STATUS_TONE[j.status] + '"><i></i>' + STATUS_LABEL[j.status] + '</span>' +
      '<div class="g-client"><b>' + esc(cl ? cl.name : '—') + '</b><small>' + esc(cl ? (cl.region_group + ' · ' + cl.sigungu) : '') + '</small></div>' +
      '<div class="g-eq"><span class="m"><span class="mk">' + esc(eq ? eq.maker : '') + '</span> ' + esc(eq ? eq.model : '') +
      (rep ? ' <span class="warn" title="90일 내 동일 부품 재수리: ' + esc(rep[0].part_name) + ' (' + rep[0].days + '일 전 ' + esc(rep[0].prev_job_no) + ')">⚠</span>' : '') + '</span>' +
      '<small>' + esc(eq ? eq.unit_no : '') + ' · ' + esc(eq ? eq.serial_no : '') + '</small></div>' +
      '<span class="g-tech' + (tech ? '' : ' none') + '">' + esc(tech ? tech.name : '미배정') + '</span>' +
      '<span class="g-total' + (c.total_amount ? '' : ' zero') + '">' + (c.total_amount ? fmtWon(c.total_amount) : '—') + '</span>' +
      '<div class="g-set">' + tags.map(function (t) { return '<span class="stag ' + t.tone + '">' + esc(t.text) + '</span>'; }).join('') + '</div>' +
      '</div>';
  }
  function renderList() {
    var list = filteredJobs();
    $('gbody').innerHTML = list.map(rowHtml).join('') || '<div class="pvempty" style="height:140px">조건에 맞는 접수 건이 없습니다</div>';
    $('filterCount').innerHTML = '표시 <b>' + list.length + '</b> / 전체 <b>' + S.jobs.length + '</b>건';
    // 전체 선택 상태
    var visChecked = list.filter(function (j) { return ui.checked[j.id]; }).length;
    var all = $('chkAll');
    all.checked = list.length > 0 && visChecked === list.length;
    all.indeterminate = visChecked > 0 && visChecked < list.length;
    return list;
  }

  function renderBatchBar() {
    var ids = Object.keys(ui.checked).filter(function (id) { return ui.checked[id] && jobById(id); });
    var P = perms();
    $('selCount').textContent = '선택 ' + ids.length + '건';
    var invList = ids.map(jobById).filter(canBatchInvoice);
    var payList = ids.map(jobById).filter(function (j) { return outstandingOf(j, D.calc[j.id]) > 0; });
    var bInv = $('btnBatchInv'), bPay = $('btnBatchPay');
    bInv.disabled = !(P.canBatchPay && invList.length > 0);
    bPay.disabled = !(P.canBatchPay && payList.length > 0);
    bInv.title = invList.length ? invList.length + '건 발행 가능' : '선택 건 중 계산서 발행 대상(완료·청구, 미발행) 없음';
    bPay.title = payList.length ? payList.length + '건 입금 처리 가능' : '선택 건 중 미수 금액 있는 건 없음';
    $('batchLock').classList.toggle('hidden', P.role !== 'tech');
    $('btnClearSel').classList.toggle('hidden', ids.length === 0);
  }

  /* ───────────────────────── 렌더: 편집기 ───────────────────────── */
  function partLabel(p) { return p.name + (p.spec ? ' (' + p.spec + ')' : ''); }
  function payStatusInfo(job) {
    if (isWarrantyJob(job)) return { t: '보증·무상', cls: 'warranty' };
    if (job.payment_status === 'paid') return { t: '입금완료', cls: 'paid' };
    if (job.payment_status === 'partial') return { t: '부분 입금', cls: 'partial' };
    if (job.payment_status === 'unpaid') return { t: '청구 후 미수', cls: 'unpaid' };
    return { t: '청구 전', cls: '' };
  }
  function renderSteps(job) {
    var isW = isWarrantyJob(job);
    var curIdx = ORDER.indexOf(job.status);
    var P = perms();
    $('warrantyNote').classList.toggle('hidden', !isW);
    $('steps').innerHTML = STEPS.map(function (s, i) {
      var cls = '';
      if (!isW && curIdx >= 0) { if (i < curIdx) cls = ' done'; else if (i === curIdx) cls = ' cur'; }
      var locked = P.role === 'tech' && (s.key === 'billed' || s.key === 'paid');
      return '<button type="button" class="step' + cls + '" data-step="' + s.key + '"' + ((isW || locked) ? ' disabled' : '') +
        ' title="' + esc(locked ? '기사 권한에서는 청구·입금 단계 전환 불가' : s.label + ' 단계로 전환') + '"><b>' + (i + 1) + '</b>' + s.label + '</button>';
    }).join('');
  }
  function renderHelperPop(job) {
    var pop = $('helperPop');
    if (!ui.helperOpen) { pop.classList.add('hidden'); $('edHelperBtn').setAttribute('aria-expanded', 'false'); return; }
    pop.classList.remove('hidden'); $('edHelperBtn').setAttribute('aria-expanded', 'true');
    var names = [];
    techs().forEach(function (u) { if ((job.helper_tech_ids || []).indexOf(u.id) >= 0) names.push(u.name); });
    pop.innerHTML = '<div class="phint">동행 기사 선택 (여러 명 가능 · 주 담당 제외)</div>' + techs().map(function (u) {
      var on = (job.helper_tech_ids || []).indexOf(u.id) >= 0;
      var isMain = job.assigned_tech_id === u.id;
      return '<button type="button" class="pchip' + (on ? ' on' : '') + '" data-uid="' + u.id + '"' + (isMain ? ' disabled' : '') + '>' + esc(u.name) + (on ? ' ✓' : '') + '</button>';
    }).join('');
    return names;
  }
  function renderEditor() {
    var job = jobById(ui.selectedId);
    if (!job) {
      var first = filteredJobs()[0] || S.jobs[0];
      if (first) { job = first; ui.selectedId = first.id; } else return;
    }
    var c = D.calc[job.id], cl = D.clientById[job.client_id], eq = D.eqById[job.equipment_id], tech = job.assigned_tech_id ? D.userById[job.assigned_tech_id] : null;
    var P = perms();
    var isW = isWarrantyJob(job);
    var cs = D.clientStats[job.client_id] || { job_count: 0, total: 0 };

    $('ehNo').textContent = job.job_no;
    $('ehClient').textContent = cl ? cl.name : '—';
    var st = $('ehStatus');
    st.className = 'badge ' + STATUS_TONE[job.status];
    st.innerHTML = '<i></i>' + STATUS_LABEL[job.status];
    $('ehSub').textContent = (cl ? cl.region_group + ' · ' + cl.sigungu + ' · ' : '') + (eq ? eq.maker + ' ' + eq.model + ' · ' + eq.unit_no + ' · ' + eq.serial_no : '') + (job.parent_job_id ? ' · 재수리(원건 ' + (jobById(job.parent_job_id) ? jobById(job.parent_job_id).job_no : job.parent_job_id) + ')' : '');
    $('ehHist').textContent = (cl ? cl.name.split(' ').pop() : '') + ' 누적 ' + cs.job_count + '회 · ' + won(cs.total);

    renderSteps(job);

    // ── 기본 정보 ──
    var techOpts = '<option value="">미배정</option>' + techs().map(function (u) {
      return '<option value="' + u.id + '"' + (job.assigned_tech_id === u.id ? ' selected' : '') + '>' + esc(u.name) + ' (' + u.employee_no + ')</option>';
    }).join('');
    $('edTech').innerHTML = techOpts;
    $('edTech').value = job.assigned_tech_id || '';
    var helperNames = (job.helper_tech_ids || []).map(function (id) { return D.userById[id] ? D.userById[id].name : id; });
    $('edHelperBtn').textContent = helperNames.length ? ('동행 ' + helperNames.length + '명 (' + helperNames.join(', ') + ') ▾') : '없음 ▾';
    $('edHelperBtn').classList.toggle('has', helperNames.length > 0);
    renderHelperPop(job);

    $('edRecv').value = dateOf(job.received_at);
    $('edHour').value = job.hour_meter == null ? '' : job.hour_meter;
    $('edMaker').innerHTML = MAKERS.map(function (m) { return '<option value="' + m + '">' + m + '</option>'; }).join('');
    $('edMaker').value = eq && MAKERS.indexOf(eq.maker) >= 0 ? eq.maker : '미상';
    $('edModel').value = eq ? eq.model : '';
    $('edUnit').value = eq ? eq.unit_no : '';
    $('edSerial').value = eq ? eq.serial_no : '';
    $('edErr').value = (job.error_codes || []).join(', ');
    $('edTags').value = (job.tags || []).join(', ');
    $('edSym').value = job.symptom || '';
    $('edMemo').value = job.memo || '';

    $('errChips').innerHTML = ERROR_QUICK.map(function (code) {
      var on = (job.error_codes || []).indexOf(code) >= 0;
      return '<button type="button" class="echip' + (on ? ' on' : '') + '" data-code="' + code + '">' + code + '</button>';
    }).join('');

    // ── 부품 라인 ──
    $('partsCnt').textContent = (job.parts || []).length + '건';
    var pbody = $('pbody');
    if (!job.parts || !job.parts.length) {
      pbody.className = 'pbody empty-state';
      pbody.innerHTML = '부품 없음 — 위의 TOP 칩을 누르거나 [＋ 행 추가]';
    } else {
      pbody.className = 'pbody';
      pbody.innerHTML = job.parts.map(function (p) {
        var amt = partAmount(p, isW);
        return '<div class="prow" data-pid="' + p.id + '">' +
          '<input class="code" type="text" value="' + esc(p.code || '') + '" aria-label="품목코드">' +
          '<input class="name" type="text" value="' + esc(partLabel(p)) + '" aria-label="품목명 규격">' +
          '<input class="qty mono" type="number" min="0" step="1" value="' + (p.qty == null ? 1 : p.qty) + '" aria-label="수량">' +
          '<input class="price mono" type="number" min="0" step="1000" value="' + (p.unit_price == null ? 0 : p.unit_price) + '" aria-label="단가">' +
          '<span class="amt' + (amt ? '' : ' zero') + '">' + (amt ? fmtWon(amt) : '0') + '</span>' +
          '<button type="button" class="pdel" title="행 삭제" aria-label="부품 행 삭제">✕</button></div>';
      }).join('');
    }
    $('topChips').innerHTML = PARTS_CATALOG.filter(function (x) { return x.top; }).map(function (x) {
      return '<button type="button" class="topchip" data-code="' + x.code + '" title="' + esc(x.name + ' (' + x.spec + ') · ' + won(x.price)) + '">' + esc(x.name) + '</button>';
    }).join('');
    $('btnAddPart').disabled = isW;

    var rep = D.repeatAlerts[job.id];
    var rw = $('repeatWarn');
    if (rep && rep.length) {
      rw.classList.remove('hidden');
      rw.innerHTML = '⚠ <b>90일 내 동일 부품 재수리</b> — ' + rep.map(function (r) {
        return esc(r.part_name) + ' · ' + r.days + '일 전 완료 (' + esc(r.prev_job_no) + ', ' + r.prev_done.slice(5).replace('-', '/') + ')';
      }).join(' / ');
    } else { rw.classList.add('hidden'); }

    // ── 금액 ──
    var lockMoney = !P.editMoney || isW;
    var lockPay = !P.canPay || isW;
    $('edLabor').value = job.labor_fee || 0;
    $('edFreight').value = job.freight_fee || 0;
    $('edDc').value = job.discount_value || 0;
    Array.prototype.forEach.call(document.querySelectorAll('#dcMode button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-dc') === (job.discount_mode === 'percent' ? 'percent' : 'amount'));
      b.disabled = lockMoney;
    });
    Array.prototype.forEach.call(document.querySelectorAll('#vatMode button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-vat') === job.vat_mode);
      b.disabled = lockMoney;
    });
    $('edLabor').disabled = isW; $('edFreight').disabled = isW; $('edDc').disabled = lockMoney;
    $('sumVatMode').textContent = VAT_LABEL[job.vat_mode];
    $('sumParts').textContent = fmtWon(c.parts_amount);
    $('sumSupply').textContent = fmtWon(c.supply_amount);
    $('sumVat').textContent = fmtWon(c.vat_amount);
    $('sumTotal').textContent = '₩' + fmtWon(c.total_amount);

    // ── 결제 · 경리 ──
    $('payChips').innerHTML = PAY_METHODS.map(function (m) {
      return '<button type="button" class="paychip' + (job.payment_method === m.key ? ' on' : '') + '" data-pay="' + m.key + '"' + (lockPay ? ' disabled' : '') + '>' + esc(m.short) + '</button>';
    }).join('');
    $('edInvChk').checked = !!job.invoice_issued;
    $('invChkWrap').classList.toggle('on', !!job.invoice_issued);
    $('edInvChk').disabled = lockPay;
    $('edInvDate').value = job.invoice_issued_at || '';
    $('edInvDate').disabled = lockPay;
    $('edDueDate').value = job.due_date || '';
    $('edDueDate').disabled = lockPay;
    $('edPaidAmt').value = job.paid_amount || 0;
    $('edPaidAmt').disabled = lockPay;
    $('edPaidDate').value = job.paid_at ? dateOf(job.paid_at) : '';
    $('edPaidDate').disabled = lockPay;
    var out = outstandingOf(job, c);
    $('payBal').textContent = '잔액 ' + won(out);
    $('payBal').classList.toggle('zero', out === 0);
    var ps = payStatusInfo(job);
    $('payStatus').textContent = ps.t;
    $('payStatus').className = 'pstat ' + ps.cls;
    $('lockMsg').classList.toggle('hidden', P.role !== 'tech');

    // ── 푸터 ──
    var lastLog = null;
    for (var i = S.auditLogs.length - 1; i >= 0; i--) { if (S.auditLogs[i].job_id === job.id) { lastLog = S.auditLogs[i]; break; } }
    $('lastLog').innerHTML = lastLog
      ? '최근 변경 <b>' + esc(lastLog.user_name) + '</b> · ' + mmddhm(lastLog.at) + ' · ' + esc(lastLog.text)
      : '최근 변경 —';
    $('lastLog').title = lastLog ? lastLog.text : '';
    $('btnDelete').classList.toggle('hidden', !P.canDelete);

    ui.baseline = snapshot(job, eq);
  }
  function snapshot(job, eq) {
    return {
      labor: job.labor_fee, freight: job.freight_fee, dcMode: job.discount_mode, dcVal: job.discount_value, vat: job.vat_mode,
      paid: job.paid_amount, inv: job.invoice_issued, invDate: job.invoice_issued_at, due: job.due_date, paidDate: job.paid_at ? dateOf(job.paid_at) : '',
      hour: job.hour_meter, err: (job.error_codes || []).join(', '), tags: (job.tags || []).join(', '), sym: job.symptom, memo: job.memo,
      recv: dateOf(job.received_at), tech: job.assigned_tech_id || '', maker: eq ? eq.maker : '', model: eq ? eq.model : '', unit: eq ? eq.unit_no : '', serial: eq ? eq.serial_no : '',
      pay: job.payment_method, status: job.status
    };
  }

  /* 금액만 라이브 갱신 (입력 중 포커스 유지) */
  function updateMoneyLive(job) {
    var c = calcAmounts(job);
    $('sumParts').textContent = fmtWon(c.parts_amount);
    $('sumSupply').textContent = fmtWon(c.supply_amount);
    $('sumVat').textContent = fmtWon(c.vat_amount);
    $('sumTotal').textContent = '₩' + fmtWon(c.total_amount);
    $('sumVatMode').textContent = VAT_LABEL[job.vat_mode];
    var isW = isWarrantyJob(job);
    Array.prototype.forEach.call(document.querySelectorAll('#pbody .prow'), function (row) {
      var p = (job.parts || []).filter(function (x) { return x.id === row.getAttribute('data-pid'); })[0];
      if (!p) return;
      var amt = partAmount(p, isW);
      var el = row.querySelector('.amt');
      el.textContent = amt ? fmtWon(amt) : '0';
      el.classList.toggle('zero', !amt);
    });
    var out = outstandingOf(job, c);
    $('payBal').textContent = '잔액 ' + won(out);
    $('payBal').classList.toggle('zero', out === 0);
  }

  function renderAll() {
    recompute();
    updateTodayLabel();
    renderRoles();
    renderKpi();
    populateFilters();
    renderList();
    renderEditor();
    renderBatchBar();
  }

  /* ───────────────────────── 토스트 ───────────────────────── */
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2400);
  }

  /* ───────────────────────── 상태 변경 로직 ───────────────────────── */
  function ensureForward(job, targetKey) {
    var ti = ORDER.indexOf(targetKey);
    var now = nowIsoKst(), today = todayStr();
    var cur = ORDER.indexOf(job.status);
    if (cur < 0) cur = 0;
    for (var i = cur + 1; i <= ti; i++) {
      var k = ORDER[i];
      if (!job.assigned_at) job.assigned_at = now;
      if (i >= ORDER.indexOf('en_route') && !job.departed_at) job.departed_at = now;
      if (i >= ORDER.indexOf('checked_in') && !job.checked_in_at) job.checked_in_at = now;
      if (i >= ORDER.indexOf('completed')) { if (!job.completed_at) job.completed_at = now; if (!job.checked_out_at) job.checked_out_at = now; }
      if (i >= ORDER.indexOf('billed')) {
        if (!job.billed_at) job.billed_at = now;
        if (INVOICE_METHODS.indexOf(job.payment_method) >= 0 && !job.invoice_issued) { job.invoice_issued = true; job.invoice_issued_at = today; }
        if (!job.due_date) job.due_date = addDays(today, 14);
        if (job.payment_status === 'not_billed') job.payment_status = 'unpaid';
      }
      if (i >= ORDER.indexOf('paid')) {
        job.paid_amount = calcAmounts(job).total_amount;
        job.payment_status = 'paid';
        if (!job.paid_at) job.paid_at = now;
      }
    }
  }
  function clearBackward(job, targetKey) {
    var ti = ORDER.indexOf(targetKey);
    if (ti < ORDER.indexOf('billed')) {
      job.billed_at = null; job.invoice_issued = false; job.invoice_issued_at = null; job.due_date = null;
      job.payment_status = 'not_billed'; job.paid_amount = 0; job.paid_at = null;
    } else if (ti < ORDER.indexOf('paid')) {
      job.paid_amount = 0; job.paid_at = null;
      job.payment_status = job.invoice_issued ? 'unpaid' : 'not_billed';
    }
    if (ti < ORDER.indexOf('completed')) { job.completed_at = null; job.checked_out_at = null; }
    if (ti < ORDER.indexOf('checked_in')) { job.checked_in_at = null; }
    if (ti < ORDER.indexOf('en_route')) { job.departed_at = null; }
    if (ti < ORDER.indexOf('assigned')) { job.assigned_at = null; }
  }
  function setStatus(job, target) {
    if (isWarrantyJob(job)) { toast('보증·무상 처리 건은 단계 전환 잠금'); return; }
    if (job.status === target) return;
    var fromLabel = STATUS_LABEL[job.status];
    var ci = ORDER.indexOf(job.status), ti = ORDER.indexOf(target);
    if (ci < 0) ci = 0;
    if (ti > ci) ensureForward(job, target); else clearBackward(job, target);
    job.status = target;
    job.version = (job.version || 1) + 1;
    job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
    logAudit('status', '상태 ' + fromLabel + ' → ' + STATUS_LABEL[target] + (target === 'billed' && job.invoice_issued ? ' · 계산서 ' + job.invoice_issued_at : '') + (target === 'paid' ? ' · ' + won(job.paid_amount) + ' 입금' : ''), job);
    withAmounts(job);
    saveState();
    renderAll();
    toast('상태: ' + fromLabel + ' → ' + STATUS_LABEL[target]);
  }

  function runBatchInvoice() {
    var list = Object.keys(ui.checked).filter(function (id) { return ui.checked[id]; }).map(jobById).filter(Boolean).filter(canBatchInvoice);
    if (!list.length) { toast('선택 건 중 계산서 발행 대상이 없습니다'); return; }
    var today = todayStr(), now = nowIsoKst();
    list.forEach(function (j) {
      var fromLabel = STATUS_LABEL[j.status];
      j.invoice_issued = true; j.invoice_issued_at = today;
      if (!j.billed_at) j.billed_at = now;
      if (!j.due_date) j.due_date = addDays(today, 14);
      if (j.payment_status === 'not_billed') j.payment_status = 'unpaid';
      j.status = 'billed';
      j.version = (j.version || 1) + 1;
      j.updated_by = S.currentUserId; j.updated_at = now;
      logAudit('batch', '일괄 세금계산서 발행완료 — ' + fromLabel + ' → 청구 · 계산서일 ' + today + ' · 만기 ' + j.due_date + ' · ' + won(D.calc[j.id].total_amount), j);
    });
    withAmountsAll();
    saveState();
    renderAll();
    toast(list.length + '건 세금계산서 발행완료 · 미수로 전환');
  }
  function runBatchPay() {
    var list = Object.keys(ui.checked).filter(function (id) { return ui.checked[id]; }).map(jobById).filter(Boolean).filter(function (j) { return outstandingOf(j, D.calc[j.id]) > 0; });
    if (!list.length) { toast('선택 건 중 미수 금액이 있는 건이 없습니다'); return; }
    var now = nowIsoKst();
    list.forEach(function (j) {
      var out = outstandingOf(j, D.calc[j.id]);
      var total = D.calc[j.id].total_amount;
      j.paid_amount = total; j.paid_at = now; j.payment_status = 'paid'; j.status = 'paid';
      j.version = (j.version || 1) + 1;
      j.updated_by = S.currentUserId; j.updated_at = now;
      logAudit('batch', '일괄 입금완료 — ' + won(out) + ' 입금 (' + won(total) + ' 전액)', j);
    });
    withAmountsAll();
    saveState();
    renderAll();
    toast(list.length + '건 입금완료 처리');
  }
  function withAmountsAll() { S.jobs.forEach(withAmounts); }

  /* ───────────────────────── CSV 내보내기 ───────────────────────── */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function buildCsv(list) {
    var header = ['접수번호', '접수일', '상태', '업체명', '권역', '시군구', '담당기사', '동행기사', '제조사', '모델', '호기', '차대번호', '가동시간',
      '에러코드', '옵션태그', '증상', '부품내역', '부품대', '공임', '운임', 'DC방식', 'DC값', 'DC금액', '공급가액', '부가세방식', '부가세액', '수리비용합계',
      '결제방식', '계산서발행', '계산서발행일', '입금만기일', '입금액', '잔액', '메모'];
    var lines = [header.map(csvCell).join(',')];
    list.forEach(function (j) {
      var c = D.calc[j.id], cl = D.clientById[j.client_id], eq = D.eqById[j.equipment_id];
      var tech = j.assigned_tech_id && D.userById[j.assigned_tech_id] ? D.userById[j.assigned_tech_id].name : '';
      var helpers = (j.helper_tech_ids || []).map(function (id) { return D.userById[id] ? D.userById[id].name : id; }).join(' ');
      var out = outstandingOf(j, c);
      var row = [j.job_no, dateOf(j.received_at), STATUS_LABEL[j.status], cl ? cl.name : '', cl ? cl.region_group : '', cl ? cl.sigungu : '', tech, helpers,
        eq ? eq.maker : '', eq ? eq.model : '', eq ? eq.unit_no : '', eq ? eq.serial_no : '', j.hour_meter == null ? '' : j.hour_meter,
        (j.error_codes || []).join(' '), (j.tags || []).join(' '), j.symptom || '',
        (j.parts || []).map(function (p) { return p.code + ' ' + partLabel(p) + ' x' + p.qty + ' @' + p.unit_price; }).join(' | '),
        c.parts_amount, c.labor_fee, c.freight_fee, j.discount_mode, j.discount_value, c.discount_amount, c.supply_amount, j.vat_mode, c.vat_amount, c.total_amount,
        PAY_LABEL[j.payment_method] || j.payment_method, j.invoice_issued ? 'Y' : 'N', j.invoice_issued_at || '', j.due_date || '', j.paid_amount || 0, out, j.memo || ''];
      lines.push(row.map(csvCell).join(','));
    });
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }
  function exportCsv() {
    var list = filteredJobs();
    var csv = buildCsv(list);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '정비관제_수리이력_' + todayStr() + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 400);
    toast(list.length + '건 CSV 내보내기 (UTF-8 BOM)');
  }

  /* ───────────────────────── 감사 로그 모달 ───────────────────────── */
  function auditBucket(cat) { return (cat === 'parts' || cat === 'edit') ? 'edit' : cat; }
  function renderAuditModal() {
    var counts = { all: S.auditLogs.length, batch: 0, status: 0, payment: 0, edit: 0, insert: 0 };
    S.auditLogs.forEach(function (a) { var b = auditBucket(a.cat); if (counts[b] != null) counts[b]++; });
    var chips = [['all', '전체'], ['batch', '일괄'], ['status', '상태'], ['payment', '결제'], ['edit', '수정·부품'], ['insert', '신규']];
    $('auditFilters').innerHTML = chips.map(function (ch) {
      return '<button type="button" class="achip' + (ui.auditFilter === ch[0] ? ' on' : '') + '" data-cat="' + ch[0] + '">' + ch[1] + '<b>' + counts[ch[0]] + '</b></button>';
    }).join('');
    var rows = S.auditLogs.slice().sort(function (a, b) { return b.id - a.id; })
      .filter(function (a) { return ui.auditFilter === 'all' || auditBucket(a.cat) === ui.auditFilter; });
    var total = rows.length;
    rows = rows.slice(0, 150);
    $('auditBody').innerHTML = rows.map(function (a) {
      return '<div class="arow' + (a.cat === 'batch' ? ' batch' : '') + '" data-id="' + a.id + '" data-cat="' + a.cat + '">' +
        '<span class="at">' + mmddhm(a.at) + '</span>' +
        '<span class="au"><b>' + esc(a.user_name) + '</b><small>' + (ROLE_LABEL[a.role] || a.role) + '</small></span>' +
        '<span class="aj">' + esc(a.job_no || '—') + '</span>' +
        '<span><span class="abadge ' + a.cat + '">' + AUDIT_CAT[a.cat] + '</span></span>' +
        '<span class="ax" title="' + esc(a.text) + '">' + esc(a.text) + '</span></div>';
    }).join('') || '<div class="pvempty">기록 없음</div>';
    $('auditCount').textContent = '표시 ' + rows.length + '건 / 전체 ' + total + '건 · 최신순';
  }
  function openAudit(cat) {
    ui.auditFilter = cat || 'all';
    renderAuditModal();
    $('auditModal').classList.remove('hidden');
  }
  function closeAudit() { $('auditModal').classList.add('hidden'); }

  /* ───────────────────────── 붙여넣기 접수 모달 ───────────────────────── */
  function splitCsvLine(line, delim) {
    if (delim !== ',') return line.split(delim).map(function (s) { return s.trim(); });
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parsePay(raw) {
    var s = String(raw || '').replace(/\s/g, '');
    if (!s) return 'invoice_monthly';
    if (/보증|무상/.test(s)) return 'warranty';
    if (/즉시/.test(s)) return 'invoice_immediate';
    if (/월말|계산서|세금/.test(s)) return 'invoice_monthly';
    if (/현금/.test(s)) return 'cash';
    if (/카드/.test(s)) return 'card';
    if (/외상|미수|여신/.test(s)) return 'credit';
    return 'invoice_monthly';
  }
  function guessMaker(model) {
    var m = String(model || '').toUpperCase();
    if (/^(7FB|8FB|6FB|5FB|8FD|7FD|8FBE|7FBR|6FBR)/.test(m)) return '도요타';
    if (/^(FBR|FHD|FB[0-9])/.test(m)) return '니찌유';
    if (/^(BR|B[0-9]|D[0-9])/.test(m)) return '두산';
    if (/25D|25BR|15BR/.test(m)) return '현대';
    if (/11형/.test(m)) return '코마츠';
    if (/^FD/.test(m)) return 'TCM';
    return '미상';
  }
  function guessFuel(model) {
    return /FD|D-?9|25D|FHD|디젤/.test(String(model || '').toUpperCase()) ? 'diesel' : 'electric';
  }
  function parsePaste(text) {
    var rawLines = String(text || '').split(/\r?\n/).map(function (l) { return l.replace(/\u00a0/g, ' '); }).filter(function (l) { return l.trim() !== ''; });
    if (!rawLines.length) return [];
    var delim = rawLines[0].indexOf('\t') >= 0 ? '\t' : (rawLines[0].indexOf('|') >= 0 ? '|' : ',');
    var rows = rawLines.map(function (l) { return splitCsvLine(l, delim); });
    var map = { client: 0, model: 1, symptom: 2, tech: 3, labor: 4, freight: 5, pay: 6, sigungu: 7 };
    var first = rows[0].join(' ');
    if (/업체|모델|증상|기사|공임/.test(first) && /업체|모델/.test(first)) {
      map = {};
      rows[0].forEach(function (t, i) {
        var s = String(t).replace(/\s/g, '');
        if (/업체/.test(s)) map.client = i;
        else if (/^모델/.test(s)) map.model = i;
        else if (/증상|고장/.test(s)) map.symptom = i;
        else if (/기사|담당/.test(s)) map.tech = i;
        else if (/공임/.test(s)) map.labor = i;
        else if (/운임|출장/.test(s)) map.freight = i;
        else if (/결제|방식/.test(s)) map.pay = i;
        else if (/시군구|지역|주소/.test(s)) map.sigungu = i;
        else if (/에러/.test(s)) map.err = i;
        else if (/태그/.test(s)) map.tags = i;
      });
      rows = rows.slice(1);
    }
    var techByName = {};
    techs().forEach(function (u) { techByName[u.name] = u; });
    return rows.map(function (r, idx) {
      function g(k) { var i = map[k]; return i != null && r[i] != null ? String(r[i]).trim() : ''; }
      var o = {
        n: idx + 1, client: g('client'), model: g('model'), symptom: g('symptom'), techName: g('tech'),
        labor: toInt(g('labor')), freight: toInt(g('freight')), payRaw: g('pay'), pay: parsePay(g('pay')),
        sigungu: g('sigungu'), errRaw: g('err'), tagsRaw: g('tags'), ok: true, errMsg: ''
      };
      if (!o.client) { o.ok = false; o.errMsg = '업체명 없음'; }
      else if (!o.model) { o.ok = false; o.errMsg = '모델 없음'; }
      else if (o.techName && !techByName[o.techName]) { o.ok = false; o.errMsg = '기사 이름 확인'; }
      o.techId = o.techName && techByName[o.techName] ? techByName[o.techName].id : null;
      return o;
    });
  }
  function renderPastePreview() {
    var text = $('pasteText').value;
    var rows = parsePaste(text);
    ui.pasteRows = rows;
    var okN = rows.filter(function (r) { return r.ok; }).length;
    var body = $('pasteRows');
    if (!rows.length) {
      body.innerHTML = '<div class="pvempty">붙여넣으면 여기에 줄별 미리보기가 나옵니다</div>';
      $('pasteSummary').textContent = '붙여넣으면 아래에 미리보기가 나옵니다';
    } else {
      body.innerHTML = rows.map(function (r) {
        return '<div class="pvrow' + (r.ok ? '' : ' bad') + '">' +
          '<span class="c-n">' + r.n + '</span>' +
          '<span class="c-client">' + esc(r.client || '—') + '</span>' +
          '<span>' + esc(r.sigungu || '—') + '</span>' +
          '<span class="c-model">' + esc(r.model || '—') + '</span>' +
          '<span class="c-sym" title="' + esc(r.symptom) + '">' + esc(r.symptom || '—') + '</span>' +
          '<span>' + esc(r.techName || '—') + '</span>' +
          '<span class="r">' + fmtWon(r.labor) + '</span>' +
          '<span class="r">' + fmtWon(r.freight) + '</span>' +
          '<span>' + esc(PAY_SHORT[r.pay]) + '</span>' +
          '<span class="' + (r.ok ? 'c-ok' : 'c-err') + '">' + (r.ok ? '등록 가능' : esc(r.errMsg)) + '</span></div>';
      }).join('');
      $('pasteSummary').innerHTML = '총 <b>' + rows.length + '줄</b> · 등록 가능 <b>' + okN + '건</b>' + (rows.length - okN ? ' · <span style="color:#B32A2A">오류 ' + (rows.length - okN) + '줄</span>' : '');
    }
    $('pasteCommit').disabled = okN === 0;
    $('pasteCommit').textContent = '접수 등록 (' + okN + '건)';
  }
  function ensureClient(row) {
    var name = row.client.trim();
    for (var i = 0; i < S.clients.length; i++) if (S.clients[i].name === name) return S.clients[i];
    var sg = row.sigungu || '미지정';
    var rg = SIGUNGU_REGION[sg] || '기타';
    var c = { id: uid('c'), name: name, biz_no: '000-00-00000', contact_name: '담당', contact_phone: '010-XXXX-XXXX', sido: '', sigungu: sg, address: sg + ' 일대(가상)', region_group: rg };
    S.clients.push(c);
    return c;
  }
  function ensureEquipment(client, model) {
    for (var i = 0; i < S.equipment.length; i++) if (S.equipment[i].client_id === client.id && S.equipment[i].model === model) return S.equipment[i];
    var e = { id: uid('e'), client_id: client.id, fuel_type: guessFuel(model), maker: guessMaker(model), model: model, ton_class: 1.5, unit_no: '호기 01', serial_no: '미입력', hour_meter: 0 };
    S.equipment.push(e);
    return e;
  }
  function genJobNo(dateStr) {
    var prefix = 'R-' + dateStr.slice(2).replace(/-/g, '') + '-';
    var max = 0;
    S.jobs.forEach(function (j) { if (j.job_no && j.job_no.indexOf(prefix) === 0) { var n = parseInt(j.job_no.slice(prefix.length), 10); if (n > max) max = n; } });
    return prefix + pad3(max + 1);
  }
  function commitPaste() {
    var rows = (ui.pasteRows || []).filter(function (r) { return r.ok; });
    if (!rows.length) return;
    var now = nowIsoKst(), today = todayStr();
    var created = [];
    rows.forEach(function (r) {
      var cl = ensureClient(r), eq = ensureEquipment(cl, r.model);
      var isW = r.pay === 'warranty';
      var j = {
        id: uid('j'), client_id: cl.id, equipment_id: eq.id, status: 'requested', priority: 2, is_warranty: isW, parent_job_id: null,
        received_at: now, assigned_at: null, departed_at: null, checked_in_at: null, completed_at: null, checked_out_at: null, billed_at: null, paid_at: null,
        assigned_tech_id: r.techId || null, helper_tech_ids: [], fuel_type: eq.fuel_type, hour_meter: eq.hour_meter,
        error_codes: r.errRaw ? r.errRaw.split(/[,\s]+/).filter(Boolean).map(function (s) { return s.toUpperCase(); }) : [],
        symptom: r.symptom || '', tags: r.tagsRaw ? r.tagsRaw.split(/[,\/]+/).map(function (s) { return s.trim(); }).filter(Boolean) : [],
        parts: [], labor_fee: r.labor || 0, freight_fee: r.freight || 0, discount_mode: 'none', discount_value: 0,
        vat_mode: isW ? 'exempt' : 'excluded', payment_method: r.pay, payment_status: isW ? 'warranty' : 'not_billed',
        invoice_issued: false, invoice_issued_at: null, due_date: null, paid_amount: 0, memo: '붙여넣기 접수',
        created_by: S.currentUserId, updated_by: S.currentUserId, created_at: now, updated_at: now, version: 1
      };
      j.job_no = genJobNo(today);
      if (isW) j.status = 'warranty';
      withAmounts(j);
      S.jobs.push(j);
      logAudit('insert', '붙여넣기 접수 등록 — ' + cl.name + ' / ' + eq.maker + ' ' + eq.model + (j.symptom ? ' · ' + j.symptom : ''), j);
      created.push(j);
    });
    // 담당 기사가 바로 배정된 건은 배정 단계로
    created.forEach(function (j) {
      if (j.assigned_tech_id && j.status === 'requested') {
        var tu = S.users.filter(function (u) { return u.id === j.assigned_tech_id; })[0];
        j.status = 'assigned'; j.assigned_at = now;
        logAudit('status', '상태 접수 → 배정 · 담당 ' + (tu ? tu.name : ''), j);
      }
    });
    withAmountsAll();
    ui.checked = {};
    ui.selectedId = created[0].id;
    ui.filter.status = 'all'; ui.filter.tech = 'all'; ui.filter.region = 'all'; ui.filter.sigungu = 'all'; ui.filter.pay = 'all'; ui.filter.q = '';
    ui.filter.inv = false; ui.filter.unpaid = false; ui.filter.long = false;
    saveState();
    closePaste();
    renderAll();
    toast(created.length + '건 접수 등록 완료');
  }
  function openPaste() { $('pasteModal').classList.remove('hidden'); renderPastePreview(); setTimeout(function () { $('pasteText').focus(); }, 30); }
  function closePaste() { $('pasteModal').classList.add('hidden'); }
  var PASTE_SAMPLE = [
    '업체명\t모델\t증상\t담당기사\t공임\t운임\t결제방식\t시군구',
    '성서물류 A사\t7FB15\t전조등 점등 불량\t김민수\t120000\t30000\t계산서 월말\t달서구',
    '대구신소재 U사\t8FD25\t엔진 시동 지연 · 출력 저하\t박성훈\t150000\t50000\t현금\t북구'
  ].join('\n');

  /* ───────────────────────── 이벤트 ───────────────────────── */
  function selectJob(id) {
    if (ui.selectedId === id) return;
    ui.selectedId = id; ui.helperOpen = false;
    renderList(); renderEditor();
    var row = document.querySelector('.grow[data-id="' + id + '"]');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }
  function moveSelection(delta) {
    var list = filteredJobs();
    if (!list.length) return;
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === ui.selectedId) { idx = i; break; }
    var ni = Math.max(0, Math.min(list.length - 1, idx < 0 ? 0 : idx + delta));
    if (list[ni].id !== ui.selectedId) selectJob(list[ni].id);
  }
  function isTyping(el) {
    if (!el) return false;
    var t = (el.tagName || '').toLowerCase();
    return t === 'input' || t === 'select' || t === 'textarea' || el.isContentEditable;
  }
  function bindEvents() {
    // 상단 역할 전환
    $('roles').addEventListener('click', function (e) {
      var b = e.target.closest('.rolebtn'); if (!b) return;
      var uidv = b.getAttribute('data-uid');
      if (uidv === S.currentUserId) return;
      S.currentUserId = uidv; ui.helperOpen = false;
      saveState(); renderAll();
      toast('권한 전환: ' + currentUser().name + ' (' + ROLE_LABEL[currentUser().role] + ')');
    });
    $('btnCsv').addEventListener('click', exportCsv);
    $('btnAuditTop').addEventListener('click', function () { openAudit('all'); });
    $('btnAudit').addEventListener('click', function () { openAudit('all'); });
    $('btnPasteOpen').addEventListener('click', openPaste);
    $('btnReset').addEventListener('click', function () {
      if (!global.confirm('가상 샘플 20건 시드로 되돌립니다. 지금 입력한 내용은 사라집니다. 계속할까요?')) return;
      try { global.localStorage.removeItem(STORAGE_KEY); } catch (e) { }
      S = seedState();
      ui.selectedId = 'j05'; ui.checked = {}; ui.helperOpen = false;
      ui.filter = { status: 'all', tech: 'all', region: 'all', sigungu: 'all', pay: 'all', q: '', inv: false, unpaid: false, long: false };
      saveState(); renderAll(); toast('샘플 시드 20건으로 초기화');
    });

    // 필터
    $('fStatus').addEventListener('change', function () { ui.filter.status = this.value; renderList(); renderEditor(); renderBatchBar(); });
    $('fTech').addEventListener('change', function () { ui.filter.tech = this.value; renderList(); renderEditor(); renderBatchBar(); });
    $('fRegion').addEventListener('change', function () { ui.filter.region = this.value; ui.filter.sigungu = 'all'; populateFilters(); renderList(); renderEditor(); renderBatchBar(); });
    $('fSigungu').addEventListener('change', function () { ui.filter.sigungu = this.value; renderList(); renderEditor(); renderBatchBar(); });
    $('fPay').addEventListener('change', function () { ui.filter.pay = this.value; renderList(); renderEditor(); renderBatchBar(); });
    $('qInput').addEventListener('input', function () { ui.filter.q = this.value; renderList(); renderEditor(); renderBatchBar(); });
    $('tgInv').addEventListener('click', function () { ui.filter.inv = !ui.filter.inv; populateFilters(); renderList(); renderEditor(); renderBatchBar(); });
    $('tgUnpaid').addEventListener('click', function () { ui.filter.unpaid = !ui.filter.unpaid; populateFilters(); renderList(); renderEditor(); renderBatchBar(); });
    $('tgLong').addEventListener('click', function () { ui.filter.long = !ui.filter.long; populateFilters(); renderList(); renderEditor(); renderBatchBar(); });

    // 목록: 행 선택 · 체크박스
    $('gbody').addEventListener('click', function (e) {
      if (e.target.closest('.c-chk')) return;
      var row = e.target.closest('.grow'); if (!row) return;
      selectJob(row.getAttribute('data-id'));
    });
    $('gbody').addEventListener('change', function (e) {
      var cb = e.target.closest('.rowchk'); if (!cb) return;
      var id = cb.getAttribute('data-id');
      if (cb.checked) ui.checked[id] = true; else delete ui.checked[id];
      var row = cb.closest('.grow');
      if (row) row.classList.toggle('checked', cb.checked);
      renderBatchBar();
      var list = filteredJobs();
      var visChecked = list.filter(function (j) { return ui.checked[j.id]; }).length;
      $('chkAll').checked = list.length > 0 && visChecked === list.length;
      $('chkAll').indeterminate = visChecked > 0 && visChecked < list.length;
    });
    $('chkAll').addEventListener('change', function () {
      var list = filteredJobs();
      if (this.checked) list.forEach(function (j) { ui.checked[j.id] = true; });
      else list.forEach(function (j) { delete ui.checked[j.id]; });
      renderList(); renderBatchBar();
    });
    $('btnClearSel').addEventListener('click', function () { ui.checked = {}; renderList(); renderBatchBar(); });
    $('btnBatchInv').addEventListener('click', runBatchInvoice);
    $('btnBatchPay').addEventListener('click', runBatchPay);

    // 7단계 스텝
    $('steps').addEventListener('click', function (e) {
      var b = e.target.closest('.step'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      setStatus(job, b.getAttribute('data-step'));
    });

    // 기본 정보 입력
    $('edTech').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      var prev = job.assigned_tech_id || '';
      var val = this.value || null;
      if (prev === val) return;
      job.assigned_tech_id = val;
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      var nm = val ? (D.userById[val] ? D.userById[val].name : val) : '미배정';
      logAudit('edit', '주 담당 기사 ' + (prev && D.userById[prev] ? D.userById[prev].name : '미배정') + ' → ' + nm, job);
      if (val && job.status === 'requested') { ensureForward(job, 'assigned'); job.status = 'assigned'; logAudit('status', '상태 접수 → 배정 · 담당 ' + nm, job); }
      if (val && (job.helper_tech_ids || []).indexOf(val) >= 0) job.helper_tech_ids = job.helper_tech_ids.filter(function (x) { return x !== val; });
      saveState(); renderAll();
      toast('담당 기사: ' + nm);
    });
    $('edHelperBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      ui.helperOpen = !ui.helperOpen;
      var job = jobById(ui.selectedId); if (job) renderHelperPop(job);
    });
    $('helperPop').addEventListener('click', function (e) {
      e.stopPropagation();
      var b = e.target.closest('.pchip'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var uidv = b.getAttribute('data-uid');
      job.helper_tech_ids = job.helper_tech_ids || [];
      var i = job.helper_tech_ids.indexOf(uidv);
      var nm = D.userById[uidv] ? D.userById[uidv].name : uidv;
      if (i >= 0) { job.helper_tech_ids.splice(i, 1); logAudit('edit', '동행 기사 − ' + nm, job); }
      else { job.helper_tech_ids.push(uidv); logAudit('edit', '동행 기사 + ' + nm, job); }
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); recompute(); renderList(); renderEditor(); renderBatchBar();
    });
    document.addEventListener('click', function (e) {
      if (ui.helperOpen && !e.target.closest('.helperfld')) {
        ui.helperOpen = false;
        var job = jobById(ui.selectedId); if (job) renderHelperPop(job);
      }
    });

    $('edRecv').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job || !this.value) return;
      var prev = dateOf(job.received_at);
      var t = kstParts(job.received_at);
      job.received_at = isoAt(this.value, t.hh, t.mm);
      logAudit('edit', '접수일 ' + mmdd(prev) + ' → ' + mmdd(this.value), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edHour').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      var prev = job.hour_meter;
      var v = Math.max(0, toInt(this.value));
      if (v === prev) return;
      job.hour_meter = v;
      logAudit('edit', '가동시간 ' + fmtWon(prev || 0) + ' → ' + fmtWon(v) + ' h', job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    function bindEqField(id, key, label) {
      $(id).addEventListener('change', function () {
        var job = jobById(ui.selectedId); if (!job) return;
        var eq = D.eqById[job.equipment_id]; if (!eq) return;
        var prev = eq[key], val = this.value.trim();
        if (prev === val) return;
        eq[key] = val;
        logAudit('edit', '장비 ' + label + ' ' + (prev || '—') + ' → ' + (val || '—'), job);
        job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
        saveState(); renderAll();
      });
    }
    bindEqField('edMaker', 'maker', '제조사');
    bindEqField('edModel', 'model', '모델');
    bindEqField('edUnit', 'unit_no', '호기');
    bindEqField('edSerial', 'serial_no', '차대번호');

    $('edErr').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      var prev = (job.error_codes || []).join(', ');
      var arr = this.value.split(/[,\s]+/).map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean);
      job.error_codes = arr;
      logAudit('edit', '에러코드 [' + (prev || '없음') + '] → [' + (arr.join(', ') || '없음') + ']', job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('errChips').addEventListener('click', function (e) {
      var b = e.target.closest('.echip'); if (!b) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var code = b.getAttribute('data-code');
      job.error_codes = job.error_codes || [];
      var i = job.error_codes.indexOf(code);
      var prev = job.error_codes.join(', ') || '없음';
      if (i >= 0) job.error_codes.splice(i, 1); else job.error_codes.push(code);
      logAudit('edit', '에러코드 [' + prev + '] → [' + (job.error_codes.join(', ') || '없음') + ']', job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edTags').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      var prev = (job.tags || []).join(', ') || '없음';
      var arr = this.value.split(/[,]/).map(function (s) { return s.trim(); }).filter(Boolean);
      job.tags = arr;
      logAudit('edit', '옵션·작업 태그 [' + prev + '] → [' + (arr.join(', ') || '없음') + ']', job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edSym').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      if (job.symptom === this.value) return;
      job.symptom = this.value;
      logAudit('edit', '증상 수정 — ' + (this.value || '(비움)'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edMemo').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      if (job.memo === this.value) return;
      job.memo = this.value;
      logAudit('edit', '메모 수정 — ' + (this.value || '(비움)'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });

    // 부품 라인
    $('btnAddPart').addEventListener('click', function () {
      var job = jobById(ui.selectedId); if (!job) return;
      if (isWarrantyJob(job)) return;
      job.parts = job.parts || [];
      var p = { id: uid('p'), line_no: job.parts.length + 1, code: '', name: '', spec: '', qty: 1, unit_price: 0, is_warranty: false };
      job.parts.push(p);
      logAudit('parts', '부품 행 추가', job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
      var inp = document.querySelector('#pbody .prow[data-pid="' + p.id + '"] input.name');
      if (inp) inp.focus();
    });
    $('topChips').addEventListener('click', function (e) {
      var b = e.target.closest('.topchip'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var cat = catalogByCode(b.getAttribute('data-code')); if (!cat) return;
      job.parts = job.parts || [];
      var ex = job.parts.filter(function (p) { return (p.code || '').toUpperCase() === cat.code || normPartName(p.name) === normPartName(cat.name); })[0];
      if (ex) {
        ex.qty = (Number(ex.qty) || 0) + 1;
        if (!ex.code) ex.code = cat.code;
        if (!ex.spec) ex.spec = cat.spec;
        logAudit('parts', '부품 수량 +1: ' + cat.name + ' ×' + ex.qty + ' (' + won(cat.price) + ')', job);
      } else {
        job.parts.push({ id: uid('p'), line_no: job.parts.length + 1, code: cat.code, name: cat.name, spec: cat.spec, qty: 1, unit_price: cat.price, is_warranty: false });
        logAudit('parts', '부품 추가: ' + cat.name + ' (' + cat.spec + ') ×1 · ' + won(cat.price), job);
      }
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
      toast('부품: ' + cat.name);
    });
    function partFromEl(el) {
      var row = el.closest('.prow'); if (!row) return null;
      var job = jobById(ui.selectedId); if (!job) return null;
      var p = (job.parts || []).filter(function (x) { return x.id === row.getAttribute('data-pid'); })[0];
      return p ? { job: job, p: p, row: row } : null;
    }
    $('pbody').addEventListener('input', function (e) {
      var el = e.target;
      if (!el.classList.contains('qty') && !el.classList.contains('price')) return;
      var ctx = partFromEl(el); if (!ctx) return;
      if (el.classList.contains('qty')) ctx.p.qty = Math.max(0, toInt(el.value));
      else ctx.p.unit_price = Math.max(0, toInt(el.value));
      withAmounts(ctx.job);
      updateMoneyLive(ctx.job);
      renderKpi(); renderList(); renderBatchBar();
      saveState();
    });
    $('pbody').addEventListener('change', function (e) {
      var el = e.target;
      var ctx = partFromEl(el); if (!ctx) return;
      var job = ctx.job, p = ctx.p;
      if (el.classList.contains('qty')) {
        var q = Math.max(0, toInt(el.value)); p.qty = q;
        logAudit('parts', '부품 수량: ' + (p.name || p.code || '부품') + ' → ×' + q, job);
      } else if (el.classList.contains('price')) {
        var up = Math.max(0, toInt(el.value)); p.unit_price = up;
        logAudit('parts', '부품 단가: ' + (p.name || p.code || '부품') + ' → ' + won(up), job);
      } else if (el.classList.contains('code')) {
        var code = el.value.trim().toUpperCase();
        var cat = catalogByCode(code);
        p.code = code;
        if (cat) {
          p.name = cat.name; p.spec = cat.spec; p.unit_price = cat.price;
          logAudit('parts', '품목코드 → ' + cat.code + ' ' + cat.name + ' (' + cat.spec + ') · 단가 ' + won(cat.price), job);
        } else {
          logAudit('parts', '품목코드 → ' + (code || '(비움)'), job);
        }
      } else if (el.classList.contains('name')) {
        var raw = el.value.trim();
        var m = raw.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
        p.name = m ? m[1].trim() : raw; p.spec = m ? m[2].trim() : '';
        var catN = catalogByName(p.name);
        if (catN && !p.code) p.code = catN.code;
        logAudit('parts', '품목명 → ' + partLabel(p) + (p.code ? ' [' + p.code + ']' : ''), job);
      }
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
    });
    $('pbody').addEventListener('click', function (e) {
      var b = e.target.closest('.pdel'); if (!b) return;
      var ctx = partFromEl(b); if (!ctx) return;
      var job = ctx.job, p = ctx.p;
      var amt = partAmount(p, isWarrantyJob(job));
      job.parts = job.parts.filter(function (x) { return x.id !== p.id; });
      logAudit('parts', '부품 삭제: ' + partLabel(p) + ' ×' + (p.qty || 0) + ' · ' + won(amt), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
      toast('부품 삭제: ' + (p.name || p.code));
    });

    // 금액 입력 (라이브 + 커밋)
    function bindMoneyInput(id, field, label, fmt) {
      var needMoney = (field === 'discount_value');
      $(id).addEventListener('input', function () {
        if (needMoney && !perms().editMoney) return;
        var job = jobById(ui.selectedId); if (!job) return;
        job[field] = Math.max(0, toInt(this.value));
        withAmounts(job);
        updateMoneyLive(job);
        renderKpi(); renderList(); renderBatchBar();
        saveState();
      });
      $(id).addEventListener('change', function () {
        if (needMoney && !perms().editMoney) { renderAll(); return; }
        var job = jobById(ui.selectedId); if (!job || !ui.baseline) return;
        var prev = ui.baseline[field === 'labor_fee' ? 'labor' : field === 'freight_fee' ? 'freight' : 'dcVal'];
        var v = Math.max(0, toInt(this.value));
        job[field] = v;
        if (v !== prev) logAudit('edit', label + ' ' + fmt(prev) + ' → ' + fmt(v), job);
        job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
        withAmounts(job); saveState(); renderAll();
      });
    }
    bindMoneyInput('edLabor', 'labor_fee', '공임', function (n) { return won(n); });
    bindMoneyInput('edFreight', 'freight_fee', '운임', function (n) { return won(n); });
    bindMoneyInput('edDc', 'discount_value', 'DC', function (n) { return fmtWon(n); });

    $('dcMode').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-dc]'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var mode = b.getAttribute('data-dc');
      if (job.discount_mode === mode) return;
      var prev = job.discount_mode === 'percent' ? '%' : '금액';
      job.discount_mode = mode;
      logAudit('edit', 'DC 방식 ' + prev + ' → ' + (mode === 'percent' ? '%' : '금액'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
    });
    $('vatMode').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-vat]'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var mode = b.getAttribute('data-vat');
      if (job.vat_mode === mode) return;
      logAudit('edit', '부가세 ' + VAT_LABEL[job.vat_mode] + ' → ' + VAT_LABEL[mode], job);
      job.vat_mode = mode;
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
    });

    // 결제 · 경리
    $('payChips').addEventListener('click', function (e) {
      var b = e.target.closest('.paychip'); if (!b || b.disabled) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var m = b.getAttribute('data-pay');
      if (job.payment_method === m) return;
      var prev = PAY_LABEL[job.payment_method] || job.payment_method;
      job.payment_method = m;
      if (m === 'warranty') {
        job.is_warranty = true; job.status = 'warranty'; job.payment_status = 'warranty'; job.vat_mode = 'exempt';
      } else {
        if (job.is_warranty || job.status === 'warranty') {
          job.is_warranty = false;
          job.status = job.invoice_issued ? 'billed' : 'completed';
          job.payment_status = job.invoice_issued ? 'unpaid' : 'not_billed';
          if (job.vat_mode === 'exempt') job.vat_mode = 'excluded';
        }
        if (job.payment_status === 'warranty') job.payment_status = 'not_billed';
      }
      logAudit('payment', '결제방식 ' + prev + ' → ' + PAY_LABEL[m], job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      withAmounts(job); saveState(); renderAll();
      toast('결제방식: ' + PAY_LABEL[m]);
    });
    $('edInvChk').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job || this.disabled) return;
      var prev = job.invoice_issued;
      if (this.checked) {
        job.invoice_issued = true;
        if (!job.invoice_issued_at) job.invoice_issued_at = todayStr();
        if (job.status === 'completed') { ensureForward(job, 'billed'); job.status = 'billed'; }
        if (job.payment_status === 'not_billed') job.payment_status = 'unpaid';
        if (!job.due_date) job.due_date = addDays(todayStr(), 14);
        logAudit('payment', '세금계산서 발행 ✓ · 발행일 ' + job.invoice_issued_at + ' · 만기 ' + job.due_date, job);
      } else {
        if (job.status === 'paid' || job.payment_status === 'paid') { this.checked = true; toast('입금완료 건은 계산서 발행을 해제할 수 없습니다'); return; }
        job.invoice_issued = false; job.invoice_issued_at = null;
        logAudit('payment', '세금계산서 발행 해제 (미발행)', job);
      }
      if (prev !== job.invoice_issued) { job.updated_by = S.currentUserId; job.updated_at = nowIsoKst(); }
      saveState(); renderAll();
    });
    $('edInvDate').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job || this.disabled) return;
      var prev = job.invoice_issued_at || '—';
      job.invoice_issued_at = this.value || null;
      logAudit('payment', '계산서 발행일 ' + prev + ' → ' + (this.value || '—'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edDueDate').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job || this.disabled) return;
      var prev = job.due_date || '—';
      job.due_date = this.value || null;
      logAudit('payment', '입금 만기일 ' + prev + ' → ' + (this.value || '—'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });
    $('edPaidAmt').addEventListener('input', function () {
      if (!perms().canPay) return;
      var job = jobById(ui.selectedId); if (!job) return;
      job.paid_amount = Math.max(0, toInt(this.value));
      withAmounts(job);
      updateMoneyLive(job);
      renderKpi(); renderList(); renderBatchBar();
      saveState();
    });
    $('edPaidAmt').addEventListener('change', function () {
      if (!perms().canPay) { renderAll(); return; }
      var job = jobById(ui.selectedId); if (!job || !ui.baseline) return;
      var prev = ui.baseline.paid;
      var paid = Math.max(0, toInt(this.value));
      var total = calcAmounts(job).total_amount;
      var now = nowIsoKst();
      job.paid_amount = paid;
      if (isWarrantyJob(job)) { renderAll(); return; }
      if (total > 0 && paid >= total) {
        job.status = 'paid'; job.payment_status = 'paid'; if (!job.paid_at) job.paid_at = now;
      } else if (paid > 0) {
        job.payment_status = 'partial';
        if (job.status === 'paid') job.status = job.invoice_issued ? 'billed' : 'completed';
      } else {
        job.payment_status = (job.status === 'billed' || job.invoice_issued) ? 'unpaid' : 'not_billed';
        if (job.status === 'paid') job.status = job.invoice_issued ? 'billed' : 'completed';
        job.paid_at = null;
      }
      if (paid !== prev) logAudit('payment', '입금액 ' + won(prev) + ' → ' + won(paid) + (job.payment_status === 'paid' ? ' · 입금완료' : job.payment_status === 'partial' ? ' · 부분 입금' : ''), job);
      job.updated_by = S.currentUserId; job.updated_at = now;
      saveState(); renderAll();
    });
    $('edPaidDate').addEventListener('change', function () {
      var job = jobById(ui.selectedId); if (!job || this.disabled) return;
      var prev = job.paid_at ? dateOf(job.paid_at) : '—';
      job.paid_at = this.value ? this.value + 'T12:00:00+09:00' : null;
      logAudit('payment', '입금일 ' + prev + ' → ' + (this.value || '—'), job);
      job.updated_by = S.currentUserId; job.updated_at = nowIsoKst();
      saveState(); renderAll();
    });

    // 삭제 (admin 전용)
    $('btnDelete').addEventListener('click', function () {
      if (!perms().canDelete) return;
      var job = jobById(ui.selectedId); if (!job) return;
      var cl = D.clientById[job.client_id];
      if (!global.confirm(job.job_no + ' (' + (cl ? cl.name : '') + ') 건을 삭제할까요? 되돌릴 수 없습니다.')) return;
      S.jobs = S.jobs.filter(function (j) { return j.id !== job.id; });
      delete ui.checked[job.id];
      logAudit('delete', '접수 건 삭제 — ' + (cl ? cl.name : '') + ' / ' + job.symptom, job);
      var rest = filteredJobs();
      ui.selectedId = rest.length ? rest[0].id : null;
      saveState(); renderAll();
      toast('삭제 완료: ' + job.job_no);
    });

    // 감사 로그 모달
    $('auditClose').addEventListener('click', closeAudit);
    $('auditModal').addEventListener('click', function (e) { if (e.target === this) closeAudit(); });
    $('auditFilters').addEventListener('click', function (e) {
      var b = e.target.closest('.achip'); if (!b) return;
      ui.auditFilter = b.getAttribute('data-cat');
      renderAuditModal();
    });

    // 붙여넣기 모달
    $('pasteClose').addEventListener('click', closePaste);
    $('pasteCancel').addEventListener('click', closePaste);
    $('pasteModal').addEventListener('click', function (e) { if (e.target === this) closePaste(); });
    $('pasteText').addEventListener('input', renderPastePreview);
    $('pasteSample').addEventListener('click', function () { $('pasteText').value = PASTE_SAMPLE; renderPastePreview(); });
    $('pasteCommit').addEventListener('click', commitPaste);

    // 키보드: ↑↓ 이동 · / 검색 · Esc 닫기
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!$('auditModal').classList.contains('hidden')) { closeAudit(); return; }
        if (!$('pasteModal').classList.contains('hidden')) { closePaste(); return; }
        if (ui.helperOpen) { ui.helperOpen = false; var jb = jobById(ui.selectedId); if (jb) renderHelperPop(jb); }
        return;
      }
      if (isTyping(e.target)) return;
      if (e.key === '/') { e.preventDefault(); $('qInput').focus(); $('qInput').select(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); return; }
    });
  }

  /* ───────────────────────── 초기화 · 공개 API ───────────────────────── */
  function init() {
    loadState();
    // 기본 선택: 청구·미수·재수리 경고가 모두 보이는 경산포장 B사 j05
    ui.selectedId = S.jobs.some(function (j) { return j.id === 'j05'; }) ? 'j05' : (S.jobs[0] ? S.jobs[0].id : null);
    bindEvents();
    renderAll();
    global.__officeReady = true;
  }

  function summary() {
    recompute();
    var k = D.kpi;
    var alerts = [];
    Object.keys(D.repeatAlerts).forEach(function (jid) {
      D.repeatAlerts[jid].forEach(function (a) {
        alerts.push({ job_id: jid, job_no: (jobById(jid) || {}).job_no, part_name: a.part_name, prev_job_no: a.prev_job_no, prev_done: a.prev_done, days: a.days });
      });
    });
    return {
      today: D.today, jobCount: S.jobs.length, clientCount: S.clients.length, equipCount: S.equipment.length,
      auditCount: S.auditLogs.length, currentUserId: S.currentUserId, currentRole: currentUser().role,
      kpi: k, repeatAlerts: alerts, repeatCount: D.repeatCount,
      invPendIds: D.invPendIds.slice(), recvIds: D.recvIds.slice(),
      clientStats: D.clientStats, calc: D.calc
    };
  }

  global.OFFICE = {
    getState: function () { return S; },
    getData: function () { return { jobs: S.jobs, clients: S.clients, equipment: S.equipment, users: S.users, auditLogs: S.auditLogs }; },
    summary: summary, recompute: recompute,
    calcAmounts: calcAmounts, partAmount: partAmount,
    todayStr: todayStr, dateOf: dateOf, daysBetween: daysBetween, addDays: addDays, fmtWon: fmtWon,
    outstanding: function (j) { return outstandingOf(j, calcAmounts(j)); },
    invoicePending: invoicePending, canBatchInvoice: canBatchInvoice, canBatchPay: canBatchPay,
    PARTS_CATALOG: PARTS_CATALOG, PAY_METHODS: PAY_METHODS, STEPS: STEPS, STATUS_LABEL: STATUS_LABEL,
    parsePaste: parsePaste, buildCsv: buildCsv, perms: perms,
    techs: function () { return techs().map(function (u) { return { id: u.id, name: u.name }; }); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
