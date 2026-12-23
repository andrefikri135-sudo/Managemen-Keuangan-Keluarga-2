// Fungsi perhitungan murni (tanpa DOM / IndexedDB) agar mudah diuji.
export const rupiah = n => (n < 0 ? '-' : '') + 'Rp' + Math.abs(Math.round(n || 0)).toLocaleString('id-ID');
export const MAX_AMOUNT = 1e13;
export const parseAmount = s => { const d = String(s ?? '').replace(/[^\d]/g, ''); return d ? Number(d) : NaN; };
export const validAmount = (n, allowZero = false) => Number.isSafeInteger(n) && (allowZero ? n >= 0 : n > 0) && n <= MAX_AMOUNT;

const pad = n => String(n).padStart(2, '0');
export const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dateStr(new Date());
export const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '1900' && dateStr(parseDate(s)) === s;
export const monthRange = ym => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, dateStr(new Date(y, m, 0))]; };

export function periodRange(type, anchor) {
  const d = parseDate(anchor), y = d.getFullYear(), m = d.getMonth();
  if (type === 'harian') return [anchor, anchor];
  if (type === 'mingguan') { // Senin - Minggu
    const s = new Date(y, m, d.getDate() - (d.getDay() + 6) % 7);
    return [dateStr(s), dateStr(new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6))];
  }
  if (type === 'tahunan') return [`${y}-01-01`, `${y}-12-31`];
  return monthRange(anchor.slice(0, 7));
}

export function shiftPeriod(type, anchor, dir) {
  const d = parseDate(anchor), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  if (type === 'harian') return dateStr(new Date(y, m, day + dir));
  if (type === 'mingguan') return dateStr(new Date(y, m, day + 7 * dir));
  if (type === 'tahunan') return dateStr(new Date(y + dir, m, 1));
  return dateStr(new Date(y, m + dir, 1));
}

export const inRange = (txs, [a, b]) => txs.filter(t => t.date >= a && t.date <= b);

// Saldo = saldo awal + pemasukan - pengeluaran +/- transfer. upTo (opsional) membatasi tanggal.
export function balances(accounts, txs, upTo) {
  const map = Object.fromEntries(accounts.map(a => [a.id, a.initial]));
  for (const t of txs) {
    if (upTo && t.date > upTo) continue;
    if (t.type === 'income') map[t.accountId] += t.amount;
    else if (t.type === 'expense') map[t.accountId] -= t.amount;
    else { map[t.accountId] -= t.amount; map[t.toAccountId] += t.amount; }
  }
  return map;
}
export const sum = obj => Object.values(obj).reduce((a, b) => a + b, 0);

// Transfer sengaja tidak masuk pemasukan/pengeluaran.
export function summary(txs) {
  let income = 0, expense = 0; const byCategory = {};
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') { expense += t.amount; byCategory[t.categoryId] = (byCategory[t.categoryId] || 0) + t.amount; }
  }
  const net = income - expense;
  return { income, expense, net, byCategory, savingRate: income > 0 ? net / income * 100 : null };
}

export const level = (used, limit) => limit <= 0 ? 'none' : used > limit ? 'over' : used / limit >= 0.8 ? 'warn' : 'ok';

export function budgetStatus(budgets, txs, month) {
  const s = summary(inRange(txs, monthRange(month)));
  const list = budgets.filter(b => b.month === month);
  const items = list.filter(b => b.categoryId !== 'TOTAL').map(b => {
    const used = s.byCategory[b.categoryId] || 0;
    return { ...b, used, left: b.amount - used, pct: used / b.amount * 100, level: level(used, b.amount) };
  });
  const totalRow = list.find(b => b.categoryId === 'TOTAL');
  const limit = totalRow ? totalRow.amount : items.reduce((a, i) => a + i.amount, 0);
  const used = totalRow ? s.expense : items.reduce((a, i) => a + i.used, 0);
  return { items, total: limit ? { limit, used, left: limit - used, pct: used / limit * 100, level: level(used, limit), explicit: !!totalRow } : null };
}

export const goalSaved = (goalId, entries) => entries.filter(e => e.goalId === goalId).reduce((a, e) => a + e.amount, 0);

export function toCSV(txs, accounts, categories) {
  const acc = Object.fromEntries(accounts.map(a => [a.id, a.name])), cat = Object.fromEntries(categories.map(c => [c.id, c.name]));
  const cell = v => {
    let s = String(v ?? '');
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula injection di Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  const label = { income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer' };
  const rows = [['Tanggal', 'Jenis', 'Kategori', 'Akun', 'Akun Tujuan', 'Nominal', 'Catatan', 'ID', 'Waktu Pencatatan']];
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)))
    rows.push([t.date, label[t.type], cat[t.categoryId] || '', acc[t.accountId], acc[t.toAccountId] || '', t.amount, t.note, t.id, t.createdAt]);
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
