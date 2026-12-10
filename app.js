(() => {
'use strict';
const CFG = window.APP_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- Helper ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const num = n => String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const rp = n => (n < 0 ? '-' : '') + 'Rp ' + num(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const fmtDate = s => { const d = parseD(s); return `${HARI[d.getDay()]}, ${d.getDate()} ${BLN[d.getMonth()]} ${d.getFullYear()}`; };
const fmtShort = s => { const d = parseD(s); return `${d.getDate()} ${BLN[d.getMonth()]}`; };
const dayLabel = s => s === ymd(new Date()) ? 'Hari ini' : s === ymd(addDays(new Date(), -1)) ? 'Kemarin' : fmtDate(s);
const cmpTx = (a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.row - a.row;
const ICON_EMPTY = '<svg viewBox="0 0 24 24"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z"/></svg>';
const empty = (title, sub) => `<div class="empty"><div class="empty-ic">${ICON_EMPTY}</div><b>${title}</b><small>${sub}</small></div>`;
const TYPES = ['expense', 'income', 'saving'];
const TYPE_LABEL = { expense: 'pengeluaran', income: 'pemasukan', saving: 'tabungan' };

/* ---------- State ---------- */
const DEFAULT_SETTINGS = { monthlyLimit: 0, dailyMultiplier: 2, excluded: ['House'], warnPct: 80, minDaily: 50000 };
const state = {
  pin: localStorage.getItem('kk_pin') || '',
  tx: [], cats: { income: [], expense: [], saving: [] }, settings: { ...DEFAULT_SETTINGS }, ready: false,
  period: 'month', custom: { from: '', to: '' },
  trend: 'day', view: 'home',
  hist: { q: '', cat: '', from: '', to: '', limit: 50 }
};
const saveCache = () => { try { localStorage.setItem('kk_cache', JSON.stringify({ tx: state.tx, cats: state.cats, settings: state.settings })); } catch (e) {} };
const loadCache = () => {
  try {
    const c = JSON.parse(localStorage.getItem('kk_cache'));
    if (c && c.tx) {
      state.tx = c.tx;
      state.cats = Object.assign({ income: [], expense: [], saving: [] }, c.cats);
      state.settings = Object.assign({}, DEFAULT_SETTINGS, c.settings || {});
      return true;
    }
  } catch (e) {}
  return false;
};

/* ---------- API ---------- */
async function api(action, data = {}) {
  if (!CFG.API_URL || CFG.API_URL.includes('PASTE')) throw new Error('URL API belum diisi di config.js');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, pin: state.pin, ...data }),
      signal: ctrl.signal
    });
    const json = await res.json();
    if (!json.ok) { const err = new Error(json.error || 'Terjadi kesalahan'); err.auth = /PIN salah/.test(json.error || ''); throw err; }
    return json;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Koneksi terlalu lama, coba lagi');
    if (e instanceof TypeError) throw new Error('Tidak ada koneksi internet');
    throw e;
  } finally { clearTimeout(timer); }
}

let toastTimer;
function toast(msg, kind = 'ok', ms = 2800) {
  const el = $('#toast'); el.textContent = msg; el.className = 'toast show ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
const setLoading = on => document.body.classList.toggle('loading', on);

/* ---------- Periode & perhitungan ---------- */
function getRange() {
  const t = sod(new Date());
  if (state.period === 'today') return { from: ymd(t), to: ymd(t) };
  if (state.period === 'week') { const f = addDays(t, -((t.getDay() + 6) % 7)); return { from: ymd(f), to: ymd(addDays(f, 6)) }; }
  if (state.period === 'custom') {
    const f = state.custom.from || ymd(t), e = state.custom.to || ymd(t);
    return f <= e ? { from: f, to: e } : { from: e, to: f };
  }
  return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0)) };
}
function prevRange(r) {
  const f = parseD(r.from), t = parseD(r.to), today = sod(new Date());
  const e = t > today ? today : t;
  const days = Math.max(1, Math.round((e - f) / 864e5) + 1);
  let pf;
  if (state.period === 'month') pf = new Date(f.getFullYear(), f.getMonth() - 1, 1);
  else if (state.period === 'week') pf = addDays(f, -7);
  else pf = addDays(f, -(Math.round((t - f) / 864e5) + 1));
  let pt = addDays(pf, days - 1);
  if (state.period === 'month') { const last = new Date(pf.getFullYear(), pf.getMonth() + 1, 0); if (pt > last) pt = last; }
  return { from: ymd(pf), to: ymd(pt) };
}
const inRange = (t, r) => t.date >= r.from && t.date <= r.to;

// saved = setoran bersih (setoran - penarikan); "Saldo awal" tidak ikut dihitung
function totals(list) {
  let income = 0, expense = 0, saved = 0;
  for (const t of list) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
    else {
      const c = t.category.toLowerCase();
      if (c === 'saldo awal') continue;
      saved += c === 'penarikan' ? -t.amount : t.amount;
    }
  }
  return { income, expense, saved, balance: income - expense - saved };
}
function savingsInfo(r) {
  let opening = 0, dep = 0, wd = 0, pDep = 0, pWd = 0;
  state.tx.forEach(t => {
    if (t.type !== 'saving') return;
    const c = t.category.toLowerCase(), inR = r && inRange(t, r);
    if (c === 'saldo awal') opening += t.amount;
    else if (c === 'penarikan') { wd += t.amount; if (inR) pWd += t.amount; }
    else { dep += t.amount; if (inR) pDep += t.amount; }
  });
  return { total: opening + dep - wd, net: pDep - pWd };
}
function insights() {
  const r = getRange(), p = prevRange(r);
  const cur = state.tx.filter(t => inRange(t, r)), prev = state.tx.filter(t => inRange(t, p));
  const today = sod(new Date()), e = parseD(r.to) > today ? today : parseD(r.to);
  const days = Math.max(1, Math.round((e - parseD(r.from)) / 864e5) + 1);
  const byCat = {};
  cur.filter(t => t.type === 'expense').forEach(t => byCat[t.category] = (byCat[t.category] || 0) + t.amount);
  const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  return { r, p, cur, T: totals(cur), P: totals(prev), days, entries, top: entries[0] };
}

/* ---------- Peringatan pengeluaran tinggi ---------- */
const isExcluded = cat => state.settings.excluded.some(x => x.toLowerCase() === String(cat).toLowerCase());
function warnState() {
  const S = state.settings, today = ymd(new Date());
  const warnable = state.tx.filter(t => t.type === 'expense' && !isExcluded(t.category));
  const sum = l => l.reduce((a, t) => a + t.amount, 0);
  const monthSpend = sum(warnable.filter(t => t.date.slice(0, 7) === today.slice(0, 7)));
  const todaySpend = sum(warnable.filter(t => t.date === today));
  const W = { limit: S.monthlyLimit, monthSpend, todaySpend, pct: S.monthlyLimit > 0 ? monthSpend / S.monthlyLimit * 100 : 0, avg: 0, alerts: [] };
  const names = S.excluded.length ? 'di luar ' + S.excluded.join(', ') : '';
  if (W.limit > 0 && W.pct >= 100) W.alerts.push({ lvl: 'bad', text: `Pengeluaran bulan ini ${names} sudah melewati batas: ${rp(monthSpend)} dari ${rp(W.limit)}.` });
  else if (W.limit > 0 && W.pct >= S.warnPct) W.alerts.push({ lvl: 'warn', text: `Pengeluaran bulan ini ${names} sudah ${Math.round(W.pct)}% dari batas (${rp(monthSpend)} dari ${rp(W.limit)}).` });
  const t0 = sod(new Date()), from = ymd(addDays(t0, -30)), yest = ymd(addDays(t0, -1));
  const past = warnable.filter(t => t.date >= from && t.date <= yest);
  if (past.length) {
    const first = past.reduce((m, t) => t.date < m ? t.date : m, past[0].date);
    const days = Math.min(30, Math.max(7, Math.round((parseD(yest) - parseD(first)) / 864e5) + 1));
    W.avg = sum(past) / days;
  }
  if (W.avg > 0 && todaySpend >= S.minDaily && todaySpend > S.dailyMultiplier * W.avg)
    W.alerts.push({ lvl: 'warn', text: `Pengeluaran hari ini ${rp(todaySpend)} sekitar ${(todaySpend / W.avg).toFixed(1).replace('.', ',')}x rata-rata harianmu (${rp(W.avg)}).` });
  return W;
}
function alertsHtml(W) {
  let h = '';
  if (W.limit > 0) {
    const cls = W.pct >= 100 ? 'bad' : W.pct >= state.settings.warnPct ? 'warn' : '';
    const names = state.settings.excluded.length ? 'di luar ' + state.settings.excluded.join(', ') : '';
    h += `<div class="budget glass"><div class="budget-top"><small>Pengeluaran bulan ini ${esc(names)}</small><b class="${cls}">${Math.round(W.pct)}%</b></div>
      <div class="track"><i class="fill budget-fill ${cls}" style="width:${Math.min(100, W.pct)}%"></i></div>
      <span>${rp(W.monthSpend)} dari batas ${rp(W.limit)}</span></div>`;
  }
  return h + W.alerts.map(a => `<div class="alert ${a.lvl}">${esc(a.text)}</div>`).join('');
}

/* ---------- Render: periode ---------- */
const PERIODS = [['today', 'Hari ini'], ['week', 'Minggu ini'], ['month', 'Bulan ini'], ['custom', 'Kustom']];
function renderPeriodBars() {
  const r = getRange();
  const html = `<div class="chips-row">${PERIODS.map(([k, l]) => `<button class="pill ${state.period === k ? 'active' : ''}" data-period="${k}">${l}</button>`).join('')}</div>` +
    (state.period === 'custom' ? `<div class="custom-range"><input class="field" type="date" data-cfrom value="${r.from}"><span class="muted">–</span><input class="field" type="date" data-cto value="${r.to}"></div>` : '') +
    `<div class="range-label">${r.from === r.to ? fmtDate(r.from) : fmtShort(r.from) + ' – ' + fmtShort(r.to)}</div>`;
  $$('[data-period-bar]').forEach(el => el.innerHTML = html);
}

/* ---------- Render: beranda ---------- */
const txItem = t => `<button class="tx" data-id="${esc(t.id)}">
  <span class="dot ${t.type}"></span>
  <span class="tx-main"><b>${esc(t.category)}</b><small>${t.type === 'saving' ? 'Tabungan · ' : ''}${t.note ? esc(t.note) + ' · ' : ''}${fmtShort(t.date)} ${t.time}</small></span>
  <span class="amt ${t.type}">${t.type === 'income' ? '+' : t.type === 'expense' ? '-' : ''}${rp(t.amount)}</span></button>`;

function chg(c, p, goodWhenUp) {
  if (!(p > 0)) return { v: '—', cls: '', s: 'Belum ada data periode sebelumnya' };
  const d = (c - p) / p * 100, up = d > 0.5, down = d < -0.5;
  return { v: up ? `▲ ${Math.round(d)}%` : down ? `▼ ${Math.abs(Math.round(d))}%` : 'Sama', cls: !up && !down ? '' : (up === goodWhenUp ? 'good' : 'bad'), s: '' };
}
const icard = (t, v, s, cls = '') => `<div class="icard glass"><small>${t}</small><b class="${cls}">${v}</b><span>${s}</span></div>`;

function savingCard(SV) {
  if (!state.tx.some(t => t.type === 'saving'))
    return `<div class="save-card glass"><div><small>Tabungan / dana darurat</small><div><b>Belum ada catatan</b></div><span>Mulai dengan mencatat saldo awal yang sudah ada.</span></div><button class="btn ghost" data-open="saving" data-cat="Saldo awal">Catat saldo awal</button></div>`;
  return `<div class="save-card glass"><div><small>Total tabungan / dana darurat</small><div class="save-amt">${rp(SV.total)}</div><span>Periode ini: ${SV.net >= 0 ? 'disisihkan ' : 'ditarik '}${rp(Math.abs(SV.net))}</span></div><button class="btn ghost" data-open="saving" data-cat="Setoran">Setor</button></div>`;
}

function renderHome() {
  const body = $('#homeBody');
  if (!state.ready) { body.innerHTML = '<div class="skel" style="height:150px"></div><div class="skel" style="height:110px"></div><div class="skel" style="height:200px"></div>'; return; }
  const I = insights(), { T, P } = I, W = warnState(), SV = savingsInfo(I.r);
  const prevL = `${fmtShort(I.p.from)} – ${fmtShort(I.p.to)}`;
  const ce = chg(T.expense, P.expense, false), ci = chg(T.income, P.income, true);
  const recent = state.tx.slice().sort(cmpTx).slice(0, 5);
  body.innerHTML = `
    <div class="hero glass">
      <small>Saldo bersih</small>
      <div class="hero-amt ${T.balance < 0 ? 'neg' : ''}">${rp(T.balance)}</div>
      <div class="hero-row">
        <div><small><span class="dot income"></span>Pemasukan</small><b class="income">${rp(T.income)}</b></div>
        <div><small><span class="dot expense"></span>Pengeluaran</small><b class="expense">${rp(T.expense)}</b></div>
        <div class="wide"><small><span class="dot saving"></span>${T.saved < 0 ? 'Ditarik dari tabungan' : 'Disisihkan ke tabungan'}</small><b class="amt saving">${rp(Math.abs(T.saved))}</b></div>
      </div>
    </div>
    ${alertsHtml(W)}
    ${savingCard(SV)}
    <h2 class="sec">Insight</h2>
    <div class="grid2">
      ${icard('Kategori terbesar', I.top ? esc(I.top[0]) : '—', I.top ? `${rp(I.top[1])} · ${Math.round(I.top[1] / T.expense * 100)}% pengeluaran` : 'Belum ada pengeluaran')}
      ${icard('Rata-rata harian', rp(T.expense / I.days), `pengeluaran selama ${I.days} hari`)}
      ${icard('Pengeluaran vs lalu', ce.v, ce.s || `Sebelumnya ${rp(P.expense)} (${prevL})`, ce.cls)}
      ${icard('Pemasukan vs lalu', ci.v, ci.s || `Sebelumnya ${rp(P.income)} (${prevL})`, ci.cls)}
    </div>
    <div class="sec-row"><h2 class="sec">Transaksi terbaru</h2><button class="link" data-go="history">Lihat semua</button></div>
    <div class="list glass">${recent.length ? recent.map(txItem).join('') : empty('Belum ada transaksi', 'Ketuk tombol + untuk mencatat yang pertama')}</div>`;
}

/* ---------- Render: grafik ---------- */
const charts = {};
const PALETTE = ['#F28B82', '#5FD3A8', '#7DC4E4', '#E8B85A', '#B79CE8', '#F2A0C4', '#F0A36B', '#A7B0BA'];
function mkChart(id, cfg) {
  if (charts[id]) charts[id].destroy();
  const el = document.getElementById(id);
  if (!el || !window.Chart) return;
  if (!Chart._kk) { Chart.defaults.color = '#A7B0BA'; Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, sans-serif"; Chart._kk = 1; }
  charts[id] = new Chart(el, cfg);
}
const compact = v => v >= 1e6 ? (v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt' : v >= 1e3 ? Math.round(v / 1e3) + ' rb' : v;

function trendSeries() {
  const inc = [], exp = [], labels = [];
  const add = (t, i) => { if (t.type === 'income') inc[i] += t.amount; else if (t.type === 'expense') exp[i] += t.amount; };
  if (state.trend === 'month') {
    const now = new Date(), keys = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); keys.push(d.getFullYear() + '-' + pad(d.getMonth() + 1)); labels.push(BLN[d.getMonth()]); inc.push(0); exp.push(0); }
    state.tx.forEach(t => { const i = keys.indexOf(t.date.slice(0, 7)); if (i >= 0) add(t, i); });
    return { labels, inc, exp, note: '6 bulan terakhir' };
  }
  const r = getRange(), today = sod(new Date());
  let e = parseD(r.to); if (e > today) e = today;
  let f = parseD(r.from);
  let n = Math.round((e - f) / 864e5) + 1;
  let note = 'Per hari pada periode terpilih';
  if (n > 62) { f = addDays(e, -61); n = 62; note = '62 hari terakhir dari periode terpilih'; }
  const idx = {};
  for (let i = 0; i < n; i++) { const d = addDays(f, i); idx[ymd(d)] = i; labels.push(n > 14 ? String(d.getDate()) : `${d.getDate()} ${BLN[d.getMonth()]}`); inc.push(0); exp.push(0); }
  state.tx.forEach(t => { const i = idx[t.date]; if (i !== undefined) add(t, i); });
  return { labels, inc, exp, note };
}

function renderCharts() {
  const r = getRange(), cur = state.tx.filter(t => inRange(t, r)), T = totals(cur);
  const max = Math.max(T.income, T.expense, 1);
  $('#cmpBars').innerHTML = `
    <div class="bar-row"><span>Pemasukan</span><div class="track"><i class="fill income" style="width:${T.income / max * 100}%"></i></div><b class="income">${rp(T.income)}</b></div>
    <div class="bar-row"><span>Pengeluaran</span><div class="track"><i class="fill expense" style="width:${T.expense / max * 100}%"></i></div><b class="expense">${rp(T.expense)}</b></div>
    <div class="cmp-foot">Selisih <b class="${T.income - T.expense < 0 ? 'expense' : 'income'}">${rp(T.income - T.expense)}</b></div>`;

  const I = insights();
  const has = I.entries.length > 0;
  $('#donutBox').classList.toggle('hidden', !has);
  $('#donutEmpty').classList.toggle('hidden', has);
  $('#donutEmpty').innerHTML = empty('Belum ada pengeluaran', 'Pada periode ini belum ada data');
  if (has) {
    mkChart('donut', { type: 'doughnut',
      data: { labels: I.entries.map(e => e[0]), datasets: [{ data: I.entries.map(e => e[1]), backgroundColor: I.entries.map((_, i) => PALETTE[i % PALETTE.length]), borderWidth: 0 }] },
      options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + rp(c.parsed) } } } } });
    $('#legend').innerHTML = I.entries.map((e, i) => `<div class="lg-row"><span class="dot" style="background:${PALETTE[i % PALETTE.length]}"></span><span>${esc(e[0])}</span><b>${rp(e[1])}</b><small>${Math.round(e[1] / I.T.expense * 100)}%</small></div>`).join('');
  }

  const S = trendSeries(), any = S.inc.some(v => v) || S.exp.some(v => v);
  $('#trendBox').classList.toggle('hidden', !any);
  $('#trendEmpty').classList.toggle('hidden', any);
  $('#trendEmpty').innerHTML = empty('Belum ada data', 'Grafik muncul setelah ada transaksi');
  $('#trendNote').textContent = S.note;
  if (any) mkChart('trend', { type: 'line',
    data: { labels: S.labels, datasets: [
      { label: 'Pemasukan', data: S.inc, borderColor: '#5FD3A8', backgroundColor: 'rgba(95,211,168,.12)', tension: .3, fill: true, pointRadius: S.labels.length <= 31 ? 2 : 0, borderWidth: 2 },
      { label: 'Pengeluaran', data: S.exp, borderColor: '#F28B82', backgroundColor: 'rgba(242,139,130,.12)', tension: .3, fill: true, pointRadius: S.labels.length <= 31 ? 2 : 0, borderWidth: 2 }] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true, grid: { color: 'rgba(247,244,238,.08)' }, ticks: { callback: compact } } },
      plugins: { legend: { labels: { boxWidth: 10, usePointStyle: true } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${rp(c.parsed.y)}` } } } } });
}

/* ---------- Render: riwayat ---------- */
function filteredHistory() {
  const { q, cat, from, to } = state.hist, s = q.trim().toLowerCase();
  return state.tx.filter(t => (!cat || t.category === cat) && (!from || t.date >= from) && (!to || t.date <= to) &&
    (!s || `${t.category} ${t.note} ${t.amount}`.toLowerCase().includes(s))).sort(cmpTx);
}
function renderHistory() {
  const names = [...new Set([...state.cats.expense.map(c => c.name), ...state.cats.income.map(c => c.name), ...(state.cats.saving || []).map(c => c.name), ...state.tx.map(t => t.category)])].sort();
  $('#hCat').innerHTML = '<option value="">Semua kategori</option>' + names.map(c => `<option value="${esc(c)}" ${c === state.hist.cat ? 'selected' : ''}>${esc(c)}</option>`).join('');
  renderHistoryList();
}
function renderHistoryList() {
  if (!state.ready) { $('#hList').innerHTML = '<div class="skel" style="height:260px"></div>'; return; }
  const list = filteredHistory(), shown = list.slice(0, state.hist.limit);
  let html = '', last = '';
  shown.forEach(t => { if (t.date !== last) { last = t.date; html += `<div class="day-h">${dayLabel(t.date)}</div>`; } html += txItem(t); });
  $('#hList').innerHTML = html ? `<div class="list glass">${html}</div>` : empty('Tidak ada transaksi', 'Coba ubah kata kunci atau filter');
  $('#hCount').textContent = `${list.length} transaksi`;
  $('#hMore').classList.toggle('hidden', list.length <= state.hist.limit);
}

/* ---------- Navigasi ---------- */
function render() {
  renderPeriodBars();
  if (state.view === 'home') renderHome();
  else if (state.view === 'charts') renderCharts();
  else if (state.view === 'history') renderHistory();
}
function go(view) {
  state.view = view;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav').forEach(n => n.classList.toggle('active', n.dataset.go === view));
  render(); window.scrollTo(0, 0);
}
function setPeriod(p) {
  state.period = p;
  if (p === 'custom' && !state.custom.from) { const t = sod(new Date()); state.custom = { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(t) }; }
  render();
}

/* ---------- Form tambah / edit ---------- */
const form = { mode: 'add', type: 'expense', cat: '', tx: null, busy: false };
function renderChips() {
  const list = (state.cats[form.type] || []).slice();
  if (form.cat && !list.some(c => c.name === form.cat)) list.unshift({ name: form.cat, desc: '' });
  $('#catLabel').textContent = form.type === 'saving' ? 'Jenis' : 'Kategori';
  $('#chips').innerHTML = list.length
    ? list.map(c => `<button type="button" class="chip ${c.name === form.cat ? 'active' : ''}" data-cat="${esc(c.name)}">${esc(c.name)}</button>`).join('')
    : '<span class="muted">Belum ada kategori. Isi tabel kategori di spreadsheet.</span>';
  const cur = list.find(c => c.name === form.cat);
  $('#catDesc').textContent = cur ? cur.desc : '';
}
function setFormType(t) {
  form.type = t;
  $$('#typeSeg [data-type]').forEach(b => b.classList.toggle('active', b.dataset.type === t));
  renderChips();
}
function openSheet(tx, forceType, forceCat) {
  form.mode = tx ? 'edit' : 'add'; form.tx = tx || null; form.cat = tx ? tx.category : (forceCat || '');
  $('#sheetTitle').textContent = tx ? 'Edit Transaksi' : 'Tambah Transaksi';
  $('#amount').value = tx ? num(tx.amount) : '';
  $('#date').value = tx ? tx.date : ymd(new Date());
  $('#note').value = tx ? tx.note : '';
  $('#formErr').textContent = '';
  $('#btnDelete').classList.toggle('hidden', !tx);
  $$('#typeSeg button').forEach(b => b.disabled = !!tx);
  const saved = localStorage.getItem('kk_type');
  setFormType(tx ? tx.type : (TYPES.includes(forceType) ? forceType : (TYPES.includes(saved) ? saved : 'expense')));
  $('#sheet').classList.add('open'); $('#sheet').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  history.pushState({ sheet: true }, '');
  setTimeout(() => $('#amount').focus(), 280);
}
function closeSheet(fromPop) {
  if (!$('#sheet').classList.contains('open')) return;
  $('#sheet').classList.remove('open'); $('#sheet').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (!fromPop && history.state && history.state.sheet) history.back();
}
function setBusy(b) {
  form.busy = b; $('#btnSave').disabled = b; $('#btnDelete').disabled = b;
  $('#btnSave').textContent = b ? 'Menyimpan…' : 'Simpan';
}
function formError(msg) {
  $('#formErr').textContent = msg;
  const p = $('.sheet-panel'); p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake');
}
async function submitForm(e) {
  e.preventDefault();
  if (form.busy) return;
  const raw = $('#amount').value.replace(/\D/g, '');
  if (!raw) return formError('Nominal wajib diisi');
  const amount = Number(raw);
  if (!(amount > 0)) return formError('Nominal harus lebih dari 0');
  if (!form.cat) return formError(form.type === 'saving' ? 'Pilih jenis dulu' : 'Pilih kategori dulu');
  const payload = { type: form.type, amount, category: form.cat, date: $('#date').value || ymd(new Date()), note: $('#note').value.trim() };
  $('#formErr').textContent = '';
  setBusy(true);
  try {
    if (form.mode === 'add') {
      const res = await api('add', payload);
      state.tx.push(res.tx);
      const W = form.type === 'expense' && !isExcluded(form.cat) ? warnState() : null;
      if (W && W.alerts.length) toast(`Tersimpan. Perhatian: ${W.alerts[0].text}`, 'warn', 6500);
      else toast(`Tersimpan: ${TYPE_LABEL[form.type]} ${rp(amount)}`);
    } else {
      const res = await api('update', { ...payload, row: form.tx.row, sig: form.tx.sig });
      const i = state.tx.findIndex(x => x.id === form.tx.id);
      if (i >= 0) state.tx[i] = res.tx;
      toast('Perubahan tersimpan');
    }
    localStorage.setItem('kk_type', form.type);
    saveCache(); closeSheet(); render();
  } catch (err) {
    if (err.auth) { closeSheet(); showLock('PIN salah atau berubah, masukkan lagi'); }
    else toast('Gagal menyimpan: ' + err.message, 'err');
  } finally { setBusy(false); }
}
function confirmBox(title, text, okText) {
  return new Promise(res => {
    $('#cTitle').textContent = title; $('#cText').textContent = text; $('#cYes').textContent = okText;
    const m = $('#confirm'); m.classList.add('open');
    const done = v => { m.classList.remove('open'); res(v); };
    $('#cYes').onclick = () => done(true); $('#cNo').onclick = () => done(false);
  });
}
async function deleteCurrent() {
  const t = form.tx; if (!t) return;
  const ok = await confirmBox('Hapus transaksi ini?', `${t.category} · ${rp(t.amount)} · ${fmtShort(t.date)}. Baris ini akan dihapus dari spreadsheet.`, 'Hapus');
  if (!ok) return;
  setBusy(true);
  try {
    await api('delete', { type: t.type, row: t.row, sig: t.sig });
    state.tx = state.tx.filter(x => x.id !== t.id);
    closeSheet(); toast('Transaksi dihapus'); render(); refresh();
  } catch (err) { toast('Gagal menghapus: ' + err.message, 'err'); }
  finally { setBusy(false); }
}

/* ---------- Muat data & PIN ---------- */
async function refresh(strict) {
  setLoading(true);
  try {
    const res = await api('bootstrap');
    state.tx = res.tx;
    state.cats = Object.assign({ income: [], expense: [], saving: [] }, res.cats);
    state.settings = Object.assign({}, DEFAULT_SETTINGS, res.settings || {});
    state.ready = true;
    saveCache(); render();
  } catch (e) {
    if (e.auth && !strict) { localStorage.removeItem('kk_pin'); state.pin = ''; showLock('PIN salah atau berubah, masukkan lagi'); return; }
    if (strict) throw e;
    toast(e.message + (state.ready ? ' — menampilkan data tersimpan' : ''), 'err');
  } finally { setLoading(false); }
}
function showLock(msg) {
  $('#app').classList.add('hidden'); $('#lock').classList.remove('hidden');
  $('#pinErr').textContent = msg || ''; $('#pinInput').value = '';
  setTimeout(() => $('#pinInput').focus(), 100);
}
async function tryLogin() {
  const pin = $('#pinInput').value.trim();
  if (!pin) { $('#pinErr').textContent = 'PIN wajib diisi'; return; }
  state.pin = pin; $('#pinBtn').disabled = true; $('#pinBtn').textContent = 'Memeriksa…'; $('#pinErr').textContent = '';
  try {
    await refresh(true);
    localStorage.setItem('kk_pin', pin);
    $('#lock').classList.add('hidden'); $('#app').classList.remove('hidden'); go('home');
  } catch (e) { state.pin = ''; $('#pinErr').textContent = e.message; }
  finally { $('#pinBtn').disabled = false; $('#pinBtn').textContent = 'Buka'; }
}

/* ---------- Event ---------- */
function bind() {
  document.addEventListener('click', e => {
    let n;
    if ((n = e.target.closest('[data-period]'))) return setPeriod(n.dataset.period);
    if ((n = e.target.closest('[data-go]'))) return go(n.dataset.go);
    if ((n = e.target.closest('[data-open]'))) return openSheet(null, n.dataset.open, n.dataset.cat);
    if ((n = e.target.closest('[data-id]'))) { const t = state.tx.find(x => x.id === n.dataset.id); if (t) openSheet(t); return; }
    if ((n = e.target.closest('[data-trend]'))) { state.trend = n.dataset.trend; $$('#trendSeg button').forEach(b => b.classList.toggle('active', b === n)); return renderCharts(); }
    if ((n = e.target.closest('#chips [data-cat]'))) { form.cat = n.dataset.cat; $('#formErr').textContent = ''; return renderChips(); }
    if ((n = e.target.closest('#typeSeg [data-type]'))) { if (form.mode === 'add') { form.cat = ''; setFormType(n.dataset.type); } }
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-cfrom]')) { state.custom.from = e.target.value; render(); }
    if (e.target.matches('[data-cto]')) { state.custom.to = e.target.value; render(); }
  });
  $('#fab').onclick = () => openSheet();
  $('#sheetBackdrop').onclick = () => closeSheet();
  window.addEventListener('popstate', () => closeSheet(true));
  $('#txForm').addEventListener('submit', submitForm);
  $('#btnDelete').onclick = deleteCurrent;
  $('#amount').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 12); e.target.value = d ? num(Number(d)) : ''; });
  $('#btnRefresh').onclick = () => refresh();
  $('#btnReload').onclick = () => refresh();
  $('#btnLock').onclick = () => { localStorage.removeItem('kk_pin'); localStorage.removeItem('kk_cache'); state.pin = ''; state.tx = []; state.ready = false; showLock(); };
  $('#pinBtn').onclick = tryLogin;
  $('#pinInput').addEventListener('keydown', e => { if (e.key === 'Enter') tryLogin(); });
  $('#hSearch').addEventListener('input', e => { state.hist.q = e.target.value; state.hist.limit = 50; renderHistoryList(); });
  $('#hCat').onchange = e => { state.hist.cat = e.target.value; state.hist.limit = 50; renderHistoryList(); };
  $('#hFrom').onchange = e => { state.hist.from = e.target.value; state.hist.limit = 50; renderHistoryList(); };
  $('#hTo').onchange = e => { state.hist.to = e.target.value; state.hist.limit = 50; renderHistoryList(); };
  $('#hMore').onclick = () => { state.hist.limit += 50; renderHistoryList(); };
  $('#hReset').onclick = () => { state.hist = { q: '', cat: '', from: '', to: '', limit: 50 }; $('#hSearch').value = ''; $('#hFrom').value = ''; $('#hTo').value = ''; renderHistory(); };
  let deferred;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('#btnInstall').classList.remove('hidden'); });
  $('#btnInstall').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#btnInstall').classList.add('hidden'); };
}

function init() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (CFG.SHEET_URL) $('#sheetLink').href = CFG.SHEET_URL; else $('#sheetLink').classList.add('hidden');
  bind();
  if (!state.pin) { showLock(); return; }
  $('#app').classList.remove('hidden');
  if (loadCache()) state.ready = true;
  render(); refresh();
}
init();
})();
