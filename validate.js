// Validasi ketat file backup SEBELUM data lama disentuh.
import { validAmount, validDate } from './calc.js';

export const APP_ID = 'kas-keluarga';
export const BACKUP_VERSION = 1;
export const STORES = ['accounts', 'categories', 'transactions', 'budgets', 'goals', 'goalEntries', 'settings'];
export const ACCOUNT_TYPES = { tunai: 'Dompet tunai', bank: 'Rekening bank', ewallet: 'E-wallet', tabungan: 'Tabungan' };
export const FALLBACK = { income: 'cat-in-lain', expense: 'cat-out-lain' };

const isStr = (v, max = 200) => typeof v === 'string' && v.length <= max;
const isId = v => isStr(v, 100) && v.length > 0;
const isName = v => isStr(v, 60) && v.trim().length > 0;

export function validateBackup(obj) {
  const fail = m => { throw new Error(m); };
  if (!obj || typeof obj !== 'object' || obj.app !== APP_ID) fail('Bukan file backup aplikasi ini.');
  if (obj.version !== BACKUP_VERSION) fail('Versi file backup tidak didukung.');
  const d = obj.data;
  if (!d || typeof d !== 'object') fail('Data backup kosong.');
  for (const s of STORES) {
    if (!Array.isArray(d[s])) fail(`Bagian "${s}" tidak ada atau rusak.`);
    const key = s === 'settings' ? 'key' : 'id', seen = new Set();
    for (const r of d[s]) {
      if (!r || typeof r !== 'object' || !isId(r[key]) || seen.has(r[key])) fail(`ID tidak valid atau ganda pada "${s}".`);
      seen.add(r[key]);
    }
  }
  if (!d.accounts.length) fail('Backup tidak memiliki akun.');
  const acc = new Set(d.accounts.map(a => a.id)), cat = new Map(d.categories.map(c => [c.id, c.type])), goals = new Set(d.goals.map(g => g.id));
  for (const a of d.accounts) if (!isName(a.name) || !Object.hasOwn(ACCOUNT_TYPES, a.type) || !validAmount(a.initial, true)) fail('Data akun tidak valid.');
  for (const c of d.categories) if (!isName(c.name) || !['income', 'expense'].includes(c.type)) fail('Data kategori tidak valid.');
  for (const [type, id] of Object.entries(FALLBACK)) if (cat.get(id) !== type) fail('Kategori bawaan "lainnya" hilang.');
  for (const t of d.transactions) {
    const ok = ['income', 'expense', 'transfer'].includes(t.type) && validAmount(t.amount) && validDate(t.date) && acc.has(t.accountId)
      && isStr(t.note) && isStr(t.createdAt, 40)
      && (t.type === 'transfer' ? acc.has(t.toAccountId) && t.toAccountId !== t.accountId : cat.get(t.categoryId) === t.type);
    if (!ok) fail(`Transaksi tidak valid (ID ${t.id}).`);
  }
  for (const b of d.budgets) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.month) || !validAmount(b.amount) || !(b.categoryId === 'TOTAL' || cat.get(b.categoryId) === 'expense') || b.id !== `${b.month}|${b.categoryId}`) fail('Data anggaran tidak valid.');
  for (const g of d.goals) if (!isName(g.name) || !validAmount(g.target) || !(g.date === '' || validDate(g.date))) fail('Data target tabungan tidak valid.');
  for (const e of d.goalEntries) if (!goals.has(e.goalId) || !Number.isSafeInteger(e.amount) || e.amount === 0 || !validDate(e.date)) fail('Riwayat tabungan tidak valid.');
  for (const s of d.settings) if (!['theme', 'preventNegative', 'lastBackup'].includes(s.key)) fail('Pengaturan tidak dikenal.');
  return d;
}
