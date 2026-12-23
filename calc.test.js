import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/calc.js';

const accounts = [{ id: 'a', name: 'A', initial: 100000 }, { id: 'b', name: 'B', initial: 0 }];
const tx = (type, amount, date, extra = {}) => ({ id: Math.random().toString(), type, amount, date, accountId: 'a', categoryId: 'c', createdAt: date, note: '', ...extra });
const txs = [tx('income', 1000000, '2026-12-01'), tx('expense', 250000, '2026-12-05'), tx('transfer', 300000, '2026-12-10', { toAccountId: 'b', categoryId: null })];

test('saldo dan transfer', () => {
  const b = C.balances(accounts, txs);
  assert.deepEqual(b, { a: 550000, b: 300000 });
  const s = C.summary(txs);
  assert.equal(s.income, 1000000); assert.equal(s.expense, 250000); assert.equal(s.savingRate, 75);
});
test('anggaran: batas 80% dan terlampaui', () => {
  assert.equal(C.level(79, 100), 'ok'); assert.equal(C.level(80, 100), 'warn'); assert.equal(C.level(100, 100), 'warn'); assert.equal(C.level(101, 100), 'over');
  const r = C.budgetStatus([{ month: '2026-12', categoryId: 'c', amount: 200000 }], txs, '2026-12');
  assert.equal(r.total.left, -50000); assert.equal(r.items[0].level, 'over');
});
test('periode', () => {
  assert.deepEqual(C.periodRange('mingguan', '2026-12-27'), ['2026-12-21', '2026-12-27']);
  assert.deepEqual(C.periodRange('mingguan', '2027-01-01'), ['2026-12-28', '2027-01-03']);
  assert.deepEqual(C.periodRange('bulanan', '2028-02-10'), ['2028-02-01', '2028-02-29']);
  assert.equal(C.shiftPeriod('bulanan', '2027-01-31', -1), '2026-12-01');
});
test('format, validasi, CSV', () => {
  assert.equal(C.rupiah(1250000), 'Rp1.250.000');
  assert.equal(C.parseAmount('1.250.000'), 1250000);
  assert.equal(C.validAmount(0), false); assert.equal(C.validAmount(NaN), false);
  assert.equal(C.validDate('2026-02-30'), false);
  assert.match(C.toCSV([tx('expense', 5, '2026-12-01', { note: '=HYPERLINK("x")' })], accounts, []), /"'=HYPERLINK\(""x""\)"/);
});
