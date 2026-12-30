/* closing-report.js — 리프트체크 (LiftCheck) 업무 마감 보고서 (일간·주간·월간·연간) + 결재용 .xlsx 생성
 *  · 상단 「📊 업무 마감 보고」 버튼 → 기간 탭(일간/주간/월간/연간) + 기준 날짜 → 미리보기 → 결재용 엑셀(.xlsx) 다운로드
 *  · 순수 JS OOXML 생성 (외부 라이브러리 0): ZIP store + SpreadsheetML XML + xl/styles.xml
 *      - 테두리 · 채우기 · 굵기 · 정렬 · 숫자 천단위/L 포맷 · 병합 셀 · 행 높이/열 너비 · 틀 고정 · 자동 필터
 *      - A4 인쇄 설정(pageSetup · fitToWidth · 여백 · 바닥글) — 결재용_요약은 세로, 상세 3시트는 가로
 *  · 시트 4장: 결재용_요약(담당/부장/이사 결재란) · 방문_상세 · 기사별_집계 · 업체별_집계
 *  · 데이터는 app.js 의 window.FORKCARE_OFFICE.getState() (실서버 sites·equipment·visits 뷰) 그대로 읽는다
 */
(function (global) {
  'use strict';

  var ISSUE_PLUGS = ['노후', '파손', '교체요망'];
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var MODES = ['day', 'week', 'month', 'year'];
  var MODE_LABEL = { day: '일간', week: '주간', month: '월간', year: '연간' };
  var INSPECT_SOON_DAYS = 30;
  var MAX_ACTIONS = 15;
  var BRAND = '리프트체크 (LiftCheck)';

  /* ───────────────────────── 공통 유틸 ───────────────────────── */
  function pad2(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseYmd(s) {
    var p = String(s || '').split('-');
    return new Date(Number(p[0]) || 1970, (Number(p[1]) || 1) - 1, Number(p[2]) || 1);
  }
  function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function dayOfWeek(s) { return WEEK[parseYmd(s).getDay()]; }
  function dayLabel(s) { return s + ' (' + dayOfWeek(s) + ')'; }
  function todayStr() { return ymd(new Date()); }
  function nowStamp() {
    var d = new Date();
    return dayLabel(ymd(d)) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtInt(n) {
    var v = Math.round(Number(n) || 0);
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtDec(n) { return (Number(n) || 0).toFixed(1); }
  function sum(arr, f) { var s = 0; for (var i = 0; i < arr.length; i++) s += Number(f ? f(arr[i]) : arr[i]) || 0; return s; }
  function uniq(arr) { var o = {}, n = 0; for (var i = 0; i < arr.length; i++) { var k = arr[i]; if (!o[k]) { o[k] = 1; n++; } } return n; }

  /* ───────────────────────── 기간 계산 ───────────────────────── */
  function periodOf(mode, baseStr) {
    var base = /^\d{4}-\d{2}-\d{2}$/.test(String(baseStr || '')) ? baseStr : todayStr();
    var d = parseYmd(base), start, end, label, sub;
    var m = mode;
    if (m === 'week') {
      var back = (d.getDay() + 6) % 7; // 월요일 시작
      start = addDays(base, -back); end = addDays(start, 6);
      label = dayLabel(start) + ' ~ ' + dayLabel(end);
      sub = '주간 · 월요일 ~ 일요일 (7일)';
    } else if (m === 'month') {
      var y = d.getFullYear(), mo = d.getMonth();
      start = ymd(new Date(y, mo, 1)); end = ymd(new Date(y, mo + 1, 0));
      var lastD = Number(end.slice(8, 10));
      label = start + ' ~ ' + end;
      sub = '월간 · ' + (mo + 1) + '월 1일 ~ ' + (mo + 1) + '월 ' + lastD + '일 (' + lastD + '일)';
    } else if (m === 'year') {
      var yy = d.getFullYear();
      start = yy + '-01-01'; end = yy + '-12-31';
      var daysY = Math.round((parseYmd(end) - parseYmd(start)) / 86400000) + 1;
      label = start + ' ~ ' + end;
      sub = '연간 · 1월 1일 ~ 12월 31일 (' + daysY + '일)';
    } else {
      m = 'day'; start = end = base;
      label = dayLabel(base);
      sub = '일간 · 당일 방문일 기준';
    }
    var days = Math.round((parseYmd(end) - parseYmd(start)) / 86400000) + 1;
    return { mode: m, modeLabel: MODE_LABEL[m], base: base, start: start, end: end, days: days, label: label, sub: sub };
  }

  /* ───────────────────────── 데이터 집계 ───────────────────────── */
  function machineName(eq) {
    if (!eq) return '장비 삭제됨';
    return eq.fullModel || ((eq.maker ? eq.maker + ' ' : '') + (eq.model || '')).trim() || '(모델 미상)';
  }
  function machineId(eq) {
    if (!eq) return '';
    return eq.serial || eq.code || '';
  }
  function machineLabel(eq) {
    if (!eq) return '장비 삭제됨';
    var id = machineId(eq);
    return id ? (machineName(eq) + ' · ' + id) : machineName(eq);
  }
  function visitVoltage(v) {
    var r = v && v.raw || {};
    if (r.load_voltage != null && isFinite(Number(r.load_voltage))) return Number(r.load_voltage);
    if (r.base_voltage != null && isFinite(Number(r.base_voltage))) return Number(r.base_voltage);
    return null;
  }

  function computeReport(S, mode, baseStr) {
    var p = periodOf(mode, baseStr);
    var sites = S.sites || [], eqs = S.eqs || [], visits = S.visits || [];
    var today = todayStr();

    var comps = sites.filter(function (s) { return !s.isArchive; });
    var actComp = comps.filter(function (s) { return s.active; });
    var endedComp = comps.filter(function (s) { return !s.active; });

    var actEqs = eqs.filter(function (e) { return e.status === 'active' && e.site && e.site.active && !e.site.isArchive; });
    var elec = actEqs.filter(function (e) { return e.kind === '전동'; }).length;
    var eng = actEqs.length - elec;

    var pv = visits.filter(function (v) { return v.date && v.date >= p.start && v.date <= p.end; });
    pv.sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date))
        || String(a.site ? a.site.name : '').localeCompare(String(b.site ? b.site.name : ''))
        || String(a.id).localeCompare(String(b.id));
    });

    var totalLiters = sum(pv, function (v) { return v.liters; });
    var plug = { '노후': 0, '파손': 0, '교체요망': 0, '양호': 0, '교체완료': 0 };
    var visitEngineN = 0, memoN = 0;
    var visitRows = pv.map(function (v) {
      var eq = v.eq || null;
      var site = v.site || (eq && eq.site) || null;
      if (Object.prototype.hasOwnProperty.call(plug, v.plug)) plug[v.plug]++;
      if (eq && eq.kind === '엔진') visitEngineN++;
      if (v.memo) memoN++;
      return {
        id: v.id, date: v.date, siteId: v.siteId, siteName: site ? site.name : '–',
        region: site ? (site.regLabel || site.region || '–') : '–',
        machine: eq ? ((machineId(eq) ? machineId(eq) + ' · ' : '') + machineName(eq)) : '장비 삭제됨',
        machineShort: machineLabel(eq),
        kind: eq ? eq.kind : '–', tech: v.tech || '–', liters: Number(v.liters) || 0,
        voltage: visitVoltage(v), plug: v.plug || '', inspectDate: v.inspectDate || (eq && eq.inspectDate) || '',
        plateNo: (eq && eq.plateNo) || '', memo: v.memo || '', eq: eq
      };
    });
    var issueTotal = plug['노후'] + plug['파손'] + plug['교체요망'];
    var visitSiteCount = uniq(pv.map(function (v) { return (v.site && v.site.id) || v.siteId || '?'; }));

    // 정기검사 임박/초과 (오늘 기준 · 운용 중 엔진 장비)
    var due = [];
    actEqs.forEach(function (e) {
      if (e.kind !== '엔진' || !e.inspectDate) return;
      var dd = Math.round((parseYmd(e.inspectDate) - parseYmd(today)) / 86400000);
      if (dd <= INSPECT_SOON_DAYS) {
        due.push({ eq: e, site: e.site, date: e.inspectDate, dday: dd, overdue: dd < 0 });
      }
    });
    due.sort(function (a, b) { return a.dday - b.dday; });
    var overdueN = due.filter(function (x) { return x.overdue; }).length;

    // 장비 변동 (기간 내)
    var newIn = eqs.filter(function (e) { return e.status === 'active' && !e.exchangedFrom && e.acquired && e.acquired >= p.start && e.acquired <= p.end; });
    var exchanged = eqs.filter(function (e) { return e.status === 'exchanged' && e.exchangedOn && e.exchangedOn >= p.start && e.exchangedOn <= p.end; });
    var retired = eqs.filter(function (e) { return e.status === 'retired' && e.retiredOn && e.retiredOn >= p.start && e.retiredOn <= p.end; });

    // 기사별 실적
    var engMap = {}, engList = [];
    pv.forEach(function (v) {
      var name = String(v.tech || '').trim() || '미지정';
      var g = engMap[name];
      if (!g) {
        g = engMap[name] = { name: name, visits: 0, siteSet: {}, eqSet: {}, siteCounts: {}, liters: 0, special: 0, plugIssues: 0, engines: 0 };
        engList.push(g);
      }
      g.visits++;
      g.liters += Number(v.liters) || 0;
      var sk = (v.site && (v.site.id || v.site.name)) || v.siteId || '?';
      g.siteSet[sk] = 1;
      g.siteCounts[v.site ? v.site.name : '–'] = (g.siteCounts[v.site ? v.site.name : '–'] || 0) + 1;
      if (v.eq) g.eqSet[v.eq.id] = 1;
      if (ISSUE_PLUGS.indexOf(v.plug) >= 0) g.plugIssues++;
      if (ISSUE_PLUGS.indexOf(v.plug) >= 0 || v.memo) g.special++;
      if (v.eq && v.eq.kind === '엔진') g.engines++;
    });
    engList.forEach(function (g) {
      g.siteCount = Object.keys(g.siteSet).length;
      g.eqCount = Object.keys(g.eqSet).length;
      g.avg = g.visits ? g.liters / g.visits : 0;
      g.topSites = Object.keys(g.siteCounts).sort(function (a, b) { return g.siteCounts[b] - g.siteCounts[a] || a.localeCompare(b); }).slice(0, 3).join(' · ');
    });
    engList.sort(function (a, b) { return b.visits - a.visits || a.name.localeCompare(b.name); });

    // 업체별 집계
    var siteMap = {}, siteList = [];
    function addSite(s) {
      if (!s || !s.id) return null;
      var g = siteMap[s.id];
      if (!g) {
        g = siteMap[s.id] = { site: s, name: s.name || '–', visits: 0, liters: 0, lastDate: '', techs: {}, plugIssues: 0, memos: 0, inspectDue: 0, inspectOverdue: 0 };
        siteList.push(g);
      }
      return g;
    }
    actComp.forEach(addSite);
    pv.forEach(function (v) {
      var s = v.site || (v.eq && v.eq.site) || (v.siteId ? { id: v.siteId, name: '–' } : null);
      var g = addSite(s); if (!g) return;
      g.visits++;
      g.liters += Number(v.liters) || 0;
      if (v.date > g.lastDate) g.lastDate = v.date;
      if (v.tech) g.techs[v.tech] = 1;
      if (ISSUE_PLUGS.indexOf(v.plug) >= 0) g.plugIssues++;
      if (v.memo) g.memos++;
    });
    due.forEach(function (it) {
      if (!it.site) return;
      var g = siteMap[it.site.id]; if (!g) return;
      if (it.overdue) g.inspectOverdue++; else g.inspectDue++;
    });
    siteList.forEach(function (g) {
      var bits = [];
      if (!g.visits) bits.push('기간 내 방문 없음');
      if (g.plugIssues) bits.push('플러그 이상 ' + g.plugIssues + '건');
      if (g.memos) bits.push('메모 ' + g.memos + '건');
      if (g.inspectOverdue) bits.push('정기검사 초과 ' + g.inspectOverdue + '대');
      if (g.inspectDue) bits.push('정기검사 임박 ' + g.inspectDue + '대');
      if (g.visits && !bits.length) bits.push('이상 없음');
      g.note = bits.join(' · ');
      g.techNames = Object.keys(g.techs).join(', ');
      g.cycle = g.site.cycle ? (g.site.cycle + '일') : '–';
      g.region = g.site.regLabel || g.site.region || '지역 미지정';
    });
    siteList.sort(function (a, b) { return b.visits - a.visits || b.liters - a.liters || a.name.localeCompare(b.name); });

    // 즉시 조치 · 보고 사항
    var actions = [], seen = {};
    function pushAction(a) {
      var key = [a.kind, a.site, a.machine, a.text].join('|');
      if (seen[key]) return;
      seen[key] = 1;
      actions.push(a);
    }
    pv.forEach(function (v) {
      var siteName = v.site ? v.site.name : '–';
      var mach = machineLabel(v.eq);
      var eng = v.tech || '–';
      if (v.plug === '파손') pushAction({ pri: 0, kind: '충전플러그', site: siteName, machine: mach, engineer: eng, date: v.date, text: '충전플러그 파손 — 즉시 교체 필요', act: '교체 요망' });
      else if (v.plug === '교체요망') pushAction({ pri: 1, kind: '충전플러그', site: siteName, machine: mach, engineer: eng, date: v.date, text: '충전플러그 교체 요망', act: '교체 요망' });
      else if (v.plug === '노후') pushAction({ pri: 3, kind: '충전플러그', site: siteName, machine: mach, engineer: eng, date: v.date, text: '충전플러그 노후 — 점검 필요', act: '점검 후 교체 판단' });
      if (v.memo) pushAction({ pri: 5, kind: '현장 메모', site: siteName, machine: mach, engineer: eng, date: v.date, text: v.memo, act: '현장 확인' });
    });
    due.forEach(function (it) {
      pushAction({
        pri: it.overdue ? 2 : 4, kind: '정기검사', site: it.site ? it.site.name : '–',
        machine: machineLabel(it.eq), engineer: it.eq.tech || '–', date: it.date,
        text: it.overdue ? ('정기검사 ' + (-it.dday) + '일 초과 · 검사일 ' + it.date) : ('정기검사 D-' + it.dday + ' 임박 · 검사일 ' + it.date),
        act: it.overdue ? '즉시 검사 예약' : '검사 예약 안내'
      });
    });
    actions.sort(function (a, b) { return (a.pri - b.pri) || String(b.date).localeCompare(String(a.date)) || a.site.localeCompare(b.site); });

    var totalSpecial = sum(engList, function (g) { return g.special; });
    var totalPlugIssues = sum(engList, function (g) { return g.plugIssues; });
    var allVisitSiteCount = visitSiteCount;
    var allVisitEqCount = uniq(pv.map(function (v) { return v.equipmentId || '?'; }));
    var latestVisitDate = pv.length ? pv[pv.length - 1].date : '';

    return {
      mode: p.mode, modeLabel: p.modeLabel, period: p,
      generatedAt: nowStamp(),
      author: S.worker || '관리 사무실',
      companyCount: actComp.length, endedCount: endedComp.length,
      fleet: { active: actEqs.length, elec: elec, eng: eng, history: eqs.filter(function (e) { return e.status !== 'active'; }).length },
      visits: visitRows, visitCount: visitRows.length, visitSiteCount: visitSiteCount, visitEngineN: visitEngineN,
      totalLiters: totalLiters, avgLiters: visitRows.length ? totalLiters / visitRows.length : 0,
      plug: plug, issueTotal: issueTotal, memoN: memoN,
      inspections: { due: due, overdueN: overdueN, soonN: due.length - overdueN },
      lifecycle: { newIn: newIn, exchanged: exchanged, retired: retired },
      engineers: engList,
      engTotals: { count: engList.length, visits: visitRows.length, sites: allVisitSiteCount, eqs: allVisitEqCount, liters: totalLiters, special: totalSpecial, plugIssues: totalPlugIssues },
      sites: siteList,
      actions: actions,
      latestVisitDate: latestVisitDate
    };
  }

  /* ───────────────────────── XLSX 엔진 (순수 JS · ZIP store + OOXML) ───────────────────────── */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8Bytes(str) { return new TextEncoder().encode(str); }

  function makeZip(files) {
    var enc = new TextEncoder();
    var parts = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    var dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    files.forEach(function (f) {
      var nameBytes = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, dosTime, true);
      dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      parts.push(lh, data);

      var ch = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    var out = new Uint8Array(offset + cdSize + 22);
    var pos = 0;
    parts.forEach(function (p) { out.set(p, pos); pos += p.length; });
    central.forEach(function (c) { out.set(c, pos); pos += c.length; });
    out.set(eocd, pos);
    return out;
  }

  function xmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function colName(i) {
    var s = '';
    i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function colIdx(name) {
    var n = 0;
    for (var i = 0; i < name.length; i++) n = n * 26 + (name.charCodeAt(i) - 64);
    return n - 1;
  }

  var PALETTE = {
    navy: '1F3864', band: '1B2A5B', head: '2B4C7E', navyD: '1B2A5B',
    lightBlue: 'EAF0F8', total: 'D6E2F5', amberSoft: 'FFF4E5', redSoft: 'FDECEC', greenSoft: 'E3F6EC',
    graySoft: 'F4F6FA', stripe: 'F5F8FC', white: 'FFFFFF',
    ink: '111827', ink2: '1F2A3A', sub: '5A6577', mute: '8D99AB',
    red: 'B32A2A', amber: '9C5A00', green: '0A7A45', coral: 'C2410C',
    border: 'B6C2D2', borderNavy: '1F3864'
  };

  function Styles() {
    this.fonts = []; this._fmap = {};
    this.fills = ['none', 'gray125']; this._fmapF = {};
    this.borders = [null]; this._bmap = {};
    this.numFmts = []; this._nmap = {}; this._numNext = 164;
    this.xfs = []; this._xmap = {};
    this.font(10, false, false, PALETTE.ink, false); // font 0
    this.xf({}); // xf 0 (Normal)
  }
  Styles.prototype.font = function (size, bold, italic, color, underline) {
    var key = [size, bold ? 1 : 0, italic ? 1 : 0, color || '', underline ? 1 : 0].join('|');
    if (this._fmap[key] != null) return this._fmap[key];
    var id = this.fonts.length;
    this.fonts.push({ size: size, bold: !!bold, italic: !!italic, color: color || PALETTE.ink, underline: !!underline });
    this._fmap[key] = id;
    return id;
  };
  Styles.prototype.fill = function (rgb) {
    if (!rgb) return 0;
    if (this._fmapF[rgb] != null) return this._fmapF[rgb];
    this.fills.push(rgb);
    var id = this.fills.length - 1;
    this._fmapF[rgb] = id;
    return id;
  };
  Styles.prototype.border = function (b) {
    if (!b) return 0;
    var sides = { l: null, r: null, t: null, b: null };
    if (typeof b === 'string') {
      if (b === 'none') return 0;
      var c0 = (b === 'medium' || b === 'double') ? PALETTE.borderNavy : PALETTE.border;
      sides = { l: { s: b, c: c0 }, r: { s: b, c: c0 }, t: { s: b, c: c0 }, b: { s: b, c: c0 } };
    } else {
      ['l', 'r', 't', 'b'].forEach(function (k) {
        var v = b[k];
        if (!v) { sides[k] = null; return; }
        if (typeof v === 'string') sides[k] = { s: v, c: b.color || ((v === 'medium' || v === 'double') ? PALETTE.borderNavy : PALETTE.border) };
        else sides[k] = { s: v.s, c: v.c || PALETTE.border };
      });
    }
    var key = JSON.stringify(sides);
    if (this._bmap[key] != null) return this._bmap[key];
    this.borders.push(sides);
    var id = this.borders.length - 1;
    this._bmap[key] = id;
    return id;
  };
  Styles.prototype.num = function (code) {
    if (!code || code === 'General') return 0;
    if (this._nmap[code] != null) return this._nmap[code];
    var id = this._numNext++;
    this.numFmts.push({ id: id, code: code });
    this._nmap[code] = id;
    return id;
  };
  Styles.prototype.xf = function (spec) {
    spec = spec || {};
    var fontId = this.font(spec.size || 10, spec.bold, spec.italic, spec.color || PALETTE.ink, spec.underline);
    var fillId = this.fill(spec.fill);
    var borderId = this.border(spec.border);
    var numId = this.num(spec.num);
    var h = spec.h || null, v = spec.v || 'center', wrap = !!spec.wrap;
    var key = [fontId, fillId, borderId, numId, h || '', v, wrap ? 1 : 0].join('|');
    if (this._xmap[key] != null) return this._xmap[key];
    var id = this.xfs.length;
    this.xfs.push({ font: fontId, fill: fillId, border: borderId, num: numId, h: h, v: v, wrap: wrap });
    this._xmap[key] = id;
    return id;
  };
  Styles.prototype.toXml = function () {
    var s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (this.numFmts.length) {
      s += '<numFmts count="' + this.numFmts.length + '">' + this.numFmts.map(function (n) {
        return '<numFmt numFmtId="' + n.id + '" formatCode="' + xmlEsc(n.code) + '"/>';
      }).join('') + '</numFmts>';
    }
    s += '<fonts count="' + this.fonts.length + '">' + this.fonts.map(function (f) {
      return '<font>' + (f.bold ? '<b/>' : '') + (f.italic ? '<i/>' : '') + (f.underline ? '<u/>' : '') +
        '<sz val="' + f.size + '"/><color rgb="FF' + f.color + '"/><name val="맑은 고딕"/><family val="2"/></font>';
    }).join('') + '</fonts>';
    s += '<fills count="' + this.fills.length + '">' + this.fills.map(function (f) {
      if (f === 'none') return '<fill><patternFill patternType="none"/></fill>';
      if (f === 'gray125') return '<fill><patternFill patternType="gray125"/></fill>';
      return '<fill><patternFill patternType="solid"><fgColor rgb="FF' + f + '"/><bgColor indexed="64"/></patternFill></fill>';
    }).join('') + '</fills>';
    s += '<borders count="' + this.borders.length + '">' + this.borders.map(function (b) {
      if (!b) return '<border><left/><right/><top/><bottom/><diagonal/></border>';
      function sd(tag, x) {
        return x ? ('<' + tag + ' style="' + x.s + '"><color rgb="FF' + x.c + '"/></' + tag + '>') : ('<' + tag + '/>');
      }
      return '<border>' + sd('left', b.l) + sd('right', b.r) + sd('top', b.t) + sd('bottom', b.b) + '<diagonal/></border>';
    }).join('') + '</borders>';
    s += '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>';
    s += '<cellXfs count="' + this.xfs.length + '">' + this.xfs.map(function (x) {
      var a = 'numFmtId="' + x.num + '" fontId="' + x.font + '" fillId="' + x.fill + '" borderId="' + x.border + '" xfId="0"';
      if (x.num) a += ' applyNumberFormat="1"';
      if (x.font) a += ' applyFont="1"';
      if (x.fill) a += ' applyFill="1"';
      if (x.border) a += ' applyBorder="1"';
      a += ' applyAlignment="1"';
      return '<xf ' + a + '><alignment' + (x.h ? ' horizontal="' + x.h + '"' : '') + ' vertical="' + x.v + '"' + (x.wrap ? ' wrapText="1"' : '') + '/></xf>';
    }).join('') + '</cellXfs>';
    s += '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>';
    return s;
  };

  function Sheet(name, opt) {
    opt = opt || {};
    this.name = name;
    this.cols = opt.cols || [];
    this.rows = [];
    this.merges = [];
    this.freeze = opt.freeze || null;
    this.autoFilter = null;
    this.orientation = opt.orientation || 'portrait';
    this.paper = opt.paper || 9; // A4
    this.fitW = opt.fitW != null ? opt.fitW : 1;
    this.fitH = opt.fitH != null ? opt.fitH : 0;
    this.margins = opt.margins || { l: 0.4, r: 0.4, t: 0.5, b: 0.55, h: 0.25, f: 0.25 };
    this.footer = opt.footer || null;
    this.centerH = true;
  }

  function sheetXml(sh, st) {
    function ref(ci, ri) { return colName(ci) + (ri + 1); }
    var maxCols = sh.cols.length || 1, maxRow = Math.max(1, sh.rows.length);
    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<dimension ref="A1:' + colName(maxCols - 1) + maxRow + '"/>';
    xml += '<sheetViews><sheetView workbookViewId="0">';
    if (sh.freeze) {
      var fcol = sh.freeze.replace(/\d+/g, ''), frow = parseInt(sh.freeze.replace(/[A-Z]+/g, ''), 10) || 1;
      var xs = fcol ? colIdx(fcol) : 0, ys = frow - 1;
      xml += '<pane' + (xs ? ' xSplit="' + xs + '"' : '') + (ys ? ' ySplit="' + ys + '"' : '') +
        ' topLeftCell="' + sh.freeze + '" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="' + sh.freeze + '" sqref="' + sh.freeze + '"/>';
    } else {
      xml += '<selection activeCell="A1" sqref="A1"/>';
    }
    xml += '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="17"/>';
    if (sh.cols.length) {
      xml += '<cols>' + sh.cols.map(function (w, i) {
        return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
      }).join('') + '</cols>';
    }
    xml += '<sheetData>';
    sh.rows.forEach(function (row, ri) {
      var attrs = ' r="' + (ri + 1) + '"';
      if (row.ht) attrs += ' ht="' + row.ht + '" customHeight="1"';
      var cxml = '';
      (row.cells || []).forEach(function (c, ci) {
        if (c === undefined || c === null) return;
        var sAtt = c.s != null ? ' s="' + c.s + '"' : '';
        var v = c.v;
        if (v === undefined || v === null || v === '') { cxml += '<c r="' + ref(ci, ri) + '"' + sAtt + '/>'; return; }
        if (typeof v === 'number' && isFinite(v)) { cxml += '<c r="' + ref(ci, ri) + '"' + sAtt + '><v>' + v + '</v></c>'; return; }
        cxml += '<c r="' + ref(ci, ri) + '" t="inlineStr"' + sAtt + '><is><t xml:space="preserve">' + xmlEsc(String(v)) + '</t></is></c>';
      });
      xml += '<row' + attrs + '>' + cxml + '</row>';
    });
    xml += '</sheetData>';
    if (sh.autoFilter) xml += '<autoFilter ref="' + sh.autoFilter + '"/>';
    if (sh.merges.length) {
      xml += '<mergeCells count="' + sh.merges.length + '">' + sh.merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>';
    }
    if (sh.centerH) xml += '<printOptions horizontalCentered="1"/>';
    var mg = sh.margins;
    xml += '<pageMargins left="' + mg.l + '" right="' + mg.r + '" top="' + mg.t + '" bottom="' + mg.b + '" header="' + mg.h + '" footer="' + mg.f + '"/>';
    xml += '<pageSetup paperSize="' + sh.paper + '" orientation="' + sh.orientation + '" fitToWidth="' + sh.fitW + '" fitToHeight="' + sh.fitH + '"/>';
    if (sh.footer) xml += '<headerFooter><oddFooter>' + xmlEsc(sh.footer) + '</oddFooter></headerFooter>';
    xml += '</worksheet>';
    return xml;
  }

  function buildXlsx(shs, st, meta) {
    var n = shs.length;
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      shs.map(function (s, i) {
        return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      }).join('') + '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';
    var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
      shs.map(function (s, i) { return '<sheet name="' + xmlEsc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') +
      '</sheets></workbook>';
    var wbrels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      shs.map(function (s, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      }).join('') +
      '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';
    var iso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xmlEsc(meta.title) + '</dc:title><dc:creator>' + xmlEsc(BRAND) + '</dc:creator><cp:lastModifiedBy>' + xmlEsc(BRAND) + '</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:modified></cp:coreProperties>';
    var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>LiftCheck Office</Application></Properties>';
    var files = [
      { name: '[Content_Types].xml', data: utf8Bytes(ct) },
      { name: '_rels/.rels', data: utf8Bytes(rels) },
      { name: 'docProps/core.xml', data: utf8Bytes(core) },
      { name: 'docProps/app.xml', data: utf8Bytes(app) },
      { name: 'xl/workbook.xml', data: utf8Bytes(wb) },
      { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(wbrels) },
      { name: 'xl/styles.xml', data: utf8Bytes(st.toXml()) }
    ];
    shs.forEach(function (s, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: utf8Bytes(sheetXml(s, st)) }); });
    return makeZip(files);
  }

  /* ───────────────────────── 결재용 통합문서 (4시트) ───────────────────────── */
  function textUnits(text) {
    var n = 0, s = String(text || '');
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 0x2E7F ? 2 : 1;
    return n;
  }
  function estimateHeight(text, widthUnits, baseHt) {
    // 한글 2단위 · 영숫자 1단위 (열 폭 widthUnits 에서 몇 줄로 줄바꿈되는지 — 여유있게 1단위 빼고 계산)
    var usable = Math.max(4, widthUnits - 1);
    var lines = 1;
    String(text || '').split('\n').forEach(function (ln) {
      lines += Math.max(0, Math.ceil(textUnits(ln) / usable) - 1);
    });
    return Math.max(baseHt || 20, lines * 14 + 9);
  }

  function buildWorkbook(rep) {
    var st = new Styles();
    function X(v, spec) { return { v: v, s: st.xf(spec) }; }
    function strip(spec, on) {
      if (!on) return spec;
      var o = {}; for (var k in spec) o[k] = spec[k];
      o.fill = PALETTE.stripe;
      return o;
    }
    function addRow(sh, ht, cells) { sh.rows.push({ ht: ht, cells: cells || [] }); return sh.rows.length; }
    function merge(sh, ref) { if (sh.merges.indexOf(ref) < 0) sh.merges.push(ref); }

    var S = {
      title: { size: 18, bold: true, color: PALETTE.navyD, h: 'left', v: 'center' },
      info: { size: 10.5, bold: true, color: PALETTE.ink2, h: 'left', v: 'center', wrap: true },
      infoSub: { size: 9.5, color: PALETTE.sub, h: 'left', v: 'center' },
      apprHead: { size: 11, bold: true, color: PALETTE.white, fill: PALETTE.navy, border: 'medium', h: 'center', v: 'center' },
      apprCell: { size: 10, color: PALETTE.ink, fill: PALETTE.white, border: 'medium', h: 'center', v: 'center' },
      brandNote: { size: 9.5, bold: true, color: PALETTE.coral, h: 'right', v: 'center' },
      band: { size: 11.5, bold: true, color: PALETTE.white, fill: PALETTE.band, h: 'left', v: 'center' },
      th: { size: 10, bold: true, color: PALETTE.white, fill: PALETTE.head, border: 'thin', h: 'center', v: 'center', wrap: true },
      keyGrp: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.lightBlue, border: 'thin', h: 'center', v: 'center' },
      keyName: { size: 10, bold: true, color: PALETTE.ink2, border: 'thin', h: 'left', v: 'center' },
      keyVal: { size: 11, bold: true, color: PALETTE.navyD, border: 'thin', h: 'center', v: 'center', num: '#,##0' },
      keyUnit: { size: 9.5, bold: true, color: PALETTE.sub, border: 'thin', h: 'center', v: 'center' },
      keyNote: { size: 9.5, color: PALETTE.sub, border: 'thin', h: 'left', v: 'center', wrap: true },
      td: { size: 10, color: PALETTE.ink, border: 'thin', h: 'left', v: 'center', wrap: true },
      tdB: { size: 10, bold: true, color: PALETTE.ink2, border: 'thin', h: 'left', v: 'center', wrap: true },
      tdC: { size: 10, color: PALETTE.ink, border: 'thin', h: 'center', v: 'center' },
      tdSubC: { size: 9.5, color: PALETTE.sub, border: 'thin', h: 'center', v: 'center' },
      tdN: { size: 10, color: PALETTE.ink, border: 'thin', h: 'right', v: 'center', num: '#,##0' },
      tdLr: { size: 10, color: PALETTE.ink, border: 'thin', h: 'right', v: 'center', num: '#,##0"L"' },
      tdAvg: { size: 10, color: PALETTE.ink, border: 'thin', h: 'right', v: 'center', num: '0.0" L"' },
      tdV: { size: 10, color: PALETTE.ink, border: 'thin', h: 'center', v: 'center', num: '0.0"V"' },
      tdRed: { size: 10, bold: true, color: PALETTE.red, fill: PALETTE.redSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      tdAmber: { size: 10, bold: true, color: PALETTE.amber, fill: PALETTE.amberSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      tdGreen: { size: 10, bold: true, color: PALETTE.green, fill: PALETTE.greenSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      tdCoral: { size: 10, bold: true, color: PALETTE.coral, fill: PALETTE.amberSoft, border: 'thin', h: 'center', v: 'center' },
      totL: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'right', v: 'center' },
      totC: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'center', v: 'center' },
      totN: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'right', v: 'center', num: '#,##0' },
      totLiters: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'right', v: 'center', num: '#,##0"L"' },
      totAvg: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'right', v: 'center', num: '0.0" L"' },
      empty: { size: 10, color: PALETTE.mute, border: 'thin', h: 'center', v: 'center' },
      foot: { size: 9, italic: true, color: PALETTE.mute, h: 'left', v: 'center' },
      note: { size: 9.5, bold: true, color: PALETTE.sub, h: 'left', v: 'center' }
    };

    /* ── 시트1 : 결재용_요약 ── */
    var sh1 = new Sheet('결재용_요약', { cols: [5, 11, 18, 14, 8, 11, 14, 13], orientation: 'portrait', fitW: 1, fitH: 1 });
    var r1 = addRow(sh1, 36, [
      X('리프트체크 ' + rep.modeLabel + ' 업무 마감 보고서', S.title), null, null, null, null,
      X('담당', S.apprHead), X('부장', S.apprHead), X('이사', S.apprHead)
    ]);
    merge(sh1, 'A' + r1 + ':E' + r1);
    var r2 = addRow(sh1, 48, [
      X('보고 기간 : ' + rep.period.label + '\n작성자 : ' + rep.author + '   ·   출력일시 : ' + rep.generatedAt, S.info), null, null, null, null,
      X('', S.apprCell), X('', S.apprCell), X('', S.apprCell)
    ]);
    merge(sh1, 'A' + r2 + ':E' + r2);
    var r3 = addRow(sh1, 18, [
      X('결재 순서 : 담당 → 부장 → 이사 (서명 · 날인)', S.infoSub), null, null, null, null,
      X('리프트체크 (LiftCheck)', S.brandNote), null, null
    ]);
    merge(sh1, 'A' + r3 + ':D' + r3);
    merge(sh1, 'F' + r3 + ':H' + r3);
    addRow(sh1, 8, []);

    var rb = addRow(sh1, 22, [X('1.  핵심 현황 요약', S.band), null, null, null, null, null, null, null]);
    merge(sh1, 'A' + rb + ':H' + rb);
    var rh = addRow(sh1, 22, [X('구분', S.th), null, X('지표', S.th), X('값', S.th), X('단위', S.th), X('상세 · 비고', S.th), null, null]);
    merge(sh1, 'A' + rh + ':B' + rh); merge(sh1, 'F' + rh + ':H' + rh);

    var metrics = [
      { g: '운영 현황', n: '등록 업체 수', v: rep.companyCount, u: '곳', note: '운용 ' + rep.companyCount + '곳 · 계약 종료 ' + rep.endedCount + '곳' },
      { g: '운영 현황', n: '운용 장비', v: rep.fleet.active, u: '대', note: '전동 ' + rep.fleet.elec + '대 · 엔진 ' + rep.fleet.eng + '대' },
      { g: '방문 · 보충', n: '기간 내 방문 건수', v: rep.visitCount, u: '건', note: '방문 업체 ' + rep.visitSiteCount + '곳' + (rep.visitEngineN ? ' · 엔진 ' + rep.visitEngineN + '건' : '') },
      { g: '방문 · 보충', n: '총 증류수 보충량', v: rep.totalLiters, u: 'L', note: '건당 평균 ' + fmtDec(rep.avgLiters) + ' L' },
      { g: '점검 · 이상', n: '충전플러그 이상', v: rep.issueTotal, u: '건', note: '노후 ' + rep.plug['노후'] + ' · 파손 ' + rep.plug['파손'] + ' · 교체요망 ' + rep.plug['교체요망'] },
      { g: '점검 · 이상', n: '정기검사 임박 / 초과', v: rep.inspections.due.length, u: '대', note: '30일 내 임박 ' + rep.inspections.soonN + ' · 기한 초과 ' + rep.inspections.overdueN },
      { g: '장비 변동', n: '신규 투입', v: rep.lifecycle.newIn.length, u: '대', note: '기간 내 최초 투입 장비' },
      { g: '장비 변동', n: '교환 · 대차', v: rep.lifecycle.exchanged.length, u: '대', note: '기존 장비 교환 출고 (이력 보존)' },
      { g: '장비 변동', n: '철수 · 반납', v: rep.lifecycle.retired.length, u: '대', note: '보관 처리 (이력 보존)' }
    ];
    metrics.forEach(function (m) {
      var rn = addRow(sh1, 21, [
        X(m.g, S.keyGrp), null, X(m.n, S.keyName), X(m.v, S.keyVal), X(m.u, S.keyUnit), X(m.note, S.keyNote), null, null
      ]);
      merge(sh1, 'A' + rn + ':B' + rn);
      merge(sh1, 'F' + rn + ':H' + rn);
    });
    addRow(sh1, 8, []);

    var rb2 = addRow(sh1, 22, [X('2.  기사별 실적 요약', S.band), null, null, null, null, null, null, null]);
    merge(sh1, 'A' + rb2 + ':H' + rb2);
    var rh2 = addRow(sh1, 22, [
      X('기사명', S.th), null, X('방문 건수', S.th), X('방문 업체 수', S.th), X('보충 증류수(L)', S.th), null, X('특이사항 건수', S.th), X('비고', S.th)
    ]);
    merge(sh1, 'A' + rh2 + ':B' + rh2); merge(sh1, 'E' + rh2 + ':F' + rh2);

    if (!rep.engineers.length) {
      var re1 = addRow(sh1, 24, [X('기간 내 방문 실적이 없습니다.', S.empty), null, null, null, null, null, null, null]);
      merge(sh1, 'A' + re1 + ':H' + re1);
    } else {
      rep.engineers.forEach(function (g) {
        var rn = addRow(sh1, 21, [
          X(g.name, S.tdB), null, X(g.visits, S.tdN), X(g.siteCount, S.tdN),
          X(g.liters, S.tdLr), null, X(g.special, S.tdN), X(g.engines ? ('엔진 ' + g.engines + '건') : '–', S.tdSubC)
        ]);
        merge(sh1, 'A' + rn + ':B' + rn); merge(sh1, 'E' + rn + ':F' + rn);
      });
    }
    var rt2 = addRow(sh1, 22, [
      X('합계 (기사 ' + rep.engTotals.count + '명)', S.totL), null, X(rep.engTotals.visits, S.totN), X(rep.engTotals.sites, S.totN),
      X(rep.engTotals.liters, S.totLiters), null, X(rep.engTotals.special, S.totN), X('–', S.totC)
    ]);
    merge(sh1, 'A' + rt2 + ':B' + rt2); merge(sh1, 'E' + rt2 + ':F' + rt2);
    addRow(sh1, 8, []);

    var rb3 = addRow(sh1, 22, [X('3.  즉시 조치 · 보고 사항', S.band), null, null, null, null, null, null, null]);
    merge(sh1, 'A' + rb3 + ':H' + rb3);
    var rh3 = addRow(sh1, 26, [X('No', S.th), X('구분', S.th), X('업체', S.th), X('장비 (호기 · 모델)', S.th), X('담당', S.th), X('방문일', S.th), X('내용 · 조치', S.th), null]);
    merge(sh1, 'G' + rh3 + ':H' + rh3);

    var actShown = rep.actions.slice(0, MAX_ACTIONS);
    if (!actShown.length) {
      var re3 = addRow(sh1, 24, [X('즉시 조치·보고 사항이 없습니다. (충전플러그 이상 · 정기검사 임박/초과 없음)', S.empty), null, null, null, null, null, null, null]);
      merge(sh1, 'A' + re3 + ':H' + re3);
    } else {
      actShown.forEach(function (a, i) {
        var detail = a.text + (a.act ? ' → ' + a.act : '');
        var kindSpec = a.kind === '정기검사' ? S.tdAmber : (a.kind === '현장 메모' ? S.tdSubC : (a.pri === 0 || a.pri === 1 ? S.tdRed : S.tdCoral));
        var aHt = Math.max(estimateHeight(detail, 27, 21), estimateHeight(a.machine, 14, 21), estimateHeight(a.site, 18, 21), estimateHeight(a.engineer, 8, 21));
        var rn = addRow(sh1, aHt, [
          X(i + 1, S.tdC), X(a.kind, kindSpec), X(a.site, S.tdB), X(a.machine, S.td), X(a.engineer, S.tdC), X(a.date, S.tdC), X(detail, S.td), null
        ]);
        merge(sh1, 'G' + rn + ':H' + rn);
      });
      if (rep.actions.length > MAX_ACTIONS) {
        var rm = addRow(sh1, 20, [X('※ 외 ' + (rep.actions.length - MAX_ACTIONS) + '건 — 「방문_상세」 시트 참고', S.note), null, null, null, null, null, null, null]);
        merge(sh1, 'A' + rm + ':H' + rm);
      }
    }
    var rf = addRow(sh1, 20, [X('※ 본 보고서는 리프트체크 (LiftCheck) 관리 사무실 PC의 실서버 기록을 기준으로 자동 작성되었습니다.', S.foot), null, null, null, null, null, null, null]);
    merge(sh1, 'A' + rf + ':H' + rf);
    sh1.footer = '&L리프트체크 (LiftCheck) ' + rep.modeLabel + ' 업무 마감 보고 — 결재용 요약&R&P / &N';

    /* ── 시트2 : 방문_상세 ── */
    var sh2 = new Sheet('방문_상세', {
      cols: [11, 18, 14, 26, 6, 9, 9, 9, 11, 11, 12, 26], orientation: 'landscape', freeze: 'A2',
      footer: '&L리프트체크 (LiftCheck) ' + rep.modeLabel + ' 업무 마감 보고 — 방문 상세&R&P / &N'
    });
    var heads2 = ['방문일', '업체명', '시·군·구', '호기 / 모델', '차종', '기사', '보충(L)', '전압(V)', '플러그 상태', '정기검사일', '번호판', '메모'];
    addRow(sh2, 26, heads2.map(function (h) { return X(h, S.th); }));
    if (!rep.visits.length) {
      var re2 = addRow(sh2, 22, [X('기간 내 방문 기록이 없습니다.', S.empty), null, null, null, null, null, null, null, null, null, null, null]);
      merge(sh2, 'A' + re2 + ':L' + re2);
    }
    rep.visits.forEach(function (v, i) {
      var on = i % 2 === 1;
      var plugSpec = ISSUE_PLUGS.indexOf(v.plug) >= 0 ? S.tdRed : (v.plug === '교체완료' ? S.tdGreen : strip(S.tdC, on));
      var memoText = v.memo || '–';
      var ht = estimateHeight(v.machine, 26, 20);
      if (v.memo) ht = Math.max(ht, estimateHeight(memoText, 26, 20));
      addRow(sh2, ht, [
        X(v.date, strip(S.tdC, on)),
        X(v.siteName, strip(S.tdB, on)),
        X(v.region, strip(S.tdC, on)),
        X(v.machine, strip(S.td, on)),
        X(v.kind, strip(S.tdC, on)),
        X(v.tech, strip(S.tdC, on)),
        X(v.liters, strip(S.tdLr, on)),
        v.voltage == null ? X('–', strip(S.tdC, on)) : X(v.voltage, strip(S.tdV, on)),
        X(v.plug || '–', plugSpec),
        X(v.inspectDate || '–', strip(S.tdC, on)),
        X(v.plateNo || '–', strip(S.tdC, on)),
        X(memoText, strip(S.td, on))
      ]);
    });
    var dataEnd2 = sh2.rows.length;
    var rT2 = addRow(sh2, 22, [
      X('합계 · 방문 ' + rep.visitCount + '건 (업체 ' + rep.visitSiteCount + '곳)', S.totL), null, null, null, null, null,
      X(rep.totalLiters, S.totLiters),
      X('건당 평균 ' + fmtDec(rep.avgLiters) + ' L · 엔진 ' + rep.visitEngineN + '건', S.totL), null, null, null, null
    ]);
    merge(sh2, 'A' + rT2 + ':F' + rT2);
    merge(sh2, 'H' + rT2 + ':L' + rT2);
    if (rep.visits.length) sh2.autoFilter = 'A1:L' + dataEnd2;

    /* ── 시트3 : 기사별_집계 ── */
    var sh3 = new Sheet('기사별_집계', {
      cols: [12, 11, 12, 12, 12, 12, 12, 12, 34, 18], orientation: 'landscape', freeze: 'A2',
      footer: '&L리프트체크 (LiftCheck) ' + rep.modeLabel + ' 업무 마감 보고 — 기사별 집계&R&P / &N'
    });
    var heads3 = ['기사명', '방문 건수', '방문 업체 수', '방문 장비 수', '보충 증류수(L)', '건당 평균(L)', '플러그 이상', '특이사항 건수', '주요 방문 업체', '비고'];
    addRow(sh3, 26, heads3.map(function (h) { return X(h, S.th); }));
    if (!rep.engineers.length) {
      var re3b = addRow(sh3, 22, [X('기간 내 방문 실적이 없습니다.', S.empty), null, null, null, null, null, null, null, null, null]);
      merge(sh3, 'A' + re3b + ':J' + re3b);
    }
    rep.engineers.forEach(function (g, i) {
      var on = i % 2 === 1;
      addRow(sh3, 21, [
        X(g.name, strip(S.tdB, on)), X(g.visits, strip(S.tdN, on)), X(g.siteCount, strip(S.tdN, on)), X(g.eqCount, strip(S.tdN, on)),
        X(g.liters, strip(S.tdLr, on)), X(g.avg, strip(S.tdAvg, on)), X(g.plugIssues, strip(S.tdN, on)), X(g.special, strip(S.tdN, on)),
        X(g.topSites || '–', strip(S.td, on)), X(g.engines ? ('엔진 ' + g.engines + '건') : '–', strip(S.tdSubC, on))
      ]);
    });
    var dataEnd3 = sh3.rows.length;
    var avgTot = rep.engTotals.visits ? rep.engTotals.liters / rep.engTotals.visits : 0;
    addRow(sh3, 22, [
      X('합계 (기사 ' + rep.engTotals.count + '명)', S.totL), X(rep.engTotals.visits, S.totN), X(rep.engTotals.sites, S.totN), X(rep.engTotals.eqs, S.totN),
      X(rep.engTotals.liters, S.totLiters), X(avgTot, S.totAvg), X(rep.engTotals.plugIssues, S.totN), X(rep.engTotals.special, S.totN),
      X('–', S.totC), X('–', S.totC)
    ]);
    if (rep.engineers.length) sh3.autoFilter = 'A1:J' + dataEnd3;

    /* ── 시트4 : 업체별_집계 ── */
    var sh4 = new Sheet('업체별_집계', {
      cols: [22, 18, 10, 12, 11, 13, 14, 28], orientation: 'landscape', freeze: 'A2',
      footer: '&L리프트체크 (LiftCheck) ' + rep.modeLabel + ' 업무 마감 보고 — 업체별 집계&R&P / &N'
    });
    var heads4 = ['업체명', '권역 / 시·군·구', '방문 주기', '기간 방문 건수', '보충(L)', '최근 방문일', '담당 기사', '비고'];
    addRow(sh4, 26, heads4.map(function (h) { return X(h, S.th); }));
    if (!rep.sites.length) {
      var re4 = addRow(sh4, 22, [X('등록된 업체가 없습니다.', S.empty), null, null, null, null, null, null, null]);
      merge(sh4, 'A' + re4 + ':H' + re4);
    }
    rep.sites.forEach(function (g, i) {
      var on = i % 2 === 1;
      var hasIssue = g.plugIssues > 0 || g.inspectOverdue > 0;
      addRow(sh4, estimateHeight(g.note, 28, 21), [
        X(g.name, strip(S.tdB, on)), X(g.region, strip(S.tdC, on)), X(g.cycle, strip(S.tdC, on)), X(g.visits, strip(S.tdN, on)),
        X(g.liters, strip(S.tdLr, on)), X(g.lastDate || '–', strip(S.tdC, on)), X(g.techNames || '–', strip(S.tdC, on)),
        X(g.note || '–', hasIssue ? strip(S.tdAmber, on) : strip(S.tdSubC, on))
      ]);
    });
    var dataEnd4 = sh4.rows.length;
    var siteWithVisits = rep.sites.filter(function (g) { return g.visits > 0; }).length;
    addRow(sh4, 22, [
      X('합계 (업체 ' + rep.sites.length + '곳 · 방문 ' + siteWithVisits + '곳)', S.totL), X('–', S.totC), X('–', S.totC), X(rep.visitCount, S.totN),
      X(rep.totalLiters, S.totLiters), X(rep.latestVisitDate || '–', S.totC), X('–', S.totC), X('–', S.totC)
    ]);
    if (rep.sites.length) sh4.autoFilter = 'A1:H' + dataEnd4;

    var shs = [sh1, sh2, sh3, sh4];
    var bytes = buildXlsx(shs, st, { title: '리프트체크 ' + rep.modeLabel + ' 업무 마감 보고서 (' + rep.period.base + ')' });
    return {
      bytes: bytes,
      filename: '리프트체크_업무마감_' + rep.modeLabel + '_' + rep.period.base + '.xlsx',
      sheetNames: shs.map(function (s) { return s.name; })
    };
  }

  /* ───────────────────────── CSV 보조 (UTF-8 BOM · 방문 상세) ───────────────────────── */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsv(rep) {
    var head = ['구분', '기간', '방문일', '업체명', '시·군·구', '호기/모델', '차종', '기사', '보충(L)', '전압(V)', '플러그 상태', '정기검사일', '번호판', '메모'];
    var rows = rep.visits.map(function (v) {
      return [rep.modeLabel, rep.period.label, v.date, v.siteName, v.region, v.machine, v.kind, v.tech, v.liters,
        v.voltage == null ? '' : v.voltage, v.plug || '', v.inspectDate || '', v.plateNo || '', v.memo || ''].map(csvCell).join(',');
    });
    return head.join(',') + '\r\n' + rows.join('\r\n') + (rows.length ? '\r\n' : '');
  }

  function downloadBytes(filename, bytes, mime) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { document.body.removeChild(a); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }, 4000);
  }
  function downloadText(filename, text, mime) {
    downloadBytes(filename, utf8Bytes(text), mime);
  }

  /* ───────────────────────── 모달 (미리보기) ───────────────────────── */
  function modalHtml(rep) {
    var tabs = MODES.map(function (m) {
      return '<button type="button" role="tab" data-cl-mode="' + m + '" aria-selected="' + (m === rep.mode ? 'true' : 'false') + '" class="' + (m === rep.mode ? 'on' : '') + '">' + MODE_LABEL[m] + '</button>';
    }).join('');

    var engRows = rep.engineers.slice(0, 5).map(function (g) {
      return '<tr><td class="l">' + esc(g.name) + '</td><td>' + fmtInt(g.visits) + '</td><td>' + fmtInt(g.siteCount) + '</td><td class="r">' + fmtInt(g.liters) + ' L</td><td>' + fmtInt(g.special) + '</td></tr>';
    }).join('');
    if (!rep.engineers.length) engRows = '<tr><td colspan="5" class="cl-empty">기간 내 방문 실적이 없습니다.</td></tr>';
    engRows += '<tr class="tot"><td class="l">합계 (기사 ' + rep.engTotals.count + '명)</td><td>' + fmtInt(rep.engTotals.visits) + '</td><td>' + fmtInt(rep.engTotals.sites) + '</td><td class="r">' + fmtInt(rep.engTotals.liters) + ' L</td><td>' + fmtInt(rep.engTotals.special) + '</td></tr>';
    if (rep.engineers.length > 5) engRows += '<tr><td colspan="5" class="cl-empty" style="padding:3px 0 4px">… 외 ' + (rep.engineers.length - 5) + '명 (엑셀 「기사별_집계」 참조)</td></tr>';

    var acts = rep.actions.slice(0, 5).map(function (a) {
      var cls = (a.pri <= 2) ? '' : (a.pri <= 4 ? 'amber' : 'gray');
      return '<li><span class="tagk ' + cls + '">' + esc(a.kind) + '</span><b>' + esc(a.site) + '</b><span>' + esc(a.text) + '</span><small>· ' + esc(a.engineer) + ' · ' + esc(a.date) + '</small></li>';
    }).join('');
    if (rep.actions.length > 5) acts += '<li><span class="tagk gray">…</span><span>외 ' + (rep.actions.length - 5) + '건 — 엑셀 「결재용_요약」 즉시 조치 표에 최대 15행까지 정리</span></li>';
    if (!acts) acts = '<li style="padding:6px 0"><span class="tagk gray">이상 없음</span><span>즉시 조치·보고 사항이 없습니다.</span></li>';

    return '' +
      '<div class="m-head"><b>📊 업무 마감 보고</b><span>담당 · 부장 · 이사 결재용 엑셀 (.xlsx)</span><span class="sp"></span><button type="button" class="x" data-close-modal aria-label="닫기">✕</button></div>' +
      '<div class="m-body">' +
        '<div class="cl-tabs" role="tablist" aria-label="보고 기간">' + tabs + '</div>' +
        '<div class="cl-daterow">' +
          '<label class="f">기준 날짜<input id="clDate" class="ctl" type="date" value="' + esc(rep.period.base) + '"></label>' +
          '<div class="cl-period"><span class="cl-plab">보고 기간 · ' + esc(rep.modeLabel) + '</span><b id="clPeriod">' + esc(rep.period.label) + '</b><small id="clPeriodSub">' + esc(rep.period.sub) + '</small></div>' +
        '</div>' +
        '<div class="cl-sum">' +
          '<div class="cl-k"><span>기간 내 방문</span><b>' + fmtInt(rep.visitCount) + '</b><i>건</i></div>' +
          '<div class="cl-k"><span>증류수 보충</span><b>' + fmtInt(rep.totalLiters) + '</b><i>L</i></div>' +
          '<div class="cl-k' + (rep.issueTotal ? ' warn' : '') + '"><span>충전플러그 이상</span><b>' + fmtInt(rep.issueTotal) + '</b><i>건</i></div>' +
          '<div class="cl-k' + (rep.inspections.due.length ? ' warn' : '') + '"><span>정기검사 임박/초과</span><b>' + fmtInt(rep.inspections.due.length) + '</b><i>대</i></div>' +
        '</div>' +
        '<div class="cl-card">' +
          '<div class="cl-ch">기사별 실적 요약<small>운용 장비 ' + fmtInt(rep.fleet.active) + '대 (전동 ' + fmtInt(rep.fleet.elec) + ' · 엔진 ' + fmtInt(rep.fleet.eng) + ') · 업체 ' + fmtInt(rep.companyCount) + '곳</small></div>' +
          '<table class="cl-tbl"><thead><tr><th>기사명</th><th>방문 건수</th><th>방문 업체 수</th><th>보충(L)</th><th>특이사항</th></tr></thead><tbody>' + engRows + '</tbody></table>' +
        '</div>' +
        '<div class="cl-card">' +
          '<div class="cl-ch">즉시 조치 · 보고 사항<small>' + fmtInt(rep.actions.length) + '건</small></div>' +
          '<ul class="cl-acts">' + acts + '</ul>' +
        '</div>' +
        '<div class="cl-sheets">엑셀 구성 <b>결재용_요약</b>(담당·부장·이사 결재란) <b>방문_상세</b> <b>기사별_집계</b> <b>업체별_집계</b><span class="cl-footinfo">A4 인쇄 설정 포함</span></div>' +
      '</div>' +
      '<div class="m-foot">' +
        '<button type="button" class="btn btn-ghost" data-close-modal>닫기</button>' +
        '<button type="button" class="btn btn-out" id="clCsv" title="방문 상세를 UTF-8 BOM CSV로 보조 저장">CSV 보조</button>' +
        '<button type="button" class="btn btn-green" id="clXlsx">📥 결재용 엑셀(.xlsx) 다운로드</button>' +
      '</div>';
  }

  var CURRENT = null;

  function syncFromApp() {
    var S = global.FORKCARE_OFFICE && global.FORKCARE_OFFICE.getState ? global.FORKCARE_OFFICE.getState() : null;
    if (!S) return null;
    return S;
  }

  function renderModal(md) {
    if (!md || md.type !== 'closing') return;
    CURRENT = { mode: MODES.indexOf(md.mode) >= 0 ? md.mode : 'day', date: md.date || todayStr() };
    var S = syncFromApp();
    if (!S) return;
    var rep = computeReport(S, CURRENT.mode, CURRENT.date);
    var modal = document.getElementById('modal');
    if (!modal) return;
    modal.className = 'modal cl panel';
    modal.innerHTML = modalHtml(rep);
  }

  function open(mode, date) {
    var S = syncFromApp();
    if (!S) return;
    var m = MODES.indexOf(mode) >= 0 ? mode : 'day';
    var d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : todayStr();
    S.ui.modal = { type: 'closing', mode: m, date: d };
    var wrap = document.getElementById('modalWrap');
    if (wrap) wrap.classList.remove('hidden');
    renderModal(S.ui.modal);
  }

  function patchModal(patch) {
    var S = syncFromApp();
    if (!S || !S.ui.modal || S.ui.modal.type !== 'closing') return;
    if (patch.mode && MODES.indexOf(patch.mode) >= 0) S.ui.modal.mode = patch.mode;
    if (patch.date && /^\d{4}-\d{2}-\d{2}$/.test(patch.date)) S.ui.modal.date = patch.date;
    renderModal(S.ui.modal);
  }

  function downloadXlsx() {
    var S = syncFromApp();
    if (!S || !S.ui.modal || S.ui.modal.type !== 'closing') return;
    var rep = computeReport(S, S.ui.modal.mode, S.ui.modal.date);
    var wb = buildWorkbook(rep);
    downloadBytes(wb.filename, wb.bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    if (global.FORKCARE_OFFICE && global.FORKCARE_OFFICE.toast) {
      global.FORKCARE_OFFICE.toast('결재용 엑셀 저장 · ' + wb.filename + ' (4시트 · ' + fmtInt(rep.visitCount) + '건)');
    }
    return wb.filename;
  }

  function downloadCsv() {
    var S = syncFromApp();
    if (!S || !S.ui.modal || S.ui.modal.type !== 'closing') return;
    var rep = computeReport(S, S.ui.modal.mode, S.ui.modal.date);
    var filename = '리프트체크_업무마감_' + rep.modeLabel + '_' + rep.period.base + '.csv';
    downloadText(filename, '\ufeff' + buildCsv(rep), 'text/csv;charset=utf-8');
    if (global.FORKCARE_OFFICE && global.FORKCARE_OFFICE.toast) {
      global.FORKCARE_OFFICE.toast('CSV 보조 저장 · ' + filename + ' (방문 ' + rep.visitCount + '건 · UTF-8 BOM)');
    }
    return filename;
  }

  /* ───────────────────────── 디젤 정기검사 대장 (단일 시트 · A4 가로 결재형) ───────────────────────── */
  var DIESEL_SOON_DAYS = 30;
  var DIESEL_SHEET = '디젤_정기검사_대장';
  function dieselInspectState(eq, today) {
    var iso = eq && eq.inspectDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return { dday: null, status: 'none', badge: '미입력', label: '미입력' };
    var dd = Math.round((parseYmd(iso) - parseYmd(today || todayStr())) / 86400000);
    if (dd < 0) return { dday: dd, status: 'overdue', badge: '초과', label: (-dd) + '일 초과' };
    if (dd <= DIESEL_SOON_DAYS) return { dday: dd, status: 'soon', badge: '임박', label: 'D-' + dd };
    return { dday: dd, status: 'ok', badge: '여유', label: 'D-' + dd };
  }
  function collectDiesel(S, today) {
    var t = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? today : todayStr();
    var eqs = (S.eqs || []).filter(function (e) {
      return e.status === 'active' && e.site && e.site.active && !e.site.isArchive && e.kind === '엔진';
    });
    var stats = { total: eqs.length, overdue: 0, soon: 0, ok: 0, none: 0 };
    var rows = eqs.map(function (e) {
      var st = dieselInspectState(e, t);
      stats[st.status]++;
      return {
        eq: e, site: e.site, siteName: e.site ? e.site.name : '–',
        region: e.site ? (e.site.regLabel || e.site.region || '–') : '–',
        machine: machineName(e), serial: machineId(e), plateNo: e.plateNo || '', inspectDate: e.inspectDate || '',
        hourMeter: e.hourMeter, tech: e.tech || '–', dday: st.dday, status: st.status, badge: st.badge, label: st.label
      };
    });
    var order = { overdue: 0, soon: 1, ok: 2, none: 3 };
    rows.sort(function (a, b) {
      return (order[a.status] - order[b.status])
        || ((a.dday == null ? 9e9 : a.dday) - (b.dday == null ? 9e9 : b.dday))
        || String(a.siteName).localeCompare(String(b.siteName), 'ko')
        || String(a.machine).localeCompare(String(b.machine), 'ko');
    });
    return { rows: rows, stats: stats, today: t };
  }
  function buildDieselWorkbook(data) {
    var st = new Styles();
    function X(v, spec) { return { v: v, s: st.xf(spec) }; }
    function strip(spec, on) {
      if (!on) return spec;
      var o = {}; for (var k in spec) o[k] = spec[k];
      o.fill = PALETTE.stripe;
      return o;
    }
    function addRow(sh, ht, cells) { sh.rows.push({ ht: ht, cells: cells || [] }); return sh.rows.length; }
    function merge(sh, ref) { if (sh.merges.indexOf(ref) < 0) sh.merges.push(ref); }

    var S = {
      title: { size: 18, bold: true, color: PALETTE.navyD, h: 'left', v: 'center' },
      info: { size: 10.5, bold: true, color: PALETTE.ink2, h: 'left', v: 'center', wrap: true },
      infoSub: { size: 9.5, color: PALETTE.sub, h: 'left', v: 'center' },
      apprHead: { size: 11, bold: true, color: PALETTE.white, fill: PALETTE.navy, border: 'medium', h: 'center', v: 'center' },
      apprCell: { size: 10, color: PALETTE.ink, fill: PALETTE.white, border: 'medium', h: 'center', v: 'center' },
      brandNote: { size: 9.5, bold: true, color: PALETTE.coral, h: 'right', v: 'center' },
      band: { size: 11.5, bold: true, color: PALETTE.white, fill: PALETTE.band, h: 'left', v: 'center' },
      th: { size: 10, bold: true, color: PALETTE.white, fill: PALETTE.head, border: 'thin', h: 'center', v: 'center', wrap: true },
      td: { size: 10, color: PALETTE.ink, border: 'thin', h: 'left', v: 'center', wrap: true },
      tdB: { size: 10, bold: true, color: PALETTE.ink2, border: 'thin', h: 'left', v: 'center', wrap: true },
      tdC: { size: 10, color: PALETTE.ink, border: 'thin', h: 'center', v: 'center' },
      tdPlate: { size: 10, bold: true, color: PALETTE.ink2, border: 'thin', h: 'center', v: 'center' },
      tdHrs: { size: 10, color: PALETTE.ink, border: 'thin', h: 'right', v: 'center', num: '#,##0"hr"' },
      badgeRed: { size: 10, bold: true, color: PALETTE.red, fill: PALETTE.redSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      badgeAmber: { size: 10, bold: true, color: PALETTE.amber, fill: PALETTE.amberSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      badgeGreen: { size: 10, bold: true, color: PALETTE.green, fill: PALETTE.greenSoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      badgeGray: { size: 10, bold: true, color: PALETTE.mute, fill: PALETTE.graySoft, border: 'thin', h: 'center', v: 'center', wrap: true },
      totLabel: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'left', v: 'center' },
      totC: { size: 10, bold: true, color: PALETTE.navyD, fill: PALETTE.total, border: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' }, h: 'center', v: 'center' },
      empty: { size: 10, color: PALETTE.mute, border: 'thin', h: 'center', v: 'center' },
      foot: { size: 9, italic: true, color: PALETTE.mute, h: 'left', v: 'center' }
    };
    function badgeSpec(status) {
      return status === 'overdue' ? S.badgeRed : status === 'soon' ? S.badgeAmber : status === 'ok' ? S.badgeGreen : S.badgeGray;
    }

    var rows = data.rows || [], stats = data.stats || { total: 0, overdue: 0, soon: 0, ok: 0, none: 0 };
    var today = data.today || todayStr();
    var sh = new Sheet(DIESEL_SHEET, {
      cols: [5, 20, 14, 30, 14, 12, 11, 9, 11, 9], orientation: 'landscape', fitW: 1, fitH: 0,
      footer: '&L리프트체크 (LiftCheck) 디젤 정기검사 대장&R&P / &N'
    });

    /* 상단 제목 + 결재란(담당/부장/이사 3열 × 2행) */
    var r1 = addRow(sh, 36, [
      X('리프트체크 디젤 정기검사 대장', S.title), null, null, null, null, null, null,
      X('담당', S.apprHead), X('부장', S.apprHead), X('이사', S.apprHead)
    ]);
    merge(sh, 'A' + r1 + ':G' + r1);
    var r2 = addRow(sh, 44, [
      X('기준일 : ' + dayLabel(today) + '\n작성자 : ' + (data.author || '관리 사무실') + '   ·   출력일시 : ' + (data.generatedAt || nowStamp()), S.info), null, null, null, null, null, null,
      X('', S.apprCell), X('', S.apprCell), X('', S.apprCell)
    ]);
    merge(sh, 'A' + r2 + ':G' + r2);
    var r3 = addRow(sh, 18, [
      X('결재 순서 : 담당 → 부장 → 이사 (서명 · 날인)', S.infoSub), null, null, null, null, null,
      X('리프트체크 (LiftCheck)', S.brandNote), null, null, null
    ]);
    merge(sh, 'A' + r3 + ':F' + r3);
    merge(sh, 'G' + r3 + ':J' + r3);
    addRow(sh, 8, []);

    var rb = addRow(sh, 22, [
      X('디젤 정기검사 대상 : 총 ' + stats.total + '대  ·  검사 초과 ' + stats.overdue + '대  ·  30일 이내 임박 ' + stats.soon + '대  ·  여유 ' + stats.ok + '대  ·  미입력 ' + stats.none + '대', S.band),
      null, null, null, null, null, null, null, null, null
    ]);
    merge(sh, 'A' + rb + ':J' + rb);

    var heads = ['No', '업체명', '시·군·구', '호기 / 모델 · 차대번호', '번호판', '정기검사일', 'D-day', '상태', '가동시간(hr)', '담당'];
    var headerRow = addRow(sh, 26, heads.map(function (h) { return X(h, S.th); }));
    if (!rows.length) {
      var re = addRow(sh, 24, [X('운용 중인 디젤 장비가 없습니다.', S.empty), null, null, null, null, null, null, null, null, null]);
      merge(sh, 'A' + re + ':J' + re);
    }
    rows.forEach(function (r, i) {
      var on = i % 2 === 1;
      var bspec = badgeSpec(r.status);
      var machTxt = r.machine + (r.serial ? ' · ' + r.serial : '');
      var ddayTxt = r.status === 'none' ? '–' : r.label;
      var hrsCell = (r.hourMeter != null && isFinite(Number(r.hourMeter)))
        ? X(Number(r.hourMeter), strip(S.tdHrs, on))
        : X('–', strip(S.tdC, on));
      addRow(sh, Math.max(estimateHeight(machTxt, 30, 20), 21), [
        X(i + 1, strip(S.tdC, on)),
        X(r.siteName, strip(S.tdB, on)),
        X(r.region, strip(S.tdC, on)),
        X(machTxt, strip(S.td, on)),
        X(r.plateNo || '–', strip(S.tdPlate, on)),
        X(r.inspectDate || '–', strip(S.tdC, on)),
        X(ddayTxt, bspec),
        X(r.badge, bspec),
        hrsCell,
        X(r.tech, strip(S.tdC, on))
      ]);
    });
    var dataEnd = sh.rows.length;
    var rT = addRow(sh, 24, [
      X('합계 · 디젤 ' + stats.total + '대', S.totLabel), null, null, null,
      X('초과 ' + stats.overdue + '대', S.totC), X('임박 ' + stats.soon + '대', S.totC), X('여유 ' + stats.ok + '대', S.totC),
      X('미입력 ' + stats.none + '대', S.totC), X('–', S.totC), X('기준일 ' + today, S.totC)
    ]);
    merge(sh, 'A' + rT + ':D' + rT);
    var rf = addRow(sh, 20, [
      X('※ D-day는 기준일 기준 — 초과(D-day<0) · 임박(D-0~30) · 여유(D-31 이상) · 미입력(정기검사일 없음) · 리프트체크 (LiftCheck) 관리 사무실 PC 실서버 기록 자동 작성', S.foot),
      null, null, null, null, null, null, null, null, null
    ]);
    merge(sh, 'A' + rf + ':J' + rf);
    sh.freeze = 'A' + (headerRow + 1);
    if (rows.length) sh.autoFilter = 'A' + headerRow + ':J' + dataEnd;

    var bytes = buildXlsx([sh], st, { title: '리프트체크 디젤 정기검사 대장 (' + today + ')' });
    return { bytes: bytes, filename: '리프트체크_디젤정기검사대장_' + today + '.xlsx', sheetNames: [sh.name] };
  }
  function buildDieselLedger(S, today) {
    var data = collectDiesel(S, today);
    data.author = S.worker || '관리 사무실';
    data.generatedAt = nowStamp();
    var wb = buildDieselWorkbook(data);
    wb.rows = data.rows; wb.stats = data.stats; wb.today = data.today;
    return wb;
  }
  function downloadDieselLedger() {
    var S = syncFromApp();
    if (!S) return null;
    var wb = buildDieselLedger(S);
    downloadBytes(wb.filename, wb.bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    if (global.FORKCARE_OFFICE && global.FORKCARE_OFFICE.toast) {
      global.FORKCARE_OFFICE.toast('디젤 검사 대장 엑셀 저장 · ' + wb.filename + ' (' + fmtInt(wb.rows.length) + '대)');
    }
    return wb.filename;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tb = t.closest('#modal .cl-tabs button[data-cl-mode]');
    if (tb) { patchModal({ mode: tb.getAttribute('data-cl-mode') }); return; }
    if (t.closest('#clXlsx')) { downloadXlsx(); return; }
    if (t.closest('#clCsv')) { downloadCsv(); return; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.id === 'clDate') patchModal({ date: t.value || todayStr() });
  });

  global.LiftCheckClosing = {
    open: open,
    renderModal: renderModal,
    periodOf: periodOf,
    computeReport: computeReport,
    buildWorkbook: buildWorkbook,
    buildCsv: buildCsv,
    downloadXlsx: downloadXlsx,
    downloadCsv: downloadCsv,
    dieselInspectState: dieselInspectState,
    collectDiesel: collectDiesel,
    buildDieselLedger: buildDieselLedger,
    downloadDieselLedger: downloadDieselLedger
  };
})(window);
