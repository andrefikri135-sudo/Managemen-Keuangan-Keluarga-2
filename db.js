// Lapisan IndexedDB. Struktur: lihat README.
import { balances, validAmount, validDate, today, goalSaved } from './calc.js';
import { STORES, FALLBACK, APP_ID, BACKUP_VERSION, validateBackup } from './validate.js';

const DB_NAME = 'kas-keluarga';
let db;
export const uid = () => crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + '-' + [...crypto.getRandomValues(new Uint32Array(3))].map(n => n.toString(36)).join('');

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of STORES) d.createObjectStore(s, { keyPath: s === 'settings' ? 'key' : 'id' });
      const t = r.transaction;
      t.objectStore('transactions').createIndex('date', 'date');
      seed(t);
    };
    r.onsuccess = () => { db = r.result; db.onversionchange = () => db.close(); resolve(); };
    r.onerror = () => reject(r.error);
  });
}

function seed(t) {
  const cats = t.objectStore('categories');
  const add = (type, list) => list.forEach(([id, name]) => cats.put({ id, name, type }));
  add('income', [['cat-gaji', 'Gaji'], ['cat-usaha', 'Usaha'], ['cat-bonus', 'Bonus'], [FALLBACK.income, 'Pendapatan lainnya']]);
  add('expense', ['Belanja dapur', 'Makan dan minum', 'Listrik', 'Air', 'Internet', 'Transportasi', 'Pendidikan anak', 'Kesehatan', 'Cicilan', 'Hiburan', 'Kebutuhan rumah tangga', 'Sedekah']
    .map((n, i) => ['cat-out-' + i, n]).concat([[FALLBACK.expense, 'Pengeluaran lainnya']]));
  t.objectStore('accounts').put({ id: 'acc-tunai', name: 'Dompet tunai', type: 'tunai', initial: 0 });
}

// Satu transaksi database: semua perubahan berhasil, atau tidak sama sekali.
function atomic(stores, work) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, 'readwrite');
    let error, result;
    t.oncomplete = () => resolve(result);
    t.onabort = () => reject(error || t.error || new Error('Penyimpanan gagal.'));
    const s = n => t.objectStore(n);
    Promise.resolve(work(s)).then(v => { result = v; }).catch(e => { error = e; try { t.abort(); } catch {} });
  });
}
const all = s => req(s.getAll());

export async function loadAll() {
  const t = db.transaction(STORES, 'readonly');
  const values = await Promise.all(STORES.map(n => all(t.objectStore(n))));
  return Object.fromEntries(STORES.map((n, i) => [n, values[i]]));
}

// Tolak bila ada saldo yang menjadi (semakin) negatif saat pembatasan aktif.
async function guard(s, accounts, before, after) {
  const setting = await req(s('settings').get('preventNegative'));
  if (!setting?.value) return;
  const a = balances(accounts, before), b = balances(accounts, after);
  const bad = accounts.find(x => b[x.id] < 0 && b[x.id] < a[x.id]);
  if (bad) throw new Error(`Saldo "${bad.name}" tidak cukup. Pembatasan saldo negatif sedang aktif.`);
}

export function saveTransaction(input) {
  return atomic(['transactions', 'accounts', 'categories', 'settings'], async s => {
    const [txs, accounts, categories] = await Promise.all([all(s('transactions')), all(s('accounts')), all(s('categories'))]);
    const old = input.id ? txs.find(t => t.id === input.id) : null;
    if (input.id && !old) throw new Error('Transaksi tidak ditemukan.');
    if (!['income', 'expense', 'transfer'].includes(input.type)) throw new Error('Jenis transaksi tidak valid.');
    if (!validAmount(input.amount)) throw new Error('Nominal harus lebih dari Rp0 dan masuk akal.');
    if (!validDate(input.date)) throw new Error('Tanggal tidak valid.');
    if (!accounts.some(a => a.id === input.accountId)) throw new Error('Pilih akun.');
    const transfer = input.type === 'transfer';
    if (transfer && (!accounts.some(a => a.id === input.toAccountId) || input.toAccountId === input.accountId)) throw new Error('Akun tujuan harus berbeda dari akun sumber.');
    if (!transfer && !categories.some(c => c.id === input.categoryId && c.type === input.type)) throw new Error('Pilih kategori.');
    const rec = {
      id: old?.id || uid(), date: input.date, type: input.type, amount: input.amount,
      categoryId: transfer ? null : input.categoryId, accountId: input.accountId, toAccountId: transfer ? input.toAccountId : null,
      note: String(input.note || '').trim().slice(0, 200), createdAt: old?.createdAt || new Date().toISOString()
    };
    await guard(s, accounts, txs, txs.filter(t => t.id !== rec.id).concat(rec));
    s('transactions').put(rec);
    return rec;
  });
}

export function deleteTransaction(id) {
  return atomic(['transactions', 'accounts', 'settings'], async s => {
    const [txs, accounts] = await Promise.all([all(s('transactions')), all(s('accounts'))]);
    await guard(s, accounts, txs, txs.filter(t => t.id !== id));
    s('transactions').delete(id);
  });
}

const cleanName = v => { const n = String(v || '').trim().slice(0, 60); if (!n) throw new Error('Nama wajib diisi.'); return n; };

export function saveAccount({ id, name, type, initial }) {
  return atomic(['accounts', 'transactions', 'settings'], async s => {
    if (!validAmount(initial, true)) throw new Error('Saldo awal tidak valid.');
    const [accounts, txs, setting] = await Promise.all([all(s('accounts')), all(s('transactions')), req(s('settings').get('preventNegative'))]);
    const rec = { id: id || uid(), name: cleanName(name), type, initial };
    if (accounts.some(a => a.id !== rec.id && a.name.toLowerCase() === rec.name.toLowerCase())) throw new Error('Nama akun sudah dipakai.');
    if (setting?.value && id) {
      const before = balances(accounts, txs)[id], after = balances(accounts.map(a => a.id === id ? rec : a), txs)[id];
      if (after < 0 && after < before) throw new Error('Saldo awal ini membuat saldo akun negatif.');
    }
    s('accounts').put(rec);
  });
}

export function deleteAccount(id) {
  return atomic(['accounts', 'transactions'], async s => {
    const [accounts, txs] = await Promise.all([all(s('accounts')), all(s('transactions'))]);
    if (accounts.length <= 1) throw new Error('Minimal harus ada satu akun.');
    if (txs.some(t => t.accountId === id || t.toAccountId === id)) throw new Error('Akun masih punya riwayat transaksi. Hapus atau pindahkan transaksinya dulu.');
    s('accounts').delete(id);
  });
}

export function saveCategory({ id, name, type }) {
  return atomic(['categories'], async s => {
    const list = await all(s('categories'));
    const old = list.find(c => c.id === id);
    const rec = { id: id || uid(), name: cleanName(name), type: old?.type || type };
    if (list.some(c => c.id !== rec.id && c.type === rec.type && c.name.toLowerCase() === rec.name.toLowerCase())) throw new Error('Kategori sudah ada.');
    s('categories').put(rec);
  });
}

// Transaksi lama dipindahkan ke kategori "lainnya"; anggaran kategori ikut dihapus.
export function deleteCategory(id) {
  return atomic(['categories', 'transactions', 'budgets'], async s => {
    if (Object.values(FALLBACK).includes(id)) throw new Error('Kategori "lainnya" tidak bisa dihapus.');
    const c = await req(s('categories').get(id));
    const [txs, budgets] = await Promise.all([all(s('transactions')), all(s('budgets'))]);
    txs.filter(t => t.categoryId === id).forEach(t => s('transactions').put({ ...t, categoryId: FALLBACK[c.type] }));
    budgets.filter(b => b.categoryId === id).forEach(b => s('budgets').delete(b.id));
    s('categories').delete(id);
  });
}

export function saveBudget(month, categoryId, amount) {
  return atomic(['budgets'], s => {
    if (!validAmount(amount)) throw new Error('Nominal anggaran tidak valid.');
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Bulan tidak valid.');
    s('budgets').put({ id: `${month}|${categoryId}`, month, categoryId, amount });
  });
}
export const deleteBudget = id => atomic(['budgets'], s => { s('budgets').delete(id); });
export function copyBudgets(from, to) {
  return atomic(['budgets'], async s => {
    const list = await all(s('budgets'));
    const have = new Set(list.filter(b => b.month === to).map(b => b.categoryId));
    const src = list.filter(b => b.month === from && !have.has(b.categoryId));
    src.forEach(b => s('budgets').put({ ...b, month: to, id: `${to}|${b.categoryId}` }));
    return src.length;
  });
}

export function saveGoal({ id, name, target, date, initial }) {
  return atomic(['goals', 'goalEntries'], s => {
    if (!validAmount(target)) throw new Error('Nominal target tidak valid.');
    if (date && !validDate(date)) throw new Error('Tanggal target tidak valid.');
    const rec = { id: id || uid(), name: cleanName(name), target, date: date || '' };
    s('goals').put(rec);
    if (!id && initial > 0) {
      if (!validAmount(initial)) throw new Error('Saldo terkumpul tidak valid.');
      s('goalEntries').put({ id: uid(), goalId: rec.id, amount: initial, date: today() });
    }
  });
}
export function addGoalEntry(goalId, amount, date) {
  return atomic(['goalEntries'], async s => {
    if (!Number.isSafeInteger(amount) || !validAmount(Math.abs(amount))) throw new Error('Nominal tidak valid.');
    if (!validDate(date)) throw new Error('Tanggal tidak valid.');
    if (goalSaved(goalId, await all(s('goalEntries'))) + amount < 0) throw new Error('Penarikan melebihi dana terkumpul.');
    s('goalEntries').put({ id: uid(), goalId, amount, date });
  });
}
export function deleteGoal(id) {
  return atomic(['goals', 'goalEntries'], async s => {
    (await all(s('goalEntries'))).filter(e => e.goalId === id).forEach(e => s('goalEntries').delete(e.id));
    s('goals').delete(id);
  });
}

export const setSetting = (key, value) => atomic(['settings'], s => { s('settings').put({ key, value }); });

export async function exportBackup() {
  return { app: APP_ID, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data: await loadAll() };
}
// Ganti seluruh data dalam SATU transaksi; bila gagal, data lama tetap utuh.
export function importBackup(obj) {
  const data = validateBackup(obj);
  return atomic(STORES, s => {
    for (const n of STORES) { s(n).clear(); data[n].forEach(r => s(n).put(r)); }
  });
}
