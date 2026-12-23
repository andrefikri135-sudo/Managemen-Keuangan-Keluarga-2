// Lima halaman utama + pengaturan. Setiap fungsi menerima state dan mengembalikan HTML + pemasang event.
import * as C from './calc.js';
import { $, esc, money, fmtDate, fmtMonth, progress, barChart, chart, options, icon } from './ui.js';
import { ACCOUNT_TYPES, FALLBACK } from './validate.js';

export const filters = { q: '', from: '', to: '', category: '', type: '', account: '', sort: 'new', limit: 50 };
export const view = { month: C.today().slice(0, 7), period: 'bulanan', anchor: C.today() };

const byId = (list, id) => list.find(x => x.id === id);
export const sortTx = (list, dir = 'new') => [...list].sort((a, b) => (dir === 'new' ? -1 : 1) * (a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)));

export function txRow(state, t) {
  const acc = byId(state.accounts, t.accountId)?.name;
  const title = t.type === 'transfer' ? `Transfer ke ${byId(state.accounts, t.toAccountId)?.name}` : byId(state.categories, t.categoryId)?.name;
  const sign = { income: '+', expense: '−', transfer: '' }[t.type];
  return `<li><button class="row" data-action="edit-tx" data-id="${esc(t.id)}">
    <span class="grow"><b>${esc(title)}</b><small>${fmtDate(t.date)} · ${esc(acc)}${t.note ? ' · ' + esc(t.note) : ''}</small></span>
    <b class="${t.type}">${sign}${money(t.amount)}</b></button></li>`;
}
const txList = (state, list, empty) => list.length ? `<ul class="list">${list.map(t => txRow(state, t)).join('')}</ul>` : `<p class="empty">${empty}</p>`;
const stat = (label, value, cls = '') => `<div class="card stat"><small>${label}</small><b class="${cls}">${value}</b></div>`;
const pct = v => v === null ? '–' : v.toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
const monthPicker = () => `<div class="stepper"><button data-action="month" data-dir="-1" aria-label="Bulan sebelumnya">‹</button>
  <input type="month" id="month" value="${view.month}" aria-label="Bulan"><button data-action="month" data-dir="1" aria-label="Bulan berikutnya">›</button></div>`;

export function dashboard(state) {
  const month = C.today().slice(0, 7);
  const bal = C.balances(state.accounts, state.transactions);
  const s = C.summary(C.inRange(state.transactions, C.monthRange(month)));
  const b = C.budgetStatus(state.budgets, state.transactions, month);
  const alerts = [b.total?.explicit ? { ...b.total, name: 'Anggaran bulanan' } : null, ...b.items.map(i => ({ ...i, name: byId(state.categories, i.categoryId)?.name }))]
    .filter(x => x && (x.level === 'warn' || x.level === 'over'));
  const html = `
    <section class="hero card"><small>Total saldo seluruh akun</small><strong id="total">${money(C.sum(bal))}</strong>
      <div class="chips">${state.accounts.map(a => `<button data-action="account" data-id="${esc(a.id)}">${esc(a.name)} <b>${money(bal[a.id])}</b></button>`).join('')}</div></section>
    <h2 class="section">${fmtMonth(month)}</h2>
    <div class="grid">
      ${stat('Pemasukan', money(s.income), 'income')}${stat('Pengeluaran', money(s.expense), 'expense')}
      ${stat('Selisih', money(s.net), s.net < 0 ? 'expense' : 'income')}${stat('Sisa anggaran', b.total ? money(b.total.left) : 'Belum diatur', b.total?.left < 0 ? 'expense' : '')}
      ${stat('Persentase tabungan', pct(s.savingRate), s.savingRate < 0 ? 'expense' : '')}
    </div>
    ${alerts.map(a => `<p class="alert ${a.level}">${a.level === 'over' ? '⛔ Terlampaui' : '⚠️ Hampir habis'}: ${esc(a.name)} (${pct(a.pct)})</p>`).join('')}
    <section class="card"><h2>6 bulan terakhir</h2><div class="chart"><canvas id="c1"></canvas></div></section>
    <section class="card"><h2>Transaksi terbaru</h2>${txList(state, sortTx(state.transactions).slice(0, 5), 'Belum ada transaksi. Ketuk tombol + untuk mulai.')}</section>`;
  return { html, mount() {
    const months = [5, 4, 3, 2, 1, 0].map(i => C.shiftPeriod('bulanan', month + '-01', -i).slice(0, 7));
    const data = months.map(m => C.summary(C.inRange(state.transactions, C.monthRange(m))));
    barChart($('#c1'), months.map(m => new Date(m + '-01T00:00:00').toLocaleDateString('id-ID', { month: 'short' })), data.map(d => d.income), data.map(d => d.expense));
  } };
}

export function filtered(state) {
  const f = filters, q = f.q.trim().toLowerCase();
  return sortTx(state.transactions.filter(t => {
    if (f.from && t.date < f.from) return false;
    if (f.to && t.date > f.to) return false;
    if (f.type && t.type !== f.type) return false;
    if (f.category && t.categoryId !== f.category) return false;
    if (f.account && t.accountId !== f.account && t.toAccountId !== f.account) return false;
    if (!q) return true;
    return [t.note, byId(state.categories, t.categoryId)?.name, byId(state.accounts, t.accountId)?.name, byId(state.accounts, t.toAccountId)?.name, String(t.amount), money(t.amount)]
      .join(' ').toLowerCase().includes(q);
  }), f.sort);
}

export function transactions(state) {
  const f = filters;
  const active = ['from', 'to', 'category', 'type', 'account'].some(k => f[k]);
  const html = `<input type="search" id="q" placeholder="Cari catatan, kategori, nominal…" value="${esc(f.q)}" aria-label="Cari transaksi">
    <details class="card"${active ? ' open' : ''}><summary>Filter &amp; urutkan</summary><div class="filters">
      <label>Dari<input type="date" data-filter="from" value="${f.from}"></label><label>Sampai<input type="date" data-filter="to" value="${f.to}"></label>
      <label>Jenis<select data-filter="type">${options([['', 'Semua'], ['income', 'Pemasukan'], ['expense', 'Pengeluaran'], ['transfer', 'Transfer']], f.type)}</select></label>
      <label>Kategori<select data-filter="category">${options([['', 'Semua'], ...state.categories.map(c => [c.id, c.name])], f.category)}</select></label>
      <label>Akun<select data-filter="account">${options([['', 'Semua'], ...state.accounts.map(a => [a.id, a.name])], f.account)}</select></label>
      <label>Urutan<select data-filter="sort">${options([['new', 'Terbaru'], ['old', 'Terlama']], f.sort)}</select></label>
      <button data-action="reset-filter">Reset filter</button></div></details>
    <div id="results"></div>`;
  const draw = () => {
    const list = filtered(state), s = C.summary(list);
    $('#results').innerHTML = `<p class="muted">${list.length} transaksi · <span class="income">+${money(s.income)}</span> · <span class="expense">−${money(s.expense)}</span></p>
      <section class="card">${txList(state, list.slice(0, f.limit), 'Tidak ada transaksi yang cocok.')}
      ${list.length > f.limit ? '<button class="block" data-action="more">Tampilkan lebih banyak</button>' : ''}</section>`;
  };
  return { html, draw, mount() {
    draw();
    $('#q').oninput = e => { f.q = e.target.value; f.limit = 50; draw(); };
    document.querySelectorAll('[data-filter]').forEach(el => el.onchange = () => { f[el.dataset.filter] = el.value; f.limit = 50; draw(); });
  } };
}

export function budgets(state) {
  const b = C.budgetStatus(state.budgets, state.transactions, view.month);
  const card = (name, x, id) => `<button class="card budget" data-action="edit-budget" data-id="${esc(id)}">
    <span class="between"><b>${esc(name)}</b><b>${pct(x.pct)}</b></span>${progress(x.pct, x.level)}
    <span class="between"><small>Terpakai ${money(x.used)} dari ${money(x.amount ?? x.limit)}</small><small class="${x.left < 0 ? 'expense' : ''}">Sisa ${money(x.left)}</small></span>
    ${x.level === 'over' ? `<span class="alert over">⛔ Anggaran terlampaui ${money(-x.left)}</span>` : x.level === 'warn' ? '<span class="alert warn">⚠️ Sudah mencapai 80% atau lebih</span>' : ''}</button>`;
  const html = `${monthPicker()}
    ${b.total ? card(b.total.explicit ? 'Anggaran bulanan' : 'Total anggaran kategori', b.total, 'TOTAL') : ''}
    ${b.items.map(i => card(byId(state.categories, i.categoryId)?.name, i, i.categoryId)).join('')}
    ${!b.total ? '<p class="empty">Belum ada anggaran untuk bulan ini.</p>' : ''}
    <div class="actions"><button class="primary" data-action="add-budget">+ Anggaran kategori</button>
      <button data-action="edit-budget" data-id="TOTAL">Atur anggaran bulanan</button>
      <button data-action="copy-budget">Salin dari bulan lalu</button></div>`;
  return { html };
}

export function savings(state) {
  const html = `<p class="muted">Dana target adalah catatan alokasi. Menambah dana di sini tidak mengubah saldo akun.</p>
    ${state.goals.map(g => {
      const saved = C.goalSaved(g.id, state.goalEntries), p = saved / g.target * 100;
      const months = g.date ? (C.parseDate(g.date).getFullYear() - new Date().getFullYear()) * 12 + C.parseDate(g.date).getMonth() - new Date().getMonth() : 0;
      const hint = saved >= g.target ? '🎉 Target tercapai' : !g.date ? '' : g.date < C.today() ? 'Tanggal target sudah lewat' : `Perlu ±${money(Math.ceil((g.target - saved) / Math.max(1, months)))} per bulan`;
      return `<section class="card goal"><span class="between"><b>${esc(g.name)}</b><b>${pct(p)}</b></span>${progress(p)}
        <span class="between"><small>Terkumpul ${money(saved)}</small><small>Target ${money(g.target)}</small></span>
        <small>${g.date ? 'Tanggal target ' + fmtDate(g.date) : 'Tanpa tanggal target'}${hint ? ' · ' + hint : ''}</small>
        <div class="actions"><button class="primary" data-action="fund" data-id="${esc(g.id)}">Tambah / tarik dana</button>
        <button data-action="edit-goal" data-id="${esc(g.id)}">Ubah</button></div></section>`;
    }).join('') || '<p class="empty">Belum ada target tabungan.</p>'}
    <button class="primary block" data-action="add-goal">+ Target baru</button>`;
  return { html };
}

export function reports(state) {
  const range = C.periodRange(view.period, view.anchor);
  const list = C.inRange(state.transactions, range), s = C.summary(list);
  const cats = Object.entries(s.byCategory).map(([id, v]) => ({ name: byId(state.categories, id)?.name, v })).sort((a, b) => b.v - a.v);
  const label = view.period === 'harian' ? fmtDate(range[0]) : view.period === 'mingguan' ? `${fmtDate(range[0])} – ${fmtDate(range[1])}`
    : view.period === 'tahunan' ? range[0].slice(0, 4) : fmtMonth(range[0].slice(0, 7));
  const colors = ['#0f766e', '#ea580c', '#2563eb', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d', '#dc2626', '#64748b'];
  const html = `<div class="tabs">${['harian', 'mingguan', 'bulanan', 'tahunan'].map(p => `<button data-action="period" data-id="${p}" class="${p === view.period ? 'on' : ''}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}</div>
    <div class="stepper"><button data-action="shift" data-dir="-1" aria-label="Sebelumnya">‹</button><label class="grow"><b id="period-label">${label}</b><input type="date" id="anchor" value="${view.anchor}" aria-label="Pilih tanggal periode"></label><button data-action="shift" data-dir="1" aria-label="Berikutnya">›</button></div>
    <div class="grid">${stat('Total pemasukan', money(s.income), 'income')}${stat('Total pengeluaran', money(s.expense), 'expense')}
      ${stat('Sisa saldo akhir periode', money(C.sum(C.balances(state.accounts, state.transactions, range[1]))))}${stat('Persentase ditabung', pct(s.savingRate), s.savingRate < 0 ? 'expense' : '')}
      ${stat('Pengeluaran terbesar', cats[0] ? esc(cats[0].name) : '–')}</div>
    <section class="card"><h2>Pemasukan vs pengeluaran</h2><div class="chart"><canvas id="c1"></canvas></div></section>
    <section class="card"><h2>Pengeluaran per kategori</h2>${cats.length ? `<div class="chart"><canvas id="c2"></canvas></div>
      <ul class="list">${cats.map((c, i) => `<li class="catline"><span class="between"><span><i class="dot" style="background:${colors[i % 10]}"></i>${esc(c.name)}</span><b>${money(c.v)} · ${pct(c.v / s.expense * 100)}</b></span></li>`).join('')}</ul>` : '<p class="empty">Belum ada pengeluaran pada periode ini.</p>'}</section>
    <button class="block" data-action="csv-period">Export CSV periode ini</button>`;
  return { html, mount() {
    let labels, groups;
    if (view.period === 'tahunan') {
      labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      groups = labels.map((_, i) => C.inRange(list, C.monthRange(`${range[0].slice(0, 4)}-${String(i + 1).padStart(2, '0')}`)));
    } else {
      const days = [];
      for (let d = range[0]; d <= range[1]; d = C.shiftPeriod('harian', d, 1)) days.push(d);
      labels = days.map(d => String(Number(d.slice(8))));
      groups = days.map(d => list.filter(t => t.date === d));
    }
    const data = groups.map(C.summary);
    barChart($('#c1'), labels, data.map(d => d.income), data.map(d => d.expense));
    if (cats.length) chart($('#c2'), { type: 'doughnut', data: { labels: cats.map(c => c.name), datasets: [{ data: cats.map(c => c.v), backgroundColor: cats.map((_, i) => colors[i % 10]), borderWidth: 0 }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.label}: ${money(c.raw)}` } } } } });
    $('#anchor').onchange = e => { if (C.validDate(e.target.value)) { view.anchor = e.target.value; document.dispatchEvent(new Event('rerender')); } };
  } };
}

export function settings(state, storage) {
  const get = k => state.settings.find(s => s.key === k)?.value;
  const bal = C.balances(state.accounts, state.transactions);
  const last = get('lastBackup');
  const html = `<section class="card"><h2>Backup &amp; restore</h2>
      <p class="alert warn">Data hanya tersimpan di perangkat ini. Data bisa hilang bila data browser dihapus atau perangkat rusak. Simpan file backup secara berkala di tempat lain.</p>
      <p class="muted">Backup terakhir: ${last ? new Date(last).toLocaleString('id-ID') : 'belum pernah'}</p>
      <div class="actions"><button class="primary" data-action="backup">Simpan backup (JSON)</button><button data-action="restore">Pulihkan dari backup</button><button data-action="csv">Export transaksi (CSV)</button></div>
      <input type="file" id="file" accept=".json,application/json" hidden></section>
    <section class="card"><h2>Akun keuangan</h2><ul class="list">${state.accounts.map(a => `<li><button class="row" data-action="account" data-id="${esc(a.id)}">
      <span class="grow"><b>${esc(a.name)}</b><small>${ACCOUNT_TYPES[a.type]} · saldo awal ${money(a.initial)}</small></span><b>${money(bal[a.id])}</b></button></li>`).join('')}</ul>
      <button class="block" data-action="add-account">+ Tambah akun</button></section>
    ${['expense', 'income'].map(type => `<details class="card"><summary>Kategori ${type === 'income' ? 'pemasukan' : 'pengeluaran'}</summary><ul class="list">
      ${state.categories.filter(c => c.type === type).map(c => `<li class="between"><span>${esc(c.name)}</span><span><button data-action="edit-category" data-id="${esc(c.id)}">Ubah</button>
      ${Object.values(FALLBACK).includes(c.id) ? '' : `<button class="danger" data-action="del-category" data-id="${esc(c.id)}">Hapus</button>`}</span></li>`).join('')}</ul>
      <button class="block" data-action="add-category" data-id="${type}">+ Tambah kategori</button></details>`).join('')}
    <section class="card"><h2>Tampilan &amp; keamanan</h2>
      <label>Tema<select id="theme">${options([['auto', 'Ikuti sistem'], ['light', 'Terang'], ['dark', 'Gelap']], get('theme') || 'auto')}</select></label>
      <label class="check"><input type="checkbox" id="negative"${get('preventNegative') ? ' checked' : ''}> Cegah saldo negatif</label></section>
    <section class="card"><h2>Penyimpanan lokal</h2><p class="muted">${esc(storage)}</p><button data-action="persist">Minta penyimpanan permanen</button></section>
    <button class="block" data-action="install" id="install">Pasang aplikasi</button>`;
  return { html };
}
