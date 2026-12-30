/* app.js — 리프트체크 (LiftCheck) 관리 사무실 PC (실서버 연동판)
 *  · 원격 공용 비번 게이트 (app_access_check / app_access_verify · app_id='forkcare') → 통과 후에만 앱 부팅
 *  · Supabase 실서버(sites · equipment · visits) CRUD
 *      - 업체 등록/수정/계약 종료(보관)/오입력 완전 삭제(2단 확인)
 *      - 신규 장비 투입(신규 업체 즉시 등록 포함) / 장비 정보 수정
 *      - 장비 교환·대차(기존 장비 취소선 이력 보존) / 철수·반납(이력 보존) / 오입력 완전 삭제(2단 확인)
 *      - 방문 주기(15/30/45/60/직접 → sites.visit_cycle_days)
 *      - 월별 증류수·정기점검 입력(POST/PATCH/DELETE visits) + CSV(UTF-8 BOM)
 *      - 한 칸 붙여넣기 자동 파싱 → 실서버 투입 등록
 *  · 선택 컬럼(visit_cycle_days · office_meta)이 아직 없어도(PGRST204) 앱이 깨지지 않도록 폴백
 *  · 실서버 오류/미연결 시 상단 배지(LIVE · 실서버 연결됨 / 로컬 대기) + 토스트로 알림
 */
(function () {
  'use strict';
  var P = window.OfficeParser;

  var SB_DEFAULT = { url: 'https://evlzuvxdkkpisrvealxa.supabase.co', key: 'sb_publishable_CFyWVVilAxrOkNhL6asCLw_2GH_YcyL' };
  var AC_APP = 'forkcare';

  var LS_LIC = 'forkcare.office.access.v1';
  var LS_DEV = 'forkcare.device.v1';
  var LS_WORKER = 'forkcare.worker.v1';
  var LS_CACHE = 'forkcare.office.live.cache.v1';
  var LS_OVR = 'forkcare.office.meta-fallback.v1';
  var LS_CYC = 'forkcare.office.cycle-pending.v1';

  var LITER_OPTS = ['0', '5', '10', '15', '20', '25', '30'];
  var PLUG_OPTS = ['양호', '노후', '파손', '교체요망', '교체완료'];
  var ISSUE_PLUGS = ['노후', '파손', '교체요망'];
  var TAG_FILTERS = ['S/S', 'F/M', '덧발1500', '다운트랜스', '단상충전기', '로테이팅포크', '소화기', '도색'];
  var CYCLE_PRESETS = [15, 30, 45, 60];
  var DEFAULT_CYCLE = 30;
  var D_SOON_DAYS = 30;
  var ARCHIVE_NAME = '(보관) 철수·교환 장비';
  var ARCHIVE_MARK = 'forkcare-office-archive';
  var SAMPLE_LINES = [
    '23.10.18교환 FBRMA25-75B-450-141AE1001 V3.5',
    'FB25PN-77B-400SFAF-241C13809 V4 S/S F/M',
    '7FB15-70351 V3 S/S(2단,3M,S/S,덧발1500)',
    '2.5T(차대번호 없음)',
    '8FD25-61204 V2 S/S 다운트랜스 (3단,4.5M) 번호판 경북82바1234'
  ];

  /* ───────────── 유틸 ───────────── */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  function todayLabel() {
    var d = new Date();
    return todayStr() + ' (' + WEEK[d.getDay()] + ')';
  }
  function monthLabel(ym) { return String(ym || '').replace('-', '.'); }
  function shortDate(iso) { return iso && iso.length >= 10 ? iso.slice(2, 4) + '.' + iso.slice(5, 7) + '.' + iso.slice(8, 10) : '–'; }
  function dateOnly(v) { return v ? String(v).slice(0, 10) : ''; }
  function hhmmss(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
  function hashStr(s) {
    var h = 2166136261;
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function opts(list, cur) {
    return list.map(function (o) {
      return '<option value="' + esc(o) + '"' + (String(o) === String(cur) ? ' selected' : '') + '>' + esc(o) + '</option>';
    }).join('');
  }
  // 차종 선택 — 저장 값(value)은 기존 '전동'/'엔진' 호환 그대로 두고, 표시만 '디젤'로 통일
  function kindOpts(cur) {
    var k = cur === '엔진' ? '엔진' : '전동';
    return '<option value="전동"' + (k === '전동' ? ' selected' : '') + '>전동</option>' +
      '<option value="엔진"' + (k === '엔진' ? ' selected' : '') + '>디젤</option>';
  }
  function splitTags(s) {
    return String(s || '').split(/[,\uFF0C]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function val(id) { var e = document.getElementById(id); return e ? String(e.value || '') : ''; }
  function kstDate(iso) {
    var ms = Date.parse(iso);
    if (!isFinite(ms)) return '';
    var d = new Date(ms + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function isoFromDateKst(dateStr) {
    // 그 날 09:00 KST 로 저장 (날짜만 다루므로 시각은 고정)
    var ms = Date.parse(dateStr + 'T09:00:00+09:00');
    return new Date(isFinite(ms) ? ms : Date.now()).toISOString();
  }

  /* ───────────── 지역 좌표 (시·군·구 중심 근사) ───────────── */
  var GEO = {
    '대구 중구': [35.869, 128.606], '대구 동구': [35.885, 128.635], '대구 서구': [35.872, 128.559],
    '대구 남구': [35.846, 128.597], '대구 북구': [35.885, 128.582], '대구 수성구': [35.858, 128.630],
    '대구 달서구': [35.830, 128.532], '대구 달성군': [35.774, 128.431],
    '경북 포항시': [36.019, 129.343], '경북 경주시': [35.856, 129.225], '경북 김천시': [36.139, 128.113],
    '경북 안동시': [36.568, 128.729], '경북 구미시': [36.119, 128.344], '경북 영주시': [36.806, 128.624],
    '경북 영천시': [35.973, 128.938], '경북 상주시': [36.411, 128.159], '경북 문경시': [36.587, 128.186],
    '경북 경산시': [35.825, 128.742], '경북 군위군': [36.243, 128.573], '경북 의성군': [36.352, 128.697],
    '경북 청송군': [36.436, 129.057], '경북 영양군': [36.667, 129.113], '경북 영덕군': [36.415, 129.365],
    '경북 청도군': [35.647, 128.734], '경북 고령군': [35.727, 128.263], '경북 성주군': [35.919, 128.283],
    '경북 칠곡군': [35.995, 128.402], '경북 예천군': [36.658, 128.451], '경북 봉화군': [36.893, 128.732],
    '경북 울진군': [36.993, 129.400], '경북 울릉군': [37.484, 130.905]
  };
  var SIDO_CENTER = {
    '서울': [37.5665, 126.9780], '부산': [35.1796, 129.0756], '대구': [35.8714, 128.6014], '인천': [37.4563, 126.7052],
    '광주': [35.1595, 126.8526], '대전': [36.3504, 127.3845], '울산': [35.5384, 129.3114], '세종': [36.4800, 127.2890],
    '경기': [37.4138, 127.5183], '강원': [37.8228, 128.1555], '충북': [36.6357, 127.4914], '충남': [36.5184, 126.8000],
    '전북': [35.7175, 127.1530], '전남': [34.8679, 126.9910], '경북': [36.4919, 128.8889], '경남': [35.4606, 128.2132],
    '제주': [33.4996, 126.5312]
  };
  function approxCoords(sido, sigungu, regionText, seed) {
    var ll = (sido && sigungu) ? GEO[sido + ' ' + sigungu] : null;
    if (!ll && regionText) {
      var rt = String(regionText).replace(/\s+/g, '');
      for (var k in GEO) {
        var kk = k.replace(/\s+/g, '');
        var tail = kk.slice(2);
        if (tail && rt.indexOf(tail) >= 0) { ll = GEO[k]; break; }
      }
    }
    if (!ll && sido && SIDO_CENTER[sido]) ll = SIDO_CENTER[sido];
    if (!ll) ll = SIDO_CENTER['대구'];
    var h = hashStr(String(seed || regionText || 'x'));
    var jLat = ((h % 41) - 20) / 1000;
    var jLng = (((h >>> 6) % 41) - 20) / 1000;
    return [Math.round((ll[0] + jLat) * 10000) / 10000, Math.round((ll[1] + jLng) * 10000) / 10000];
  }
  function normSido(s) {
    var t = String(s || '').trim();
    var map = { '대구광역시': '대구', '경상북도': '경북', '서울특별시': '서울', '부산광역시': '부산', '인천광역시': '인천', '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기', '강원도': '강원', '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남', '전라북도': '전북', '전북특별자치도': '전북', '전라남도': '전남', '경상남도': '경남', '제주특별자치도': '제주' };
    return map[t] || t;
  }
  function defaultRegionText(sido, sigungu) {
    if (sido === '대구' && sigungu) return '대구 ' + sigungu.replace(/구$/, '');
    if (sigungu) return sigungu.replace(/(시|군)$/, '');
    return sido || '';
  }
  function normModelMaker(maker) {
    var m = String(maker || '').trim();
    if (m === '도요타') return 'TOYOTA';
    if (m === '니찌유') return 'NYK';
    if (m === '스미토모') return '스미토모';
    return m;
  }
  var MAKER_PREFIX = ['NYK', 'TOYOTA', 'TCM', '두산', '현대', '클라크', '도요타', '니찌유', '스미토모', 'Clark', 'Toyota', 'Hyundai', 'Doosan', 'STILL', 'Linde'];
  function splitMakerModel(full, metaMaker) {
    full = String(full || '').trim();
    if (metaMaker) {
      var mm = String(metaMaker).trim();
      if (mm && full.toUpperCase().indexOf(mm.toUpperCase()) === 0) {
        return { maker: mm, model: full.slice(mm.length).trim() || full };
      }
      if (mm && mm !== '미상') return { maker: mm, model: full };
    }
    for (var i = 0; i < MAKER_PREFIX.length; i++) {
      var p = MAKER_PREFIX[i];
      if (full.toUpperCase().indexOf(p.toUpperCase()) === 0 && full.length > p.length) {
        return { maker: p, model: full.slice(p.length).trim() };
      }
    }
    var det = P.detectMaker(full);
    if (det) return { maker: det.maker, model: full };
    return { maker: '', model: full };
  }
  function fullModelStr(maker, model) {
    var m = String(maker || '').trim();
    var md = String(model || '').trim();
    if (!m || m === '미상') return md;
    if (md.toUpperCase().indexOf(m.toUpperCase()) === 0) return md;
    return (m + ' ' + md).trim();
  }

  /* ───────────── 상태 ───────────── */
  var cloud = { url: SB_DEFAULT.url, key: SB_DEFAULT.key };

  var S = {
    data: { sites: [], equipment: [], visits: [] },
    sites: [], eqs: [], visits: [],
    overrides: {}, cyclePending: {},
    conn: { state: 'idle', msg: '', at: 0 },
    worker: '', busy: false,
    metaColMissing: false, cycleColMissing: false,
    ui: {
      tab: 'ledger', kind: 'all', region: 'all', q: '', tag: 'all',
      includeHistory: true, showEnded: false,
      diesel: { status: 'all', maker: 'all', region: 'all', q: '', sortKey: 'dday', sortDir: 'asc' },
      month: '', parseTarget: '', parsed: null, drawerCompany: null, modal: null
    }
  };

  /* ───────────── 실서버 어댑터 ───────────── */
  function sbHeaders(extra) {
    var h = { apikey: cloud.key, Accept: 'application/json' };
    if (/^eyJ/.test(cloud.key)) h.Authorization = 'Bearer ' + cloud.key;
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function sbFetch(path, o) {
    o = o || {};
    var opts = { method: o.method || 'GET', headers: sbHeaders(o.headers) };
    if (o.body != null) opts.body = o.body;
    var ctl = null, to = null;
    try {
      ctl = new AbortController();
      opts.signal = ctl.signal;
      to = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, o.timeoutMs || 9000);
    } catch (e) {}
    return fetch(cloud.url + path, opts).then(function (r) {
      if (to) clearTimeout(to);
      return r;
    }, function (e) {
      if (to) clearTimeout(to);
      throw new Error(e && e.name === 'AbortError' ? '응답 시간 초과' : ((e && e.message) || '네트워크 오류'));
    });
  }
  function sbJson(path, o) {
    return sbFetch(path, o).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var code = '', msg = '';
          try { var j = JSON.parse(t); code = j.code || ''; msg = j.message || ''; } catch (e) {}
          var err = new Error('HTTP ' + r.status + (msg ? ' · ' + String(msg).slice(0, 140) : (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 120) : '')));
          err.status = r.status; err.code = code; err.body = t;
          throw err;
        }
        if (!t) return null;
        try { return JSON.parse(t); } catch (e) { return null; }
      });
    });
  }
  function sbWrite(path, method, body) {
    return sbJson(path, {
      method: method,
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
  }
  function oneRow(rows) { return Array.isArray(rows) ? (rows[0] || null) : rows; }
  function isColMissing(err) {
    return !!(err && (err.code === 'PGRST204' || /PGRST204|Could not find the .* column|schema cache/i.test(String(err.message || ''))));
  }
  function loadAll() {
    return Promise.all([
      sbJson('/rest/v1/sites?select=*&order=created_at.asc&limit=500'),
      sbJson('/rest/v1/equipment?select=*&order=created_at.asc&limit=3000'),
      sbJson('/rest/v1/visits?select=*&order=visited_at.desc&limit=3000')
    ]).then(function (j) {
      return {
        sites: Array.isArray(j[0]) ? j[0] : [],
        equipment: Array.isArray(j[1]) ? j[1] : [],
        visits: Array.isArray(j[2]) ? j[2] : []
      };
    });
  }

  /* ───────────── 캐시 · 폴백 저장 ───────────── */
  function saveCache(data) { try { localStorage.setItem(LS_CACHE, JSON.stringify({ at: Date.now(), data: data })); } catch (e) {} }
  function loadCache() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_CACHE) || 'null');
      if (o && o.data && Array.isArray(o.data.sites)) return o.data;
    } catch (e) {}
    return null;
  }
  function loadOverrides() { try { S.overrides = JSON.parse(localStorage.getItem(LS_OVR) || '{}') || {}; } catch (e) { S.overrides = {}; } }
  function saveOverrides() { try { localStorage.setItem(LS_OVR, JSON.stringify(S.overrides)); } catch (e) {} }
  function loadCyclePending() { try { S.cyclePending = JSON.parse(localStorage.getItem(LS_CYC) || '{}') || {}; } catch (e) { S.cyclePending = {}; } }
  function saveCyclePending() {
    try {
      if (Object.keys(S.cyclePending).length) localStorage.setItem(LS_CYC, JSON.stringify(S.cyclePending));
      else localStorage.removeItem(LS_CYC);
    } catch (e) {}
  }
  var notified = {};
  function toastOnce(key, msg) { if (notified[key]) return; notified[key] = 1; toast(msg); }

  /* ───────────── 데이터 → 뷰 변환 ───────────── */
  function metaOf(eq) {
    var m = {};
    var raw = eq && eq.office_meta;
    if (raw && typeof raw === 'object') { for (var k in raw) m[k] = raw[k]; }
    else if (typeof raw === 'string' && raw) { try { var p = JSON.parse(raw); if (p && typeof p === 'object') for (var k2 in p) m[k2] = p[k2]; } catch (e) {} }
    var o = eq && S.overrides[eq.id];
    if (o) for (var k3 in o) if (m[k3] === undefined) m[k3] = o[k3];
    return m;
  }
  function siteRegion(s) {
    var sido = '', sigungu = '';
    var dist = String(s.district || '').trim();
    if (dist) {
      var parts = dist.split(/\s+/);
      if (parts.length >= 2) { sido = normSido(parts[0]); sigungu = parts[1]; }
      else if (parts[0]) sigungu = parts[0];
    }
    if (!sido || !sigungu) {
      var r = P.parseRegion(s.address || '');
      if (!sido && r.sido) sido = r.sido;
      if (!sigungu && r.sigungu) sigungu = r.sigungu;
    }
    if (!sido && s.region) { var r2 = P.parseRegion(s.region); if (r2.sido) sido = r2.sido; }
    var key, label;
    if (sido && sigungu) { key = sido + '|' + sigungu; label = sido + ' ' + sigungu; }
    else if (s.region) { key = '기타|' + s.region; label = String(s.region); }
    else { key = '기타|미지정'; label = '지역 미지정'; }
    return { sido: sido, sigungu: sigungu, key: key, label: label };
  }
  function viewSite(s) {
    var memo = String(s.memo || '');
    var isArchive = memo.indexOf(ARCHIVE_MARK) >= 0 || s.name === ARCHIVE_NAME;
    var ended = s.active === false && !isArchive;
    var reg = siteRegion(s);
    var hasCycleCol = s.visit_cycle_days != null && Number(s.visit_cycle_days) > 0;
    var cyc = hasCycleCol ? parseInt(s.visit_cycle_days, 10) : (S.cyclePending[s.id] || DEFAULT_CYCLE);
    return {
      id: s.id, raw: s, name: s.name || '(이름 없음)', address: s.address || '', region: s.region || '', district: s.district || '',
      phone: s.phone || '', memo: memo,
      lat: typeof s.lat === 'number' ? s.lat : null, lng: typeof s.lng === 'number' ? s.lng : null,
      active: s.active !== false && !isArchive, ended: ended, isArchive: isArchive,
      cycle: cyc, cyclePending: !hasCycleCol && !!S.cyclePending[s.id],
      sido: reg.sido, sigungu: reg.sigungu, regKey: reg.key, regLabel: reg.label,
      unitCount: parseInt(s.unit_count, 10) || 0
    };
  }
  function viewEq(eq) {
    var meta = metaOf(eq);
    var siteId = eq.site_id;
    var origSiteId = meta.origSiteId || siteId;
    var ft = String(eq.fuel_type || 'electric').toLowerCase();
    var kind = /diesel|lpg|engine|eng|디젤|엘피지|엔진/.test(ft) ? '엔진' : '전동';
    var mm = splitMakerModel(eq.model || '', meta.maker);
    var status = (meta.status === 'exchanged' || meta.status === 'retired') ? meta.status : 'active';
    var tags = Array.isArray(meta.tags) ? meta.tags.slice() : (meta.tags ? splitTags(meta.tags) : []);
    return {
      id: eq.id, raw: eq, siteId: siteId, origSiteId: origSiteId, site: null,
      code: eq.code || '', kind: kind, fuelType: ft,
      maker: mm.maker, model: mm.model || '(모델 미상)', fullModel: eq.model || '',
      mast: meta.mast || '', serial: meta.serial || '', tags: tags, tech: meta.tech || '',
      acquired: meta.acquired || dateOnly(eq.created_at), status: status,
      exchangedOn: meta.exchangedOn || '', exchangedTo: meta.exchangedTo || '', exchangedFrom: meta.exchangedFrom || '',
      retiredOn: meta.retiredOn || '', archiveNote: meta.archiveNote || '', archivedBy: meta.archivedBy || '',
      plateNo: eq.plate_no || '', inspectDate: dateOnly(eq.inspection_date),
      hourMeter: eq.hour_meter != null ? Number(eq.hour_meter) : null,
      qr: eq.qr_code || '', memo: meta.memo || '',
      loadV: eq.load_voltage != null ? Number(eq.load_voltage) : null, loadCheckedAt: dateOnly(eq.load_checked_at)
    };
  }
  function parseNoteParts(note) { return String(note || '').split(' · ').map(function (p) { return p.trim(); }).filter(Boolean); }
  function parseNotePlug(note) {
    var m = String(note || '').match(/충전플러그\s*(양호|노후|파손|교체요망|교체완료)/);
    return m ? m[1] : '';
  }
  function parseNoteInspect(note) {
    var m = String(note || '').match(/정기검사\s*(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }
  function parseNoteMemo(note) {
    var parts = parseNoteParts(note);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].indexOf('메모 ') === 0) return parts[i].slice(3).trim();
    }
    return '';
  }
  function upsertNotePart(note, prefix, value) {
    var parts = parseNoteParts(note);
    var idx = -1;
    for (var i = 0; i < parts.length; i++) if (parts[i].indexOf(prefix) === 0) { idx = i; break; }
    if (value) {
      if (idx >= 0) parts[idx] = prefix + value;
      else parts.push(prefix + value);
    } else if (idx >= 0) {
      parts.splice(idx, 1);
    }
    return parts.join(' · ');
  }
  function viewVisit(row) {
    var site = null;
    for (var i = 0; i < S.sites.length; i++) if (S.sites[i].id === row.site_id) site = S.sites[i];
    var eq = null;
    if (row.equipment_id) { for (var j = 0; j < S.eqs.length; j++) if (S.eqs[j].id === row.equipment_id) eq = S.eqs[j]; }
    if (!site && eq) site = eq.site;
    var note = String(row.note || '');
    return {
      id: row.id, raw: row, siteId: row.site_id, equipmentId: row.equipment_id || null, eq: eq, site: site,
      date: kstDate(row.visited_at), liters: Number(row.water_l) || 0, tech: row.engineer || '',
      plug: parseNotePlug(note), inspectDate: parseNoteInspect(note), memo: parseNoteMemo(note), note: note
    };
  }
  function rebuildViews() {
    S.sites = S.data.sites.map(viewSite);
    S.eqs = S.data.equipment.map(viewEq);
    S.eqs.forEach(function (v) { v.site = siteById(v.origSiteId) || siteById(v.siteId); });
    S.visits = S.data.visits.map(viewVisit);
    S.visits.forEach(function (v) { if (!v.site && v.eq) v.site = v.eq.site; });
  }
  function siteById(id) { for (var i = 0; i < S.sites.length; i++) if (S.sites[i].id === id) return S.sites[i]; return null; }
  function eqById(id) { for (var i = 0; i < S.eqs.length; i++) if (S.eqs[i].id === id) return S.eqs[i]; return null; }
  function companies() { return S.sites.filter(function (s) { return !s.isArchive; }); }
  function activeCompanies() { return companies().filter(function (s) { return s.active; }); }
  function companyEqs(cid) { return S.eqs.filter(function (v) { return v.origSiteId === cid; }); }
  function activeEqs() { return S.eqs.filter(function (v) { return v.status === 'active' && v.site && v.site.active && !v.site.isArchive; }); }
  function archivedEqs() { return S.eqs.filter(function (v) { return v.status !== 'active'; }); }
  function archiveSite() { for (var i = 0; i < S.data.sites.length; i++) if (String(S.data.sites[i].memo || '').indexOf(ARCHIVE_MARK) >= 0) return S.data.sites[i]; return null; }

  /* ───────────── 연결 상태 UI ───────────── */
  function updateConnUi() {
    var lb = els.liveBadge; if (!lb) return;
    var st = S.conn.state;
    var cls = 'syncing', txt = '실서버 연결 중…';
    if (st === 'ok') { cls = 'ok'; txt = 'LIVE · 실서버 연결됨'; }
    else if (st === 'fail') { cls = 'off'; txt = '로컬 대기'; }
    lb.className = 'live-badge ' + cls;
    lb.innerHTML = '<i></i>' + esc(txt);
    lb.title = (S.conn.msg || cloud.url) + (S.conn.at ? ' · ' + hhmmss(S.conn.at) : '');
    if (els.savedTag) {
      els.savedTag.className = 'saved' + (st === 'ok' ? '' : ' off');
      els.savedTag.innerHTML = '<i></i>' + (st === 'ok' ? '실서버 자동 저장' : (st === 'fail' ? '로컬 대기 · 실서버 미연결' : '실서버 연결 중…'));
    }
  }

  var refreshing = false;
  function refreshData(silent) {
    if (refreshing) return Promise.resolve(false);
    refreshing = true;
    S.conn.state = 'syncing';
    updateConnUi();
    return loadAll().then(function (data) {
      refreshing = false;
      S.data = data;
      saveCache(data);
      S.conn.state = 'ok'; S.conn.at = Date.now();
      S.conn.msg = 'sites ' + data.sites.length + ' · equipment ' + data.equipment.length + ' · visits ' + data.visits.length;
      rebuildViews();
      renderAll();
      updateConnUi();
      retryPendingCycles();
      return true;
    }).catch(function (err) {
      refreshing = false;
      S.conn.state = 'fail'; S.conn.msg = (err && err.message) ? err.message : String(err);
      updateConnUi();
      if (!S.data.sites.length) {
        var c = loadCache();
        if (c) {
          S.data = c; rebuildViews(); renderAll();
          toast('실서버 연결 실패 — 마지막 저장본으로 표시 중 (' + S.conn.msg + ')');
          return false;
        }
      }
      if (!silent) toast('실서버 연결 실패: ' + S.conn.msg);
      return false;
    });
  }

  /* ───────────── 실서버 쓰기 헬퍼 ───────────── */
  function apiCreateSite(f, cycleDays) {
    var base = {
      name: f.name, address: f.address || '', region: f.region || '', district: f.district || '',
      lat: (typeof f.lat === 'number' && isFinite(f.lat)) ? f.lat : null,
      lng: (typeof f.lng === 'number' && isFinite(f.lng)) ? f.lng : null,
      unit_count: 0, phone: f.phone || '', memo: f.memo || '', active: true
    };
    var cyc = Number(cycleDays);
    if (!(cyc > 0)) cyc = DEFAULT_CYCLE;
    var withCycle = Object.assign({}, base, { visit_cycle_days: cyc });
    return sbWrite('/rest/v1/sites', 'POST', withCycle).then(oneRow).catch(function (err) {
      if (!isColMissing(err)) throw err;
      S.cycleColMissing = true;
      return sbWrite('/rest/v1/sites', 'POST', base).then(function (rows) {
        var row = oneRow(rows);
        if (row && row.id) { S.cyclePending[row.id] = cyc; saveCyclePending(); }
        toastOnce('cyclePending', '방문 주기 컬럼 대기 — 주기를 이 브라우저에 기억했습니다 (주기 SQL 실행 후 자동 반영)');
        return row;
      });
    });
  }
  function apiPatchSite(id, patch) {
    var p = Object.assign({}, patch);
    var hasCycle = Object.prototype.hasOwnProperty.call(p, 'visit_cycle_days');
    return sbWrite('/rest/v1/sites?id=eq.' + encodeURIComponent(id), 'PATCH', p).then(oneRow).catch(function (err) {
      if (!isColMissing(err) || !hasCycle) throw err;
      S.cycleColMissing = true;
      var cyc = p.visit_cycle_days; delete p.visit_cycle_days;
      var p2 = Object.keys(p).length ? p : { updated_at: new Date().toISOString() };
      return sbWrite('/rest/v1/sites?id=eq.' + encodeURIComponent(id), 'PATCH', p2).then(function (rows) {
        var row = oneRow(rows);
        if (cyc != null && Number(cyc) > 0) { S.cyclePending[id] = Number(cyc); saveCyclePending(); }
        toastOnce('cyclePending', '방문 주기 컬럼 대기 — 주기를 이 브라우저에 기억했습니다 (주기 SQL 실행 후 자동 반영)');
        return row;
      });
    });
  }
  function apiCreateEquipment(siteId, d) {
    var meta = {
      maker: d.maker || '', mast: d.mast || '', serial: d.serial || '', tags: d.tags || [],
      tech: d.tech || '', acquired: d.acquired || todayStr(), memo: d.memo || '', status: 'active'
    };
    if (d.exchangedFrom) { meta.exchangedFrom = d.exchangedFrom; if (d.exchangedOn) meta.exchangedOn = d.exchangedOn; }
    var hours = Number(d.hourMeter);
    var base = {
      site_id: siteId,
      code: d.code,
      model: fullModelStr(d.maker, d.model),
      qr_code: 'forkcare://' + d.code,
      fuel_type: d.kind === '엔진' ? 'diesel' : 'electric',
      plate_no: d.kind === '엔진' ? (d.plateNo || '') : '',
      inspection_date: (d.kind === '엔진' && d.inspectDate) ? d.inspectDate : null,
      hour_meter: (d.kind === '엔진' && d.hourMeter != null && d.hourMeter !== '' && isFinite(hours)) ? Math.round(hours) : null
    };
    var withMeta = Object.assign({}, base, { office_meta: meta });
    return sbWrite('/rest/v1/equipment', 'POST', withMeta).then(oneRow).catch(function (err) {
      if (!isColMissing(err)) throw err;
      S.metaColMissing = true;
      return sbWrite('/rest/v1/equipment', 'POST', base).then(function (rows) {
        var row = oneRow(rows);
        if (row && row.id) { S.overrides[row.id] = meta; saveOverrides(); }
        toastOnce('metaPending', 'office_meta 컬럼 대기 — 장비 추가 정보는 이 브라우저에 보관됩니다 (보강 SQL 실행 권장)');
        return row;
      });
    });
  }
  function apiPatchEquipment(id, patch) {
    var p = Object.assign({}, patch);
    var hasMeta = Object.prototype.hasOwnProperty.call(p, 'office_meta');
    return sbWrite('/rest/v1/equipment?id=eq.' + encodeURIComponent(id), 'PATCH', p).then(oneRow).catch(function (err) {
      if (!isColMissing(err) || !hasMeta) throw err;
      S.metaColMissing = true;
      var meta = p.office_meta; delete p.office_meta;
      var p2 = Object.keys(p).length ? p : { updated_at: new Date().toISOString() };
      return sbWrite('/rest/v1/equipment?id=eq.' + encodeURIComponent(id), 'PATCH', p2).then(function (rows) {
        var row = oneRow(rows);
        if (meta) { S.overrides[id] = Object.assign({}, S.overrides[id] || {}, meta); saveOverrides(); }
        toastOnce('metaPending', 'office_meta 컬럼 대기 — 장비 추가 정보는 이 브라우저에 보관됩니다 (보강 SQL 실행 권장)');
        return row;
      });
    });
  }
  function apiDeleteEquipment(id) {
    return sbJson('/rest/v1/equipment?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  }
  function apiDeleteSite(id) {
    return sbJson('/rest/v1/sites?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  }
  function apiDeleteVisit(id) {
    return sbJson('/rest/v1/visits?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  }
  function apiPatchVisit(id, patch) {
    return sbWrite('/rest/v1/visits?id=eq.' + encodeURIComponent(id), 'PATCH', patch).then(oneRow);
  }

  function ensureArchiveSite() {
    var a = archiveSite();
    if (a) return Promise.resolve(a);
    var body = { name: ARCHIVE_NAME, address: '', region: '', district: '', lat: null, lng: null, unit_count: 0, phone: '', memo: ARCHIVE_MARK, active: false };
    return sbWrite('/rest/v1/sites', 'POST', body).then(oneRow).then(function (row) {
      if (!row || !row.id) throw new Error('보관 업체 등록 응답에 id가 없습니다');
      S.data.sites.push(row);
      return row;
    });
  }
  function archiveEquipment(eqV, info) {
    return ensureArchiveSite().then(function (arch) {
      var meta = Object.assign({}, metaOf(eqV.raw), {
        status: info.status, origSiteId: eqV.origSiteId,
        archiveNote: info.note || '', archivedBy: S.worker || '', archivedAt: todayStr()
      });
      if (info.status === 'exchanged') { meta.exchangedOn = info.date; if (info.exchangedTo) meta.exchangedTo = info.exchangedTo; }
      if (info.status === 'retired') { meta.retiredOn = info.date; }
      if (info.tech) meta.tech = info.tech;
      return apiPatchEquipment(eqV.id, { site_id: arch.id, office_meta: meta });
    });
  }
  function syncUnitCounts(siteIds) {
    var uniq = {};
    (siteIds || []).forEach(function (id) { if (id) uniq[id] = 1; });
    var jobs = Object.keys(uniq).map(function (sid) {
      var site = null;
      for (var i = 0; i < S.data.sites.length; i++) if (S.data.sites[i].id === sid) site = S.data.sites[i];
      if (!site) return Promise.resolve();
      var want = S.data.equipment.filter(function (e) {
        if (e.site_id !== sid) return false;
        var st = metaOf(e).status;
        return st !== 'exchanged' && st !== 'retired';
      }).length;
      if ((parseInt(site.unit_count, 10) || 0) === want) return Promise.resolve();
      return sbWrite('/rest/v1/sites?id=eq.' + encodeURIComponent(sid), 'PATCH', { unit_count: want }).then(function (rows) {
        var row = oneRow(rows);
        if (row) site.unit_count = (row.unit_count != null ? row.unit_count : want);
        else site.unit_count = want;
      }).catch(function () {});
    });
    return Promise.all(jobs);
  }
  function afterMutation(siteIds, silent) {
    return refreshData(silent !== false).then(function (ok) {
      if (ok) return syncUnitCounts(siteIds);
    });
  }
  function retryPendingCycles() {
    var ids = Object.keys(S.cyclePending || {});
    if (!ids.length || S.busy) return;
    var any = false;
    ids.forEach(function (sid) {
      var site = null;
      for (var i = 0; i < S.data.sites.length; i++) if (S.data.sites[i].id === sid) site = S.data.sites[i];
      if (!site) { delete S.cyclePending[sid]; return; }
      if (site.visit_cycle_days != null && Number(site.visit_cycle_days) > 0) { delete S.cyclePending[sid]; return; }
      var days = S.cyclePending[sid];
      sbWrite('/rest/v1/sites?id=eq.' + encodeURIComponent(sid), 'PATCH', { visit_cycle_days: days }).then(function (rows) {
        var row = oneRow(rows);
        if (row) { site.visit_cycle_days = days; delete S.cyclePending[sid]; saveCyclePending(); any = true; }
      }).catch(function (err) {
        if (!isColMissing(err)) { /* 다음에 재시도 */ }
      });
    });
    if (any) { rebuildViews(); renderAll(); }
  }

  /* ───────────── 게이트 (원격 공용 비번) ───────────── */
  var acBusy = false, acBgBusy = false, appStarted = false;
  function acBase() { return cloud.url.replace(/\/+$/, ''); }
  function acNowSec() { return Math.floor(Date.now() / 1000); }
  function acDevice() {
    try {
      var d = localStorage.getItem(LS_DEV);
      if (!d) {
        var r = '';
        try { if (window.crypto && crypto.randomUUID) r = String(crypto.randomUUID()).replace(/-/g, '').slice(0, 8); } catch (e) {}
        if (!r) r = Math.random().toString(16).slice(2, 10);
        d = 'd-' + r;
        localStorage.setItem(LS_DEV, d);
      }
      return d;
    } catch (e) { return 'd-unknown'; }
  }
  function acLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_LIC) || 'null');
      if (o && o.v === 1 && typeof o.expires_at === 'number') return o;
    } catch (e) {}
    return null;
  }
  function acSave(lic) {
    try {
      localStorage.setItem(LS_LIC, JSON.stringify(lic));
      if (lic && lic.worker_name) localStorage.setItem(LS_WORKER, String(lic.worker_name));
    } catch (e) {}
  }
  function acClear() { try { localStorage.removeItem(LS_LIC); } catch (e) {} }
  function acNow(lic) { return Math.max(acNowSec(), (lic && lic.last_seen_at) || 0); }
  function acRpc(name, body, timeoutMs) {
    var h = { apikey: cloud.key, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(cloud.key)) h.Authorization = 'Bearer ' + cloud.key;
    var ctl = null, timer = null;
    try { if (window.AbortController) ctl = new AbortController(); } catch (e) {}
    var o = { method: 'POST', headers: h, body: JSON.stringify(body || {}) };
    if (ctl) o.signal = ctl.signal;
    if (timeoutMs) timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) {} }, timeoutMs);
    return fetch(acBase() + '/rest/v1/rpc/' + name, o).then(function (r) {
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
  function acBuildLic(d, name) {
    var st = Number(d && d.server_time) || acNowSec();
    var days = Number(d && d.valid_days) || 30;
    var prev = acLoad();
    var last = Math.max(acNowSec(), st, (prev && prev.last_seen_at) || 0);
    return {
      v: 1, granted_at: st, expires_at: st + days * 86400,
      passcode_version: Number(d && d.passcode_version) || 1,
      method: 'passcode', last_seen_at: last, device: acDevice(),
      worker_name: name || ''
    };
  }
  function gateMsg(text, info) {
    var m = els.gateMsg; if (!m) return;
    m.textContent = text || '';
    if (info === true) m.classList.add('info'); else m.classList.remove('info');
  }
  function gateShake() {
    var c = $('.gate-card'); if (!c) return;
    c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
  }
  function gateBodyVisible() { els.gateBody.hidden = false; els.gateWait.hidden = true; els.gateLock.hidden = true; }
  function gateWaitShow(text) {
    els.gateBody.hidden = true; els.gateWait.hidden = false; els.gateLock.hidden = true;
    if (text) els.gateWaitTxt.textContent = text;
  }
  function gateLockShow(d) {
    els.gateBody.hidden = true; els.gateWait.hidden = true; els.gateLock.hidden = false;
    els.gateLockTitle.textContent = (d && d.notice_msg) || '일시적으로 사용이 중지되었습니다';
  }
  function clearAppDom() {
    ['kpis', 'mlist', 'mbody', 'pRows', 'dockDetail', 'drawer', 'modal', 'msum', 'dList', 'dKpis'].forEach(function (id) {
      var e = document.getElementById(id); if (e) e.innerHTML = '';
    });
    if (els.drawerWrap) els.drawerWrap.classList.add('hidden');
    if (els.modalWrap) els.modalWrap.classList.add('hidden');
    S.data = { sites: [], equipment: [], visits: [] };
    S.sites = []; S.eqs = []; S.visits = [];
    S.ui.modal = null; S.ui.drawerCompany = null; S.ui.parsed = null;
    S.busy = false; S.conn.state = 'idle';
  }
  function showGate() {
    els.app.hidden = true;
    els.gate.hidden = false;
    els.gate.removeAttribute('aria-hidden');
    document.body.classList.add('gated');
    clearAppDom();
    els.gatePass.value = '';
    var prev = acLoad();
    var nm = (prev && prev.worker_name) || '';
    if (!nm) { try { nm = localStorage.getItem(LS_WORKER) || ''; } catch (e) {} }
    els.gateName.value = nm || '';
    gateMsg('');
    gateBodyVisible();
    els.gateGo.disabled = false; els.gateGo.textContent = '인증';
    acProbeConfig();
  }
  function acProbeConfig() {
    acRpc('app_access_check', { p_app_id: AC_APP }, 6000).then(function (res) {
      var st = acRpcState(res);
      if (st === 'not_ready') { gateWaitShow('관리자가 서버 설정을 마치면 인증할 수 있습니다.'); return; }
      if (st !== 'ok') return;
      if (!res.data) { gateWaitShow('인증 설정이 아직 서버에 없습니다. 관리자 설정 후 다시 확인해 주세요.'); return; }
      gateBodyVisible();
      if (res.data.lock_all === true) gateLockShow(res.data);
    });
  }
  function gateSubmit() {
    if (acBusy) return;
    var pass = String(els.gatePass.value || '').trim();
    var name = String(els.gateName.value || '').trim();
    if (!name) { gateMsg('작업자 이름을 입력해 주세요.'); els.gateName.focus(); return; }
    if (name.length > 20) { gateMsg('작업자 이름은 20자 이내로 입력해 주세요.'); return; }
    if (!pass) { gateMsg('공용 비밀번호를 입력해 주세요.'); els.gatePass.focus(); return; }
    acBusy = true;
    els.gateGo.disabled = true; els.gateGo.textContent = '확인 중';
    gateMsg('', true);
    acRpc('app_access_verify', { p_app_id: AC_APP, p_kind: 'passcode', p_code: pass, p_device: acDevice() }, 10000).then(function (res) {
      acBusy = false;
      els.gateGo.disabled = false; els.gateGo.textContent = '인증';
      var st = acRpcState(res);
      if (st === 'network') { gateMsg('네트워크 연결을 확인해 주세요. 첫 인증은 인터넷 연결이 필요합니다.'); return; }
      if (st === 'not_ready') { gateWaitShow(); return; }
      if (st !== 'ok') { gateMsg('서버 응답 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'); return; }
      var d = res.data || {};
      if (d.ok === true) {
        acSave(acBuildLic(d, name));
        els.gatePass.value = '';
        if (d.lock_all === true) { gateLockShow(d); return; }
        enterApp();
        return;
      }
      if (d.error === 'too_many_attempts') gateMsg('시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.');
      else if (d.error === 'app_not_found' || d.error === 'bad_kind') gateWaitShow();
      else { gateMsg('공용 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'); gateShake(); els.gatePass.value = ''; els.gatePass.focus(); }
    });
  }
  function acBgCheck() {
    if (acBgBusy) return;
    acBgBusy = true;
    acRpc('app_access_check', { p_app_id: AC_APP }, 5000).then(function (res) {
      acBgBusy = false;
      if (acRpcState(res) !== 'ok') return;
      var d = res.data || {};
      var cur = acLoad(); if (!cur) return;
      if (d.lock_all === true) { acClear(); showGate(); gateLockShow(d); return; }
      if (typeof d.passcode_version === 'number' && d.passcode_version > (cur.passcode_version || 0)) { acClear(); showGate(); return; }
      cur.last_seen_at = Math.max(cur.last_seen_at || 0, acNowSec(), Number(d.server_time) || 0);
      acSave(cur);
    });
  }
  function enterApp() {
    var lic = acLoad();
    S.worker = (lic && lic.worker_name) ? lic.worker_name : '';
    els.gate.hidden = true; els.gate.setAttribute('aria-hidden', 'true');
    els.app.hidden = false; els.app.removeAttribute('aria-hidden');
    document.body.classList.remove('gated');
    els.workerChip.innerHTML = '작업자 <b>' + esc(S.worker || '–') + '</b>';
    initStatic();
    startApp();
    acBgCheck();
  }
  function startApp() {
    var c = loadCache();
    if (c) { S.data = c; rebuildViews(); renderAll(); }
    refreshData(false);
    if (appStarted) return;
    appStarted = true;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (els.app.hidden) return;
      acBgCheck();
      if (S.conn.state !== 'ok') refreshData(true);
    });
    setInterval(function () {
      if (els.app.hidden || document.hidden) return;
      if (S.conn.state === 'fail') refreshData(true);
    }, 30000);
  }
  function lockOut() { acClear(); showGate(); }

  /* ───────────── DOM 참조 ───────────── */
  var els = {};
  function bindEls() {
    ['gate', 'gateBody', 'gateWait', 'gateLock', 'gateName', 'gatePass', 'gateMsg', 'gateGo', 'gateWaitTxt', 'gateRetry',
      'gateLockTitle', 'gateLockRetry', 'app', 'tabs', 'liveBadge', 'workerChip', 'btnClosing', 'btnCsv', 'btnRefresh', 'btnLock', 'todayLabel',
      'kpis', 'kindSeg', 'regionSel', 'qInput', 'btnAddCompany', 'btnAddUnit', 'tagChips', 'includeHistory', 'showEnded',
      'listCount', 'mlist', 'mPrev', 'mNext', 'mLabel', 'msum', 'nrMachine', 'nrDate', 'nrAdd', 'nrLiters', 'nrTech', 'nrPlug',
      'nrInspect', 'nrPlate', 'nrMemo', 'mbody', 'mFootCnt', 'savedTag', 'pasteArea', 'pTarget', 'pKeepOld', 'pExample',
      'pClear', 'pParse', 'pSum', 'pRegister', 'pColHead', 'pRows', 'dockDetail', 'drawerWrap', 'drawerBg', 'drawer',
      'modalWrap', 'modalBg', 'modal', 'toast', 'techListDl',
      'dKpis', 'dStatusSeg', 'dMakerSel', 'dRegionSel', 'dQInput', 'dListCount', 'dList', 'dColHead', 'dXlsx', 'btnDieselAdd'].forEach(function (id) {
      els[id] = document.getElementById(id);
    });
  }

  /* ───────────── KPI ───────────── */
  function summarizeMonth(month) {
    var vs = monthVisits(month);
    var out = { count: vs.length, liters: 0, engine: 0, plugIssues: 0, plug: { '노후': 0, '교체요망': 0, '파손': 0, '양호': 0, '교체완료': 0 } };
    vs.forEach(function (v) {
      out.liters += Number(v.liters) || 0;
      if (v.eq && v.eq.kind === '엔진') out.engine++;
      if (Object.prototype.hasOwnProperty.call(out.plug, v.plug)) out.plug[v.plug]++;
      if (ISSUE_PLUGS.indexOf(v.plug) >= 0) out.plugIssues++;
    });
    return out;
  }
  function monthVisits(month) {
    return S.visits.filter(function (v) { return (v.date || '').slice(0, 7) === month; }).sort(function (a, b) {
      return (a.date || '').localeCompare(b.date || '') || String(a.raw.created_at || '').localeCompare(String(b.raw.created_at || '')) || String(a.id).localeCompare(String(b.id));
    });
  }
  function renderKPI() {
    var allComp = companies();
    var actComp = allComp.filter(function (s) { return s.active; });
    var endedComp = allComp.length - actComp.length;
    var eqsAll = S.eqs.filter(function (v) { return v.site && !v.site.isArchive; });
    var act = activeEqs();
    var elec = act.filter(function (v) { return v.kind === '전동'; }).length;
    var eng = act.filter(function (v) { return v.kind === '엔진'; }).length;
    var hist = eqsAll.filter(function (v) { return v.status !== 'active'; });
    var exN = hist.filter(function (v) { return v.status === 'exchanged'; }).length;
    var retN = hist.filter(function (v) { return v.status === 'retired'; }).length;
    var mo = summarizeMonth(S.ui.month);
    var plugSub = ISSUE_PLUGS.map(function (p) { return p + ' ' + (mo.plug[p] || 0); }).join(' · ');
    var cards = [
      { lab: '등록 업체', val: actComp.length, unit: '곳', sub: endedComp ? ('계약 종료 ' + endedComp + '곳') : '계약 종료 없음', cls: '' },
      { lab: '운용 장비', val: act.length, unit: '대', sub: '전동 ' + elec + ' · 엔진 ' + eng + ' · 이력 보존 ' + hist.length + '대', cls: 'blue' },
      { lab: monthLabel(S.ui.month) + ' 방문', val: mo.count, unit: '건', sub: '엔진 ' + mo.engine + '건 · 방문일 기준', cls: '' },
      { lab: '증류수 합계', val: mo.liters, unit: 'L', sub: '방문 ' + mo.count + '건 기준', cls: 'cyan' },
      { lab: '교환·철수 이력', val: hist.length, unit: '대', sub: '교환 ' + exN + ' · 철수·반납 ' + retN, cls: 'amber' },
      { lab: '플러그 점검 필요', val: mo.plugIssues, unit: '건', sub: plugSub, cls: mo.plugIssues ? 'red' : '' }
    ];
    els.kpis.innerHTML = cards.map(function (c) {
      return '<div class="kpi ' + c.cls + '">' +
        '<div class="k-lab">' + esc(c.lab) + '</div>' +
        '<div class="k-val"><b>' + Number(c.val).toLocaleString('ko-KR') + '</b><span>' + c.unit + '</span></div>' +
        '<div class="k-sub">' + esc(c.sub) + '</div>' +
        '</div>';
    }).join('');
  }

  /* ───────────── 필터 · 목록 ───────────── */
  function baseEqsForList() {
    return S.eqs.filter(function (v) {
      if (!v.site || v.site.isArchive) return false;
      if (v.site.ended && !S.ui.showEnded) return false;
      return true;
    });
  }
  function renderFilters() {
    var base = baseEqsForList();
    ['all', '전동', '엔진'].forEach(function (k) {
      var el = document.getElementById('cnt-' + k);
      if (el) el.textContent = base.filter(function (v) { return k === 'all' || v.kind === k; }).length;
    });
    $$('#kindSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.kind === S.ui.kind); });

    var regMap = {};
    companies().forEach(function (c) {
      if (c.ended && !S.ui.showEnded) return;
      if (!regMap[c.regKey]) regMap[c.regKey] = { key: c.regKey, label: c.regLabel, n: 0 };
    });
    base.forEach(function (v) {
      var k = v.site.regKey;
      if (regMap[k] && (S.ui.kind === 'all' || v.kind === S.ui.kind)) regMap[k].n++;
    });
    var regions = Object.keys(regMap).map(function (k) { return regMap[k]; }).sort(function (a, b) { return a.label.localeCompare(b.label); });
    var rhtml = '<option value="all">시·군·구 전체</option>' + regions.map(function (r) {
      return '<option value="' + esc(r.key) + '"' + (r.key === S.ui.region ? ' selected' : '') + '>' + esc(r.label) + (r.n ? ' (' + r.n + ')' : '') + '</option>';
    }).join('');
    els.regionSel.innerHTML = rhtml;
    if (S.ui.region !== 'all' && !regMap[S.ui.region]) S.ui.region = 'all';
    els.regionSel.value = S.ui.region;

    var thtml = '<button type="button" class="tchip' + (S.ui.tag === 'all' ? ' on' : '') + '" data-tag="all">전체</button>';
    TAG_FILTERS.forEach(function (t) {
      var n = base.filter(function (v) { return v.tags.indexOf(t) >= 0; }).length;
      thtml += '<button type="button" class="tchip' + (S.ui.tag === t ? ' on' : '') + (n === 0 ? ' zero' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + ' <b>' + n + '</b></button>';
    });
    els.tagChips.innerHTML = thtml;
    els.includeHistory.checked = !!S.ui.includeHistory;
    els.showEnded.checked = !!S.ui.showEnded;
  }
  function listableEqs() {
    return baseEqsForList().filter(function (v) {
      if (v.status !== 'active' && !S.ui.includeHistory) return false;
      return true;
    });
  }
  function matchEq(v) {
    var c = v.site || {};
    if (S.ui.kind !== 'all' && v.kind !== S.ui.kind) return false;
    if (S.ui.region !== 'all' && c.regKey !== S.ui.region) return false;
    if (S.ui.tag !== 'all' && v.tags.indexOf(S.ui.tag) < 0) return false;
    var q = S.ui.q.trim().toLowerCase();
    if (q) {
      var hay = [c.name, c.region, c.district, c.sido, c.sigungu, c.address, v.maker, v.model, v.code, v.serial, v.mast, v.tech, (v.tags || []).join(' '), v.plateNo].join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }
  function placeholderSites() {
    if (S.ui.kind !== 'all' || S.ui.tag !== 'all') return [];
    var has = {};
    S.eqs.forEach(function (v) { has[v.origSiteId] = 1; });
    return companies().filter(function (c) {
      if (!(c.active || S.ui.showEnded)) return false;
      if (has[c.id]) return false;
      if (S.ui.region !== 'all' && c.regKey !== S.ui.region) return false;
      var q = S.ui.q.trim().toLowerCase();
      if (q && [c.name, c.region, c.district, c.address].join(' ').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function machineRowHTML(v) {
    var c = v.site || {};
    var isOld = v.status !== 'active';
    var tags = (v.tags || []).map(function (t) {
      return '<span class="tag' + (/^V/i.test(t) ? ' spec' : '') + '">' + esc(t) + '</span>';
    }).join('');
    var badge;
    if (v.status === 'exchanged') badge = '<span class="badge gray">교환 출고</span>';
    else if (v.status === 'retired') badge = '<span class="badge gray">철수·반납</span>';
    else if (c.ended) badge = '<span class="badge amber">계약 종료</span>';
    else badge = '<span class="badge green"><i></i>운용 중</span>';
    return '<div class="mrow' + (isOld ? ' old' : '') + '" data-machine="' + esc(v.id) + '" tabindex="0" role="listitem" aria-label="' + esc((c.name || '') + ' ' + (v.maker || '') + ' ' + (v.model || '')) + '">' +
      '<span class="strip ' + (v.kind === '엔진' ? 'eng' : 'elec') + '"></span>' +
      '<div class="c-comp"><b>' + esc(c.name || '–') + '</b><small>' + esc(c.regLabel || '–') + '</small></div>' +
      '<div class="c-dev">' +
        '<div class="l1">' +
          '<span class="kind ' + (v.kind === '엔진' ? 'eng' : 'elec') + '">' + esc(v.kind) + '</span>' +
          '<b class="model">' + esc(v.model || '–') + '</b>' +
          (v.maker ? '<span class="maker">' + esc(v.maker) + '</span>' : '') +
          (v.mast ? '<span class="mast">' + esc(v.mast) + '</span>' : '') +
        '</div>' +
        '<div class="l2"><span class="serial">' + esc(v.serial || v.code || '–') + '</span><span class="tags">' + (tags || '<span class="notag">옵션 없음</span>') + '</span></div>' +
      '</div>' +
      '<div class="c-date"><span class="dl">최초 ' + shortDate(v.acquired) + '</span>' +
        (v.kind === '엔진' && v.plateNo ? '<b class="mono plate">' + esc(v.plateNo) + '</b>' : '') +
        (v.exchangedOn ? '<small class="ex">교환 ' + shortDate(v.exchangedOn) + '</small>' : '') +
        (v.retiredOn ? '<small class="ex">철수 ' + shortDate(v.retiredOn) + '</small>' : '') +
      '</div>' +
      '<div class="c-tech">' + esc(v.tech || '–') + '</div>' +
      '<div class="c-stat">' + badge + '</div>' +
      '</div>';
  }
  function placeholderRowHTML(c) {
    return '<div class="mrow ph" data-company="' + esc(c.id) + '" tabindex="0" role="listitem" aria-label="' + esc(c.name + ' 장비 미등록') + '">' +
      '<span class="strip"></span>' +
      '<div class="c-comp"><b>' + esc(c.name) + '</b><small>' + esc(c.regLabel || '–') + '</small></div>' +
      '<div class="c-dev">' +
        '<div class="l1"><span class="ph-msg">장비 미등록 — 「+ 신규 장비 투입」으로 등록하세요</span></div>' +
        '<div class="l2"><span class="notag">방문 주기 ' + esc(c.cycle) + '일' + (c.phone ? ' · ' + esc(c.phone) : '') + '</span></div>' +
      '</div>' +
      '<div class="c-date"><span class="dl">등록 업체</span></div>' +
      '<div class="c-tech">–</div>' +
      '<div class="c-stat"><span class="badge amber">장비 미등록</span></div>' +
      '</div>';
  }
  function renderList() {
    var rows = listableEqs().filter(matchEq).sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      var ca = (a.site && a.site.name) || '', cb = (b.site && b.site.name) || '';
      var r = ca.localeCompare(cb);
      if (r) return r;
      return (a.kind === b.kind) ? String(a.model).localeCompare(String(b.model)) : (a.kind === '전동' ? -1 : 1);
    });
    var phs = placeholderSites();
    var total = S.eqs.filter(function (v) { return v.site && !v.site.isArchive; }).length;
    var actN = activeEqs().length;
    var histN = S.eqs.filter(function (v) { return v.status !== 'active'; }).length;
    els.listCount.innerHTML = '표시 <b>' + rows.length + '</b>대 / 전체 ' + total + '대 · 운용 ' + actN + ' · 이력 보존 ' + histN +
      (phs.length ? ' · 장비 미등록 업체 <b>' + phs.length + '</b>곳' : '');
    if (!rows.length && !phs.length) {
      els.mlist.innerHTML = '<div class="empty">조건에 맞는 장비가 없습니다.<br>필터를 줄이거나 「+ 신규 장비 투입」으로 장비를 등록하세요.</div>';
      return;
    }
    els.mlist.innerHTML = rows.map(machineRowHTML).join('') + phs.map(placeholderRowHTML).join('');
  }

  /* ───────────── 디젤 · 정기검사 대장 탭 ───────────── */
  var D_SORT_LABEL = { company: '업체명', model: '호기 / 모델 · 차대번호', inspect: '정기검사일', dday: 'D-day', hours: '가동시간(hr)' };
  function daysUntil(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
    var p = String(iso).split('-'), t = todayStr().split('-');
    var a = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var b = Date.UTC(Number(t[0]), Number(t[1]) - 1, Number(t[2]));
    return Math.round((a - b) / 86400000);
  }
  function dieselInspectState(eq) {
    var dd = daysUntil(eq && eq.inspectDate);
    if (dd == null) return { dday: null, status: 'none', badge: '미입력', label: '미입력' };
    if (dd < 0) return { dday: dd, status: 'overdue', badge: '초과', label: (-dd) + '일 초과' };
    if (dd <= D_SOON_DAYS) return { dday: dd, status: 'soon', badge: '임박', label: 'D-' + dd };
    return { dday: dd, status: 'ok', badge: '여유', label: 'D-' + dd };
  }
  // 운용 중 디젤 장비 — fuel_type 이 diesel·engine 어느 쪽이어도 viewEq 에서 kind='엔진' 으로 집계된다
  function dieselEqs() {
    return activeEqs().filter(function (v) { return v.kind === '엔진'; });
  }
  function dieselMatch(v, st) {
    var c = v.site || {};
    var s = dieselInspectState(v);
    if (st.status !== 'all' && s.status !== st.status) return false;
    if (st.maker !== 'all' && (v.maker || '미상') !== st.maker) return false;
    if (st.region !== 'all' && (c.regKey || '기타|미지정') !== st.region) return false;
    var q = String(st.q || '').trim().toLowerCase();
    if (q) {
      var hay = [c.name, c.region, c.district, c.sido, c.sigungu, c.address, v.maker, v.model, v.serial, v.code, v.mast, v.plateNo, v.tech].join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }
  function dieselSortFn(a, b) {
    var st = S.ui.diesel;
    var ka = dieselInspectState(a), kb = dieselInspectState(b);
    function byName() { return String((a.site && a.site.name) || '').localeCompare(String((b.site && b.site.name) || ''), 'ko'); }
    function byModel() { return (String(a.maker || '') + ' ' + String(a.model || '')).localeCompare(String(b.maker || '') + ' ' + String(b.model || ''), 'ko') || String(a.serial || '').localeCompare(String(b.serial || '')); }
    var r = 0;
    if (st.sortKey === 'company') r = byName();
    else if (st.sortKey === 'model') r = byModel();
    else if (st.sortKey === 'inspect') {
      if (ka.dday == null && kb.dday == null) r = 0;
      else if (ka.dday == null) r = 1;
      else if (kb.dday == null) r = -1;
      else r = ka.dday - kb.dday;
    } else if (st.sortKey === 'hours') {
      var ha = a.hourMeter, hb = b.hourMeter;
      if (ha == null && hb == null) r = 0;
      else if (ha == null) r = 1;
      else if (hb == null) r = -1;
      else r = ha - hb;
    } else {
      var ord = { overdue: 0, soon: 1, ok: 2, none: 3 };
      r = (ord[ka.status] - ord[kb.status]) || ((ka.dday == null ? 9e9 : ka.dday) - (kb.dday == null ? 9e9 : kb.dday));
    }
    if (st.sortDir === 'desc') r = -r;
    if (r) return r;
    return byName() || byModel();
  }
  function dieselSortBy(key) {
    var st = S.ui.diesel;
    if (st.sortKey === key) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
    else { st.sortKey = key; st.sortDir = 'asc'; }
    renderDiesel();
  }
  function fillDieselSelects(all) {
    var st = S.ui.diesel;
    var makers = {}, mlist = [];
    all.forEach(function (v) { var k = v.maker || '미상'; if (!makers[k]) { makers[k] = 1; mlist.push(k); } });
    mlist.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
    if (st.maker !== 'all' && !makers[st.maker]) st.maker = 'all';
    els.dMakerSel.innerHTML = '<option value="all">제조사 전체</option>' + mlist.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === st.maker ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
    els.dMakerSel.value = st.maker;
    var regs = {}, rlist = [];
    all.forEach(function (v) {
      var c = v.site || {}; var k = c.regKey || '기타|미지정';
      if (!regs[k]) { regs[k] = { k: k, label: c.regLabel || '지역 미지정' }; rlist.push(regs[k]); }
    });
    rlist.sort(function (a, b) { return a.label.localeCompare(b.label, 'ko'); });
    if (st.region !== 'all' && !regs[st.region]) st.region = 'all';
    els.dRegionSel.innerHTML = '<option value="all">시·군·구 전체</option>' + rlist.map(function (r) {
      return '<option value="' + esc(r.k) + '"' + (r.k === st.region ? ' selected' : '') + '>' + esc(r.label) + '</option>';
    }).join('');
    els.dRegionSel.value = st.region;
    if (document.activeElement !== els.dQInput) els.dQInput.value = st.q;
  }
  function dieselRowHTML(v) {
    var c = v.site || {};
    var st = dieselInspectState(v);
    var badgeTxt = st.status === 'overdue' ? st.label : (st.status === 'none' ? '미입력' : st.label + ' ' + st.badge);
    var maker = v.maker ? '<span class="maker">' + esc(v.maker) + '</span>' : '';
    var mast = v.mast ? '<span class="mast">' + esc(v.mast) + '</span>' : '';
    var serial = v.serial || v.code || '–';
    var codeTxt = (v.code && v.serial && v.code !== v.serial) ? '<span>· 호기 ' + esc(v.code) + '</span>' : '';
    var hrs = (v.hourMeter != null && isFinite(Number(v.hourMeter))) ? String(Math.round(Number(v.hourMeter))) : '';
    return '<div class="drow" data-deq="' + esc(v.id) + '" data-dstate="' + st.status + '" tabindex="0" role="listitem" aria-label="' + esc((c.name || '') + ' ' + (v.maker || '') + ' ' + (v.model || '')) + '">' +
      '<div class="d-company"><b title="' + esc(c.name || '') + '">' + esc(c.name || '–') + '</b><small>담당 ' + esc(v.tech || '–') + '</small></div>' +
      '<div class="d-region" title="' + esc(c.regLabel || '') + '">' + esc(c.regLabel || '–') + '</div>' +
      '<div class="d-dev">' +
        '<div class="l1"><span class="kind eng">디젤</span>' + maker + '<b class="model" title="' + esc(v.model || '') + '">' + esc(v.model || '(모델 미상)') + '</b>' + mast + '</div>' +
        '<div class="l2"><span class="serial">' + esc(serial) + '</span>' + codeTxt + '</div>' +
      '</div>' +
      '<input class="ctl d-plate" type="text" value="' + esc(v.plateNo || '') + '" placeholder="번호판" aria-label="번호판">' +
      '<input class="ctl d-insp" type="date" value="' + esc(v.inspectDate || '') + '" aria-label="정기검사일">' +
      '<div class="d-dday"><span class="dbadge ' + st.status + '" title="' + esc(st.badge) + '">' + esc(badgeTxt) + '</span></div>' +
      '<input class="ctl d-hrs" type="number" min="0" step="1" value="' + esc(hrs) + '" placeholder="hr" aria-label="가동시간(hr)">' +
      '<button type="button" class="btn btn-pri sm d-save" data-dsave="' + esc(v.id) + '" title="번호판 · 정기검사일 · 가동시간 저장">저장</button>' +
      '</div>';
  }
  function renderDiesel() {
    if (!els.dKpis || !els.dList) return;
    var st = S.ui.diesel;
    var all = dieselEqs();
    var stats = { total: all.length, overdue: 0, soon: 0, ok: 0, none: 0 };
    all.forEach(function (v) { stats[dieselInspectState(v).status]++; });
    [['all', stats.total], ['overdue', stats.overdue], ['soon', stats.soon], ['ok', stats.ok], ['none', stats.none]].forEach(function (p) {
      var el = document.getElementById('dcnt-' + p[0]);
      if (el) el.textContent = p[1];
    });
    $$('#dStatusSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.dstatus === st.status); });
    els.dKpis.innerHTML = [
      { cls: 'total', lab: '디젤 총 대수', val: stats.total, unit: '대', sub: '운용 중 디젤 장비' },
      { cls: 'overdue', lab: '검사 초과', val: stats.overdue, unit: '대', sub: '기한 지남 · 즉시 검사' },
      { cls: 'soon', lab: '30일 이내 임박', val: stats.soon, unit: '대', sub: 'D-0 ~ D-30' },
      { cls: 'none', lab: '미입력', val: stats.none, unit: '대', sub: '정기검사일 없음' }
    ].map(function (c) {
      return '<div class="dkpi ' + c.cls + '" data-dkpi="' + c.cls + '">' +
        '<span class="dk-lab">' + esc(c.lab) + '</span>' +
        '<span class="dk-val">' + c.val + '<i>' + c.unit + '</i></span>' +
        '<span class="dk-sub">' + esc(c.sub) + '</span></div>';
    }).join('');
    fillDieselSelects(all);
    $$('#dColHead .dsort').forEach(function (b) {
      var k = b.dataset.dsort;
      var on = k === st.sortKey;
      b.classList.toggle('on', on);
      b.innerHTML = esc(D_SORT_LABEL[k] || k) + (on ? ' <i>' + (st.sortDir === 'desc' ? '▼' : '▲') + '</i>' : '');
    });
    var rows = all.filter(function (v) { return dieselMatch(v, st); }).sort(dieselSortFn);
    els.dListCount.innerHTML = '표시 <b>' + rows.length + '</b>대 / 디젤 <b>' + stats.total + '</b>대 · 초과 ' + stats.overdue + ' · 임박 ' + stats.soon + ' · 여유 ' + stats.ok + ' · 미입력 ' + stats.none;
    els.dList.innerHTML = rows.length
      ? rows.map(dieselRowHTML).join('')
      : '<div class="empty">조건에 맞는 디젤 장비가 없습니다.<br>필터를 줄이거나 「+ 디젤 장비 투입」으로 등록하세요.</div>';
  }
  function dieselRowByEq(id) {
    var rows = $$('#dList .drow');
    for (var i = 0; i < rows.length; i++) if (rows[i].dataset.deq === id) return rows[i];
    return null;
  }
  function saveDieselRow(id) {
    if (S.busy) return;
    var row = dieselRowByEq(id);
    var eq = eqById(id);
    if (!row || !eq) return;
    var plateEl = row.querySelector('.d-plate'), inspEl = row.querySelector('.d-insp'), hrsEl = row.querySelector('.d-hrs');
    var plate = plateEl ? plateEl.value.trim() : '';
    var insp = inspEl ? inspEl.value : '';
    if (insp && !/^\d{4}-\d{2}-\d{2}$/.test(insp)) { toast('정기검사일을 확인하세요'); return; }
    var hrsRaw = hrsEl ? String(hrsEl.value || '').trim() : '';
    var hrs = null;
    if (hrsRaw !== '') {
      if (!isFinite(Number(hrsRaw)) || Number(hrsRaw) < 0) { toast('가동시간은 0 이상의 숫자로 입력하세요'); if (hrsEl) hrsEl.focus(); return; }
      hrs = Math.round(Number(hrsRaw));
    }
    var patch = { plate_no: plate, inspection_date: insp || null, hour_meter: hrs };
    var btn = row.querySelector('.d-save'); if (btn) btn.disabled = true;
    S.busy = true;
    apiPatchEquipment(id, patch).then(function (updated) {
      S.busy = false;
      for (var i = 0; i < S.data.equipment.length; i++) {
        if (S.data.equipment[i].id !== id) continue;
        if (updated && typeof updated === 'object') { for (var k in updated) S.data.equipment[i][k] = updated[k]; }
        else { for (var k2 in patch) S.data.equipment[i][k2] = patch[k2]; }
        break;
      }
      rebuildViews();
      renderAll();
      var after = eqById(id) || eq;
      var stt = dieselInspectState(after);
      toast('디젤 검사 정보 저장 · ' + (after.model || '') + ' · ' + stt.label);
    }).catch(function (err) {
      S.busy = false;
      var r2 = dieselRowByEq(id);
      var b2 = r2 ? r2.querySelector('.d-save') : null;
      if (b2) b2.disabled = false;
      toast('저장 실패: ' + ((err && err.message) || err));
    });
  }
  function exportDieselXlsx() {
    if (!window.LiftCheckClosing || !window.LiftCheckClosing.downloadDieselLedger) { toast('엑셀 생성 모듈을 찾을 수 없습니다'); return; }
    try { window.LiftCheckClosing.downloadDieselLedger(); }
    catch (e) { toast('엑셀 생성 실패: ' + ((e && e.message) || e)); }
  }

  /* ───────────── 월별 증류수 · 정기점검 ───────────── */
  function renderMonthSummary() {
    var mo = summarizeMonth(S.ui.month);
    els.msum.innerHTML = [
      '<span class="mchip pri">방문 <b>' + mo.count + '</b>건</span>',
      '<span class="mchip">증류수 <b>' + mo.liters + '</b>L</span>',
      '<span class="mchip">엔진 <b>' + mo.engine + '</b>건</span>',
      '<span class="mchip' + (mo.plugIssues ? ' warn' : '') + '">플러그 점검 <b>' + mo.plugIssues + '</b>건</span>'
    ].join('');
  }
  function renderMonthFoot() {
    var mo = summarizeMonth(S.ui.month);
    els.mFootCnt.textContent = monthLabel(S.ui.month) + ' · ' + mo.count + '건 · ' + mo.liters + 'L';
  }
  function techList() {
    var seen = {}, out = [];
    function add(n) { n = String(n || '').trim(); if (n && !seen[n]) { seen[n] = 1; out.push(n); } }
    if (S.worker) add(S.worker);
    S.visits.forEach(function (v) { add(v.tech); });
    S.eqs.forEach(function (v) { add(v.tech); });
    return out;
  }
  function renderTechDatalist() {
    if (!els.techListDl) return;
    els.techListDl.innerHTML = techList().map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('');
  }
  function refreshTechSelect() {
    var cur = els.nrTech.value;
    var list = techList();
    if (!list.length) list = [S.worker || ''];
    els.nrTech.innerHTML = list.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
    if (cur && list.indexOf(cur) >= 0) els.nrTech.value = cur;
    else if (S.worker && list.indexOf(S.worker) >= 0) els.nrTech.value = S.worker;
  }
  function refreshMachineSelect() {
    var cur = els.nrMachine.value;
    var act = activeEqs().slice().sort(function (a, b) {
      var ca = (a.site && a.site.name) || '', cb = (b.site && b.site.name) || '';
      var r = ca.localeCompare(cb); if (r) return r;
      return String(a.model).localeCompare(String(b.model));
    });
    var groups = {}, order = [];
    act.forEach(function (v) {
      var key = (v.site && v.site.name) || '기타';
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(v);
    });
    var html = '<option value="">장비 선택 (업체 · 모델 · 호기)</option>';
    order.forEach(function (k) {
      html += '<optgroup label="' + esc(k) + '">' + groups[k].map(function (v) {
        return '<option value="' + esc(v.id) + '">' + esc(v.kind) + ' · ' + esc((v.maker ? v.maker + ' ' : '') + v.model) + ' · ' + esc(v.serial || v.code) + '</option>';
      }).join('') + '</optgroup>';
    });
    els.nrMachine.innerHTML = html;
    if (cur && act.some(function (v) { return v.id === cur; })) els.nrMachine.value = cur;
    else els.nrMachine.value = '';
    syncNewRow(false);
  }
  function syncNewRow(prefill) {
    var eq = eqById(els.nrMachine.value);
    var isEng = !!(eq && eq.kind === '엔진');
    els.nrPlug.disabled = isEng;
    els.nrInspect.disabled = !isEng;
    els.nrPlate.disabled = true;
    if (isEng) {
      if (prefill) { els.nrInspect.value = eq.inspectDate || ''; els.nrPlate.value = eq.plateNo || ''; }
      else if (!els.nrInspect.value) { els.nrInspect.value = eq.inspectDate || ''; els.nrPlate.value = eq.plateNo || ''; }
    } else {
      els.nrInspect.value = '';
      els.nrPlate.value = '';
    }
  }
  function visitRowHTML(v) {
    var eq = v.eq;
    var site = v.site || (eq && eq.site) || {};
    var isEng = !!(eq && eq.kind === '엔진');
    var plugCls = v.plug === '교체완료' ? 'okp' : (ISSUE_PLUGS.indexOf(v.plug) >= 0 ? 'issue' : (v.plug ? '' : 'p-non'));
    var plug = isEng
      ? '<select class="ctl v-plug p-non" disabled aria-label="플러그"><option>–</option></select>'
      : '<select class="ctl v-plug ' + plugCls + '" aria-label="충전플러그">' + opts(PLUG_OPTS, v.plug || '양호') + '</select>';
    var insp = isEng
      ? '<div class="c-insp">' +
          '<input class="ctl v-insp" type="date" value="' + esc(v.inspectDate || (eq ? eq.inspectDate : '') || '') + '" aria-label="정기검사일">' +
          '<input class="ctl v-plate" type="text" value="' + esc((eq && eq.plateNo) || '–') + '" disabled aria-label="번호판">' +
        '</div>'
      : '<span class="dash">–</span>';
    var machLabel = eq ? ((eq.maker ? eq.maker + ' ' : '') + eq.model + ' · ' + (eq.serial || eq.code)) : '장비 삭제됨 · ' + (site.name || '–');
    return '<div class="mrow2" data-visit="' + esc(v.id) + '">' +
      '<div class="c-date2"><input class="ctl v-date" type="date" value="' + esc(v.date) + '" aria-label="방문일"></div>' +
      '<div class="c-mach2"><b title="' + esc(site.name || '') + '">' + esc(site.name || '–') + '</b><small title="' + esc(machLabel) + '">' + esc(machLabel) + '</small></div>' +
      '<div class="c-lit"><select class="ctl v-lit" aria-label="리터">' + opts(LITER_OPTS, String(v.liters)) + '</select></div>' +
      '<div class="c-tech2"><select class="ctl v-tech" aria-label="담당 기사">' + opts(techSelectListFor(v.tech), v.tech) + '</select></div>' +
      '<div class="c-plug2">' + plug + '</div>' +
      insp +
      '<div class="c-memo2"><input class="ctl v-memo" type="text" value="' + esc(v.memo || '') + '" placeholder="메모" title="' + esc(v.memo || '') + '" aria-label="메모"></div>' +
      '<button type="button" class="c-del" data-del="' + esc(v.id) + '" title="이 방문 기록 삭제" aria-label="방문 기록 삭제">✕</button>' +
      '</div>';
  }
  function techSelectListFor(cur) {
    var list = techList();
    if (cur && list.indexOf(cur) < 0) list = list.concat([cur]);
    if (!list.length) list = [''];
    return list;
  }
  function renderMonthlyBody() {
    var vs = monthVisits(S.ui.month);
    if (!vs.length) {
      els.mbody.innerHTML = '<div class="empty">' + esc(monthLabel(S.ui.month)) + ' 방문 기록이 아직 없습니다.<br>위 빠른 입력에서 장비를 고르고 <b>+ 추가</b>를 누르세요.</div>';
      return;
    }
    els.mbody.innerHTML = vs.map(visitRowHTML).join('');
  }
  function renderMonthly() {
    els.mLabel.textContent = monthLabel(S.ui.month);
    renderMonthSummary();
    renderMonthlyBody();
    renderMonthFoot();
  }

  /* ───────────── 상세 (업체 카드 · 장비 이력 · 교환/철수 이력) ───────────── */
  function mcardHTML(v) {
    var isOld = v.status !== 'active';
    var tags = (v.tags || []).map(function (t) {
      return '<span class="tag' + (/^V/i.test(t) ? ' spec' : '') + '">' + esc(t) + '</span>';
    }).join('');
    var badge;
    if (v.status === 'exchanged') badge = '<span class="badge gray">교환 출고</span>';
    else if (v.status === 'retired') badge = '<span class="badge gray">철수·반납</span>';
    else if (v.site && v.site.ended) badge = '<span class="badge amber">계약 종료</span>';
    else badge = '<span class="badge green"><i></i>운용 중</span>';
    var l3 = [
      '<span>최초 <b class="mono">' + esc(v.acquired || '–') + '</b></span>',
      v.exchangedOn ? '<span>교환 <b class="mono">' + esc(v.exchangedOn) + '</b></span>' : '',
      v.retiredOn ? '<span>철수·반납 <b class="mono">' + esc(v.retiredOn) + '</b></span>' : '',
      '<span>담당 <b>' + esc(v.tech || '–') + '</b></span>',
      v.mast ? '<span>마스트 <b>' + esc(v.mast) + '</b></span>' : '',
      v.kind === '엔진' ? '<span>번호판 <b class="mono">' + esc(v.plateNo || '–') + '</b></span><span>정기검사 <b class="mono">' + esc(v.inspectDate || '–') + '</b></span>' + (v.hourMeter != null ? '<span>가동 <b class="mono">' + Number(v.hourMeter).toLocaleString('ko-KR') + 'hr</b></span>' : '') : ''
    ].join('');
    var acts = '';
    if (!isOld) {
      acts = '<button type="button" class="btn btn-out sm" data-eq-edit="' + esc(v.id) + '">수정</button>' +
        (v.site && v.site.active ? '<button type="button" class="btn btn-out sm" data-eq-exchange="' + esc(v.id) + '">⇄ 교환·대차</button>' : '') +
        '<button type="button" class="btn btn-out sm" data-eq-dispose="' + esc(v.id) + '">정리</button>';
    } else {
      acts = '<button type="button" class="btn btn-out sm" data-eq-edit="' + esc(v.id) + '">수정</button>' +
        '<button type="button" class="btn btn-out sm" data-eq-dispose="' + esc(v.id) + '">정리</button>';
    }
    return '<div class="mcard' + (isOld ? ' old' : '') + '" data-mcard="' + esc(v.id) + '">' +
      '<div class="mc-l1"><span class="kind ' + (v.kind === '엔진' ? 'eng' : 'elec') + '">' + esc(v.kind) + '</span>' +
        '<b class="mc-model">' + esc((v.maker ? v.maker + ' ' : '') + v.model) + '</b>' +
        (v.mast ? '<span class="mc-mast">' + esc(v.mast) + '</span>' : '') + '<span class="sp"></span>' +
        '<span class="mc-acts">' + acts + '</span>' +
      '</div>' +
      '<div class="mc-l2" style="align-items:center"><span class="serial">' + esc(v.serial || v.code || '–') + '</span><span class="tags">' + (tags || '<span class="notag">옵션 없음</span>') + '</span><span class="sp"></span>' + badge + '</div>' +
      '<div class="mc-l3">' + l3 + '</div>' +
      (isOld && v.archiveNote ? '<div class="mc-note">사유: ' + esc(v.archiveNote) + '</div>' : '') +
      '</div>';
  }
  function detailHTML(companyId, closable) {
    var c = siteById(companyId);
    if (!c) return '<div class="empty">업체가 선택되지 않았습니다.</div>';
    var eqs = companyEqs(c.id).slice().sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return String(b.acquired || '').localeCompare(String(a.acquired || ''));
    });
    var act = eqs.filter(function (v) { return v.status === 'active'; }).length;
    var hist = eqs.length - act;

    var mcHtml = eqs.map(mcardHTML).join('') || '<div class="xnone">등록된 장비가 없습니다. 「+ 신규 장비 투입」으로 첫 장비를 등록하세요.</div>';

    var histItems = [];
    eqs.forEach(function (v) {
      if (v.status === 'exchanged') {
        var nw = v.exchangedTo ? eqById(v.exchangedTo) : null;
        if (!nw) nw = S.eqs.filter(function (x) { return x.exchangedFrom === v.id; })[0] || null;
        histItems.push({ date: v.exchangedOn || v.acquired, kind: 'exchanged', old: v, nw: nw });
      } else if (v.status === 'retired') {
        histItems.push({ date: v.retiredOn || v.acquired, kind: 'retired', old: v });
      }
    });
    histItems.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var xHtml = histItems.map(function (it) {
      var o = it.old;
      if (it.kind === 'exchanged') {
        var n = it.nw || {};
        return '<div class="xitem">' +
          '<div class="xdate mono">' + esc(it.date) + '</div>' +
          '<div class="xbody">' +
            '<div class="xflow"><s>' + esc(((o.maker ? o.maker + ' ' : '') + o.model) + ' · ' + (o.serial || o.code)) + '</s>' +
              '<span class="arrow">→</span><b>' + esc(n.id ? (((n.maker ? n.maker + ' ' : '') + n.model) + ' · ' + (n.serial || n.code)) : '새 장비') + '</b></div>' +
            '<small>교환·대차 · 담당 ' + esc(o.tech || '–') + (o.archiveNote ? ' · ' + esc(o.archiveNote) : '') + '</small>' +
          '</div></div>';
      }
      return '<div class="xitem">' +
        '<div class="xdate mono">' + esc(it.date) + '</div>' +
        '<div class="xbody">' +
          '<div class="xflow"><s>' + esc(((o.maker ? o.maker + ' ' : '') + o.model) + ' · ' + (o.serial || o.code)) + '</s>' +
            '<span class="arrow">↩</span><b>철수 · 반납</b></div>' +
          '<small>담당 ' + esc(o.tech || '–') + (o.archiveNote ? ' · ' + esc(o.archiveNote) : '') + '</small>' +
        '</div></div>';
    }).join('') || '<div class="xnone">교환·철수 이력이 없습니다.</div>';

    var recent = S.visits.filter(function (v) { return v.siteId === c.id; })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 3);
    var vHtml = recent.map(function (v) {
      var eq = v.eq;
      return '<div class="vrow"><span class="vd">' + esc(shortDate(v.date)) + '</span>' +
        '<span class="vm">' + esc(eq ? ((eq.maker ? eq.maker + ' ' : '') + eq.model + ' · ' + (eq.serial || eq.code)) : '장비 삭제됨') + '</span>' +
        '<span class="vl">' + esc(v.liters + 'L') + '</span>' +
        '<span class="vt">' + esc(v.tech || '–') + '</span></div>';
    }).join('') || '<div class="xnone">방문 기록이 없습니다.</div>';

    var latTxt = c.lat != null && c.lng != null ? (Number(c.lat).toFixed(4) + ', ' + Number(c.lng).toFixed(4)) : '–';
    var dacts =
      (c.ended ? '<button type="button" class="btn btn-out sm" data-co-reopen="' + esc(c.id) + '">계약 재개</button>'
               : '<button type="button" class="btn btn-pri sm" data-co-addunit="' + esc(c.id) + '">+ 신규 장비 투입</button>') +
      '<button type="button" class="btn btn-out sm" data-co-edit="' + esc(c.id) + '">업체 수정</button>' +
      '<button type="button" class="btn btn-out sm" data-co-dispose="' + esc(c.id) + '">업체 정리</button>';

    return '<div class="dhead">' +
        '<div class="dttl"><b>' + esc(c.name) + '</b><span class="dpill">' + esc(c.region || c.regLabel) + '</span>' +
          (c.ended ? '<span class="badge amber">계약 종료</span>' : '') +
          (c.cyclePending ? '<span class="badge amber">주기 SQL 대기</span>' : '') + '</div>' +
        (closable ? '<button type="button" class="x" data-close-drawer aria-label="닫기">✕</button>' : '') +
      '</div>' +
      '<div class="dbody">' +
        '<div class="dacts">' + dacts + '</div>' +
        '<div class="ccard" style="margin-top:7px">' +
          '<div class="cc"><span>권역 / 시군구</span><b>' + esc(c.region || '–') + '</b></div>' +
          '<div class="cc"><span>시·도 · 시·군·구</span><b title="' + esc(c.address || '') + '">' + esc(c.regLabel) + '</b></div>' +
          '<div class="cc"><span>연락처</span><b>' + esc(c.phone || '–') + '</b></div>' +
          '<div class="cc"><span>방문 주기</span><b class="cyc">' + esc(c.cycle) + '일' + (c.cyclePending ? ' · SQL 대기' : '') + '</b></div>' +
          '<div class="cc wide"><span>주소</span><b title="' + esc(c.address || '') + '">' + esc(c.address || '–') + '</b></div>' +
          '<div class="cc"><span>위도 · 경도</span><b class="mono">' + esc(latTxt) + '</b></div>' +
          '<div class="cc"><span>관리 대수 (unit_count)</span><b>' + esc(c.unitCount) + '대</b></div>' +
          (c.memo ? '<div class="cc wide"><span>메모</span><b title="' + esc(c.memo) + '">' + esc(c.memo) + '</b></div>' : '') +
        '</div>' +
        '<div class="sec-h"><b>장비 이력</b><span>운용 ' + act + '대 · 이력 보존 ' + hist + '대</span></div>' +
        '<div class="mcards">' + mcHtml + '</div>' +
        '<div class="sec-h"><b>교환 · 철수 이력</b><span>' + histItems.length + '건</span></div>' +
        '<div class="xhist">' + xHtml + '</div>' +
        '<div class="sec-h"><b>최근 방문</b><span>이 업체 · 최신 3건</span></div>' +
        '<div class="vmini">' + vHtml + '</div>' +
        '<div class="dnote">※ 교환·철수 처리한 장비는 삭제하지 않고 취소선 이력으로 보존하며, 운용 대수·현장 앱·TV 활성 목록에서는 빠집니다. 과거 방문·증류수 기록은 그대로 남습니다.</div>' +
      '</div>';
  }
  function renderDockedDetail() {
    var id = S.ui.parseTarget;
    if (!id || !siteById(id) || !siteById(id).active) {
      var act = activeCompanies();
      id = act.length ? act[0].id : '';
      S.ui.parseTarget = id;
    }
    els.dockDetail.innerHTML = id ? detailHTML(id, false) : '<div class="empty">등록된 업체가 없습니다.<br>「+ 업체 등록」으로 시작하세요.</div>';
  }
  function renderDrawer() {
    if (!S.ui.drawerCompany || !siteById(S.ui.drawerCompany)) {
      els.drawerWrap.classList.add('hidden'); S.ui.drawerCompany = null; return;
    }
    els.drawer.innerHTML = detailHTML(S.ui.drawerCompany, true);
    els.drawerWrap.classList.remove('hidden');
  }
  function closeDrawer() { S.ui.drawerCompany = null; els.drawerWrap.classList.add('hidden'); }

  /* ───────────── 한 칸 붙여넣기 파서 탭 ───────────── */
  function renderParserTab() {
    var acts = activeCompanies();
    if (!S.ui.parseTarget || !siteById(S.ui.parseTarget) || !siteById(S.ui.parseTarget).active) {
      S.ui.parseTarget = acts.length ? acts[0].id : '';
    }
    els.pTarget.innerHTML = acts.length
      ? acts.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === S.ui.parseTarget ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('')
      : '<option value="">업체 없음</option>';
    renderParserPreview();
  }
  function applyDefaultPrev() {
    var t = S.ui.parseTarget;
    var act = activeEqs().filter(function (v) { return v.origSiteId === t; });
    (S.ui.parsed || []).forEach(function (d) {
      if (d.exchangeDate) {
        if (!d.prevMachineId || !act.some(function (v) { return v.id === d.prevMachineId; })) d.prevMachineId = act.length ? act[0].id : '';
      } else d.prevMachineId = '';
    });
  }
  function renderParserPreview() {
    var drafts = S.ui.parsed;
    if (!drafts || !drafts.length) {
      els.pSum.textContent = '';
      els.pRegister.disabled = true;
      els.pRegister.textContent = '대장에 등록';
      els.pColHead.style.visibility = 'hidden';
      els.pRows.innerHTML = '<div class="pempty">아직 파싱한 내용이 없습니다.<br>위 칸에 붙여넣고 <b>[자동 파싱]</b>을 누르면 줄마다 1대씩 나눠 보여줍니다.</div>';
      return;
    }
    els.pColHead.style.visibility = 'visible';
    var exN = drafts.filter(function (d) { return d.exchangeDate; }).length;
    els.pSum.textContent = drafts.length + '줄 → ' + drafts.length + '대 · 교환 ' + exN + ' · 신규 ' + (drafts.length - exN);
    els.pRegister.disabled = !!S.busy;
    els.pRegister.textContent = '실서버에 투입 등록 (' + drafts.length + '대)';
    var act = activeEqs().filter(function (v) { return v.origSiteId === S.ui.parseTarget; });
    var keep = els.pKeepOld.checked;
    els.pRows.innerHTML = drafts.map(function (d, i) {
      var tags = d.tags.length
        ? d.tags.map(function (t) { return '<span class="tag' + (/^V/i.test(t) ? ' spec' : '') + '">' + esc(t) + '</span>'; }).join('')
        : '<span class="none">–</span>';
      var actHtml;
      if (d.exchangeDate && keep) {
        actHtml = '<div class="pact">' +
          (act.length
            ? '<select class="ctl p-prev" data-i="' + i + '" title="교환 출고로 보낼 기존 장비">' +
                act.map(function (v) { return '<option value="' + esc(v.id) + '"' + (v.id === d.prevMachineId ? ' selected' : '') + '>' + esc(v.model) + ' · ' + esc(v.serial || v.code) + '</option>'; }).join('') +
              '</select>'
            : '<span class="none">기존 장비 없음</span>') +
          '<span class="xflag">→ 교환 출고 이력 보존</span></div>';
      } else {
        actHtml = '<span class="flag-new">신규 투입</span>';
      }
      return '<div class="prow" data-i="' + i + '">' +
        '<div class="pgrid">' +
          '<span class="pidx">' + (i + 1) + '</span>' +
          '<span class="pcell memo" title="' + esc(d.memo) + '">' + (d.memo ? esc(d.memo) : '<span class="none">–</span>') + '</span>' +
          '<span class="pcell maker">' + esc(d.maker) + '</span>' +
          '<span class="pcell" title="' + esc(d.model) + '">' + (d.model ? esc(d.model) : '<span class="none">–</span>') + '</span>' +
          '<span class="pcell">' + (d.mast ? esc(d.mast) : '<span class="none">–</span>') + '</span>' +
          '<span class="pcell ser" title="' + esc(d.serial) + '">' + esc(d.serial || '–') + '</span>' +
          '<span class="pcell"><span class="ptags">' + tags + '</span></span>' +
          '<span class="pcell"><select class="ctl p-kind" data-i="' + i + '" aria-label="구분">' +
            '<option value="전동"' + (d.kind === '전동' ? ' selected' : '') + '>전동</option>' +
            '<option value="엔진"' + (d.kind === '엔진' ? ' selected' : '') + '>엔진</option>' +
          '</select></span>' +
          '<span class="pcell">' + actHtml + '</span>' +
        '</div>' +
        '<div class="rawline"><b>원문</b><span>' + esc(d.raw) + '</span></div>' +
        '</div>';
    }).join('');
  }
  function doParse() {
    var drafts = P.parseBlock(els.pasteArea.value);
    S.ui.parsed = drafts.map(function (d) {
      var o = {};
      Object.keys(d).forEach(function (k) { o[k] = d[k]; });
      o.tags = (d.tags || []).slice();
      o.prevMachineId = '';
      return o;
    });
    applyDefaultPrev();
    renderParserPreview();
    toast(drafts.length ? ('자동 파싱 완료 · ' + drafts.length + '줄 → ' + drafts.length + '대') : '붙여넣은 내용이 없습니다');
  }
  function makeEquipCode(siteId, extraUsed) {
    var used = {};
    S.data.equipment.forEach(function (e) { if (e && e.code) used[String(e.code)] = 1; });
    if (extraUsed) for (var k in extraUsed) used[k] = 1;
    var h = (hashStr(String(siteId || 'x')) % 0xffff).toString(16).toUpperCase().padStart(4, '0');
    var prefix = 'F-' + h + '-';
    for (var i = 1; i < 1000; i++) {
      var c = prefix + pad2(i);
      if (!used[c]) return c;
    }
    return 'F-' + Date.now().toString(36).toUpperCase().slice(-5);
  }

  function registerParsed() {
    if (S.busy) return;
    var drafts = S.ui.parsed;
    if (!drafts || !drafts.length) { toast('먼저 자동 파싱을 실행하세요'); return; }
    var target = siteById(S.ui.parseTarget);
    if (!target || !target.active) { toast('투입 대상 업체를 선택하세요'); return; }
    var targetId = target.id;
    var keep = els.pKeepOld.checked;
    S.busy = true; els.pRegister.disabled = true;
    var usedOld = {}, usedCodes = {};
    var added = 0, exchanged = 0;
    var chain = Promise.resolve();
    drafts.forEach(function (d) {
      chain = chain.then(function () {
        var old = null;
        if (d.exchangeDate && keep) {
          var avail = activeEqs().filter(function (v) { return v.origSiteId === targetId && !usedOld[v.id]; });
          old = d.prevMachineId ? avail.filter(function (v) { return v.id === d.prevMachineId; })[0] : null;
          if (!old) old = avail[0] || null;
        }
        var code = makeEquipCode(targetId, usedCodes);
        usedCodes[code] = 1;
        var acq = d.exchangeDate || todayStr();
        return apiCreateEquipment(targetId, {
          code: code, kind: d.kind, maker: d.maker === '미상' ? '' : d.maker, model: d.model || '(모델 미상)',
          mast: d.mast || '', serial: d.serial || '없음', tags: (d.tags || []).slice(),
          tech: S.worker || '', acquired: acq, plateNo: d.plateNo || '', inspectDate: d.inspectDate || '',
          hourMeter: null, memo: d.memo || '',
          exchangedFrom: old ? old.id : '', exchangedOn: old ? d.exchangeDate : ''
        }).then(function (newRow) {
          added++;
          if (old) {
            usedOld[old.id] = 1;
            return archiveEquipment(old, { status: 'exchanged', date: d.exchangeDate, note: d.memo || '장비 교환', tech: S.worker || '', exchangedTo: newRow.id })
              .then(function () { exchanged++; });
          }
        });
      });
    });
    chain.then(function () {
      return afterMutation([targetId]);
    }).then(function () {
      S.busy = false;
      S.ui.parsed = null;
      els.pasteArea.value = '';
      renderParserTab();
      toast('실서버 투입 등록 완료 · 신규 ' + added + '대' + (exchanged ? ' · 교환 출고 ' + exchanged + '대 (이력 보존)' : ''));
    }).catch(function (err) {
      S.busy = false;
      els.pRegister.disabled = false;
      toast('투입 등록 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }

  /* ───────────── 모달 ───────────── */
  function closeModal() { S.ui.modal = null; els.modalWrap.classList.add('hidden'); els.modal.innerHTML = ''; }
  function modalCycleChips(cur) {
    var isPreset = CYCLE_PRESETS.indexOf(Number(cur)) >= 0;
    var html = CYCLE_PRESETS.map(function (p) {
      return '<button type="button" class="cyc' + (Number(cur) === p ? ' on' : '') + '" data-cyc="' + p + '">' + (p === 30 ? '기본 ' + p + '일' : p + '일') + '</button>';
    }).join('');
    html += '<button type="button" class="cyc' + (!isPreset ? ' on' : '') + '" data-cyc="custom">직접</button>';
    html += '<input class="cyc-custom" id="coCycleCustom" type="number" min="1" max="365" placeholder="1~365일" value="' + (!isPreset ? esc(cur) : '') + '"' + (isPreset ? ' hidden' : '') + '>';
    return html;
  }
  function renderModal() {
    var md = S.ui.modal;
    if (!md) { els.modalWrap.classList.add('hidden'); els.modal.innerHTML = ''; return; }
    els.modalWrap.classList.remove('hidden');
    if (md.type === 'company') renderCompanyModal(md);
    else if (md.type === 'unitNew' || md.type === 'unitEdit') renderUnitModal(md);
    else if (md.type === 'unitExchange') renderExchangeModal(md);
    else if (md.type === 'unitDispose') renderDisposeModal(md);
    else if (md.type === 'companyDispose') renderCompanyDisposeModal(md);
    else if (md.type === 'closing' && window.LiftCheckClosing) window.LiftCheckClosing.renderModal(md);
  }

  function renderCompanyModal(md) {
    var isEdit = md.mode === 'edit';
    var c = isEdit ? siteById(md.companyId) : null;
    var cur = c ? c.cycle : DEFAULT_CYCLE;
    els.modal.className = 'modal panel';
    els.modal.innerHTML =
      '<div class="m-head"><b>' + (isEdit ? '업체 정보 · 방문 주기 수정' : '업체 등록') + '</b><span>주소를 입력하면 시·군·구를 자동으로 나눕니다</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        '<div class="frow2">' +
          '<label class="f">업체명 *<input id="coName" class="ctl" type="text" value="' + esc(c ? c.name : '') + '" placeholder="예: 달서물류 K사"></label>' +
          '<label class="f">연락처<input id="coPhone" class="ctl" type="text" value="' + esc(c ? c.phone : '') + '" placeholder="010-XXXX-XXXX"></label>' +
        '</div>' +
        '<label class="f">주소<input id="coAddr" class="ctl" type="text" value="' + esc(c ? c.address : '') + '" placeholder="예: 대구 달서구 성서공단로 12">' +
          '<div class="regionchips"><span class="rchip" id="coSido">시·도 –</span><span class="rchip" id="coSigungu">시·군·구 –</span></div></label>' +
        '<div class="frow2">' +
          '<label class="f">권역 / 시군구 (지도 표시)<input id="coRegion" class="ctl" type="text" value="' + esc(c ? c.region : '') + '" placeholder="예: 구미 · 대구 달서"></label>' +
          '<div class="f"><span style="font-size:10.5px;font-weight:700;color:var(--sub)">방문 주기</span><div class="cycchips" id="coCycleChips" style="margin-top:3px">' + modalCycleChips(cur) + '</div></div>' +
        '</div>' +
        '<div class="frow2">' +
          '<label class="f">위도 (선택 · 비우면 권역 근사 좌표 자동)<input id="coLat" class="ctl" type="number" step="0.0001" value="' + (c && c.lat != null ? esc(c.lat) : '') + '" placeholder="자동"></label>' +
          '<label class="f">경도 (선택)<input id="coLng" class="ctl" type="number" step="0.0001" value="' + (c && c.lng != null ? esc(c.lng) : '') + '" placeholder="자동"></label>' +
        '</div>' +
        '<label class="f">메모<input id="coMemo" class="ctl" type="text" value="' + esc(c ? c.memo : '') + '" placeholder="예: 주간 2교대 · 성수기 9~10월"></label>' +
        '<div class="fnote">방문 주기는 실서버 <b>sites.visit_cycle_days</b>에 저장되어 현장 앱·TV의 D-day 계산에 반영됩니다. 위·경도를 비우면 입력한 시·군·구의 중심 좌표를 자동으로 넣습니다.</div>' +
      '</div>' +
      '<div class="m-foot"><button type="button" class="btn btn-ghost" data-close-modal>취소</button><button type="button" class="btn btn-pri" id="coSave">' + (isEdit ? '저장' : '업체 등록') + '</button></div>';
    updateRegionChips(c ? c.address : '');
  }
  function updateRegionChips(address) {
    var r = P.parseRegion(address);
    var s1 = $('#coSido'), s2 = $('#coSigungu');
    if (s1) { s1.textContent = '시·도 ' + (r.sido || '–'); s1.classList.toggle('on', !!r.sido); }
    if (s2) { s2.textContent = '시·군·구 ' + (r.sigungu || '–'); s2.classList.toggle('on', !!r.sigungu); }
  }
  function renderUnitModal(md) {
    var isEdit = md.type === 'unitEdit';
    var eq = isEdit ? eqById(md.eqId) : null;
    if (isEdit && !eq) { closeModal(); return; }
    var sitesOpts = activeCompanies().map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === md.siteId ? ' selected' : '') + '>' + esc(c.name) + ' · ' + esc(c.regLabel) + '</option>';
    }).join('');
    if (!isEdit) sitesOpts += '<option value="__new__"' + (md.siteId === '__new__' ? ' selected' : '') + '>＋ 새 업체 즉시 등록…</option>';
    else if (eq.site && !eq.site.active) sitesOpts += '<option value="' + esc(eq.origSiteId) + '" selected>' + esc(eq.site.name) + ' · ' + esc(eq.site.regLabel) + '</option>';
    var kind = eq ? eq.kind : (md.kind || '전동');
    els.modal.className = 'modal md panel';
    els.modal.innerHTML =
      '<div class="m-head"><b>' + (isEdit ? '장비 정보 수정' : '신규 장비 투입') + '</b><span>' + (isEdit ? esc((eq.site ? eq.site.name : '') + ' · ' + (eq.serial || eq.code)) : '업체를 고르거나 새 업체를 바로 만들어 투입합니다') + '</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        '<div class="frow2">' +
          '<label class="f">업체 *<select id="auSite" class="ctl">' + sitesOpts + '</select></label>' +
          '<label class="f">최초 투입일<input id="auAcquired" class="ctl" type="date" value="' + esc(eq ? (eq.acquired || todayStr()) : todayStr()) + '"></label>' +
        '</div>' +
        '<div id="auNewSite" class="newsite"' + (!isEdit && md.siteId === '__new__' ? '' : ' hidden') + '>' +
          '<div class="newsite-h">새 업체 즉시 등록 — 저장하면 업체를 먼저 만들고 이 장비를 바로 투입합니다</div>' +
          '<div class="frow2">' +
            '<label class="f">새 업체명 *<input id="auNsName" class="ctl" type="text" placeholder="예: 달서물류 K사"></label>' +
            '<label class="f">연락처<input id="auNsPhone" class="ctl" type="text" placeholder="010-XXXX-XXXX"></label>' +
          '</div>' +
          '<div class="frow2">' +
            '<label class="f">주소<input id="auNsAddr" class="ctl" type="text" placeholder="예: 대구 달서구 성서공단로 12"></label>' +
            '<label class="f">방문 주기<select id="auNsCycle" class="ctl">' +
              '<option value="15">15일</option><option value="30" selected>기본 30일</option><option value="45">45일</option><option value="60">60일</option>' +
            '</select></label>' +
          '</div>' +
        '</div>' +
        '<label class="f">한 줄 붙여넣기 <span>(사무실 엑셀 한 칸 그대로 — 예: 7FB15-70351 V3 S/S(2단,3M,S/S,덧발1500) · 8FD25-61204 … 번호판 경북82바1234)</span>' +
          '<div class="inl"><input id="auLine" class="ctl" type="text" placeholder="모델-차대번호 옵션..." autocomplete="off"><button type="button" id="auParse" class="btn btn-out">파싱</button></div></label>' +
        '<div class="exgrid2">' +
          '<label class="f">차종<select id="auKind" class="ctl">' + kindOpts(kind) + '</select></label>' +
          '<label class="f">제조사<input id="auMaker" class="ctl" type="text" value="' + esc(eq ? eq.maker : '') + '" placeholder="예: NYK"></label>' +
          '<label class="f">모델명 *<input id="auModel" class="ctl" type="text" value="' + esc(eq ? eq.model : '') + '"></label>' +
          '<label class="f">마스트<input id="auMast" class="ctl" type="text" value="' + esc(eq ? eq.mast : '') + '" placeholder="2단 3M"></label>' +
          '<label class="f">차대번호<input id="auSerial" class="ctl" type="text" value="' + esc(eq ? eq.serial : '') + '"></label>' +
          '<label class="f">호기 코드<input id="auCode" class="ctl" type="text" value="' + esc(eq ? eq.code : '') + '" placeholder="비우면 자동 생성"></label>' +
          '<label class="f">옵션 태그 (쉼표)<input id="auTags" class="ctl" type="text" value="' + esc(eq ? (eq.tags || []).join(', ') : '') + '"></label>' +
          '<label class="f">담당 기사<input id="auTech" class="ctl" type="text" list="techListDl" value="' + esc(eq ? (eq.tech || '') : (S.worker || '')) + '"></label>' +
          '<label class="f">번호판 (엔진)<input id="auPlate" class="ctl" type="text" value="' + esc(eq ? eq.plateNo : '') + '" placeholder="경북82바1234"></label>' +
          '<label class="f">정기검사일 (엔진)<input id="auInspect" class="ctl" type="date" value="' + esc(eq ? eq.inspectDate : '') + '"></label>' +
          '<label class="f">가동시간 hr (엔진)<input id="auHours" class="ctl" type="number" min="0" value="' + (eq && eq.hourMeter != null ? esc(eq.hourMeter) : '') + '"></label>' +
        '</div>' +
        '<label class="f">메모<input id="auMemo" class="ctl" type="text" value="' + esc(eq ? eq.memo : '') + '" placeholder="예: S/S · 덧발 · 다운트랜스"></label>' +
        '<div class="fnote">' + (isEdit
          ? '수정 내용은 실서버 <b>equipment</b>에 저장됩니다. 차종을 엔진으로 바꾸면 번호판·정기검사일·가동시간을 함께 저장합니다.'
          : '투입하면 실서버 <b>equipment</b>에 등록되어 현장 앱·TV·사무실 대장에 바로 표시됩니다. 호기 코드는 QR 스티커(<b>forkcare://코드</b>)에 쓰입니다.') + '</div>' +
      '</div>' +
      '<div class="m-foot"><button type="button" class="btn btn-ghost" data-close-modal>취소</button><button type="button" class="btn btn-pri" id="auSave">' + (isEdit ? '수정 저장' : '투입 등록') + '</button></div>';
  }

  function renderExchangeModal(md) {
    var c = siteById(md.companyId);
    var act = activeEqs().filter(function (v) { return v.origSiteId === md.companyId; });
    var techOpts = techSelectListFor(md.tech || S.worker || '');
    els.modal.className = 'modal md panel';
    els.modal.innerHTML =
      '<div class="m-head"><b>장비 교환 · 대차</b><span>' + esc(c ? c.name : '') + '</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        '<div class="frow3c">' +
          '<label class="f">기존 장비 (교환 출고 처리) <select id="exOld" class="ctl">' +
            act.map(function (v) { return '<option value="' + esc(v.id) + '"' + (v.id === md.oldId ? ' selected' : '') + '>' + esc(v.model + ' · ' + (v.serial || v.code)) + '</option>'; }).join('') +
          '</select></label>' +
          '<label class="f">교환일<input id="exDate" class="ctl" type="date" value="' + esc(md.date || todayStr()) + '"></label>' +
          '<label class="f">담당 기사<input id="exTech" class="ctl" type="text" list="techListDl" value="' + esc(md.tech || S.worker || '') + '"></label>' +
        '</div>' +
        '<label class="f">새 장비 한 줄 붙여넣기 <span>(한 칸 그대로 — 예: 25.12.30교환 7FBR20-33055 V4 S/S (3단,4.5M))</span>' +
          '<div class="inl"><input id="exLine" class="ctl" type="text" value="' + esc(md.line || '') + '" placeholder="모델-차대번호 옵션..."><button type="button" id="exParse" class="btn btn-out">파싱</button></div></label>' +
        '<div class="exgrid">' +
          '<label class="f">차종<select id="exKind" class="ctl">' + kindOpts(md.kind || '전동') + '</select></label>' +
          '<label class="f">제조사<input id="exMaker" class="ctl" type="text" value="' + esc(md.maker || '') + '" placeholder="예: NYK"></label>' +
          '<label class="f">모델명 *<input id="exModel" class="ctl" type="text" value="' + esc(md.model || '') + '"></label>' +
          '<label class="f">마스트<input id="exMast" class="ctl" type="text" value="' + esc(md.mast || '') + '" placeholder="2단 3M"></label>' +
          '<label class="f">차대번호<input id="exSerial" class="ctl" type="text" value="' + esc(md.serial || '') + '"></label>' +
        '</div>' +
        '<div class="frow2">' +
          '<label class="f">옵션 태그 (쉼표)<input id="exTags" class="ctl" type="text" value="' + esc((md.tags || []).join(', ')) + '"></label>' +
          '<label class="f">차종이 엔진일 때 번호판 / 검사일<span style="display:flex;gap:4px"><input id="exPlate" class="ctl" type="text" value="' + esc(md.plateNo || '') + '" placeholder="번호판"><input id="exInspect" class="ctl" type="date" value="' + esc(md.inspectDate || '') + '"></span></label>' +
        '</div>' +
        '<label class="f">교환 사유 / 메모<input id="exNote" class="ctl" type="text" value="' + esc(md.note || '') + '" placeholder="예: 마스트 교체 요청 · 배터리 노후"></label>' +
        '<div class="fnote">기존 장비는 삭제되지 않고 <b>교환 출고</b> 취소선 이력(교환일·사유 보존)으로 남으며, 현장 앱·TV 활성 목록에서는 빠집니다. 새 장비는 같은 업체에 <b>최초 투입일 = 교환일</b>로 즉시 등록됩니다.</div>' +
      '</div>' +
      '<div class="m-foot"><button type="button" class="btn btn-ghost" data-close-modal>취소</button><button type="button" class="btn btn-pri" id="exSave">교환 · 대차 등록</button></div>';
  }
  function renderDisposeModal(md) {
    var eq = eqById(md.eqId);
    if (!eq) { closeModal(); return; }
    var c = eq.site || {};
    var isOld = eq.status !== 'active';
    var statusTxt = eq.status === 'exchanged' ? ('교환 출고 · ' + eq.exchangedOn) : ('철수 · 반납 · ' + eq.retiredOn);
    var archiveInfo = isOld
      ? '<div class="dbox"><div class="dbox-h"><span class="badge gray">' + (eq.status === 'exchanged' ? '교환 출고' : '철수·반납') + '</span><b>이미 이력 보존 상태입니다</b></div>' +
        '<p>' + esc(statusTxt) + (eq.archiveNote ? ' · 사유: ' + esc(eq.archiveNote) : '') + ' — 운용 대수·현장 앱·TV 활성 목록에서 빠져 있습니다. 과거 방문·증류수 기록은 그대로 보존됩니다.</p></div>'
      : '<div class="dbox ok">' +
          '<div class="dbox-h"><span class="badge green">권장</span><b>철수 · 반납 처리</b></div>' +
          '<p>렌탈 계약 만료·반납으로 운용에서 뺍니다. <b>과거 방문·증류수 이력은 그대로 보존</b>되고, 운용 대수·현장 앱·TV 활성 목록에서만 빠집니다.</p>' +
          '<div class="frow2">' +
            '<label class="f">철수일<input id="dpDate" class="ctl" type="date" value="' + esc(todayStr()) + '"></label>' +
            '<label class="f">사유 / 메모<input id="dpNote" class="ctl" type="text" placeholder="예: 계약 만료 반납"></label>' +
          '</div>' +
          '<div class="dbox-act"><button type="button" id="dpRetire" class="btn btn-green">철수 · 반납 처리</button></div>' +
        '</div>';
    var confirmBox = md.step === 'confirmDelete'
      ? '<div class="confirmbox"><b id="dpConfirmTxt">되돌릴 수 없습니다. 「' + esc((eq.maker ? eq.maker + ' ' : '') + eq.model + ' · ' + (eq.serial || eq.code)) + '」 장비를 완전히 삭제할까요?</b>' +
        '<p style="font-size:10.5px;font-weight:700;color:var(--red-d)">잘못 입력한 장비 정리 전용입니다. 이 장비를 가리키던 방문 기록은 남고 장비 연결만 해제됩니다.</p>' +
        '<div class="dbox-act"><button type="button" class="btn btn-ghost" data-dp-cancel>취소</button><button type="button" id="dpHardConfirm" class="btn btn-danger">완전 삭제 확인</button></div></div>'
      : '<div class="dbox-act"><button type="button" id="dpHardStart" class="btn btn-danger">오입력 삭제 진행</button></div>';
    els.modal.className = 'modal lg panel';
    els.modal.innerHTML =
      '<div class="m-head"><b>장비 정리</b><span>' + esc(c.name || '') + ' · ' + esc((eq.maker ? eq.maker + ' ' : '') + eq.model) + ' · ' + esc(eq.serial || eq.code) + '</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        archiveInfo +
        '<div class="dbox danger">' +
          '<div class="dbox-h"><span class="badge red">오입력 전용</span><b>완전 삭제</b></div>' +
          '<p>잘못 입력한 장비를 DB에서 완전히 지웁니다. 되돌릴 수 없으며, 정상 장비는 위의 <b>철수 · 반납 처리</b>를 쓰세요.</p>' +
          confirmBox +
        '</div>' +
      '</div>' +
      '<div class="m-foot"><button type="button" class="btn btn-ghost" data-close-modal>닫기</button></div>';
  }
  function renderCompanyDisposeModal(md) {
    var c = siteById(md.companyId);
    if (!c) { closeModal(); return; }
    var eqs = companyEqs(c.id);
    var actN = eqs.filter(function (v) { return v.status === 'active'; }).length;
    var histN = eqs.length - actN;
    var visN = S.visits.filter(function (v) { return v.siteId === c.id; }).length;
    var canDelete = eqs.length === 0 && visN === 0;
    var warn = actN > 0
      ? '<div class="warnbox" id="cdWarn"><b>주의</b> 이 업체에 <b>운용 장비 ' + actN + '대</b>가 연결되어 있습니다. 계약 종료 전에 장비를 <b>철수 · 반납 처리</b>하거나, 아래 확인을 체크해 함께 비활성 처리하세요.</div>'
      : '<div class="warnbox" id="cdWarn" style="background:var(--green-soft);border-color:#BDE7D0;color:var(--green-d)"><b>연결된 운용 장비가 없습니다.</b> 바로 계약 종료할 수 있습니다.</div>';
    var endBlock =
      '<div class="dbox ok">' +
        '<div class="dbox-h"><span class="badge green">권장</span><b>계약 종료 (보관)</b></div>' +
        '<p>계약이 끝난 업체를 운영 목록·현장 앱·TV에서 숨깁니다. <b>모든 장비·방문 이력은 그대로 보존</b>되며, 필요하면 「계약 재개」로 되돌릴 수 있습니다.</p>' +
        (actN > 0 ? '<label class="chk"><input type="checkbox" id="cdAck"> 운용 장비 ' + actN + '대가 함께 비활성 처리됨을 확인합니다</label>' : '') +
        '<div class="dbox-act"><button type="button" id="cdEnd" class="btn btn-pri"' + (actN > 0 ? ' disabled' : '') + '>계약 종료</button></div>' +
      '</div>';
    var delBlock;
    if (!canDelete) {
      delBlock = '<div class="dbox danger">' +
        '<div class="dbox-h"><span class="badge red">오입력 전용</span><b>업체 완전 삭제</b></div>' +
        '<p>연결된 장비·방문 기록이 하나도 없는 잘못 등록된 업체만 지울 수 있습니다.</p>' +
        '<div class="fnote warn">연결된 장비 <b>' + eqs.length + '대</b> · 방문 기록 <b>' + visN + '건</b>이 있어 완전 삭제할 수 없습니다 — <b>계약 종료(보관)</b>을 사용하세요.</div>' +
        '</div>';
    } else if (md.step === 'confirmDelete') {
      delBlock = '<div class="dbox danger">' +
        '<div class="dbox-h"><span class="badge red">오입력 전용</span><b>업체 완전 삭제</b></div>' +
        '<div class="confirmbox"><b id="cdConfirmTxt">되돌릴 수 없습니다. 「' + esc(c.name) + '」 업체를 완전히 삭제할까요?</b>' +
        '<div class="dbox-act"><button type="button" class="btn btn-ghost" data-cd-cancel>취소</button><button type="button" id="cdHardConfirm" class="btn btn-danger">완전 삭제 확인</button></div></div>' +
        '</div>';
    } else {
      delBlock = '<div class="dbox danger">' +
        '<div class="dbox-h"><span class="badge red">오입력 전용</span><b>업체 완전 삭제</b></div>' +
        '<p>연결된 장비·방문 기록이 없는 잘못 등록된 업체만 지울 수 있습니다. 되돌릴 수 없습니다.</p>' +
        '<div class="dbox-act"><button type="button" id="cdHardStart" class="btn btn-danger">오입력 삭제 진행</button></div>' +
        '</div>';
    }
    els.modal.className = 'modal lg panel';
    els.modal.innerHTML =
      '<div class="m-head"><b>업체 정리 · 계약 종료</b><span>' + esc(c.name) + ' · ' + esc(c.regLabel) + '</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        warn +
        '<div class="cinfo"><span>이력 보존(교환·철수) <b>' + histN + '대</b></span><span>방문 기록 <b>' + visN + '건</b></span><span>방문 주기 <b>' + c.cycle + '일</b></span></div>' +
        endBlock + delBlock +
      '</div>' +
      '<div class="m-foot"><button type="button" class="btn btn-ghost" data-close-modal>닫기</button></div>';
  }

  function openCompanyModal(mode, companyId) {
    S.ui.modal = { type: 'company', mode: mode, companyId: companyId || null };
    renderModal();
  }
  function openUnitNewModal(siteId, presetKind) {
    var acts = activeCompanies();
    var sid = siteId || (acts.length ? acts[0].id : '__new__');
    S.ui.modal = { type: 'unitNew', siteId: sid, kind: presetKind === '엔진' ? '엔진' : '전동' };
    renderModal();
  }
  function openUnitEditModal(eqId) {
    var eq = eqById(eqId); if (!eq) return;
    S.ui.modal = { type: 'unitEdit', eqId: eqId, siteId: eq.origSiteId };
    renderModal();
  }
  function openExchangeModal(eqId) {
    var eq = eqById(eqId); if (!eq) return;
    if (eq.status !== 'active') { toast('운용 중인 장비만 교환·대차할 수 있습니다'); return; }
    S.ui.modal = { type: 'unitExchange', companyId: eq.origSiteId, oldId: eq.id, date: todayStr(), tech: S.worker || '', kind: '전동', maker: '', model: '', mast: '', serial: '', tags: [], plateNo: '', inspectDate: '', note: '', line: '' };
    renderModal();
  }
  function openUnitDispose(eqId) {
    S.ui.modal = { type: 'unitDispose', eqId: eqId, step: 'main' };
    renderModal();
  }
  function openCompanyDispose(companyId) {
    S.ui.modal = { type: 'companyDispose', companyId: companyId, step: 'main' };
    renderModal();
  }

  /* ───────────── 폼 처리 ───────────── */
  function readCycleFromModal() {
    var box = document.getElementById('coCycleChips');
    var on = box ? box.querySelector('.cyc.on') : null;
    var v = on ? on.getAttribute('data-cyc') : '30';
    if (v === 'custom') {
      var c = Number(val('coCycleCustom'));
      if (!(c >= 1 && c <= 365)) { toast('방문 주기는 1~365일 사이로 입력하세요'); return null; }
      return Math.round(c);
    }
    return Number(v) || DEFAULT_CYCLE;
  }
  function gatherCompanyForm() {
    var name = val('coName').trim();
    if (!name) { toast('업체명을 입력하세요'); var n = document.getElementById('coName'); if (n) n.focus(); return null; }
    var address = val('coAddr').trim();
    var r = P.parseRegion(address);
    var region = val('coRegion').trim() || defaultRegionText(r.sido, r.sigungu);
    var district = (r.sido && r.sigungu) ? (r.sido + ' ' + r.sigungu) : (r.sigungu || '');
    var latS = val('coLat').trim(), lngS = val('coLng').trim();
    var lat = (latS !== '' && isFinite(Number(latS))) ? Number(latS) : null;
    var lng = (lngS !== '' && isFinite(Number(lngS))) ? Number(lngS) : null;
    if (lat == null || lng == null) {
      var a = approxCoords(r.sido, r.sigungu, region, name || address);
      lat = a[0]; lng = a[1];
    }
    var cyc = readCycleFromModal();
    if (cyc == null) return null;
    return { name: name, address: address, region: region, district: district, lat: lat, lng: lng, phone: val('coPhone').trim(), memo: val('coMemo').trim(), cycle: cyc, parsed: r };
  }
  function saveCompany() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'company') return;
    var f = gatherCompanyForm(); if (!f) return;
    S.busy = true;
    var btn = document.getElementById('coSave'); if (btn) btn.disabled = true;
    var p;
    if (md.mode === 'edit') {
      p = apiPatchSite(md.companyId, { name: f.name, address: f.address, region: f.region, district: f.district, lat: f.lat, lng: f.lng, phone: f.phone, memo: f.memo, visit_cycle_days: f.cycle })
        .then(function () { return afterMutation([md.companyId]); })
        .then(function () {
          S.busy = false; closeModal();
          toast('업체 정보·방문 주기 저장 완료 · ' + f.name + ' (' + f.cycle + '일)');
        });
    } else {
      p = apiCreateSite(f, f.cycle)
        .then(function (row) { return afterMutation(null); })
        .then(function () {
          S.busy = false; closeModal();
          toast('업체 등록 완료 · ' + f.name + ' (' + (f.parsed.sido || '시·도 –') + ' ' + (f.parsed.sigungu || '시·군·구 –') + ' · ' + f.cycle + '일)');
        });
    }
    p.catch(function (err) {
      S.busy = false;
      if (btn) btn.disabled = false;
      toast('저장 실패: ' + ((err && err.message) || err));
    });
  }
  function parseIntoUnitModal() {
    var line = val('auLine').trim();
    if (!line) { toast('붙여넣을 장비 한 줄을 입력하세요'); return; }
    var d = P.parseLine(line);
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.value = v; };
    set('auKind', d.kind || '전동');
    set('auMaker', d.maker === '미상' ? '' : d.maker);
    set('auModel', d.model || '');
    set('auMast', d.mast || '');
    set('auSerial', d.serial || '');
    set('auTags', (d.tags || []).join(', '));
    if (d.plateNo) set('auPlate', d.plateNo);
    if (d.inspectDate) set('auInspect', d.inspectDate);
    if (d.exchangeDate) set('auAcquired', d.exchangeDate);
    toast('파싱 완료 · ' + (d.maker === '미상' ? '제조사 미상' : d.maker) + ' ' + (d.model || ''));
  }
  function gatherUnitForm() {
    var siteVal = val('auSite');
    var out = {
      siteVal: siteVal,
      code: val('auCode').trim(),
      kind: val('auKind') === '엔진' ? '엔진' : '전동',
      maker: normModelMaker(val('auMaker').trim()),
      model: val('auModel').trim(),
      mast: val('auMast').trim(),
      serial: val('auSerial').trim(),
      tags: splitTags(val('auTags')),
      tech: val('auTech').trim(),
      acquired: val('auAcquired') || todayStr(),
      plateNo: val('auPlate').trim(),
      inspectDate: val('auInspect'),
      hourMeter: val('auHours').trim(),
      memo: val('auMemo').trim()
    };
    if (!out.model) { toast('모델명을 입력하세요'); var e = document.getElementById('auModel'); if (e) e.focus(); return null; }
    return out;
  }
  function saveUnitModal() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || (md.type !== 'unitNew' && md.type !== 'unitEdit')) return;
    var f = gatherUnitForm(); if (!f) return;
    var btn = document.getElementById('auSave'); 
    if (md.type === 'unitNew') {
      var siteId = f.siteVal;
      var newSite = null;
      if (siteId === '__new__') {
        var nsName = val('auNsName').trim();
        if (!nsName) { toast('새 업체명을 입력하세요'); return; }
        var nsAddr = val('auNsAddr').trim();
        var r = P.parseRegion(nsAddr);
        var nsRegion = defaultRegionText(r.sido, r.sigungu);
        var nsDistrict = (r.sido && r.sigungu) ? (r.sido + ' ' + r.sigungu) : (r.sigungu || '');
        var a = approxCoords(r.sido, r.sigungu, nsRegion, nsName || nsAddr);
        newSite = {
          name: nsName, address: nsAddr, region: nsRegion, district: nsDistrict,
          lat: a[0], lng: a[1], phone: val('auNsPhone').trim(), memo: '', cycle: Number(val('auNsCycle')) || DEFAULT_CYCLE
        };
      }
      S.busy = true; if (btn) btn.disabled = true;
      var siteP = newSite ? apiCreateSite(newSite, newSite.cycle) : Promise.resolve({ id: siteId });
      siteP.then(function (siteRow) {
        if (!siteRow || !siteRow.id) throw new Error('업체를 찾을 수 없습니다');
        var sid = siteRow.id;
        var code = f.code || makeEquipCode(sid);
        var dup = S.data.equipment.filter(function (e) { return e.code === code; })[0];
        if (dup) throw new Error('이미 쓰고 있는 호기 코드입니다: ' + code);
        return apiCreateEquipment(sid, Object.assign({}, f, { code: code, tech: f.tech || S.worker || '' })).then(function () {
          return afterMutation([sid]);
        }).then(function () {
          S.busy = false;
          var cname = newSite ? newSite.name : ((siteById(sid) || {}).name || '');
          closeModal();
          var target = siteById(sid);
          if (target) S.ui.parseTarget = target.id;
          toast('신규 장비 투입 완료 · ' + cname + ' · ' + fullModelStr(f.maker, f.model));
        });
      }).catch(function (err) {
        S.busy = false; if (btn) btn.disabled = false;
        toast('투입 등록 실패: ' + ((err && err.message) || err));
        refreshData(true);
      });
    } else {
      var eq = eqById(md.eqId); if (!eq) return;
      var newSiteId = f.siteVal || eq.origSiteId;
      var meta = Object.assign({}, metaOf(eq.raw), {
        maker: f.maker, mast: f.mast, serial: f.serial, tags: f.tags, tech: f.tech, acquired: f.acquired, memo: f.memo
      });
      var patch = {
        model: fullModelStr(f.maker, f.model),
        fuel_type: f.kind === '엔진' ? 'diesel' : 'electric',
        plate_no: f.kind === '엔진' ? f.plateNo : '',
        inspection_date: (f.kind === '엔진' && f.inspectDate) ? f.inspectDate : null,
        hour_meter: (f.kind === '엔진' && f.hourMeter !== '' && isFinite(Number(f.hourMeter))) ? Math.round(Number(f.hourMeter)) : null,
        office_meta: meta
      };
      if (newSiteId !== eq.siteId) patch.site_id = newSiteId;
      if (f.code && f.code !== eq.code) {
        patch.code = f.code;
        if (!eq.qr || eq.qr === 'forkcare://' + eq.code) patch.qr_code = 'forkcare://' + f.code;
      }
      S.busy = true; if (btn) btn.disabled = true;
      apiPatchEquipment(eq.id, patch).then(function () {
        return afterMutation([eq.origSiteId, newSiteId]);
      }).then(function () {
        S.busy = false; closeModal();
        toast('장비 정보 수정 완료 · ' + fullModelStr(f.maker, f.model));
      }).catch(function (err) {
        S.busy = false; if (btn) btn.disabled = false;
        toast('수정 실패: ' + ((err && err.message) || err));
        refreshData(true);
      });
    }
  }
  function parseExchangeLine() {
    var md = S.ui.modal; if (!md || md.type !== 'unitExchange') return;
    var line = val('exLine').trim();
    if (!line) { toast('새 장비 한 줄을 붙여넣으세요'); return; }
    var d = P.parseLine(line);
    md.oldId = val('exOld') || md.oldId;
    md.date = val('exDate') || todayStr();
    md.tech = val('exTech');
    md.line = line;
    md.kind = d.kind; md.maker = d.maker === '미상' ? '' : normModelMaker(d.maker); md.model = d.model; md.mast = d.mast; md.serial = d.serial;
    md.tags = d.tags; md.plateNo = d.plateNo; md.inspectDate = d.inspectDate; md.note = val('exNote');
    if (d.exchangeDate) md.date = d.exchangeDate;
    renderModal();
    toast('파싱 완료 · ' + (d.maker === '미상' ? '제조사 미상' : d.maker) + ' ' + (d.model || ''));
  }
  function saveExchange() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'unitExchange') return;
    var oldId = val('exOld') || md.oldId;
    var date = val('exDate') || todayStr();
    var tech = val('exTech').trim() || S.worker || '';
    var kind = val('exKind') === '엔진' ? '엔진' : '전동';
    var maker = normModelMaker(val('exMaker').trim());
    var model = val('exModel').trim();
    var mast = val('exMast').trim();
    var serial = val('exSerial').trim();
    var tags = splitTags(val('exTags'));
    var plateNo = val('exPlate').trim();
    var inspectDate = val('exInspect');
    var note = val('exNote').trim();
    if (!model) { toast('새 장비 모델명을 입력하세요'); return; }
    var old = eqById(oldId);
    if (!old || old.status !== 'active' || old.origSiteId !== md.companyId) { toast('기존 장비를 선택하세요'); return; }
    S.busy = true;
    var btn = document.getElementById('exSave'); if (btn) btn.disabled = true;
    var code = makeEquipCode(old.origSiteId);
    apiCreateEquipment(old.origSiteId, {
      code: code, kind: kind, maker: maker, model: model, mast: mast, serial: serial, tags: tags,
      tech: tech, acquired: date, plateNo: plateNo, inspectDate: inspectDate, hourMeter: '', memo: '',
      exchangedFrom: old.id, exchangedOn: date
    }).then(function (newRow) {
      return archiveEquipment(old, { status: 'exchanged', date: date, note: note || '장비 교환·대차', tech: tech, exchangedTo: newRow.id })
        .then(function () { return afterMutation([old.origSiteId]); });
    }).then(function () {
      S.busy = false; closeModal();
      toast('교환 · 대차 완료 · ' + old.model + ' → ' + model + ' (기존 장비는 교환 출고 이력 보존)');
    }).catch(function (err) {
      S.busy = false; if (btn) btn.disabled = false;
      toast('교환·대차 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }
  function doRetire() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'unitDispose') return;
    var eq = eqById(md.eqId); if (!eq) return;
    if (eq.status !== 'active') { toast('이미 이력 보존 상태입니다'); return; }
    var date = val('dpDate') || todayStr();
    var note = val('dpNote').trim();
    S.busy = true;
    var btn = document.getElementById('dpRetire'); if (btn) btn.disabled = true;
    archiveEquipment(eq, { status: 'retired', date: date, note: note, tech: S.worker || '' })
      .then(function () { return afterMutation([eq.origSiteId]); })
      .then(function () {
        S.busy = false; closeModal();
        toast('철수 · 반납 처리 완료 · 이력 보존 · 현장/TV 활성 목록 제외');
      }).catch(function (err) {
        S.busy = false; if (btn) btn.disabled = false;
        toast('철수·반납 실패: ' + ((err && err.message) || err));
        refreshData(true);
      });
  }
  function doHardDeleteEquipment() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'unitDispose' || md.step !== 'confirmDelete') return;
    var eq = eqById(md.eqId); if (!eq) return;
    S.busy = true;
    var btn = document.getElementById('dpHardConfirm'); if (btn) btn.disabled = true;
    apiDeleteEquipment(eq.id).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) throw new Error('삭제 권한이 없거나 이미 없는 장비입니다 (보강 SQL 실행 확인)');
      return afterMutation([eq.origSiteId]);
    }).then(function () {
      S.busy = false; closeModal();
      toast('오입력 장비 완전 삭제 완료 · ' + eq.model);
    }).catch(function (err) {
      S.busy = false; if (btn) btn.disabled = false;
      toast('완전 삭제 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }
  function doEndContract() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'companyDispose') return;
    var c = siteById(md.companyId); if (!c) return;
    var actN = companyEqs(c.id).filter(function (v) { return v.status === 'active'; }).length;
    if (actN > 0) {
      var ack = document.getElementById('cdAck');
      if (!ack || !ack.checked) { toast('운용 장비 ' + actN + '대의 비활성 처리 확인을 체크하세요'); return; }
    }
    S.busy = true;
    var btn = document.getElementById('cdEnd'); if (btn) btn.disabled = true;
    apiPatchSite(c.id, { active: false }).then(function () {
      return afterMutation(null);
    }).then(function () {
      S.busy = false; closeModal();
      toast('계약 종료 완료 · ' + c.name + ' (모든 이력은 보관됩니다)');
    }).catch(function (err) {
      S.busy = false; if (btn) btn.disabled = false;
      toast('계약 종료 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }
  function doReopenContract(companyId) {
    if (S.busy) return;
    var c = siteById(companyId); if (!c) return;
    S.busy = true;
    apiPatchSite(companyId, { active: true }).then(function () { return afterMutation(null); }).then(function () {
      S.busy = false;
      toast('계약 재개 완료 · ' + c.name);
    }).catch(function (err) {
      S.busy = false;
      toast('계약 재개 실패: ' + ((err && err.message) || err));
    });
  }
  function doHardDeleteSite() {
    if (S.busy) return;
    var md = S.ui.modal; if (!md || md.type !== 'companyDispose' || md.step !== 'confirmDelete') return;
    var c = siteById(md.companyId); if (!c) return;
    S.busy = true;
    var btn = document.getElementById('cdHardConfirm'); if (btn) btn.disabled = true;
    apiDeleteSite(c.id).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) throw new Error('삭제 권한이 없거나 이미 없는 업체입니다 (보강 SQL 실행 확인)');
      return afterMutation(null);
    }).then(function () {
      S.busy = false;
      if (S.ui.drawerCompany === c.id) closeDrawer();
      closeModal();
      toast('오입력 업체 완전 삭제 완료 · ' + c.name);
    }).catch(function (err) {
      S.busy = false; if (btn) btn.disabled = false;
      toast('업체 완전 삭제 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }

  /* ───────────── 방문(월별 증류수) ───────────── */
  function buildVisitNote(eq, date, plug, inspectDate, memo) {
    var note = '사무실 입력';
    if (eq && eq.kind === '엔진' && inspectDate) note += ' · 정기검사 ' + inspectDate;
    if (eq && eq.kind !== '엔진' && plug) note += ' · 충전플러그 ' + plug;
    if (memo) note += ' · 메모 ' + memo;
    return note;
  }
  function addVisitFromForm() {
    if (S.busy) return;
    var eqId = els.nrMachine.value;
    var date = els.nrDate.value;
    if (!eqId) { toast('장비를 먼저 선택하세요'); els.nrMachine.focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('방문일을 입력하세요'); els.nrDate.focus(); return; }
    var eq = eqById(eqId);
    if (!eq || eq.status !== 'active') { toast('운용 중인 장비를 선택하세요'); return; }
    var isEng = eq.kind === '엔진';
    var liters = Number(els.nrLiters.value) || 0;
    var tech = els.nrTech.value || S.worker || '';
    var plug = isEng ? '' : els.nrPlug.value;
    var inspectDate = isEng ? els.nrInspect.value : '';
    var memo = els.nrMemo.value.trim();
    var body = {
      site_id: eq.siteId, equipment_id: eq.id, visited_at: isoFromDateKst(date),
      water_l: liters, base_voltage: null, load_voltage: null, tire: '', grease: '', photo_url: '',
      engineer: tech, note: buildVisitNote(eq, date, plug, inspectDate, memo)
    };
    S.busy = true;
    sbWrite('/rest/v1/visits', 'POST', body).then(function (rows) {
      var row = oneRow(rows);
      if (!row || !row.id) throw new Error('방문 기록 저장 응답에 id가 없습니다');
      return refreshData(true).then(function () {
        S.busy = false;
        var mo = date.slice(0, 7);
        var moved = mo !== S.ui.month;
        if (moved) S.ui.month = mo;
        renderMonthly(); renderKPI();
        els.nrMemo.value = '';
        toast('저장됨 · ' + mo.slice(5) + '월 ' + date.slice(5) + ' 방문 추가 (' + liters + 'L)' + (moved ? ' · ' + monthLabel(mo) + '월로 이동' : ''));
        els.nrMemo.focus();
      });
    }).catch(function (err) {
      S.busy = false;
      toast('방문 저장 실패: ' + ((err && err.message) || err));
    });
  }
  function onVisitChange(e) {
    var t = e.target;
    var row = t.closest && t.closest('.mrow2');
    if (!row) return;
    var v = null;
    for (var i = 0; i < S.visits.length; i++) if (S.visits[i].id === row.dataset.visit) { v = S.visits[i]; break; }
    if (!v) return;
    var patch = null, msg = '';
    if (t.classList.contains('v-date')) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return;
      patch = { visited_at: isoFromDateKst(t.value) };
      msg = '방문일 변경';
    } else if (t.classList.contains('v-lit')) {
      patch = { water_l: Number(t.value) || 0 };
      msg = '증류수 ' + t.value + 'L';
    } else if (t.classList.contains('v-tech')) {
      patch = { engineer: t.value };
      msg = '담당 기사 변경';
    } else if (t.classList.contains('v-plug')) {
      patch = { note: upsertNotePart(v.note, '충전플러그 ', t.value) };
      msg = '충전플러그 ' + t.value;
    } else if (t.classList.contains('v-insp')) {
      patch = { note: upsertNotePart(v.note, '정기검사 ', t.value) };
      msg = '정기검사일 변경';
    } else if (t.classList.contains('v-memo')) {
      patch = { note: upsertNotePart(v.note, '메모 ', t.value.trim()) };
      msg = '메모 저장';
    }
    if (!patch) return;
    S.busy = true;
    apiPatchVisit(v.id, patch).then(function (updated) {
      S.busy = false;
      if (updated && updated.id) {
        for (var k = 0; k < S.data.visits.length; k++) if (S.data.visits[k].id === updated.id) { S.data.visits[k] = updated; break; }
        for (var j = 0; j < S.data.visits.length; j++) if (S.data.visits[j].id === v.id) { S.data.visits[j] = updated; break; }
      }
      rebuildViews();
      renderMonthly(); renderKPI();
      toast('방문 기록 수정 · ' + msg);
    }).catch(function (err) {
      S.busy = false;
      toast('방문 수정 실패: ' + ((err && err.message) || err));
      refreshData(true);
    });
  }
  function deleteVisit(id) {
    if (S.busy) return;
    var v = null;
    for (var i = 0; i < S.visits.length; i++) if (S.visits[i].id === id) { v = S.visits[i]; break; }
    if (!v) return;
    S.busy = true;
    apiDeleteVisit(id).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) throw new Error('삭제 권한이 없습니다 (보강 SQL 실행 확인)');
      return refreshData(true).then(function () {
        S.busy = false;
        renderMonthly(); renderKPI();
        toast('방문 기록 1건을 삭제했습니다');
      });
    }).catch(function (err) {
      S.busy = false;
      toast('방문 삭제 실패: ' + ((err && err.message) || err));
    });
  }
  function shiftMonth(delta) {
    var p = S.ui.month.split('-');
    var y = Number(p[0]), mm = Number(p[1]) + delta;
    if (mm < 1) { mm = 12; y--; }
    if (mm > 12) { mm = 1; y++; }
    S.ui.month = y + '-' + pad2(mm);
    renderMonthly();
    renderKPI();
  }

  /* ───────────── CSV ───────────── */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildVisitsCsv(month) {
    var head = ['방문일', '시도', '시군구', '업체', '구분', '제조사', '모델명', '차대번호', '리터', '담당기사', '충전플러그', '정기검사일', '번호판', '메모'];
    var rows = monthVisits(month).map(function (v) {
      var eq = v.eq || {};
      var c = v.site || eq.site || {};
      return [v.date, c.sido || '', c.sigungu || '', c.name || '', eq.kind || '', eq.maker || '', eq.model || '', eq.serial || eq.code || '',
        v.liters, v.tech, v.plug || '', v.inspectDate || eq.inspectDate || '', eq.plateNo || '', v.memo || '']
        .map(csvCell).join(',');
    });
    return head.join(',') + '\r\n' + rows.join('\r\n') + '\r\n';
  }
  function exportCsv() {
    var csv = buildVisitsCsv(S.ui.month);
    var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '리프트체크_월별증류수_' + S.ui.month + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('CSV 저장 · ' + monthLabel(S.ui.month) + ' 방문 ' + monthVisits(S.ui.month).length + '건 (UTF-8 BOM)');
  }

  /* ───────────── 탭 · 토스트 ───────────── */
  function switchTab(tab) {
    S.ui.tab = tab;
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    $('#tab-ledger').classList.toggle('hidden', tab !== 'ledger');
    $('#tab-parser').classList.toggle('hidden', tab !== 'parser');
    var dt = document.getElementById('tab-diesel');
    if (dt) dt.classList.toggle('hidden', tab !== 'diesel');
    if (tab === 'parser') { renderParserTab(); renderDockedDetail(); }
    if (tab === 'diesel') renderDiesel();
  }
  var toastTimer = null;
  function toast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2800);
  }

  /* ───────────── 전체 렌더 ───────────── */
  function renderAll() {
    renderKPI();
    renderFilters();
    renderList();
    refreshMachineSelect();
    refreshTechSelect();
    renderMonthly();
    renderParserTab();
    renderDockedDetail();
    renderDiesel();
    if (S.ui.drawerCompany) renderDrawer();
    renderTechDatalist();
  }

  /* ───────────── 이벤트 ───────────── */
  function bindEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var tb = t.closest('#tabs button');
      if (tb) { switchTab(tb.dataset.tab); return; }
      var dsb = t.closest('#dStatusSeg button');
      if (dsb) { S.ui.diesel.status = dsb.dataset.dstatus; renderDiesel(); return; }
      var dso = t.closest('#dColHead .dsort');
      if (dso) { dieselSortBy(dso.dataset.dsort); return; }
      if (t.closest('#dXlsx')) { exportDieselXlsx(); return; }
      if (t.closest('#btnDieselAdd')) { openUnitNewModal('', '엔진'); return; }
      var dsv = t.closest('[data-dsave]');
      if (dsv) { saveDieselRow(dsv.dataset.dsave); return; }
      var drow = t.closest('.drow[data-deq]');
      if (drow) {
        if (t.closest('input,select,button')) return;
        var dveq = eqById(drow.dataset.deq);
        if (dveq) { S.ui.drawerCompany = dveq.origSiteId; renderDrawer(); }
        return;
      }
      var kb = t.closest('#kindSeg button');
      if (kb) { S.ui.kind = kb.dataset.kind; renderFilters(); renderList(); return; }
      var tc = t.closest('.tchip');
      if (tc) { S.ui.tag = (tc.dataset.tag === S.ui.tag) ? 'all' : tc.dataset.tag; renderFilters(); renderList(); return; }
      var a;
      if ((a = t.closest('[data-co-edit]'))) { openCompanyModal('edit', a.dataset.coEdit); return; }
      if ((a = t.closest('[data-co-dispose]'))) { openCompanyDispose(a.dataset.coDispose); return; }
      if ((a = t.closest('[data-co-reopen]'))) { doReopenContract(a.dataset.coReopen); return; }
      if ((a = t.closest('[data-co-addunit]'))) { openUnitNewModal(a.dataset.coAddunit); return; }
      if ((a = t.closest('[data-eq-edit]'))) { openUnitEditModal(a.dataset.eqEdit); return; }
      if ((a = t.closest('[data-eq-exchange]'))) { openExchangeModal(a.dataset.eqExchange); return; }
      if ((a = t.closest('[data-eq-dispose]'))) { openUnitDispose(a.dataset.eqDispose); return; }
      if ((a = t.closest('.c-del[data-del]'))) { deleteVisit(a.dataset.del); return; }
      if ((a = t.closest('.mrow[data-machine]'))) {
        var mm = eqById(a.dataset.machine);
        if (mm) { S.ui.drawerCompany = mm.origSiteId; renderDrawer(); }
        return;
      }
      if ((a = t.closest('.mrow.ph[data-company]'))) {
        S.ui.drawerCompany = a.dataset.company; renderDrawer(); return;
      }
      if (t.closest('[data-close-drawer]') || t.id === 'drawerBg') { closeDrawer(); return; }
      if (t.closest('[data-close-modal]') || t.id === 'modalBg') { closeModal(); return; }
    });

    els.regionSel.addEventListener('change', function () { S.ui.region = els.regionSel.value; renderFilters(); renderList(); });
    els.qInput.addEventListener('input', function () { S.ui.q = els.qInput.value; renderFilters(); renderList(); });
    els.includeHistory.addEventListener('change', function () { S.ui.includeHistory = els.includeHistory.checked; renderFilters(); renderList(); });
    els.showEnded.addEventListener('change', function () { S.ui.showEnded = els.showEnded.checked; renderFilters(); renderList(); });

    els.btnAddCompany.addEventListener('click', function () { openCompanyModal('new'); });
    els.btnAddUnit.addEventListener('click', function () { openUnitNewModal(''); });
    els.btnClosing.addEventListener('click', function () { if (window.LiftCheckClosing) window.LiftCheckClosing.open(); });
    els.btnCsv.addEventListener('click', exportCsv);
    els.btnRefresh.addEventListener('click', function () { refreshData(false); });
    els.btnLock.addEventListener('click', lockOut);

    els.mPrev.addEventListener('click', function () { shiftMonth(-1); });
    els.mNext.addEventListener('click', function () { shiftMonth(1); });
    els.nrMachine.addEventListener('change', function () { syncNewRow(true); });
    els.nrAdd.addEventListener('click', addVisitFromForm);
    var newRowBox = document.getElementById('newRow');
    newRowBox.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') { e.preventDefault(); addVisitFromForm(); }
    });
    els.mbody.addEventListener('change', onVisitChange);
    els.dMakerSel.addEventListener('change', function () { S.ui.diesel.maker = els.dMakerSel.value; renderDiesel(); });
    els.dRegionSel.addEventListener('change', function () { S.ui.diesel.region = els.dRegionSel.value; renderDiesel(); });
    els.dQInput.addEventListener('input', function () { S.ui.diesel.q = els.dQInput.value; renderDiesel(); });
    els.dList.addEventListener('change', function (e) {
      var r = e.target && e.target.closest ? e.target.closest('.drow') : null;
      if (r) r.classList.add('dirty');
    });
    els.dList.addEventListener('input', function (e) {
      var r = e.target && e.target.closest ? e.target.closest('.drow') : null;
      if (r) r.classList.add('dirty');
    });
    els.dList.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var t = e.target;
      if (!t || !t.closest || !t.closest('.d-plate, .d-insp, .d-hrs')) return;
      e.preventDefault();
      var r = t.closest('.drow');
      if (r && r.dataset.deq) saveDieselRow(r.dataset.deq);
    });

    els.pTarget.addEventListener('change', function () {
      S.ui.parseTarget = els.pTarget.value;
      applyDefaultPrev();
      renderParserPreview();
      renderDockedDetail();
    });
    els.pKeepOld.addEventListener('change', renderParserPreview);
    els.pExample.addEventListener('click', function () { els.pasteArea.value = SAMPLE_LINES.join('\n'); doParse(); });
    els.pClear.addEventListener('click', function () { els.pasteArea.value = ''; S.ui.parsed = null; renderParserPreview(); els.pasteArea.focus(); });
    els.pParse.addEventListener('click', doParse);
    els.pRegister.addEventListener('click', registerParsed);
    els.pRows.addEventListener('change', function (e) {
      var t = e.target;
      if (!t.dataset || t.dataset.i === undefined) return;
      var d = S.ui.parsed && S.ui.parsed[Number(t.dataset.i)];
      if (!d) return;
      if (t.classList.contains('p-kind')) d.kind = t.value;
      if (t.classList.contains('p-prev')) d.prevMachineId = t.value;
    });

    /* 모달 내부 이벤트 */
    els.modal.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var cyc = t.closest('#coCycleChips .cyc');
      if (cyc) {
        $$('#coCycleChips .cyc').forEach(function (b) { b.classList.remove('on'); });
        cyc.classList.add('on');
        var cu = document.getElementById('coCycleCustom');
        if (cu) {
          var isC = cyc.getAttribute('data-cyc') === 'custom';
          cu.hidden = !isC;
          if (isC) { cu.focus(); }
        }
        return;
      }
      if (t.id === 'auParse') { parseIntoUnitModal(); return; }
      if (t.id === 'auSave') { saveUnitModal(); return; }
      if (t.id === 'coSave') { saveCompany(); return; }
      if (t.id === 'exParse') { parseExchangeLine(); return; }
      if (t.id === 'exSave') { saveExchange(); return; }
      if (t.id === 'dpRetire') { doRetire(); return; }
      if (t.id === 'dpHardStart') {
        S.ui.modal.step = 'confirmDelete'; renderModal(); return;
      }
      if (t.id === 'dpHardConfirm') { doHardDeleteEquipment(); return; }
      if (t.closest('[data-dp-cancel]')) { S.ui.modal.step = 'main'; renderModal(); return; }
      if (t.id === 'cdEnd') { doEndContract(); return; }
      if (t.id === 'cdHardStart') { S.ui.modal.step = 'confirmDelete'; renderModal(); return; }
      if (t.id === 'cdHardConfirm') { doHardDeleteSite(); return; }
      if (t.closest('[data-cd-cancel]')) { S.ui.modal.step = 'main'; renderModal(); return; }
    });
    els.modal.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'auSite') {
        var box = document.getElementById('auNewSite');
        if (box) box.hidden = (t.value !== '__new__');
        return;
      }
      if (t.id === 'cdAck') {
        var btn = document.getElementById('cdEnd');
        if (btn) btn.disabled = !t.checked;
        return;
      }
    });
    els.modal.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'coAddr') {
        updateRegionChips(t.value);
        var reg = document.getElementById('coRegion');
        if (reg && !reg.value.trim()) {
          var r = P.parseRegion(t.value);
          reg.value = defaultRegionText(r.sido, r.sigungu);
        }
      }
    });
    els.modal.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target && e.target.id === 'exLine') { e.preventDefault(); parseExchangeLine(); }
      if (e.key === 'Enter' && e.target && e.target.id === 'auLine') { e.preventDefault(); parseIntoUnitModal(); }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (S.ui.modal) closeModal();
        else if (S.ui.drawerCompany) closeDrawer();
      }
      if (e.key === '/' && S.ui.tab === 'ledger' && !els.app.hidden) {
        var tag = (document.activeElement && document.activeElement.tagName) || '';
        if (!/INPUT|TEXTAREA|SELECT/.test(tag)) { e.preventDefault(); els.qInput.focus(); }
      }
    });
  }

  function bindGateEvents() {
    els.gateGo.addEventListener('click', gateSubmit);
    els.gateRetry.addEventListener('click', acProbeConfig);
    els.gateLockRetry.addEventListener('click', function () { showGate(); acBgCheck(); });
    [els.gateName, els.gatePass].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); gateSubmit(); } });
      inp.addEventListener('input', function () { if (els.gateMsg.textContent) gateMsg(''); });
    });
  }

  /* ───────────── 초기화 ───────────── */
  function initStatic() {
    els.todayLabel.textContent = todayLabel();
    els.nrDate.value = todayStr();
    els.nrLiters.innerHTML = opts(LITER_OPTS, '10');
    els.nrPlug.innerHTML = opts(PLUG_OPTS, '양호');
    els.nrTech.innerHTML = opts([S.worker || ''], S.worker || '');
    S.ui.month = todayStr().slice(0, 7);
    els.pasteArea.value = SAMPLE_LINES.join('\n');
  }

  function boot() {
    bindEls();
    loadOverrides();
    loadCyclePending();
    bindGateEvents();
    bindEvents();
    var lic = acLoad();
    if (lic && acNow(lic) < lic.expires_at) {
      enterApp();
    } else {
      showGate();
    }
    window.__officeReady = true;
  }

  window.FORKCARE_OFFICE = {
    getState: function () { return S; },
    openClosing: function (mode, date) { if (window.LiftCheckClosing) window.LiftCheckClosing.open(mode, date); },
    toast: toast,
    getConn: function () { return { state: S.conn.state, msg: S.conn.msg, at: S.conn.at }; },
    getCounts: function () { return { sites: S.data.sites.length, equipment: S.data.equipment.length, visits: S.data.visits.length }; },
    checkAccess: function () { acBgCheck(); },
    refresh: function () { return refreshData(false); },
    switchTab: switchTab,
    summarizeMonth: summarizeMonth,
    monthVisits: monthVisits,
    buildVisitsCsv: buildVisitsCsv,
    dieselEqs: dieselEqs,
    dieselInspectState: dieselInspectState,
    renderDiesel: renderDiesel,
    exportDieselXlsx: exportDieselXlsx,
    parseLine: P.parseLine, parseRegion: P.parseRegion,
    approxCoords: approxCoords,
    isGated: function () { return !els.gate.hidden; },
    isAppVisible: function () { return !els.app.hidden; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
