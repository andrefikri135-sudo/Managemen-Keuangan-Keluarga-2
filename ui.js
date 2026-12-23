import { rupiah, parseAmount } from './calc.js';

export const $ = (s, el = document) => el.querySelector(s);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = s => new Date(s + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtMonth = ym => new Date(ym + '-01T00:00:00').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
export const money = n => rupiah(n);

const paths = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  budget: 'M12 3a9 9 0 1 0 9 9h-9zM15 2.5A8 8 0 0 1 21.500 9H15z',
  save: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  gear: 'M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4',
  plus: 'M12 5v14M5 12h14'
};
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[n]}"/></svg>`;

export function toast(msg, error) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'show' + (error ? ' error' : '');
  // tampil di atas dialog yang sedang terbuka
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(el);
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.className = ''; document.body.append(el); }, 3500);
}

// Bottom sheet serbaguna. onSubmit mengembalikan false untuk tetap terbuka.
export function sheet(title, body, onSubmit, submitText = 'Simpan') {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form novalidate><header><h2>${esc(title)}</h2><button type="button" class="ghost" data-close aria-label="Tutup">✕</button></header>
    <div class="sheet-body">${body}</div>${onSubmit ? `<button class="primary block">${esc(submitText)}</button>` : ''}</form>`;
  document.body.append(dlg);
  const close = () => { document.body.append($('#toast')); dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) close(); });
  $('form', dlg).addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button.primary', dlg); if (btn.disabled) return; btn.disabled = true;
    try { if (await onSubmit(Object.fromEntries(new FormData(e.target)), dlg) !== false) close(); }
    catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });
  dlg.showModal();
  dlg.done = close;
  return dlg;
}

export const confirmSheet = (title, message, yes = 'Hapus') => new Promise(resolve => {
  let ok = false;
  const d = sheet(title, `<p>${esc(message)}</p>`, () => { ok = true; }, yes);
  d.classList.add('confirm');
  new MutationObserver((_, o) => { if (!d.isConnected) { o.disconnect(); resolve(ok); } }).observe(document.body, { childList: true });
});

// Input nominal dengan pemisah ribuan otomatis.
export const moneyInput = (name, value, label) => `<label>${esc(label)}<div class="money"><span>Rp</span>
  <input name="${name}" data-money inputmode="numeric" autocomplete="off" placeholder="0" value="${value || value === 0 ? Number(value).toLocaleString('id-ID') : ''}"></div></label>`;
document.addEventListener('input', e => {
  if (!e.target.matches('[data-money]')) return;
  const n = parseAmount(e.target.value);
  e.target.value = Number.isNaN(n) ? '' : n.toLocaleString('id-ID');
});

export const options = (list, selected) => list.map(([v, t]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(t)}</option>`).join('');

export const progress = (pct, level = 'ok') => `<div class="bar ${level}" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100, Math.max(0, pct))}%"></i></div>`;

export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

let charts = [];
export function clearCharts() { charts.forEach(c => c.destroy()); charts = []; }
export function chart(canvas, config) {
  const css = getComputedStyle(document.documentElement);
  Chart.defaults.color = css.getPropertyValue('--muted').trim();
  Chart.defaults.borderColor = css.getPropertyValue('--line').trim();
  config.options = { responsive: true, maintainAspectRatio: false, animation: false, ...config.options };
  charts.push(new Chart(canvas, config));
}
export function barChart(canvas, labels, income, expense) {
  chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Pemasukan', data: income, backgroundColor: '#16a34a' }, { label: 'Pengeluaran', data: expense, backgroundColor: '#dc2626' }] },
    options: {
      scales: { y: { beginAtZero: true, ticks: { callback: v => new Intl.NumberFormat('id-ID', { notation: 'compact' }).format(v) } }, x: { grid: { display: false } } },
      plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${rupiah(c.raw)}` } } }
    }
  });
}
