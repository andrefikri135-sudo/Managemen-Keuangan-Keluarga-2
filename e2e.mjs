// Uji browser: npm i playwright && npx playwright install chromium && node tests/e2e.mjs (port 8080 harus kosong)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const srv = spawn('python3', ['-I', new URL('../serve.py', import.meta.url).pathname], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1000));
const b = await chromium.launch(process.env.EXE ? { executablePath: process.env.EXE } : {});
const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true, locale: 'id-ID' });
const p = await ctx.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
const ok = m => console.log('✔', m);
const URL_ = 'http://localhost:8080/';
const total = () => p.locator('#total').innerText();
const go = async h => { await p.goto(URL_ + '#' + h); };
const save = async () => { await p.locator('dialog button.primary').last().click(); await p.waitForSelector('dialog', { state: 'detached' }); };
const toastText = () => p.locator('#toast').innerText();

await p.goto(URL_); await p.waitForSelector('#total');
await p.waitForFunction(() => document.querySelector('#offline').textContent === 'Siap offline');
ok('service worker siap');

async function addTx(type, amount, note) {
  await p.click('#fab'); await p.click(`[data-type=${type}]`);
  await p.fill('dialog [name=amount]', amount); await p.fill('dialog [name=note]', note); await save();
}
// akun kedua
await go('pengaturan'); await p.click('[data-action=add-account]');
await p.fill('dialog [name=name]', 'Bank'); await p.selectOption('dialog [name=type]', 'bank'); await p.fill('dialog [name=initial]', '500000'); await save();
await go('dashboard'); await p.waitForSelector('#fab:not([hidden])');
await addTx('income', '5000000', 'gaji');
await addTx('expense', '1250000', '<img src=x onerror=alert(1)>');
await addTx('transfer', '1000000', 'pindah');
assert.equal(await total(), 'Rp4.250.000'); ok('tambah pemasukan/pengeluaran/transfer, saldo benar');
assert.match(await p.locator('.grid').innerText(), /Rp5\.000\.000[\s\S]*Rp1\.250\.000[\s\S]*Rp3\.750\.000[\s\S]*75%/); ok('transfer tidak dihitung ganda');
await p.reload(); await p.waitForSelector('#total'); assert.equal(await total(), 'Rp4.250.000'); ok('data bertahan setelah refresh');

await go('transaksi'); await p.fill('#q', 'gaji'); assert.equal(await p.locator('#results li').count(), 1);
await p.click('#results [data-action=edit-tx]'); await p.fill('dialog [name=amount]', '6000000'); await save();
await go('dashboard'); await p.waitForSelector('#total'); assert.equal(await total(), 'Rp5.250.000'); ok('cari dan edit');
await go('transaksi'); await p.fill('#q', 'onerror'); await p.click('#results [data-action=edit-tx]'); await p.click('#del');
await p.locator('dialog.confirm button.primary').click(); await p.waitForSelector('dialog', { state: 'detached' });
await go('dashboard'); await p.waitForSelector('#total'); assert.equal(await total(), 'Rp6.500.000'); ok('hapus dengan konfirmasi memperbarui saldo');
await addTx('expense', '900000', 'belanja');

await go('pengaturan'); await p.check('#negative'); await p.waitForTimeout(300);
await go('dashboard'); await p.waitForSelector('#fab:not([hidden])'); await p.click('#fab'); await p.click('[data-type=transfer]');
await p.fill('dialog [name=amount]', '999999999'); await p.locator('dialog button.primary').click(); await p.waitForTimeout(300);
assert.match(await toastText(), /tidak cukup/); await p.click('dialog [data-close]'); assert.equal(await total(), 'Rp5.600.000'); ok('pembatasan saldo negatif');

await go('anggaran'); await p.click('[data-action=add-budget]'); await p.fill('dialog [name=amount]', '1000000'); await save();
assert.match(await p.locator('main').innerText(), /90%[\s\S]*80%/); ok('anggaran peringatan 80%');
await p.click('.budget[data-id=cat-out-0]'); await p.fill('dialog [name=amount]', '500000'); await save();
assert.match(await p.locator('main').innerText(), /terlampaui Rp400\.000/); ok('anggaran terlampaui');

await go('tabungan'); await p.click('[data-action=add-goal]'); await p.fill('dialog [name=name]', 'Dana darurat'); await p.fill('dialog [name=target]', '10000000'); await p.fill('dialog [name=initial]', '2500000'); await save();
await p.click('[data-action=fund]'); await p.fill('dialog [name=amount]', '500000'); await save();
assert.match(await p.locator('.goal').innerText(), /30%/); ok('target tabungan');

await go('laporan');
for (const n of ['harian', 'mingguan', 'tahunan', 'bulanan']) { await p.click(`[data-action=period][data-id=${n}]`); assert.match(await p.locator('.grid').innerText(), /Rp6\.000\.000/); }
ok('laporan empat periode');

// kategori: tambah dan hapus
await go('pengaturan'); await p.locator('summary').first().click(); await p.click('[data-action=add-category][data-id=expense]'); await p.fill('dialog [name=name]', 'Arisan'); await save();
assert.match(await p.locator('main').innerText(), /Arisan/); ok('kategori kustom');

const dl = async sel => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return fs.readFileSync(await d.path(), 'utf8'); };
const json = await dl('[data-action=backup]'); const data = JSON.parse(json); assert.equal(data.data.transactions.length, 3);
const csv = await dl('[data-action=csv]'); assert.equal(csv.trim().split('\r\n').length, 4); ok('export JSON dan CSV');

const upload = async content => { await p.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(content) }); await p.waitForTimeout(400); };
const bad = JSON.parse(json); bad.data.transactions[0].amount = -5;
await upload(JSON.stringify(bad)); assert.match(await toastText(), /Data lama tidak diubah/);
await upload('{rusak'); assert.match(await toastText(), /bukan JSON/); ok('import rusak ditolak');
// hapus semua lalu pulihkan
await p.evaluate(() => new Promise(r => { const o = indexedDB.open('kas-keluarga'); o.onsuccess = () => { const t = o.result.transaction('transactions', 'readwrite'); t.objectStore('transactions').clear(); t.oncomplete = () => { o.result.close(); r(); }; }; }));
await p.reload(); await p.waitForSelector('#file', { state: 'attached' });
await upload(json); await p.locator('dialog.confirm button.primary').click(); await p.waitForTimeout(500);
await go('dashboard'); await p.waitForSelector('#total'); assert.equal(await total(), 'Rp5.600.000'); ok('restore memulihkan data');

await Promise.resolve();
srv.kill(); await ctx.setOffline(true);
await p.reload(); await p.waitForSelector('#total'); assert.equal(await total(), 'Rp5.600.000');
await addTx('expense', '100000', 'offline'); assert.equal(await total(), 'Rp5.500.000');
for (const h of ['transaksi', 'anggaran', 'tabungan', 'laporan']) { await go(h); await p.waitForSelector('main > *'); }
await Promise.resolve();
ok('offline: server mati, reload + tambah transaksi + semua menu jalan');
await go('pengaturan'); await p.selectOption('#theme', 'dark'); await p.waitForTimeout(300);
await go('anggaran'); await p.waitForSelector('.budget'); await Promise.resolve();
await p.click('[data-action=add-budget]'); await Promise.resolve();
assert.deepEqual(errors, []); ok('tanpa error konsol');
await b.close();
