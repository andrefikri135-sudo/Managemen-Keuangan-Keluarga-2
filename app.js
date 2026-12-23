import * as DB from './db.js';
import * as C from './calc.js';
import * as V from './views.js';
import { $, esc, money, fmtDate, fmtMonth, icon, toast, sheet, confirmSheet, moneyInput, options, download, clearCharts } from './ui.js';
import { ACCOUNT_TYPES, validateBackup } from './validate.js';

const PAGES = { dashboard: ['Dashboard', 'home'], transaksi: ['Transaksi', 'list'], anggaran: ['Anggaran', 'budget'], tabungan: ['Tabungan', 'save'], laporan: ['Laporan', 'chart'], pengaturan: ['Pengaturan', 'gear'] };
let state, installPrompt, storageText = 'Memeriksa…', persisted = false, current;
const channel = 'BroadcastChannel' in self ? new BroadcastChannel('kas') : null;
const page = () => Object.hasOwn(PAGES, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
const setting = k => state.settings.find(s => s.key === k)?.value;

async function storageStatus() {
  try {
    persisted = await navigator.storage?.persisted?.() || false;
    const est = await navigator.storage?.estimate?.();
    storageText = `${persisted ? 'Penyimpanan permanen aktif.' : 'Tersimpan lokal (belum permanen; browser bisa menghapusnya bila ruang penuh).'} Terpakai ${((est?.usage || 0) / 1048576).toFixed(2)} MB. ${state.transactions.length} transaksi.`;
  } catch { storageText = 'Tersimpan lokal di IndexedDB.'; }
  $('#status').textContent = persisted ? '● Tersimpan permanen' : '● Tersimpan lokal';
}

function applyTheme() {
  const t = setting('theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0f1714' : '#15803d';
}

function render() {
  const p = page(), scroll = window.scrollY, same = current?.page === p;
  const opened = same ? [...document.querySelectorAll('#view details')].map(d => d.open) : [];
  clearCharts();
  applyTheme();
  const result = p === 'dashboard' ? V.dashboard(state) : p === 'transaksi' ? V.transactions(state) : p === 'anggaran' ? V.budgets(state)
    : p === 'tabungan' ? V.savings(state) : p === 'laporan' ? V.reports(state) : V.settings(state, storageText);
  current = { page: p, ...result };
  $('#title').textContent = PAGES[p][0];
  $('#view').innerHTML = result.html;
  document.querySelectorAll('#view details').forEach((d, i) => { if (opened[i]) d.open = true; });
  result.mount?.();
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + p));
  $('#fab').hidden = !['dashboard', 'transaksi'].includes(p);
  window.scrollTo(0, same ? scroll : 0);
  if (p === 'anggaran') $('#month').onchange = e => { if (e.target.value) { view.month = e.target.value; render(); } };
  if (p === 'pengaturan') {
    $('#theme').onchange = e => run(() => DB.setSetting('theme', e.target.value));
    $('#negative').onchange = e => run(() => DB.setSetting('preventNegative', e.target.checked));
    $('#file').onchange = restore;
  }
}
const view = V.view;

async function refresh() { state = await DB.loadAll(); await storageStatus(); render(); }
// Jalankan perubahan data lalu gambar ulang.
async function run(fn, message) {
  try { const r = await fn(); await refresh(); channel?.postMessage('changed'); if (message) toast(message); return r; }
  catch (e) { toast(e.message, true); await refresh(); }
}
const save = async (fn, message = 'Tersimpan') => { await fn(); await refresh(); channel?.postMessage('changed'); toast(message); };
const askPersist = () => navigator.storage?.persist?.().then(storageStatus).catch(() => {});

function txSheet(tx) {
  let type = tx?.type || 'expense';
  const accounts = state.accounts.map(a => [a.id, a.name]);
  const cats = t => state.categories.filter(c => c.type === t).map(c => [c.id, c.name]);
  const d = sheet(tx ? 'Ubah transaksi' : 'Tambah transaksi', `
    <div class="tabs types">${[['expense', 'Pengeluaran'], ['income', 'Pemasukan'], ['transfer', 'Transfer']].map(([v, t]) => `<button type="button" data-type="${v}">${t}</button>`).join('')}</div>
    ${moneyInput('amount', tx?.amount, 'Nominal')}
    <label id="f-cat">Kategori<select name="categoryId"></select></label>
    <label><span id="l-acc">Akun</span><select name="accountId">${options(accounts, tx?.accountId || accounts[0]?.[0])}</select></label>
    <label id="f-to">Ke akun<select name="toAccountId">${options(accounts, tx?.toAccountId || accounts[1]?.[0])}</select></label>
    <label>Tanggal<input type="date" name="date" value="${tx?.date || C.today()}" required></label>
    <label>Catatan<input name="note" maxlength="200" value="${esc(tx?.note)}" placeholder="Opsional"></label>
    ${tx ? `<small class="muted">ID ${esc(tx.id)}<br>Dicatat ${new Date(tx.createdAt).toLocaleString('id-ID')}</small><button type="button" class="danger block" id="del">Hapus transaksi</button>` : ''}`,
    async f => {
      await save(() => DB.saveTransaction({ ...f, id: tx?.id, type, amount: C.parseAmount(f.amount) }));
      askPersist();
    });
  const setType = v => {
    type = v;
    d.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === v));
    $('#f-cat', d).hidden = v === 'transfer'; $('#f-to', d).hidden = v !== 'transfer';
    $('#l-acc', d).textContent = v === 'transfer' ? 'Dari akun' : v === 'income' ? 'Masuk ke akun' : 'Bayar dari akun';
    if (v !== 'transfer') $('[name=categoryId]', d).innerHTML = options(cats(v), tx?.categoryId);
  };
  d.querySelectorAll('[data-type]').forEach(b => b.onclick = () => setType(b.dataset.type));
  setType(type);
  if (tx) $('#del', d).onclick = async () => {
    if (!await confirmSheet('Hapus transaksi?', `${money(tx.amount)} pada ${fmtDate(tx.date)} akan dihapus. Saldo dan laporan ikut diperbarui.`)) return;
    try { await save(() => DB.deleteTransaction(tx.id), 'Transaksi dihapus'); d.done(); } catch (e) { toast(e.message, true); }
  };
}

// Tombol hapus di dalam sheet "ubah".
function deleteButton(d, title, message, action) {
  $('#del', d).onclick = async () => {
    if (!await confirmSheet(title, message)) return;
    try { await save(action, 'Dihapus'); d.done(); } catch (e) { toast(e.message, true); }
  };
}
const delBtn = text => `<button type="button" class="danger block" id="del">${text}</button>`;

function accountSheet(a) {
  const history = a ? V.sortTx(state.transactions.filter(t => t.accountId === a.id || t.toAccountId === a.id)) : [];
  const d = sheet(a ? a.name : 'Tambah akun', `
    <label>Nama akun<input name="name" maxlength="60" value="${esc(a?.name)}" placeholder="mis. Rekening BCA"></label>
    <label>Jenis akun<select name="type">${options(Object.entries(ACCOUNT_TYPES), a?.type)}</select></label>
    ${moneyInput('initial', a?.initial, 'Saldo awal')}
    ${a ? delBtn('Hapus akun') + `<h3>Riwayat (${history.length})</h3><ul class="list">${history.slice(0, 20).map(t => V.txRow(state, t)).join('')}</ul>${history.length ? '<button type="button" class="block" id="all">Lihat semua riwayat</button>' : ''}` : ''}`,
    f => save(() => DB.saveAccount({ ...f, id: a?.id, initial: C.parseAmount(f.initial || '0') })));
  if (!a) return;
  deleteButton(d, 'Hapus akun?', `Akun "${a.name}" akan dihapus.`, () => DB.deleteAccount(a.id));
  d.querySelectorAll('[data-action=edit-tx]').forEach(b => b.onclick = () => { d.done(); txSheet(state.transactions.find(t => t.id === b.dataset.id)); });
  if (history.length) $('#all', d).onclick = () => { d.done(); Object.assign(V.filters, { q: '', from: '', to: '', category: '', type: '', account: a.id }); if (page() === 'transaksi') render(); else location.hash = 'transaksi'; };
}

function categorySheet(c, type) {
  sheet(c ? 'Ubah kategori' : 'Tambah kategori', `<label>Nama kategori<input name="name" maxlength="60" value="${esc(c?.name)}"></label>`,
    f => save(() => DB.saveCategory({ id: c?.id, name: f.name, type: c?.type || type })));
}

function budgetSheet(categoryId) {
  const month = view.month;
  const row = state.budgets.find(b => b.month === month && b.categoryId === categoryId);
  const free = state.categories.filter(c => c.type === 'expense' && !state.budgets.some(b => b.month === month && b.categoryId === c.id));
  if (categoryId === null && !free.length) return toast('Semua kategori sudah punya anggaran.');
  const name = categoryId === 'TOTAL' ? 'Anggaran bulanan' : state.categories.find(c => c.id === categoryId)?.name;
  const d = sheet(`${categoryId === null ? 'Anggaran kategori' : name} · ${fmtMonth(month)}`, `
    ${categoryId === null ? `<label>Kategori<select name="categoryId">${options(free.map(c => [c.id, c.name]))}</select></label>` : ''}
    ${moneyInput('amount', row?.amount, 'Batas anggaran')}${row ? delBtn('Hapus anggaran') : ''}`,
    f => save(() => DB.saveBudget(month, categoryId ?? f.categoryId, C.parseAmount(f.amount))));
  if (row) deleteButton(d, 'Hapus anggaran?', 'Batas anggaran ini akan dihapus. Transaksi tidak berubah.', () => DB.deleteBudget(row.id));
}

function goalSheet(g) {
  const d = sheet(g ? 'Ubah target' : 'Target baru', `
    <label>Nama target<input name="name" maxlength="60" list="ideas" value="${esc(g?.name)}" placeholder="mis. Dana darurat"></label>
    <datalist id="ideas">${['Dana darurat', 'Pendidikan anak', 'Kendaraan', 'Renovasi rumah', 'Liburan'].map(x => `<option value="${x}">`).join('')}</datalist>
    ${moneyInput('target', g?.target, 'Nominal target')}${g ? '' : moneyInput('initial', '', 'Sudah terkumpul (opsional)')}
    <label>Tanggal target (opsional)<input type="date" name="date" value="${g?.date || ''}"></label>${g ? delBtn('Hapus target') : ''}`,
    f => save(() => DB.saveGoal({ id: g?.id, name: f.name, date: f.date, target: C.parseAmount(f.target), initial: C.parseAmount(f.initial || '0') })));
  if (g) deleteButton(d, 'Hapus target?', `Target "${g.name}" dan riwayat dananya akan dihapus.`, () => DB.deleteGoal(g.id));
}

function fundSheet(g) {
  const history = state.goalEntries.filter(e => e.goalId === g.id).sort((a, b) => b.date.localeCompare(a.date));
  sheet(g.name, `<label>Jenis<select name="dir">${options([['1', 'Tambah dana'], ['-1', 'Tarik dana']])}</select></label>
    ${moneyInput('amount', '', 'Nominal')}<label>Tanggal<input type="date" name="date" value="${C.today()}"></label>
    <ul class="list">${history.slice(0, 15).map(e => `<li class="between"><small>${fmtDate(e.date)}</small><b class="${e.amount < 0 ? 'expense' : 'income'}">${money(e.amount)}</b></li>`).join('')}</ul>`,
    f => save(() => DB.addGoalEntry(g.id, C.parseAmount(f.amount) * Number(f.dir), f.date)));
}

async function backup() {
  await run(async () => {
    await DB.setSetting('lastBackup', new Date().toISOString());
    download(`backup-keuangan-${C.today()}.json`, JSON.stringify(await DB.exportBackup(), null, 2), 'application/json');
  }, 'File backup disimpan di folder Unduhan');
}

async function restore(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 20 * 1048576) throw new Error('File terlalu besar.');
    let obj; try { obj = JSON.parse(await file.text()); } catch { throw new Error('File bukan JSON yang valid.'); }
    const data = validateBackup(obj);
    if (!await confirmSheet('Ganti semua data?', `Backup berisi ${data.accounts.length} akun, ${data.transactions.length} transaksi, ${data.goals.length} target. Semua data di perangkat ini akan DIGANTI.`, 'Ya, ganti data')) return;
    await save(() => DB.importBackup(obj), 'Data berhasil dipulihkan');
  } catch (err) { toast(`Gagal memulihkan: ${err.message} Data lama tidak diubah.`, true); }
}

const csv = (txs, name) => download(name, C.toCSV(txs, state.accounts, state.categories), 'text/csv;charset=utf-8');
const find = (store, id) => state[store].find(x => x.id === id);

const actions = {
  'add-tx': () => txSheet(),
  'edit-tx': id => txSheet(find('transactions', id)),
  account: id => accountSheet(find('accounts', id)),
  'add-account': () => accountSheet(),
  'add-category': id => categorySheet(null, id),
  'edit-category': id => categorySheet(find('categories', id)),
  'del-category': async id => {
    if (await confirmSheet('Hapus kategori?', `Transaksi di "${find('categories', id).name}" dipindahkan ke kategori "lainnya" dan anggarannya dihapus.`)) run(() => DB.deleteCategory(id), 'Kategori dihapus');
  },
  month: (_, el) => { view.month = C.shiftPeriod('bulanan', view.month + '-01', Number(el.dataset.dir)).slice(0, 7); render(); },
  'add-budget': () => budgetSheet(null),
  'edit-budget': id => budgetSheet(id),
  'copy-budget': async () => {
    const from = C.shiftPeriod('bulanan', view.month + '-01', -1).slice(0, 7);
    const n = await run(() => DB.copyBudgets(from, view.month));
    toast(n ? `${n} anggaran disalin` : 'Tidak ada anggaran baru untuk disalin');
  },
  'add-goal': () => goalSheet(),
  'edit-goal': id => goalSheet(find('goals', id)),
  fund: id => fundSheet(find('goals', id)),
  period: id => { view.period = id; render(); },
  shift: (_, el) => { view.anchor = C.shiftPeriod(view.period, view.anchor, Number(el.dataset.dir)); render(); },
  'reset-filter': () => { Object.assign(V.filters, { q: '', from: '', to: '', category: '', type: '', account: '', sort: 'new' }); render(); },
  more: () => { V.filters.limit += 50; current.draw(); },
  backup,
  restore: () => $('#file').click(),
  csv: () => csv(state.transactions, `transaksi-${C.today()}.csv`),
  'csv-period': () => { const r = C.periodRange(view.period, view.anchor); csv(C.inRange(state.transactions, r), `laporan-${r[0]}_${r[1]}.csv`); },
  persist: async () => { const ok = await navigator.storage?.persist?.(); await refresh(); toast(ok ? 'Penyimpanan permanen aktif' : 'Browser belum mengizinkan. Coba setelah aplikasi dipasang.'); },
  install: async () => {
    if (!installPrompt) return toast('Buka menu ⋮ di Chrome, lalu pilih "Instal aplikasi" / "Tambahkan ke layar utama". Abaikan bila sudah terpasang.');
    installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null;
  }
};

async function start() {
  $('nav').innerHTML = Object.entries(PAGES).filter(([k]) => k !== 'pengaturan').map(([k, [t, i]]) => `<a href="#${k}">${icon(i)}<span>${t}</span></a>`).join('');
  $('#gear').innerHTML = icon('gear'); $('#fab').innerHTML = icon('plus');
  try { await DB.open(); await refresh(); }
  catch (e) { $('#view').innerHTML = `<p class="alert over">Database lokal tidak bisa dibuka: ${esc(e.message)}. Jangan gunakan mode penyamaran.</p>`; return; }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (el && !el.closest('dialog')) actions[el.dataset.action]?.(el.dataset.id, el);
  });
  addEventListener('hashchange', render);
  document.addEventListener('rerender', render);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
  if (channel) channel.onmessage = refresh;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => { $('#offline').textContent = 'Siap offline'; })
      .catch(() => { $('#offline').textContent = 'Mode offline belum aktif'; });
  } else $('#offline').textContent = 'Perlu HTTPS agar bisa offline';
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
start();
