/* JAPAN SAUNA TRIP 2027 — 앱 로직
   DATA(장소·이동시간·통행료)와 CONFIG(날짜별 구성)는 build.ps1이 index.html에 합쳐 넣어요. */
(function () {
  'use strict';
  const P = {};
  DATA.places.forEach(p => { P[p.id] = p; });
  CONFIG.nodes.forEach(n => { P[n.id] = Object.assign({ cat: 'node' }, n, P[n.id] || {}); });
  const DAYS = CONFIG.days, KEY = 'jst2027.v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https?:\/\//.test(u || '') ? esc(u) : '';
  const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const toT = m => { m = Math.round(m); const h = Math.floor(m / 60); return String(h % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
  const yen = n => '¥' + Math.round(n).toLocaleString('ko-KR');
  const dur = m => m < 60 ? m + '분' : Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + m % 60 + '분' : '');

  /* ---------- 상태 ---------- */
  const fresh = () => {
    const s = { day: 1, ov: true, tab: 'schedule', pick: {}, zone: {}, dur: {}, start: {}, fx: CONFIG.fx, people: CONFIG.people.slice(), exp: [], gone: [], addr: {}, fMeal: 'all', fGenre: 'all', sGenre: 'all' };
    DAYS.forEach(d => { s.start[d.n] = d.start.at; d.blocks.forEach(b => { if (b.k === 'slot') s.pick[b.key] = b.def; if (b.k === 'zone') s.zone[b.key] = (b.def || []).slice(); }); });
    return s;
  };
  let S = fresh(), canSave = true;
  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!o) return;
      S = Object.assign(S, o, { pick: clean(Object.assign(S.pick, o.pick)), zone: cleanZ(Object.assign(S.zone, o.zone)), start: Object.assign(S.start, o.start) });
      S.exp = (Array.isArray(S.exp) ? S.exp : []).map(cleanExp).filter(Boolean); if (!Array.isArray(S.gone)) S.gone = [];
    } catch (e) { canSave = false; }
  }
  const slotOf = key => { for (const d of DAYS) for (const b of d.blocks) if (b.key === key) return { d, b }; return null; };
  function clean(pk) { for (const k in pk) { const s = slotOf(k); if (!s || s.b.k !== 'slot') delete pk[k]; else if (pk[k] !== 'none' && !s.b.opts.includes(pk[k])) pk[k] = s.b.def; } return pk; }
  function cleanZ(z) { for (const k in z) { const s = slotOf(k); if (!s || s.b.k !== 'zone' || !Array.isArray(z[k])) delete z[k]; else z[k] = z[k].filter(id => s.b.opts.includes(id)); } return z; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); canSave = true; } catch (e) { canSave = false; } }

  /* ---------- 이동시간 ---------- */
  const hav = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371; };
  const locOf = id => { const p = P[id]; return p && p.at ? p.at : id; };
  function leg(a, b, mode) {
    a = locOf(a); b = locOf(b);
    if (a === b) return { min: 0, km: 0, mode };
    const A = P[a], B = P[b];
    if (!A || !B || A.lat == null || B.lat == null) return { min: 15, km: null, mode, guess: true };
    if (mode === 'walk') { const km = hav(A, B) * 1.3; return { min: Math.max(2, Math.ceil(km / 4.5 * 60)), km, mode }; }
    const m = DATA.matrix[a + '>' + b];
    if (m) return { min: Math.max(5, Math.ceil(m[0] * CONFIG.traffic / 5) * 5), km: m[1], mode };
    const km = hav(A, B) * 1.35; return { min: Math.max(5, Math.ceil(km / 38 * 60 / 5) * 5), km, mode, guess: true };
  }

  /* ---------- 시간표 계산 ---------- */
  const stayOf = (key, p, b) => S.dur[key + '/' + p.id] || (b && b.dur != null ? b.dur : p.stayMin || 30);
  function compute(n, over) {
    const d = DAYS[n - 1], o = over || {}, rows = [];
    let t = toMin(S.start[n]), at = d.start.loc, drive = 0, km = 0, park = {};
    rows.push({ type: 'stop', b: d.start, p: P[at], start: t, end: t, head: true, warn: [], info: [] });
    const go = (id, b, p) => {
      const L = leg(at, id, b.walk ? 'walk' : 'car');
      if (L.min) { rows.push(Object.assign({ type: 'leg', from: at, to: id }, L)); t += L.min; if (L.mode === 'car') { drive += L.min; km += L.km || 0; } }
      at = id;
      const r = { type: 'stop', b, p, warn: [], info: [], arrive: t };
      const want = toMin(b.at);
      if (want != null) {
        if (t > want) { const late = t - want; r.late = late; if (b.hard) r.warn.push('예약 시각보다 ' + late + '분 늦어요'); else if (late >= 10) r.info.push('계획 ' + b.at + '보다 ' + late + '분 늦게 시작'); }
        else { r.slack = want - t; t = want; }
      }
      const op = toMin(p.open), lo = toMin(p.lo), cl = toMin(p.close);
      if (op != null && t < op) { r.wait = op - t; r.info.push(p.open + ' 개점까지 ' + (op - t) + '분 대기'); t = op; }
      if (lo != null && t > lo) r.warn.push('마지막 주문·입장 ' + p.lo + '을 넘겨요');
      else if (cl != null && t >= cl) r.warn.push('영업 종료 ' + p.close + ' 이후예요');
      r.start = t; t += stayOf(b.key || b.id, p, b); r.end = t;
      if (cl != null && t > cl && !r.warn.length && !b.hard) r.info.push(p.close + ' 종료 · 머무는 시간이 줄어요');
      if (b.until) { const u = toMin(b.until); if (t < u) { r.slack2 = u - t; r.end = t = u; } else if (t > u) r.warn.push(b.until + ' 집결보다 ' + (t - u) + '분 늦어요'); }
      if (b.limit && r.end > toMin(b.limit)) r.warn.push(b.limitText || (b.limit + '을 넘겨요'));
      if (b.deadline) { r.margin = toMin(b.deadline) - r.start; if (r.margin < 0) r.warn.push(b.deadline + ' 마감보다 ' + (-r.margin) + '분 늦어요'); }
      rows.push(r); park[id] = [r.start, r.end];
      return r;
    };
    d.blocks.forEach(b => {
      if (b.k === 'slot') { const id = b.key in o ? o[b.key] : S.pick[b.key]; if (id && id !== 'none' && P[id]) go(id, b, P[id]); else rows.push({ type: 'empty', b, start: t }); }
      else if (b.k === 'zone') { const ids = b.key in o ? o[b.key] : (S.zone[b.key] || []); b.opts.filter(i => ids.includes(i)).forEach(id => go(id, b, P[id])); rows.push({ type: 'zone', b, start: t, n: ids.length }); }
      else if (b.k === 'free') { const u = toMin(b.until); rows.push({ type: 'free', b, start: t, end: u }); if (u != null && u > t) t = u; if (b.endLoc) at = b.endLoc; }
      else go(b.id, b, P[b.id]);
    });
    return { rows, drive, km, park, end: t };
  }
  const bad = c => c.rows.reduce((a, r) => a + (r.warn ? r.warn.length : 0), 0);
  function impact(key, id) {
    const s = slotOf(key); if (!s) return '';
    const o = {}; o[key] = s.b.k === 'zone' ? Array.from(new Set((S.zone[key] || []).concat(id))) : id;
    const c = compute(s.d.n, o), i = c.rows.findIndex(r => r.type === 'stop' && r.b === s.b && r.p.id === id); if (i < 0) return '';
    const me = c.rows[i], next = c.rows.slice(i + 1).find(r => r.type === 'stop' && (r.b.hard || r.b.anchor || r.b.deadline || r.b.until));
    const w = me.warn.concat(next ? next.warn : []);
    const l = c.rows[i - 1] && c.rows[i - 1].type === 'leg' ? c.rows[i - 1] : null;
    let h = '<div class="impact' + (w.length ? ' bad' : '') + '">' + ic(w.length ? 'alert' : 'clock') + '<span><b>' + toT(me.start) + ' 시작</b>' + (l ? ' · ' + (l.mode === 'walk' ? '도보 ' : '이동 ') + l.min + '분' : '');
    if (next && !w.length) h += ' · ' + esc(next.b.short || next.p.ko) + (next.slack > 0 ? '까지 여유 ' + next.slack + '분' : ' ' + toT(next.start));
    if (w.length) h += '<br>' + w.map(esc).join(', ');
    return h + '</span></div>';
  }

  /* ---------- 아이콘 ---------- */
  const IC = {
    schedule: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4', sauna: 'M7 3c-2 3 2 4 0 7M12 3c-2 3 2 4 0 7M17 3c-2 3 2 4 0 7M4 14h16M6 14l1 6h10l1-6', food: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 3c-2 1-3 4-3 7h3zm0 7v11',
    spot: 'M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 11.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', stay: 'M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6M7 12.500a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600z', drive: 'M4 16v-4l2-5h12l2 5v4zM4 16v3M20 16v3M4 12h16M7.500 14h1M15.500 14h1', budget: 'M4 7h15v12H4zM4 7l11-3v3M15 13h4',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', alert: 'M12 4l9 16H3zM12 10v4M12 17v.5', walk: 'M13 5.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM10 21l2-6-2-3 1-5 3 3 3 1M12 15l3 6M8 12l3-5', ext: 'M8 16L18 6M10 6h8v8', x: 'M6 6l12 12M18 6L6 18', park: 'M5 4h14v16H5zM10 16V8h3a2.500 2.500 0 0 1 0 5h-3', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', check: 'M5 12l5 5 9-10'
  };
  const ic = n => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (IC[n] || IC.spot) + '"/></svg>';

  /* ---------- 링크 ---------- */
  const q = id => { const p = P[id]; if (!p) return ''; if (S.addr[id]) return S.addr[id]; return p.mapq || [p.ja || p.ko, p.address].filter(Boolean).join(' '); };
  const mapUrl = id => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q(id));
  const dirUrl = (to, from, mode, via) => 'https://www.google.com/maps/dir/?api=1&travelmode=' + (mode === 'walk' ? 'walking' : 'driving') + (from ? '&origin=' + encodeURIComponent(q(from)) : '') + '&destination=' + encodeURIComponent(q(to)) + (via && via.length ? '&waypoints=' + encodeURIComponent(via.map(q).join('|')) : '');
  const ext = (u, t, c) => u ? '<a class="' + (c || 'btn') + '" href="' + esc(u) + '" target="_blank" rel="noopener">' + t + ic('ext') + '</a>' : '';

  /* ---------- 공통 조각 ---------- */
  const PH = DATA.photos;
  function cover(p, big) {
    const ph = PH[p.photo || p.id];
    if (ph) return '<figure class="cover"><img src="img/' + esc(ph.img) + '" alt="' + esc(ph.alt || p.ko) + '" loading="lazy" width="800" height="600">' + (ph.note ? '<span class="pn">사진: ' + esc(ph.note) + '</span>' : '') + (big ? '<figcaption><a href="' + safeUrl(ph.page) + '" target="_blank" rel="noopener">사진 ' + esc(ph.author) + ' / ' + esc(ph.license) + '</a></figcaption>' : '') + '</figure>';
    return '<div class="cover type g-' + esc(CONFIG.genreTone[p.genre] || 'a') + '" aria-hidden="true"><span lang="ja">' + esc(CONFIG.mark[p.id] || (p.ja || p.ko).split(/[ 　]/)[0]) + '</span><i>' + esc(p.genre || '') + '</i></div>';
  }
  const STAT = { pick: ['추천', 'pick'], ok: ['후보', ''], cond: ['조건부', 'cond'], hold: ['보류', 'hold'], drop: ['제외', 'hold'] };
  const VER = { full: '공식 자료로 확인', partial: '일부만 확인', none: '확인 못 함' };
  const rate = p => (p.ratings || []).filter(r => r.score).map(r => '<span class="rate">' + esc(r.src) + ' <b>' + Number(r.score).toFixed(String(r.score).split('.')[1] && String(r.score).split('.')[1].length > 1 ? 2 : 1) + '</b>' + (r.n ? ' (' + Number(r.n).toLocaleString() + '건)' : '') + '</span>').join('');
  const budget = p => p.budget && p.budget[0] != null ? yen(p.budget[0]) + (p.budget[1] && p.budget[1] !== p.budget[0] ? '–' + Math.round(p.budget[1]).toLocaleString() : '') : '가격 미확인';
  const menuRows = (p, n) => (p.menu || []).slice(0, n || 99).map(m => '<li><span>' + esc(m.ko) + (!n && m.ja ? ' <small lang="ja">' + esc(m.ja) + '</small>' : '') + (!n && m.note ? '<em>' + esc(m.note) + '</em>' : '') + '</span><b>' + (m.price ? yen(m.price) : '–') + '</b></li>').join('');
  function keyFor(p, n) {
    for (const b of DAYS[n - 1].blocks) if (b.opts && b.opts.includes(p.id) && (b.k === 'slot' || b.k === 'zone')) return b;
    return null;
  }
  const picked = (b, id) => b && (b.k === 'slot' ? S.pick[b.key] === id : (S.zone[b.key] || []).includes(id));
  function pickBtn(b, id) {
    if (!b) return '';
    const on = picked(b, id);
    return '<button class="btn pickb' + (on ? ' on' : '') + '" data-act="pick" data-key="' + b.key + '" data-id="' + id + '" aria-pressed="' + on + '">' + (on ? ic('check') + '일정에 있음' : '일정에 넣기') + '</button>';
  }
  function card(p, b) {
    const st = STAT[p.status] || STAT.ok;
    return '<article class="card' + (picked(b, p.id) ? ' sel' : '') + '"><button class="cardmain" data-act="open" data-id="' + p.id + '" aria-label="' + esc(p.ko) + ' 자세히 보기">' + cover(p) +
      '<div class="cb"><div class="cmeta"><span class="tag ' + st[1] + '">' + st[0] + '</span><span>' + esc(p.area) + ' · ' + esc(p.genre) + '</span></div><h3>' + esc(p.ko) + '</h3><p class="ja" lang="ja">' + esc(p.ja) + '</p><p class="tl">' + esc(p.tagline) + '</p>' +
      (p.menu && p.menu.length ? '<ul class="menu mini">' + menuRows(p, 3) + '</ul>' : '') +
      '<dl class="kv"><div><dt>' + (p.cat === 'food' ? '1인' : '예산') + '</dt><dd>' + budget(p) + '</dd></div><div><dt>영업</dt><dd>' + esc(p.hours || '미확인') + '</dd></div></dl>' +
      (rate(p) ? '<div class="rates">' + rate(p) + '</div>' : '') + (p.caution ? '<p class="cau">' + ic('alert') + '<span>' + esc(p.caution) + '</span></p>' : '') + '</div></button>' +
      (b ? '<div class="cf">' + impact(b.key, p.id) + pickBtn(b, p.id) + '</div>' : '') + '</article>';
  }
  const chips = (act, cur, list) => '<div class="chips" role="group">' + list.map(x => '<button data-act="' + act + '" data-v="' + esc(x[0]) + '" aria-pressed="' + (cur === x[0]) + '">' + esc(x[1]) + '</button>').join('') + '</div>';
  const dayTabs = all => '<div class="days' + (all ? ' six' : '') + '" role="group" aria-label="날짜">' + (all ? '<button data-act="day" data-v="0" aria-pressed="' + S.ov + '"><small>5일</small><b class="al">전체</b><span>한눈에</span></button>' : '') + DAYS.map(d => '<button data-act="day" data-v="' + d.n + '" aria-pressed="' + (S.day === d.n && !(all && S.ov)) + '"><small>' + d.wd + '</small><b>' + d.date.slice(8) + '</b><span>' + esc(d.tab).replace('·', '·<wbr>') + '</span></button>').join('') + '</div>';
  const rank = { pick: 0, ok: 1, cond: 2, hold: 3, drop: 4 };
  const byRank = (a, b) => (rank[a.status] || 0) - (rank[b.status] || 0);

  /* ---------- 날씨 ---------- */
  const WX = {};
  const sky = c => c === 0 ? '☀️ 맑음' : c <= 2 ? '🌤️ 대체로 맑음' : c === 3 ? '☁️ 흐림' : c <= 48 ? '🌫️ 안개' : c <= 57 ? '🌦️ 이슬비' : c <= 67 ? '🌧️ 비' : c <= 77 ? '🌨️ 눈' : c <= 82 ? '🌧️ 소나기' : c <= 86 ? '🌨️ 소낙눈' : '⛈️ 뇌우';
  function weather(d) {
    return '<div class="wx">' + d.wx.map((w, i) => {
      const f = WX[d.n + '.' + i]; let warn = '';
      if (f) warn = w.warn === 'wind' && f.gust >= 17 ? '강풍 주의' : w.warn === 'ice' && f.snow > 0 ? '눈 · 노면 확인' : w.warn === 'ice' && f.lo <= 0 ? '결빙 주의' : '';
      return '<div><span>' + esc(w.ko) + '</span><b>' + (f ? f.hi + '° / ' + f.lo + '°' : w.avg) + '</b><small>' + (f ? sky(f.code) + (f.rain == null ? '' : ' ' + f.rain + '%') : '예년 평균 · 비나 눈 ' + w.wet) + '</small>' + (warn ? '<em>' + warn + '</em>' : '') + '</div>';
    }).join('') + '<a href="' + d.jma + '" target="_blank" rel="noopener">기상청 예보' + ic('ext') + '</a></div>';
  }
  function loadWx() {
    const D = 864e5, jst = t => new Date(t + 9 * 36e5).toISOString().slice(0, 10), now = Date.now(), lim = jst(now + 15 * D), end = lim < '2027-01-20' ? lim : '2027-01-20';
    if (end < '2027-01-16' || jst(now) > '2027-01-31') return;
    const L = []; DAYS.forEach(d => d.wx.forEach((w, i) => L.push({ k: d.n + '.' + i, date: d.date, w })));
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + L.map(x => x.w.p[0]).join(',') + '&longitude=' + L.map(x => x.w.p[1]).join(',') + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,snowfall_sum,wind_gusts_10m_max&wind_speed_unit=ms&timezone=Asia%2FTokyo&start_date=2027-01-16&end_date=' + end)
      .then(r => { if (!r.ok) throw 0; return r.json(); }).then(res => {
        L.forEach((x, i) => { if (!res[i] || !res[i].daily) return; const v = res[i].daily, k = v.time.indexOf(x.date); if (k < 0 || v.temperature_2m_max[k] == null || v.weather_code[k] == null) return; WX[x.k] = { hi: Math.round(v.temperature_2m_max[k]), lo: Math.round(v.temperature_2m_min[k]), code: v.weather_code[k], rain: v.precipitation_probability_max[k], snow: v.snowfall_sum[k], gust: v.wind_gusts_10m_max[k] }; });
        if (S.tab === 'schedule') render();
      }).catch(() => { });
  }

  /* ---------- 선택에 따라 바뀌는 지도 ---------- */
  const px = p => [55 + (p.lon - 138.7274) * 390, 50 + (35.79 - p.lat) * 478.8];
  function routeMap(c) {
    const pts = []; c.rows.forEach(r => { if (r.type !== 'stop' || !r.p || r.p.lat == null) return; const l = P[locOf(r.p.id)], last = pts[pts.length - 1]; if (last && last.id === l.id) return; pts.push({ id: l.id, ko: r.p.ko, xy: px(l), b: r.b }); });
    if (pts.length < 2) return '';
    const xs = pts.map(p => p.xy[0]), ys = pts.map(p => p.xy[1]); let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let w = Math.max(x1 - x0, 90) * 1.25, h = w * 0.62; if ((y1 - y0) * 1.35 > h) { h = (y1 - y0) * 1.35; w = h / 0.62; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = w / 360, vb = [cx - w / 2, cy - h / 2, w, h].map(v => v.toFixed(1)).join(' ');
    const gr = []; pts.forEach((p, i) => { const g = gr.find(u => Math.hypot(u.x - p.xy[0], u.y - p.xy[1]) < 17 * k); if (g) g.n.push(i + 1); else gr.push({ x: p.xy[0], y: p.xy[1], n: [i + 1], b: p.b }); });
    const dots = gr.map(g => { const t = g.n.join('·'), bw = (g.n.length > 1 ? 9 + t.length * 5.4 : 19) * k, bh = 19 * k; return '<g><rect x="' + (g.x - bw / 2).toFixed(1) + '" y="' + (g.y - bh / 2).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="' + (bh / 2).toFixed(1) + '" class="' + (g.b.k === 'slot' || g.b.k === 'zone' ? 'opt' : 'fix') + '"/><text x="' + g.x.toFixed(1) + '" y="' + (g.y + 3.8 * k).toFixed(1) + '" font-size="' + (10.5 * k).toFixed(2) + '">' + t + '</text></g>'; }).join('');
    return '<figure class="rmap"><svg viewBox="' + vb + '" role="img" aria-label="' + esc('오늘 동선: ' + pts.map(p => p.ko).join(', ')) + '">' + '<g class="sea">' + CONFIG.sea.map(s => '<path d="' + s + '"/>').join('') + '</g><polyline points="' + pts.map(p => p.xy.map(v => v.toFixed(1)).join(',')).join(' ') + '" stroke-width="' + (2.600 * k).toFixed(2) + '"/>' + dots + '</svg><figcaption>' + pts.map((p, i) => '<span><b>' + (i + 1) + '</b>' + esc(p.ko) + '</span>').join('') + '</figcaption></figure>';
  }

  /* ---------- 화면: 전체 일정 ---------- */
  const DC = ['#2F7D9A', '#3E7E5E', '#A87412', '#B0483F', '#6B5C8C'];
  const OVL = [['narita', '나리타', -14, -14, 'end'], ['shibuya-saunas', '시부야·고탄다', -14, 0, 'end'], ['saunahouse', '가와사키', -14, 12, 'end'], ['omo5', '요코하마', -14, 18, 'end'], ['boso', '기미쓰', 16, 2, 'start'], ['satoyama-terrace', '훗쓰', 16, 20, 'start'], ['noma', '고텐바', 16, 14, 'start'], ['thermal-climb', '스소노', 4, 36, 'middle'], ['cycl', '야마나카코', 0, -18, 'middle']];
  function allMap(cs) {
    const lines = cs.map((c, i) => { const pts = []; c.rows.forEach(r => { if (r.type !== 'stop' || !r.p || r.p.lat == null) return; const s = px(P[locOf(r.p.id)]).map(v => v.toFixed(1)).join(','); if (pts[pts.length - 1] !== s) pts.push(s); }); return '<polyline points="' + pts.join(' ') + '" style="stroke:' + DC[i] + '"/>'; }).join('');
    const dots = OVL.map(o => { const p = P[o[0]]; if (!p || p.lat == null) return ''; const a = px(p), sa = p.cat === 'sauna'; return '<circle cx="' + a[0].toFixed(1) + '" cy="' + a[1].toFixed(1) + '" r="8" class="' + (sa ? 'sa' : 'ot') + '"/><text x="' + (a[0] + o[2]).toFixed(1) + '" y="' + (a[1] + o[3] + 8).toFixed(1) + '" style="text-anchor:' + o[4] + '">' + o[1] + '</text>'; }).join('');
    return '<figure class="rmap all"><svg viewBox="0 0 760 440" role="img" aria-label="5일 전체 동선: 나리타, 보소, 스소노, 고텐바, 야마나카코, 요코하마, 가와사키, 도쿄, 나리타"><g class="sea">' + CONFIG.sea.map(s => '<path d="' + s + '"/>').join('') + '</g>' + lines + dots + '</svg><figcaption>' + DAYS.map((d, i) => '<span><i style="background:' + DC[i] + '"></i>' + d.date.slice(8) + '일</span>').join('') + '<span><i class="rd"></i>사우나</span></figcaption></figure>';
  }
  function ovRow(r) {
    if (r.type === 'free') return '<li class="ovf"><i>오후</i><div><b>' + esc(r.b.label) + '</b><small>' + esc(r.b.sub) + '</small></div></li>';
    if (r.type === 'empty') return /lunch|dinner/.test(r.b.key) ? '<li><button data-act="slot" data-key="' + r.b.key + '"><i>' + toT(r.start) + '</i><span><small>' + esc(r.b.label) + '</small><b>정하지 않음</b></span></button></li>' : '';
    if (r.type !== 'stop' || r.head) return '';
    const b = r.b, p = r.p, sa = p.cat === 'sauna', stay = b.k === 'stay';
    if (!(sa || stay || b.deadline || p.id === 'shibuya-sky' || b.k === 'zone' || (b.k === 'slot' && !/mart/.test(b.key)))) return '';
    const ph = PH[p.photo || p.id], open = p.cat && p.cat !== 'node', tag = open ? 'button' : 'div';
    return '<li' + (sa ? ' class="sa"' : '') + '><' + tag + (open ? ' data-act="open" data-id="' + p.id + '"' : '') + '><i>' + esc(b.tl || toT(r.start)) + '</i><span><small>' + (sa ? '오늘의 사우나' : stay ? '숙소' : b.k === 'zone' ? esc(p.genre || '들르는 곳') : esc(b.label)) + '</small><b>' + esc(p.ko) + '</b>' + (p.tagline ? '<em>' + esc(p.tagline) + '</em>' : '') + '</span>' + (ph ? '<img src="img/' + ph.img + '" alt="" loading="lazy" width="76" height="76">' : '') + '</' + tag + '></li>';
  }
  const credit = ph => '<a class="cr" href="' + safeUrl(ph.page) + '" target="_blank" rel="noopener">사진 ' + esc(ph.author) + ' / ' + esc(ph.license) + '</a>';
  function vAll() {
    const cs = DAYS.map(d => compute(d.n)), ph = PH.hero, km = cs.reduce((a, c) => a + c.km, 0), dr = cs.reduce((a, c) => a + c.drive, 0);
    let h = '<section class="cov"><img src="img/' + ph.img + '" alt="' + esc(ph.alt) + '"><div class="cin"><p class="eye">KANTO · WINTER ROAD TRIP</p><h1>Japan<br>Sauna Trip <i>2027</i></h1><p class="sub">보소반도의 숲속 사우나에서 후지산 기슭, 요코하마 항구, 그리고 도쿄 한복판까지. 네 명이 한 차로 달리는 닷새예요.</p><div class="met"><div><b>01.16 — 01.20</b>토요일부터 수요일</div><div><b>5 Saunas</b>숲 · 산 · 호수 · 도시</div><div><b>4 People</b>렌터카 한 대</div><div><b>4 Nights</b>보소 · 고텐바 · 요코하마 · 고탄다</div></div></div>' + credit(ph) + '</section>';
    h += dayTabs(true) + '<header class="vh ovt"><h1>하루에 한 번, 다른 풍경 속에서 땀을 흘려요</h1><p>나리타에서 차를 받아 도쿄만과 후지산을 지나 요코하마, 도쿄로 들어와요. 모두 합쳐 약 ' + Math.round(km / 10) * 10 + 'km, 운전은 ' + Math.round(dr / 60) + '시간쯤이에요.</p></header>' + allMap(cs);
    DAYS.forEach((d, i) => {
      const ph = PH[d.photo], w = bad(cs[i]);
      h += '<section class="dsec" style="--c:' + DC[i] + '"><div class="dban"><img src="img/' + ph.img + '" alt="' + esc(ph.alt) + '" loading="lazy"><div class="cin"><b class="no">0' + d.n + '</b><p class="eye">' + d.date.slice(5).replace('-', '.') + ' ' + d.wd + ' · ' + esc(d.en) + '</p><h2>' + esc(d.title) + '</h2></div>' + credit(ph) + '</div><p class="lede">' + esc(d.lede) + '</p>' + (w ? '<p class="warn">' + ic('alert') + '시간을 조정해야 하는 곳이 ' + w + '군데 있어요</p>' : '') + '<ol class="ovr">' + cs[i].rows.map(ovRow).join('') + '</ol><button class="btn wide" data-act="day" data-v="' + d.n + '">' + d.date.slice(8) + '일 자세한 일정과 길찾기</button></section>';
    });
    h += '<section class="note"><h2>출발 전에 정할 것</h2><ul><li>항공편 도착 시각. 16일 나리타 출발은 ' + S.start[1] + '로 잡아 뒀어요.</li><li>18일 CYCL 예약. 아직 하지 않았어요.</li><li>19일 시부야 스카이 입장권. 1월 5일 0시부터 살 수 있어요.</li><li>19일 도쿄에서 쓸 주차장과 illi Aest 03의 주차 조건.</li></ul></section>';
    return h;
  }

  /* ---------- 화면: 일정 ---------- */
  const nowIn = (d, r) => { const j = new Date(Date.now() + 9 * 36e5); if (j.toISOString().slice(0, 10) !== d.date) return false; const m = j.getUTCHours() * 60 + j.getUTCMinutes(); return m >= r.start && m < r.end; };
  function vSchedule() {
    const d = DAYS[S.day - 1], c = compute(d.n), w = bad(c), ph = PH[d.photo];
    let h = '<section class="hero"><img src="img/' + ph.img + '" alt="' + esc(ph.alt) + '" width="800" height="600"><div><p>DAY ' + d.n + ' · ' + esc(d.en) + '</p><h1><b>' + d.date.slice(5).replace('-', '.') + '</b>' + esc(d.title) + '</h1></div><a class="cr" href="' + safeUrl(ph.page) + '" target="_blank" rel="noopener">사진 ' + esc(ph.author) + ' / ' + esc(ph.license) + '</a></section>';
    h += '<p class="lede">' + esc(d.lede) + '</p>' + weather(d);
    h += '<div class="sum' + (w ? ' bad' : '') + '"><div><small>운전</small><b>' + dur(c.drive) + '</b><span>' + Math.round(c.km) + 'km</span></div><div><small>' + esc(d.key[0]) + '</small><b>' + esc(d.key[1]) + '</b><span>' + esc(d.key[2]) + '</span></div><div><small>시간표</small><b>' + (w ? '조정 필요' : '무리 없음') + '</b><span>' + (w ? '경고 ' + w + '개' : '이동시간 반영') + '</span></div></div>';
    h += routeMap(c);
    h += '<div class="startc"><div><b>' + esc(d.start.q) + '</b><span>' + esc(d.start.hint) + '</span></div><div class="step"><button data-act="start" data-v="-15" aria-label="15분 앞당기기">−</button><output>' + S.start[d.n] + '</output><button data-act="start" data-v="15" aria-label="15분 늦추기">+</button></div></div>';
    h += '<ol class="tline">' + c.rows.map(r => row(d, r)).join('') + '</ol>';
    h += '<div class="acts">' + ext(fullRoute(d, c), '오늘 동선 구글맵으로 열기', 'btn solid') + '<button class="btn" data-act="share">' + ic('share') + '선택한 일정 공유</button><button class="btn" data-act="reset">이날 선택 초기화</button></div>';
    if (d.plan) h += '<section class="note"><h2>밀리거나 날씨가 나쁘면</h2><ul>' + d.plan.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section>';
    return h + '<p class="foot">이동시간은 도로 경로 계산값에 여유 ' + Math.round((CONFIG.traffic - 1) * 100) + '%를 더한 계획값이에요. 독채 숙소는 주소 대신 가까운 역을 기준으로 계산했어요. 실시간 교통은 구글맵에서 확인하세요. 예년 날씨는 2017–2026년 1월 16–20일 평균이에요.</p>';
  }
  function fullRoute(d, c) {
    const s = c.rows.filter(r => r.type === 'stop' && !r.b.walk && !r.b.virtual).map(r => r.p.id).filter((x, i, a) => !i || locOf(a[i - 1]) !== locOf(x));
    return s.length > 1 ? dirUrl(s[s.length - 1], s[0], 'car', s.slice(1, -1).slice(0, 9)) : '';
  }
  function row(d, r) {
    if (r.type === 'leg') return '<li class="leg">' + ic(r.mode === 'walk' ? 'walk' : 'drive') + '<span>' + (r.mode === 'walk' ? '도보 ' : '') + '약 ' + dur(r.min) + (r.km ? ' · ' + (r.km < 1 ? Math.round(r.km * 100) * 10 + 'm' : r.km.toFixed(r.km < 10 ? 1 : 0) + 'km') : '') + (r.guess ? ' (어림값)' : '') + '</span>' + ext(dirUrl(r.to, r.from, r.mode), '길찾기', 'lnk') + '</li>';
    if (r.type === 'empty') return '<li class="st opt"><time>' + toT(r.start) + '</time><button class="slotb" data-act="slot" data-key="' + r.b.key + '"><small>' + esc(r.b.label) + '</small><b>정하지 않음</b><span>후보 ' + r.b.opts.length + '곳 보기</span></button></li>';
    if (r.type === 'zone') return '<li class="zn"><button data-act="slot" data-key="' + r.b.key + '">+ ' + esc(r.b.label) + ' <span>' + r.b.opts.length + '곳 중 선택</span></button></li>';
    if (r.type === 'free') return '<li class="st free"><time>' + toT(r.start) + '</time><div class="bx"><small>' + esc(r.b.sub) + '</small><h3>' + esc(r.b.label) + '</h3><p>' + esc(r.b.text) + '</p><ul class="req">' + r.b.req.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><button class="btn" data-act="go" data-tab="food">참고용 자료 보기</button></div></li>';
    const b = r.b, p = r.p, opt = b.k === 'slot' || b.k === 'zone', key = (b.key || b.id) + '/' + p.id;
    const st = b.hard ? '<span class="tag fixd">예약 확정</span>' : b.state ? '<span class="tag ' + (b.stateC || '') + '">' + esc(b.state) + '</span>' : '';
    let h = '<li class="st ' + (opt ? 'opt' : b.hard || b.deadline ? 'hard' : '') + (nowIn(d, r) ? ' now' : '') + '"><time>' + (b.tl ? esc(b.tl) : toT(r.start)) + (r.end > r.start && !r.head && !b.tl ? '<small>' + toT(r.end) + '</small>' : '') + '</time><div class="bx">';
    if (nowIn(d, r)) h += '<span class="tag pick">지금</span>';
    const detail = P[p.id] && p.cat !== 'node';
    h += '<div class="bh"><div><small>' + esc(b.label || '') + '</small><h3>' + (detail ? '<button data-act="open" data-id="' + p.id + '">' + esc(b.name || p.ko) + '</button>' : esc(b.name || p.ko)) + ' ' + st + '</h3>' + (p.tagline || b.text ? '<p>' + esc(b.text || p.tagline) + '</p>' : '') + '</div>' + (detail && PH[p.photo || p.id] ? '<img src="img/' + PH[p.photo || p.id].img + '" alt="" loading="lazy" width="72" height="72">' : '') + '</div>';
    r.warn.forEach(x => { h += '<p class="warn">' + ic('alert') + esc(x) + '</p>'; });
    r.info.forEach(x => { h += '<p class="inf">' + esc(x) + '</p>'; });
    if (r.slack >= 5 && !r.head) h += '<p class="inf">' + toT(r.arrive) + ' 도착 · 여유 ' + r.slack + '분</p>';
    if (r.margin >= 0) h += '<p class="inf strong">' + esc(b.deadline) + ' 마감까지 여유 ' + dur(r.margin) + '</p>';
    if (b.k === 'slot') h += '<div class="rowb"><button class="btn" data-act="slot" data-key="' + b.key + '">바꾸기 · ' + b.opts.length + '곳</button>' + stepper(key, r, b) + '</div>';
    else if (b.k === 'zone') h += '<div class="rowb"><button class="btn" data-act="pick" data-key="' + b.key + '" data-id="' + p.id + '">빼기</button>' + stepper(key, r, b) + '</div>';
    const pk = CONFIG.parkFor[p.id];
    if (pk && P[pk]) h += '<div class="rowb">' + ext(dirUrl(pk), ic('park') + '주차장 ' + esc(P[pk].ko), 'lnk') + '</div>';
    return h + '</div></li>';
  }
  const stepper = (key, r, b) => '<div class="step sm" aria-label="머무는 시간"><button data-act="dur" data-key="' + esc(key) + '" data-v="-10" data-c="' + stayOf(b.key, r.p, b) + '" aria-label="10분 줄이기">−</button><output>' + stayOf(b.key, r.p, b) + '분</output><button data-act="dur" data-key="' + esc(key) + '" data-v="10" data-c="' + stayOf(b.key, r.p, b) + '" aria-label="10분 늘리기">+</button></div>';

  /* ---------- 화면: 사우나 ---------- */
  function vSauna() {
    const L = DATA.places.filter(p => p.cat === 'sauna').sort((a, b) => a.days[0] - b.days[0]);
    return '<header class="vh"><h1>사우나 다섯 곳</h1><p>하루에 한 곳씩, 시설 구성과 이용 순서를 정리했어요.</p></header><div class="slist">' + L.map(p => '<article class="scard"><button data-act="open" data-id="' + p.id + '">' + cover(p) + '<div class="cb"><p class="sday">1/' + (15 + p.days[0]) + ' ' + DAYS[p.days[0] - 1].wd + '</p><h2>' + esc(p.ko) + '</h2><p class="ja" lang="ja">' + esc(p.ja) + '</p><p class="tl">' + esc(p.tagline) + '</p><dl class="kv4"><div><dt>요금</dt><dd>' + esc(CONFIG.sauna[p.id].feeText) + '</dd></div><div><dt>머무는 시간</dt><dd>' + esc(CONFIG.sauna[p.id].time) + '</dd></div><div><dt>이용 방식</dt><dd>' + esc(CONFIG.sauna[p.id].mode) + '</dd></div><div><dt>예약</dt><dd>' + esc(CONFIG.sauna[p.id].res) + '</dd></div></dl><p class="rooms">' + (p.rooms || []).slice(0, 8).map(x => '<span>' + esc(x.ko) + '</span>').join('') + '</p><p class="tat"><b>타투</b> ' + esc(p.tattoo || '공식 확인 안 됨') + '</p></div></button></article>').join('') + '</div>';
  }

  /* ---------- 화면: 맛집·스폿 ---------- */
  function vFood() {
    const all = DATA.places.filter(p => p.cat === 'food' && p.days.includes(S.day)), meals = [...new Set(all.flatMap(p => p.meals || []))];
    if (S.fMeal !== 'all' && !meals.includes(S.fMeal)) S.fMeal = 'all';
    const gs = [...new Set(all.map(p => p.genre))]; if (!gs.includes(S.fGenre)) S.fGenre = 'all';
    const f = all.filter(p => (S.fMeal === 'all' || p.meals.includes(S.fMeal)) && (S.fGenre === 'all' || p.genre === S.fGenre)).sort(byRank);
    const good = f.filter(p => rank[p.status] < 3), rest = f.filter(p => rank[p.status] >= 3), I = CONFIG.foodIntro[S.day], ph = PH[I.photo];
    return dayTabs() + '<section class="intro"><img src="img/' + ph.img + '" alt="' + esc(ph.alt) + '" loading="lazy" width="800" height="500"><div><h1>' + esc(I.h) + '</h1><p>' + esc(I.p) + '</p><small>참고 사진 · ' + esc(ph.author) + ' / ' + esc(ph.license) + '</small></div></section>' +
      (S.day === 4 ? '<p class="soft">이날 오후는 엄씨가 준비해요. 아래는 참고용이고, 고르지 않아도 돼요.</p>' : '') +
      (meals.length > 1 ? chips('fmeal', S.fMeal, [['all', '점심·저녁'], ['lunch', '점심'], ['dinner', '저녁']]) : '') + chips('fgenre', S.fGenre, [['all', '전체 ' + all.length]].concat(gs.map(g => [g, g]))) +
      '<div class="grid">' + good.map(p => card(p, keyFor(p, S.day))).join('') + '</div>' + (good.length ? '' : '<p class="soft">조건에 맞는 곳이 없어요. 다른 장르를 골라 보세요.</p>') +
      (rest.length ? '<details class="rest"><summary>보류·제외한 ' + rest.length + '곳과 이유</summary><div class="grid">' + rest.map(p => card(p, null)).join('') + '</div></details>' : '');
  }
  function vSpot() {
    const all = DATA.places.filter(p => ['cafe', 'shop', 'spot'].includes(p.cat) && p.days.includes(S.day)), gs = [...new Set(all.map(p => p.genre))]; if (!gs.includes(S.sGenre)) S.sGenre = 'all';
    const f = all.filter(p => S.sGenre === 'all' || p.genre === S.sGenre).sort(byRank), good = f.filter(p => rank[p.status] < 3), rest = f.filter(p => rank[p.status] >= 3);
    return dayTabs() + '<header class="vh"><h1>' + esc(DAYS[S.day - 1].spotH) + '</h1><p>' + esc(DAYS[S.day - 1].spotP) + '</p></header>' + chips('sgenre', S.sGenre, [['all', '전체 ' + all.length]].concat(gs.map(g => [g, g]))) + '<div class="grid">' + good.map(p => card(p, keyFor(p, S.day))).join('') + '</div>' + (rest.length ? '<details class="rest"><summary>보류·제외한 ' + rest.length + '곳과 이유</summary><div class="grid">' + rest.map(p => card(p, null)).join('') + '</div></details>' : '');
  }

  /* ---------- 화면: 숙소 ---------- */
  function vStay() {
    return '<header class="vh"><h1>숙소 네 곳</h1><p>모두 예약과 숙박비 정산을 마쳤어요. 주소와 체크인 방법은 예약 확인서에서 확인하세요.</p></header><div class="grid two">' + CONFIG.stays.map(s => '<article class="stay"><p class="sday">1/' + (15 + s.day) + ' ' + DAYS[s.day - 1].wd + ' 1박</p><h2>' + esc(s.ko) + '</h2><p class="tl">' + esc(s.area) + '</p><p>' + esc(s.text) + '</p><dl class="kv"><div><dt>4인 총액</dt><dd>' + won(s.won) + '</dd></div><div><dt>1인</dt><dd>' + won(s.won / 4) + '</dd></div></dl>' + (s.priv ? '<label class="fld">내비게이션용 주소 <small>이 기기에만 저장돼요</small><input data-addr="' + s.id + '" value="' + esc(S.addr[s.id] || '') + '" placeholder="예약서의 일본어 주소" autocomplete="off"></label>' : '') + '<div class="rowb">' + ext(s.url, '숙소 페이지') + ext(dirUrl(s.id), '길찾기') + '</div></article>').join('') + '</div>';
  }

  /* ---------- 화면: 이동 ---------- */
  function vDrive() {
    const d = DAYS[S.day - 1], c = compute(d.n), legs = c.rows.filter(r => r.type === 'leg');
    const pk = DATA.places.filter(p => p.cat === 'parking' && p.days.includes(S.day));
    return dayTabs() + '<header class="vh"><h1>' + esc(d.tab) + ' 이동</h1><p>운전은 엄씨가 맡고, 오리가 보조해요. 일정에서 고른 장소가 그대로 반영돼요.</p></header>' + routeMap(c) + '<div class="acts">' + ext(fullRoute(d, c), '전체 동선 구글맵으로 열기', 'btn solid') + '</div>' +
      (legs.length ? '<h2 class="h2">구간별 길찾기</h2><ul class="legs">' + legs.map(r => '<li><div><b>' + esc(P[r.from].ko) + ' → ' + esc(P[r.to].ko) + '</b><span>' + (r.mode === 'walk' ? '도보 ' : '차로 ') + '약 ' + dur(r.min) + (r.km ? ' · ' + r.km.toFixed(1) + 'km' : '') + '</span></div>' + ext(dirUrl(r.to, r.from, r.mode), '길찾기', 'lnk') + '</li>').join('') + '</ul>' : '') +
      '<h2 class="h2">통행료 예상</h2><ul class="legs">' + DATA.tolls.filter(x => x.leg.startsWith('1/' + (15 + S.day) + ' ')).map(x => '<li><div><b>' + esc(x.leg.replace(/^\S+ /, '')) + '</b><span>' + esc(x.basis) + '</span></div><b class="amt">' + yen(x.yen) + '</b></li>').join('') + '</ul>' +
      '<h2 class="h2">주차장</h2>' + (pk.length ? '<div class="grid two">' + pk.map(p => '<article class="stay"><h3>' + esc(p.ko) + '</h3><p class="ja" lang="ja">' + esc(p.ja) + '</p><p>' + esc(p.desc) + '</p><dl class="kv"><div><dt>요금</dt><dd>' + esc(p.feeText || '미확인') + '</dd></div><div><dt>높이·크기</dt><dd>' + esc([p.height && '높이 ' + p.height, p.width && '폭 ' + p.width, p.length && '길이 ' + p.length].filter(Boolean).join(' · ') || '확인 필요') + '</dd></div></dl>' + (p.caution ? '<p class="cau">' + ic('alert') + '<span>' + esc(p.caution) + '</span></p>' : '') + '<div class="rowb">' + ext(dirUrl(p.id), '주차장으로 안내', 'btn solid') + (p.forId && P[p.forId] ? ext(dirUrl(p.forId, p.id, 'walk'), '주차 후 도보') : '') + '</div></article>').join('') + '</div>' : '<p class="soft">이날은 각 시설의 주차장을 이용해요. 장소 상세에서 주차 정보를 확인하세요.</p>') +
      '<section class="note"><h2>겨울 운전 준비</h2><ul>' + CONFIG.winter.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><div class="rowb">' + ext('https://www.jartic.or.jp/', '도로 교통정보') + ext('https://www.drivetraffic.jp/', '고속도로 통제') + '</div></section>';
  }

  /* ---------- 화면: 경비 (실제로 쓴 돈만) ---------- */
  const toW = e => e.cur === 'JPY' ? e.amt * S.fx : e.amt;
  const newId = () => Math.random().toString(36).slice(2, 9);
  const ALL = [0, 1, 2, 3];
  function cleanExp(e) {
    if (!e || !(+e.amt > 0) || !isFinite(+e.amt)) return null;
    const by = ALL.includes(+e.by) ? +e.by : 0;
    let w = Array.isArray(e.w) ? ALL.filter(i => e.w.includes(i)) : e.kind === 'me' ? [by] : ALL.slice();
    if (!w.length) w = ALL.slice();
    return { id: /^[\w-]{1,20}$/.test(e.id || '') ? e.id : newId(), name: String(e.name || '이름 없음').slice(0, 40), amt: +e.amt, cur: e.cur === 'KRW' ? 'KRW' : 'JPY', by, w };
  }
  const balance = () => S.people.map((_, i) => S.exp.reduce((a, e) => a + (e.by === i ? toW(e) : 0) - (e.w.includes(i) ? toW(e) / e.w.length : 0), 0));
  const who = w => w.length === 4 ? '넷이 나눔' : w.map(i => S.people[i]).join(', ') + (w.length === 1 ? ' 몫' : ' 나눔');
  function vBudget() {
    const sum = S.exp.reduce((a, e) => a + toW(e), 0), stay = CONFIG.stays.reduce((a, s) => a + s.won, 0), tr = settle(balance());
    let h = '<header class="vh"><h1>경비</h1><p>실제로 쓴 돈만 적어요. 누가 누구에게 얼마를 보내면 되는지 계산해요.</p></header><div class="total"><small>지금까지 쓴 돈 · 4인 합계</small><b>' + won(stay + sum) + '</b><span>숙박비 ' + won(stay) + ' · 그 외 ' + won(sum) + '</span><p>숙박비는 1인 ' + won(stay / 4) + '씩 정산이 끝났어요. 아래 정산에는 그 외 쓴 돈만 들어가요.</p></div>';
    h += '<form class="exp" data-form="exp"><label class="fld wide">어디에 썼나요<input name="name" required maxlength="40" placeholder="예: 주유"></label><label class="fld">금액<input name="amt" type="number" inputmode="decimal" min="1" step="any" required></label><label class="fld">통화<select name="cur"><option value="JPY">엔</option><option value="KRW">원</option></select></label><label class="fld wide">낸 사람<select name="by">' + S.people.map((p, i) => '<option value="' + i + '">' + esc(p) + '</option>').join('') + '</select></label><fieldset class="wide who"><legend>함께 나눌 사람</legend>' + S.people.map((p, i) => '<label><input type="checkbox" name="w" value="' + i + '" checked><span>' + esc(p) + '</span></label>').join('') + '</fieldset><button class="btn solid wide">기록하기</button></form>';
    const paid = CONFIG.stays.map(s => '<li><div><b>' + esc(s.ko) + '</b><span>숙박비 1/' + (15 + s.day) + ' · 정산 완료 · 1인 ' + won(s.won / 4) + '</span></div><b class="amt">' + won(s.won) + '</b></li>').join('');
    if (S.exp.length) {
      h += '<section class="note"><h2>정산</h2><ul>' + (tr.length ? tr.map(t => '<li>' + esc(S.people[t[0]]) + ' → ' + esc(S.people[t[1]]) + ' <b>' + won(t[2]) + '</b></li>').join('') : '<li>서로 보낼 돈이 없어요.</li>') + '</ul></section>';
      h += '<div class="acts"><button class="btn solid" data-act="sharexp">' + ic('share') + '일행에게 공유</button><button class="btn" data-act="copyexp">정산 내용 글로 복사</button></div><p class="soft">링크를 받은 사람이 ‘합치기’를 누르면 서로의 기록이 합쳐져요. 같은 기록은 두 번 들어가지 않아요. 새로 적은 뒤에는 다시 공유하세요.</p>';
      h += '<h2 class="h2">쓴 내역</h2><ul class="legs">' + S.exp.map(e => '<li><div><b>' + esc(e.name) + '</b><span>' + esc(S.people[e.by]) + ' 결제 · ' + esc(who(e.w)) + '</span></div><b class="amt">' + (e.cur === 'JPY' ? yen(e.amt) : won(e.amt)) + '</b><button class="icb" data-act="delexp" data-v="' + e.id + '" aria-label="' + esc(e.name) + ' 지우기">' + ic('x') + '</button></li>').join('') + paid + '</ul>';
    } else h += '<p class="soft">숙박비 말고는 아직 기록이 없어요. 렌터카나 주유비처럼 누가 먼저 낸 돈부터 적어 보세요.</p><h2 class="h2">쓴 내역</h2><ul class="legs">' + paid + '</ul>';
    h += '<details class="bg"><summary><b>이름·환율</b><span>100엔 = ' + (+(S.fx * 100).toFixed(2)) + '원</span></summary><div class="sets two">' + S.people.map((p, i) => '<label class="fld">' + (i + 1) + '번째 이름<input data-person="' + i + '" value="' + esc(p) + '" maxlength="12"></label>').join('') + '<label class="fld">100엔 환율(원)<input type="number" inputmode="decimal" step="any" data-set="fx" value="' + (+(S.fx * 100).toFixed(2)) + '"></label></div></details>';
    return h + '<p class="foot">' + (canSave ? '기록은 이 기기의 브라우저에 저장되고 자동으로 공유되지는 않아요. 카카오톡 안에서 열면 따로 저장되니, 링크는 늘 쓰던 크롬이나 사파리에서 여세요.' : '이 브라우저에서는 저장할 수 없어요. 창을 닫으면 기록이 사라져요.') + '</p>';
  }
  const enc64 = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec64 = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
  const expLink = () => location.href.split('#')[0] + '#e=' + enc64({ f: S.fx, p: S.people, x: S.gone, e: S.exp.map(e => [e.id, e.name, e.amt, e.cur === 'KRW' ? 1 : 0, e.by, e.w.join('')]) });
  const readExp = o => ({ fx: +o.f > 0 ? +o.f : S.fx, people: Array.isArray(o.p) ? o.p.slice(0, 4).map(x => String(x).slice(0, 12)) : [], gone: (Array.isArray(o.x) ? o.x : []).filter(x => /^[\w-]{1,20}$/.test(x)), exp: (Array.isArray(o.e) ? o.e : []).map(a => Array.isArray(a) ? cleanExp({ id: a[0], name: a[1], amt: a[2], cur: a[3] ? 'KRW' : 'JPY', by: a[4], w: String(a[5]).split('').map(Number) }) : null).filter(Boolean) });
  function mergeExp(r) {
    S.gone = [...new Set(S.gone.concat(r.gone))]; const m = new Map(S.exp.map(e => [e.id, e]));
    r.exp.forEach(e => { if (!m.has(e.id)) m.set(e.id, e); });
    S.exp = [...m.values()].filter(e => !S.gone.includes(e.id)); S.fx = r.fx;
    r.people.forEach((p, i) => { if (p && S.people[i] === CONFIG.people[i]) S.people[i] = p; });
  }
  function expText() {
    const tr = settle(balance()), stay = CONFIG.stays.reduce((a, s) => a + s.won, 0);
    return 'JAPAN SAUNA TRIP 2027 경비\n' + CONFIG.stays.map(s => '· 숙박 ' + s.ko + ' ' + won(s.won) + ' (정산 완료)').join('\n') + '\n' + S.exp.map(e => '· ' + e.name + ' ' + (e.cur === 'JPY' ? yen(e.amt) : won(e.amt)) + ' (' + S.people[e.by] + ' 결제, ' + who(e.w) + ')').join('\n') + '\n합계 ' + won(stay + S.exp.reduce((a, e) => a + toW(e), 0)) + ' (100엔=' + (+(S.fx * 100).toFixed(2)) + '원)\n\n보낼 돈\n' + (tr.length ? tr.map(t => S.people[t[0]] + ' → ' + S.people[t[1]] + ' ' + won(t[2])).join('\n') : '없음');
  }
  const copy = (t, msg) => navigator.clipboard ? navigator.clipboard.writeText(t).then(() => toast(msg), () => prompt('아래 내용을 복사하세요', t)) : prompt('아래 내용을 복사하세요', t);
  function settle(b) {
    const D = [], C = [], o = []; b.forEach((v, i) => { if (v < -0.5) D.push([i, -v]); else if (v > 0.5) C.push([i, v]); });
    D.sort((x, y) => y[1] - x[1]); C.sort((x, y) => y[1] - x[1]);
    while (D.length && C.length) { const m = Math.min(D[0][1], C[0][1]); o.push([D[0][0], C[0][0], m]); D[0][1] -= m; C[0][1] -= m; if (D[0][1] < 0.5) D.shift(); if (C[0][1] < 0.5) C.shift(); }
    return o;
  }

  /* ---------- 상세 시트 ---------- */
  const dlg = $('#sheet');
  const line = (k, v) => v ? '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>' : '';
  function detail(id) {
    const p = P[id]; if (!p) return '';
    const n = p.days.includes(S.day) ? S.day : p.days[0], b = keyFor(p, n), pk = CONFIG.parkFor[id], st = STAT[p.status] || STAT.ok;
    let h = cover(p, true) + '<div class="db"><div class="cmeta">' + (p.cat === 'sauna' ? '' : '<span class="tag ' + st[1] + '">' + st[0] + '</span>') + '<span>' + esc(p.area) + ' · ' + esc(p.genre || '사우나') + '</span></div><h2 tabindex="-1">' + esc(p.ko) + '</h2><p class="ja" lang="ja">' + esc(p.ja) + '</p><p class="big">' + esc(p.tagline) + '</p><p>' + esc(p.desc) + '</p>';
    if (p.why) h += '<div class="why"><b>이날 동선에서는</b><p>' + esc(p.why) + '</p></div>';
    if (p.caution) h += '<p class="cau">' + ic('alert') + '<span>' + esc(p.caution) + '</span></p>';
    if (b && rank[p.status] < 3) h += '<div class="cf">' + impact(b.key, id) + pickBtn(b, id) + '</div>';
    if (p.menu && p.menu.length) h += '<h3>메뉴와 가격</h3><ul class="menu">' + menuRows(p) + '</ul>' + (p.priceAsOf ? '<p class="src">가격 기준: ' + esc(p.priceAsOf) + '</p>' : '');
    if (p.cat === 'sauna') h += saunaBody(p);
    h += '<h3>이용 정보</h3><dl class="info">' + line('영업', p.hours) + line('마지막 주문·입장', p.lo) + line('휴무', p.closed) + (p.budget && p.cat !== 'sauna' ? line('1인 예산', budget(p)) : '') + line('예약', p.reserve) + line('대기', p.wait) + line('좌석', p.seats) + line('4명 방문', p.party4) + line('결제', p.pay) + line('주차', p.parking) + line('머무는 시간', p.stayMin ? '약 ' + dur(p.stayMin) : '') + line('주소', p.address) + '</dl>';
    if (rate(p)) h += '<div class="rates">' + rate(p) + '</div><p class="src">평점은 사이트마다 기준이 달라 서로 비교하기 어려워요. 타베로그는 3.5점이면 높은 편이에요.</p>';
    h += '<div class="rowb">' + ext(mapUrl(id), '지도에서 보기', 'btn solid') + ext(dirUrl(id), '여기로 길찾기') + (pk && P[pk] ? ext(dirUrl(pk), '주차장 길찾기') : '') + (p.official ? ext(p.official, PH[p.photo || id] ? '공식 사이트' : '공식 사이트·사진') : '') + (p.reserveUrl ? ext(p.reserveUrl, '예약 페이지') : '') + '</div>';
    h += '<details class="ver"><summary>' + esc(VER[p.verified] || VER.none) + ' · 2026.12.15 조사</summary>' + (p.fixes && p.fixes.length ? '<p>이전 조사에서 바로잡은 점</p><ul>' + p.fixes.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '<p>출처 ' + (p.sources || []).map(s => '<a href="' + safeUrl(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + '</a>').join(' · ') + '</p><p>2027년 1월 임시휴무는 아직 알 수 없어요. 가기 전날 다시 확인하세요.</p></details></div>';
    return h;
  }
  function saunaBody(p) {
    const gp = [...new Set((p.rooms || []).map(r => r.gender || '공용'))]; let h = '';
    if (p.architecture) h += '<h3>건축</h3><p>' + esc(p.architecture) + '</p>';
    gp.forEach(g => { h += '<h3>' + (gp.length > 1 || g !== '공용' ? esc(g) + ' 시설' : '시설 구성') + '</h3><div class="rgrid">' + p.rooms.filter(r => (r.gender || '공용') === g).map(r => '<div class="room r-' + ({ '사우나': 'hot', '냉탕': 'cold', '온욕': 'warm' }[r.kind] || 'rest') + '"><small>' + esc(r.kind) + '</small><b>' + esc(r.ko) + '</b>' + (r.ja ? '<i lang="ja">' + esc(r.ja) + '</i>' : '') + (r.temp || r.cap ? '<strong>' + esc([r.temp, r.cap].filter(Boolean).join(' · ')) + '</strong>' : '') + '<p>' + esc(r.desc) + '</p></div>').join('') + '</div>'; });
    if (p.route && p.route.length) h += '<h3>이렇게 돌아보세요</h3><ol class="steps">' + p.route.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>';
    if (p.fees && p.fees.length) h += '<h3>요금</h3><ul class="menu">' + p.fees.map(f => '<li><span>' + esc(f.ko) + (f.note ? '<em>' + esc(f.note) + '</em>' : '') + '</span><b>' + (f.price != null ? yen(f.price) : '–') + '</b></li>').join('') + '</ul>';
    if (p.rental && p.rental.length) h += '<h3>대여</h3><ul class="menu">' + p.rental.map(f => '<li><span>' + esc(f.ko) + '</span><b>' + (f.price ? yen(f.price) : f.price === 0 ? '무료' : '–') + '</b></li>').join('') + '</ul>';
    h += '<h3>타투</h3><p>' + esc(p.tattoo || '공식 확인 안 됨') + '</p>';
    if (p.bring && p.bring.length) h += '<h3>챙길 것</h3><ul class="dots">' + p.bring.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (p.rules && p.rules.length) h += '<h3>이용 규칙</h3><ul class="dots">' + p.rules.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    return h;
  }
  function slotSheet(key) {
    const s = slotOf(key), b = s.b, L = b.opts.map(i => P[i]).filter(p => p && rank[p.status] < 3).sort(byRank);
    return '<div class="db"><h2 tabindex="-1">' + esc(b.label) + '</h2><p>' + esc(b.k === 'slot' ? '고르면 뒤의 이동과 도착 시각이 함께 바뀌어요.' : '여러 곳을 넣을 수 있어요. 넣을수록 여유가 줄어요.') + '</p>' + L.map(p => '<article class="opt' + (picked(b, p.id) ? ' sel' : '') + '"><button class="om" data-act="open" data-id="' + p.id + '">' + cover(p) + '<span><b>' + esc(p.ko) + '</b><small>' + esc(p.genre) + ' · ' + budget(p) + '</small><em>' + esc(p.tagline) + '</em></span></button>' + impact(key, p.id) + pickBtn(b, p.id) + '</article>').join('') + (b.k === 'slot' ? '<button class="btn wide" data-act="pick" data-key="' + key + '" data-id="none">정하지 않고 비워두기</button>' : '') + '</div>';
  }
  let stack = [];
  function show(v, push) {
    if (push !== false) { stack.push(v); history.pushState({ sheet: stack.length }, ''); }
    $('#sheetb').innerHTML = v.t === 'slot' ? slotSheet(v.id) : detail(v.id);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0; $('#sheetb').scrollTop = 0; const f = $('#sheetb h2'); if (f) f.focus({ preventScroll: true });
  }
  const redraw = () => { const y = $('#sheetb').scrollTop; const v = stack[stack.length - 1]; if (v) { $('#sheetb').innerHTML = v.t === 'slot' ? slotSheet(v.id) : detail(v.id); $('#sheetb').scrollTop = y; } };
  const closeAll = () => { const n = stack.length; if (n) { stack = []; dlg.close(); history.go(-n); } };
  addEventListener('popstate', () => { if (!stack.length) return; stack.pop(); if (stack.length) show(stack[stack.length - 1], false); else dlg.close(); });
  dlg.addEventListener('cancel', e => { e.preventDefault(); history.back(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) closeAll(); });

  /* ---------- 공유 ---------- */
  function shareLink() {
    const o = { p: S.pick, z: S.zone, s: S.start, d: S.dur };
    return location.href.split('#')[0] + '#s=' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function readShare() {
    const me = /^#e=([\w-]+)$/.exec(location.hash);
    if (me) {
      try {
        const r = readExp(dec64(me[1])), bar = $('#bar'), have = S.exp.map(e => e.id), n = r.exp.filter(e => !have.includes(e.id) && !S.gone.includes(e.id)).length;
        bar.innerHTML = '<span>공유받은 경비 ' + r.exp.length + '건 중 ' + n + '건이 새 기록이에요. 내 기록은 그대로 두고 합쳐요.</span><button class="btn solid" data-act="mergeexp">합치기</button><button class="btn" data-act="noshare">무시</button>'; bar.hidden = false; bar._o = r;
      } catch (e) { toast('공유 링크를 읽지 못했어요. 링크를 다시 받아 주세요.'); }
      return;
    }
    const m = /^#s=([\w-]+)$/.exec(location.hash); if (!m) return;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))), bar = $('#bar');
      bar.innerHTML = '<span>공유받은 일정이 있어요. 적용하면 지금 고른 장소가 바뀌어요.</span><button class="btn solid" data-act="applyshare">적용</button><button class="btn" data-act="noshare">무시</button>'; bar.hidden = false; bar._o = o;
    } catch (e) { toast('공유 링크를 읽지 못했어요. 링크를 다시 받아 주세요.'); }
  }
  function applyShare(o) {
    S.pick = clean(Object.assign({}, S.pick, o.p)); S.zone = cleanZ(Object.assign({}, S.zone, o.z));
    DAYS.forEach(d => { if (o.s && toMin(o.s[d.n]) != null) S.start[d.n] = o.s[d.n]; });
    S.dur = {}; for (const k in (o.d || {})) if (+o.d[k] >= 10 && +o.d[k] <= 300) S.dur[k] = +o.d[k];
  }
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }

  /* ---------- 렌더링과 이벤트 ---------- */
  const TABS = [['schedule', '일정'], ['sauna', '사우나'], ['food', '맛집'], ['spot', '스폿'], ['stay', '숙소'], ['drive', '이동'], ['budget', '경비']];
  const V = { schedule: () => S.ov ? vAll() : dayTabs(true) + vSchedule(), sauna: vSauna, food: vFood, spot: vSpot, stay: vStay, drive: vDrive, budget: vBudget };
  function render(top) {
    $('#nav').innerHTML = TABS.map(t => '<button data-act="go" data-tab="' + t[0] + '"' + (S.tab === t[0] ? ' aria-current="page"' : '') + '>' + ic(t[0]) + '<span>' + t[1] + '</span></button>').join('');
    const open = [...document.querySelectorAll('#app details.bg[open] summary b')].map(x => x.textContent);
    $('#app').innerHTML = V[S.tab](); if (top) scrollTo(0, 0); else document.querySelectorAll('#app details.bg').forEach(x => { if (open.includes($('summary b', x).textContent)) x.open = true; });
    save();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset, v = a.v;
    switch (a.act) {
      case 'go': if (a.tab === 'schedule' && S.tab === 'schedule') S.ov = true; S.tab = a.tab; render(true); break;
      case 'day': S.ov = v === '0'; if (+v) S.day = +v; render(true); break;
      case 'fmeal': S.fMeal = v; render(); break;
      case 'fgenre': S.fGenre = v; render(); break;
      case 'sgenre': S.sGenre = v; render(); break;
      case 'open': show({ t: 'place', id: a.id }); break;
      case 'slot': show({ t: 'slot', id: a.key }); break;
      case 'back': history.back(); break;
      case 'close': closeAll(); break;
      case 'start': { const m = toMin(S.start[S.day]) + +v; if (m >= 300 && m <= 900) S.start[S.day] = toT(m); render(); break; }
      case 'dur': { const m = +a.c + +v; if (m >= 10 && m <= 300) S.dur[a.key] = m; render(); break; }
      case 'pick': {
        const s = slotOf(a.key); if (!s) return; const w0 = bad(compute(s.d.n));
        if (s.b.k === 'slot') S.pick[a.key] = S.pick[a.key] === a.id ? 'none' : a.id;
        else { const z = S.zone[a.key] || [], i = z.indexOf(a.id); if (i < 0) z.push(a.id); else z.splice(i, 1); S.zone[a.key] = z; }
        const w1 = bad(compute(s.d.n)); render(); redraw();
        toast(w1 > w0 ? '일정에 반영했어요. 늦는 구간이 있으니 시간표를 확인하세요.' : '일정에 반영했어요.'); break;
      }
      case 'reset': { const f = fresh(), d = DAYS[S.day - 1]; S.start[d.n] = f.start[d.n]; d.blocks.forEach(x => { if (x.k === 'slot') S.pick[x.key] = f.pick[x.key]; if (x.k === 'zone') S.zone[x.key] = f.zone[x.key]; for (const k in S.dur) if (k.indexOf((x.key || x.id) + '/') === 0) delete S.dur[k]; }); render(); toast('이날 선택을 기본안으로 되돌렸어요.'); break; }
      case 'share': { const u = shareLink(); if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: 'JAPAN SAUNA TRIP 2027', url: u }).catch(() => { }); else if (navigator.clipboard) navigator.clipboard.writeText(u).then(() => toast('공유 링크를 복사했어요.'), () => prompt('이 링크를 복사하세요', u)); else prompt('이 링크를 복사하세요', u); break; }
      case 'applyshare': applyShare($('#bar')._o); /* fallthrough */
      case 'noshare': $('#bar').hidden = true; history.replaceState(null, '', location.pathname + location.search); render(); break;
      case 'delexp': { const x = S.exp.find(e => e.id === v); if (x && confirm('‘' + x.name + '’ 기록을 지울까요?')) { S.exp = S.exp.filter(e => e.id !== v); S.gone.push(v); render(); } break; }
      case 'sharexp': { const u = expLink(); if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: 'JAPAN SAUNA TRIP 2027 경비', url: u }).catch(() => { }); else copy(u, '경비 공유 링크를 복사했어요.'); break; }
      case 'copyexp': copy(expText(), '정산 내용을 복사했어요.'); break;
      case 'mergeexp': mergeExp($('#bar')._o); $('#bar').hidden = true; history.replaceState(null, '', location.pathname + location.search); S.tab = 'budget'; render(true); toast('경비 기록을 합쳤어요.'); break;
    }
  });
  document.addEventListener('change', e => {
    const t = e.target, a = t.dataset;
    if (a.set) { const n = parseFloat(t.value); if (n > 0) S.fx = n / 100; render(); }
    else if (a.person != null) { S.people[+a.person] = t.value.trim() || CONFIG.people[+a.person]; render(); }
    else if (a.addr) { S.addr[a.addr] = t.value.trim(); render(); toast('이 기기에 저장했어요.'); }
  });
  document.addEventListener('submit', e => {
    if (e.target.dataset.form !== 'exp') return; e.preventDefault(); const f = new FormData(e.target), amt = parseFloat(f.get('amt')); if (!(amt > 0)) return;
    const w = f.getAll('w').map(Number); if (!w.length) { toast('함께 나눌 사람을 한 명 이상 골라 주세요.'); return; }
    S.exp.push(cleanExp({ name: String(f.get('name')).trim(), amt, cur: f.get('cur'), by: +f.get('by'), w })); render(); toast('기록했어요.');
  });

  load();
  const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), td = DAYS.find(d => d.date === today); S.ov = !td; if (td) { S.day = td.n; S.tab = 'schedule'; }
  render(true); readShare(); loadWx(); addEventListener('hashchange', readShare);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  window.__trip = { compute, S: () => S, P, CONFIG, DATA, settle, balance, expText, expLink, shareLink, applyShare, render, bad };
})();
