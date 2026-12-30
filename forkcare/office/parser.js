/* parser.js — 리프트체크 (LiftCheck) 사무실 PC '한 칸 붙여넣기' 파서
 *
 * 사무실 엑셀처럼 한 칸에 섞여 있는 텍스트 (예: "23.10.18교환 FBRMA25-75B-450-141AE1001 V3.5")를
 * 교환일 메모 · 제조사 · 모델명 · 마스트 · 차대번호 · 옵션 태그 · 구분(전동/엔진) · 번호판/정기검사일로 나눈다.
 * 외부 의존 없는 순수 함수 모음. 브라우저(window.OfficeParser)와 Node(module.exports) 양쪽에서 동작.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.OfficeParser = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var MAKER_LIST = ['NYK', 'TOYOTA', 'TCM', '두산', '현대', '클라크'];

  function normSpaces(s) {
    return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function isoFrom(y, mo, d) {
    var yy = String(y);
    if (yy.length === 2) yy = '20' + yy;
    if (yy.length !== 4) return '';
    var mm = +mo, dd = +d;
    if (!(mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31)) return '';
    return yy + '-' + pad2(mm) + '-' + pad2(dd);
  }

  function pushTag(arr, t) {
    if (t && arr.indexOf(t) < 0) arr.push(t);
  }

  // 옵션 태그 사전 (정규화된 표기로 바꾼다)
  var TAG_RULES = [
    [/^s\/s$/i, function () { return 'S/S'; }],
    [/^f\/m$/i, function () { return 'F/M'; }],
    [/^덧발\s?(\d*)$/, function (t) { var m = t.match(/\d+/); return '덧발' + (m ? m[0] : ''); }],
    [/^(다운\s?트랜스|다운\s?tr)$/i, function () { return '다운트랜스'; }],
    [/^단상\s?충전기$/, function () { return '단상충전기'; }],
    [/^(로테이팅\s?포크|로테이팅|로테이션\s?포크)$/, function () { return '로테이팅포크'; }],
    [/^소화기$/, function () { return '소화기'; }],
    [/^도색$/, function () { return '도색'; }]
  ];

  function tagOf(tok) {
    for (var i = 0; i < TAG_RULES.length; i++) {
      if (TAG_RULES[i][0].test(tok)) return TAG_RULES[i][1](tok);
    }
    return null;
  }

  /* 모델명 앞부분으로 제조사와 구분(전동/엔진)을 추정한다. 모르면 null. */
  function detectMaker(model) {
    var m = String(model || '').toUpperCase().replace(/\s+/g, '');
    if (!m) return null;
    // NYK : FBRMA 계열 · FB25PN 계열
    if (/^(FBRMA|FB25PN|FBR\d{2}|FB\d{2}[A-Z]{2})/.test(m)) return { maker: 'NYK', kind: '전동' };
    // TCM : FB25-8 (전동) · FD25T (엔진)
    if (/^(FB\d{2}-\d|FD\d{2}T)/.test(m)) return { maker: 'TCM', kind: /^FD/.test(m) ? '엔진' : '전동' };
    // TOYOTA : 7FB15 · 7FBRS15 · 7FBR20 · 8FB25 (전동) / 7FD25 · 8FD25 · 7FD30 (엔진)
    if (/^\d+F[BD]R?S?\d/.test(m)) return { maker: 'TOYOTA', kind: m.indexOf('FD') >= 0 ? '엔진' : '전동' };
    // 두산
    if (/^B\d{2}X/.test(m)) return { maker: '두산', kind: '전동' };
    if (/^D\d{2}S/.test(m)) return { maker: '두산', kind: '엔진' };
    // 현대
    if (/^\d{2}BR/.test(m)) return { maker: '현대', kind: '전동' };
    if (/^\d{2}BF/.test(m)) return { maker: '현대', kind: '전동' };
    if (/^\d{2}D-/.test(m)) return { maker: '현대', kind: '엔진' };
    // 클라크
    if (/^(GEX|ECX|GTX)/.test(m)) return { maker: '클라크', kind: '전동' };
    if (/^C\d{2}$/.test(m)) return { maker: '클라크', kind: '엔진' };
    return null;
  }

  /* 한 줄 → 장비 1대 레코드 */
  function parseLine(input) {
    var raw = normSpaces(input);
    var out = {
      raw: raw,
      empty: !raw,
      memo: '',           // 교환일 메모 (예: "23.10.18 교환")
      exchangeDate: '',   // 정규화 날짜 YYYY-MM-DD
      maker: '미상',
      model: '',
      mast: '',           // 예: "2단 3M"
      serial: '',         // 차대번호 (없으면 '없음')
      hasSerial: true,
      tags: [],           // 옵션 태그 · 사양(V3.5 등)
      kind: '전동',
      kindConfident: false,
      plateNo: '',        // 엔진 번호판
      inspectDate: ''     // 엔진 정기검사일 YYYY-MM-DD
    };
    if (!raw) return out;

    var s = raw.replace(/[，、]/g, ',');
    var parens = [];
    s = s.replace(/[\(\[]([^\)\]]*)[\)\]]/g, function (_, inner) { parens.push(inner); return ' '; });
    var parenText = parens.join(' , ');

    // 1) 차대번호 없음 표시
    var noSerial = /차대\s?번호\s*(없음|미상|없)/.test(parenText);
    if (noSerial) {
      out.hasSerial = false;
      out.serial = '없음';
    }

    // 2) 맨 앞 날짜 + 교환 메모 : "23.10.18교환" / "2023-10-18 교환"
    var dm = s.match(/^\s*(\d{2,4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})\s*(교환|교체|교환일|교체일)?/);
    if (dm) {
      var iso = isoFrom(dm[1], dm[2], dm[3]);
      if (iso) {
        out.exchangeDate = iso;
        out.memo = dm[1] + '.' + pad2(dm[2]) + '.' + pad2(dm[3]) + ' ' + (dm[4] || '교환');
        s = s.slice(dm[0].length);
      }
    }

    // 3) 번호판 (엔진차)
    var pm = s.match(/번호판\s*[:：]?\s*([가-힣]{2}\s?\d{2}\s?[가-힣]\s?\d{4})/) || s.match(/([가-힣]{2}\d{2}[가-힣]\d{4})/);
    if (pm) {
      out.plateNo = pm[1].replace(/\s+/g, '');
      s = s.replace(pm[0], ' ');
    }

    // 4) 정기검사일
    var im = s.match(/(?:정기\s?검사일?|검사일?)\s*[:：]?\s*(\d{2,4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})/);
    if (im) {
      var iso2 = isoFrom(im[1], im[2], im[3]);
      if (iso2) { out.inspectDate = iso2; s = s.replace(im[0], ' '); }
    }

    // 5) 토큰 분류 (본문 + 괄호 안)
    var rawTokens = [];
    s.split(/[\s,]+/).forEach(function (t) { if (t) rawTokens.push(t); });
    parens.forEach(function (p) {
      p = p.replace(/차대\s?번호\s*(없음|미상|없)/g, ' ');
      p.split(/[\s,]+/).forEach(function (t) { if (t) rawTokens.push(t); });
    });

    var mastStage = '', mastM = '';
    var rest = [];
    rawTokens.forEach(function (tk) {
      var m;
      if ((m = tk.match(/^(\d)\s*단$/))) { mastStage = m[1] + '단'; return; }
      if ((m = tk.match(/^(\d+(?:\.\d+)?)\s*(?:M|m|미터)$/))) { mastM = m[1] + 'M'; return; }
      if (/^V\d+(?:\.\d+)?$/i.test(tk)) { pushTag(out.tags, tk.toUpperCase()); return; }
      var tg = tagOf(tk);
      if (tg) { pushTag(out.tags, tg); return; }
      rest.push(tk);
    });
    out.mast = [mastStage, mastM].filter(Boolean).join(' ');

    // 6) 모델명 / 차대번호 분리 (마지막 '-' 조각이 4자 이상 영숫자이고 숫자를 포함하면 차대번호)
    var ms = rest.join(' ').trim();
    if (!noSerial && ms.indexOf('-') >= 0) {
      var parts = ms.split('-');
      var last = parts[parts.length - 1];
      if (parts.length >= 2 && /^[0-9A-Za-z]{4,12}$/.test(last) && /\d/.test(last)) {
        out.serial = last;
        ms = parts.slice(0, -1).join('-');
      }
    }
    out.model = ms.replace(/\s+/g, ' ').trim();

    // 7) 제조사 · 구분
    var det = detectMaker(out.model);
    if (det) { out.maker = det.maker; out.kind = det.kind; out.kindConfident = true; }
    if (out.plateNo) { out.kind = '엔진'; out.kindConfident = true; }
    if (!out.kindConfident) {
      var up = out.model.toUpperCase();
      if (/^FD|\dFD/.test(up)) { out.kind = '엔진'; out.kindConfident = true; }
    }
    if (!out.kindConfident && (out.tags.indexOf('단상충전기') >= 0 || out.tags.indexOf('다운트랜스') >= 0)) {
      out.kind = '전동';
    }
    return out;
  }

  /* 여러 줄 텍스트 → 레코드 배열 (빈 줄 제외) */
  function parseBlock(text) {
    return String(text == null ? '' : text)
      .split(/\r?\n/)
      .map(function (l) { return l.trim(); })
      .filter(Boolean)
      .map(parseLine);
  }

  /* 주소 → 시·도 / 시·군·구 자동 분리 */
  var SIDO_LIST = [
    ['서울특별시', '서울'], ['서울시', '서울'], ['서울', '서울'],
    ['부산광역시', '부산'], ['부산', '부산'],
    ['대구광역시', '대구'], ['대구', '대구'],
    ['인천광역시', '인천'], ['인천', '인천'],
    ['광주광역시', '광주'], ['광주', '광주'],
    ['대전광역시', '대전'], ['대전', '대전'],
    ['울산광역시', '울산'], ['울산', '울산'],
    ['세종특별자치시', '세종'], ['세종', '세종'],
    ['경기도', '경기'], ['경기', '경기'],
    ['강원특별자치도', '강원'], ['강원도', '강원'], ['강원', '강원'],
    ['충청북도', '충북'], ['충북', '충북'],
    ['충청남도', '충남'], ['충남', '충남'],
    ['전북특별자치도', '전북'], ['전라북도', '전북'], ['전북', '전북'],
    ['전라남도', '전남'], ['전남', '전남'],
    ['경상북도', '경북'], ['경북', '경북'],
    ['경상남도', '경남'], ['경남', '경남'],
    ['제주특별자치도', '제주'], ['제주도', '제주'], ['제주', '제주']
  ].sort(function (a, b) { return b[0].length - a[0].length; });

  function parseRegion(address) {
    var a = normSpaces(address);
    var res = { sido: '', sigungu: '' };
    if (!a) return res;
    var rest = a;
    for (var i = 0; i < SIDO_LIST.length; i++) {
      if (a.indexOf(SIDO_LIST[i][0]) === 0) {
        res.sido = SIDO_LIST[i][1];
        rest = a.slice(SIDO_LIST[i][0].length).trim();
        break;
      }
    }
    var toks = rest.split(' ');
    for (var j = 0; j < toks.length && j < 2; j++) {
      var m = toks[j].match(/^(.+?(?:시|군|구))$/);
      if (m) { res.sigungu = m[1]; break; }
    }
    return res;
  }

  return {
    MAKER_LIST: MAKER_LIST,
    parseLine: parseLine,
    parseBlock: parseBlock,
    detectMaker: detectMaker,
    parseRegion: parseRegion
  };
});
