'use strict';

/* =====================================================================
   مدیریت مستاجرین — منطق برنامه
   داده‌ها: db.tenants / db.entries / db.reminders / db.settings
   ===================================================================== */

const TYPES = {
  rent: 'اجاره',
  charge: 'شارژ',
  water: 'قبض آب',
  electric: 'قبض برق',
  gas: 'قبض گاز',
  other: 'سایر'
};
const STATUS_LABEL = { paid: 'پرداخت شد', overdue: 'معوق', soon: 'سررسید نزدیک', pending: 'در انتظار' };

const DEFAULT_DB = () => ({
  tenants: [],
  entries: [],
  reminders: [],
  payments: [],
  bills: [],
  settings: { owner: '', remindDays: 3, notify: true, lastNotify: '', charge: null, msgTemplate: null, pcts: {}, smsTpl: null }
});

let db = DEFAULT_DB();
let view = 'dashboard';
let detailId = null;
const filters = { status: 'all', type: 'all', tenant: 'all', q: '' };
let tenantQuery = '';
const S = { lf: { from: '', to: '', issue: '' }, pf: { from: '', to: '', tenant: 'all', method: 'all', xfer: false }, rf: { from: '', to: '', onlyDebt: false } };
const us = { type: 'water', month: 0, year: 0, total: '', date: '', round: true };
const ST = { lf: S.lf, pf: S.pf, rf: S.rf, us };
// تاریخ شمسی را از متن بخوان: '' خالی، null نامعتبر
const normDay = (s) => {
  const t = String(s || '').trim();
  if (!t) return '';
  const p = t.replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).split(/[^0-9]+/).filter(Boolean);
  if (p.length !== 3) return null;
  const [y, m, d] = p.map(Number);
  return y >= 1300 && y <= 1600 && J.valid(y, m, d) ? J.str(y, m, d) : null;
};
const dayField = (path, val, ph = '۱۴۰۵/۰۹/۰۱') => `<input type="text" data-st="${path}" data-kind="day" maxlength="10" value="${val ? toFa(val) : ''}" placeholder="${ph}" style="direction:ltr;text-align:center">`;
const monthRange = (y, m) => [`${y}/${J.pad(m)}/01`, J.clampDate(y, m, 31)];
function setRange(o, r) {
  const [y, m] = J.parse(today());
  if (r === 'all') { o.from = ''; o.to = ''; return; }
  if (r === 'month') { [o.from, o.to] = monthRange(y, m); return; }
  const back = (k) => { let mm = m - k, yy = y; while (mm < 1) { mm += 12; yy -= 1; } return [yy, mm]; };
  if (r === 'prev') { const [yy, mm] = back(1); [o.from, o.to] = monthRange(yy, mm); return; }
  if (r === 'three') { const [yy, mm] = back(2); o.from = monthRange(yy, mm)[0]; o.to = monthRange(y, m)[1]; }
}
const rangeBar = (key, o) => `<div class="row" style="margin-bottom:12px">
  <label>از تاریخ${dayField(key + '.from', o.from)}</label><label>تا تاریخ${dayField(key + '.to', o.to, '۱۴۰۵/۰۹/۳۰')}</label>
  <button class="btn sm ghost" data-action="range" data-st="${key}" data-r="month">این ماه</button>
  <button class="btn sm ghost" data-action="range" data-st="${key}" data-r="prev">ماه قبل</button>
  <button class="btn sm ghost" data-action="range" data-st="${key}" data-r="three">۳ ماه اخیر</button>
  <button class="btn sm ghost" data-action="range" data-st="${key}" data-r="all">همه‌ی سابقه</button></div>`;
// ردیف‌های دفتر در یک بازه + مانده‌ی اول دوره
function rangeOf(L, from, to) {
  let opening = 0;
  if (from) { const before = L.rows.filter((r) => J.diff(r.date, from) > 0); if (before.length) opening = before[before.length - 1].balance; }
  const rows = L.rows.filter((r) => (!from || J.diff(from, r.date) >= 0) && (!to || J.diff(r.date, to) >= 0));
  const debit = rows.reduce((a, r) => a + r.debit, 0), credit = rows.reduce((a, r) => a + r.credit, 0);
  return { opening, rows, debit, credit, closing: opening + debit - credit };
}

/* ---------- ابزارها ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toFa = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const money = (n) => toFa(Math.round(n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
const digits = (s) => String(s || '')
  .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776)
  .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632)
  .replace(/\D/g, '');
const parseNum = (s) => { const t = digits(s); return t ? parseInt(t, 10) : 0; };
const fd = (s) => (s ? toFa(s) : '—');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => J.today();

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  receipt: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  wallet: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/><circle cx="17" cy="14.5" r="1"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  print: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

/* ---------- داده ---------- */
async function loadDb() {
  try {
    const d = await window.api.load();
    if (d && Array.isArray(d.tenants)) {
      const base = DEFAULT_DB();
      db = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
      db.entries = db.entries || [];
      db.reminders = db.reminders || [];
      db.payments = db.payments || [];
      migrateDb();
    }
  } catch (e) { console.error(e); }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.api.save(db).catch((e) => toast('ذخیره‌سازی ناموفق بود', 'err')), 120);
}

const chargeOf = () => db.settings.charge || 0;
function migrateDb() {
  if (!Array.isArray(db.bills)) db.bills = [];
  if (!db.settings.pcts) db.settings.pcts = {};
  if (db.settings.charge == null) {
    const cs = db.tenants.map((t) => t.charge || 0).filter((x) => x > 0).sort((a, b) => a - b);
    db.settings.charge = cs.length ? cs[Math.floor(cs.length / 2)] : 0;
  }
  db.entries.forEach((e) => { if (e.paidAmount == null) e.paidAmount = 0; });
}
const tenantById = (id) => db.tenants.find((t) => t.id === id);
const entriesOf = (id) => db.entries.filter((e) => e.tenantId === id);
const unpaidOf = (id) => entriesOf(id).filter((e) => !e.paid);
// مانده‌ی هر ردیف (بعد از پرداخت‌های جزئی)
const rem = (e) => (e.paid ? 0 : Math.max(0, e.amount - (e.paidAmount || 0)));
const balanceOf = (id) => unpaidOf(id).reduce((s, e) => s + rem(e), 0);
const paymentsOf = (id) => db.payments.filter((p) => p.tenantId === id);

// پرداخت را از قدیمی‌ترین سررسید شروع به تسویه می‌کند
function applyPayment(tenantId, amount, date, note) {
  const list = unpaidOf(tenantId).sort(sortEntries);
  let left = amount;
  const allocs = [];
  for (const e of list) {
    if (left <= 0) break;
    const use = Math.min(rem(e), left);
    if (use <= 0) continue;
    e.paidAmount = (e.paidAmount || 0) + use;
    const completed = e.paidAmount >= e.amount;
    if (completed) { e.paid = true; e.paidDate = date; }
    allocs.push({ entryId: e.id, amount: use, completed });
    left -= use;
  }
  db.payments.push({ id: uid(), tenantId, amount, date, note, allocs, left });
}
const creditOf = (id) => paymentsOf(id).reduce((s, p) => s + (p.left || 0), 0);
// پیش‌پرداخت‌های مانده را خودکار روی بدهی‌های جدید می‌نشاند
function applyCredit(tenantId) {
  const pays = paymentsOf(tenantId).filter((p) => (p.left || 0) > 0).sort((a, b) => J.diff(b.date, a.date));
  for (const p of pays) {
    for (const e of unpaidOf(tenantId).sort(sortEntries)) {
      if ((p.left || 0) <= 0) break;
      const use = Math.min(rem(e), p.left);
      if (use <= 0) continue;
      e.paidAmount = (e.paidAmount || 0) + use;
      const completed = e.paidAmount >= e.amount;
      if (completed) { e.paid = true; e.paidDate = today(); }
      if (!p.allocs) p.allocs = [];
      p.allocs.push({ entryId: e.id, amount: use, completed });
      p.left -= use;
    }
  }
}
function revertPayment(id) {
  const p = db.payments.find((x) => x.id === id);
  if (!p) return;
  for (const a of p.allocs || []) {
    const e = db.entries.find((x) => x.id === a.entryId);
    if (!e) continue;
    e.paidAmount = Math.max(0, (e.paidAmount || 0) - a.amount);
    if (a.completed) { e.paid = false; e.paidDate = ''; }
  }
  db.payments = db.payments.filter((x) => x.id !== id);
}

function status(e) {
  if (e.paid) return 'paid';
  const d = J.diff(today(), e.due);
  if (d < 0) return 'overdue';
  if (d <= db.settings.remindDays) return 'soon';
  return 'pending';
}
function sortEntries(a, b) {
  if (a.paid !== b.paid) return a.paid ? 1 : -1;
  if (!a.paid) return J.diff(b.due, a.due); // قدیمی‌ترین سررسید اول
  return J.diff(a.paidDate || a.due, b.paidDate || b.due);
}
const pill = (e) => { const s = status(e); return `<span class="pill ${s}">${STATUS_LABEL[s]}</span>`; };
const tenantLabel = (t) => (t ? `${esc(t.name)}${t.unit ? ` <span class="hint">(${esc(t.unit)})</span>` : ''}` : '<span class="hint">حذف‌شده</span>');

/* ---------- هشدارها ---------- */
function alerts() {
  const unpaid = db.entries.filter((e) => !e.paid);
  const overdue = unpaid.filter((e) => status(e) === 'overdue').sort(sortEntries);
  const soon = unpaid.filter((e) => status(e) === 'soon').sort(sortEntries);
  const leases = [];
  for (const t of db.tenants) {
    if (!t.active || !t.end) continue;
    const d = J.diff(today(), t.end);
    if (d <= 30) leases.push({ tenant: t, days: d });
  }
  const custom = db.reminders.filter((r) => !r.done && J.diff(today(), r.date) <= 0)
    .sort((a, b) => J.diff(b.date, a.date));
  return { overdue, soon, leases, custom, overdueG: groupByTenant(overdue), soonG: groupByTenant(soon) };
}
// تجمیع سررسیدها: یک ردیف برای هر مستاجر
function groupByTenant(list) {
  const map = new Map();
  list.forEach((e) => {
    if (!map.has(e.tenantId)) map.set(e.tenantId, { tenantId: e.tenantId, tenant: tenantById(e.tenantId), items: [], total: 0, due: e.due });
    const g = map.get(e.tenantId);
    g.items.push(e); g.total += rem(e);
    if (J.diff(e.due, g.due) > 0) g.due = e.due;
  });
  return [...map.values()].sort((a, b) => J.diff(b.due, a.due));
}
const alertCount = () => { const a = alerts(); return a.overdueG.length + a.soonG.length + a.leases.length + a.custom.length; };

/* ---------- نوتیفیکیشن ---------- */
function checkNotifications(force = false) {
  if (!db.settings.notify && !force) return;
  const a = alerts();
  const total = a.overdueG.length + a.soonG.length + a.leases.length + a.custom.length;
  if (total === 0) { if (force) toast('فعلاً موردی برای یادآوری نیست'); return; }
  if (!force && db.settings.lastNotify === today()) return;
  const parts = [];
  if (a.overdue.length) parts.push(`${toFa(a.overdueG.length)} مستاجر دارای بدهی معوق`);
  if (a.soon.length) parts.push(`${toFa(a.soonG.length)} مستاجر با سررسید نزدیک`);
  if (a.leases.length) parts.push(`${toFa(a.leases.length)} قرارداد در حال اتمام`);
  if (a.custom.length) parts.push(`${toFa(a.custom.length)} یادآوری شخصی`);
  try {
    const n = new Notification('مدیریت مستاجرین', { body: parts.join(' • '), lang: 'fa', dir: 'rtl' });
    n.onclick = () => { go('reminders'); };
  } catch (e) { console.error(e); }
  db.settings.lastNotify = today();
  save();
}

/* ---------- UI پایه ---------- */
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function openModal(title, body, { wide = false } = {}) {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal-back';
  m.id = 'modal';
  m.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">
    <div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-action="closeModal" title="بستن">✕</button></div>
    <div class="modal-body">${body}</div></div>`;
  document.body.appendChild(m);
  m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(); });
  return m;
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }

function confirmBox(msg, onYes, yesLabel = 'بله، حذف شود') {
  const m = openModal('تأیید', `<p>${msg}</p>
    <div class="form-actions"><button class="btn danger" id="cYes">${yesLabel}</button><button class="btn ghost" id="cNo">انصراف</button></div>`);
  $('#cYes', m).onclick = () => { closeModal(); onYes(); };
  $('#cNo', m).onclick = () => closeModal();
}

function dateInput(name, val) {
  const p = val ? J.parse(val) : ['', 1, ''];
  return `<div class="dateinput" data-date="${name}">
    <input type="number" class="dy" placeholder="سال" min="1300" max="1600" value="${p[0]}">
    <select class="dm">${J.months.map((n, i) => `<option value="${i + 1}" ${i + 1 === p[1] ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <input type="number" class="dd" placeholder="روز" min="1" max="31" value="${p[2]}"></div>`;
}
// برمی‌گرداند: رشته‌ی تاریخ، '' (خالی و اختیاری) یا undefined (نامعتبر)
function readDate(root, name, required = true) {
  const w = root.querySelector(`[data-date="${name}"]`);
  const y = parseInt(w.querySelector('.dy').value, 10);
  const m = parseInt(w.querySelector('.dm').value, 10);
  const d = parseInt(w.querySelector('.dd').value, 10);
  if (isNaN(y) && isNaN(d)) return required ? undefined : '';
  return J.valid(y, m, d) ? J.str(y, m, d) : undefined;
}
const todayParts = () => today();

/* ---------- ناوبری ---------- */
const NAV = [
  { id: 'dashboard', label: 'داشبورد' },
  { id: 'tenants', label: 'ساکنین' },
  { id: 'util', label: 'آب / برق / گاز' },
  { id: 'pays', label: '💵 واریزی‌ها' },
  { id: 'report', label: 'گزارش بازه‌ی تاریخ' },
  { id: 'entries', label: 'ریز همه‌ی ردیف‌ها' },
  { id: 'reminders', label: 'یادآوری‌ها' },
  { id: 'settings', label: 'تنظیمات و پشتیبان' }
];
function renderNav() {
  const c = alertCount();
  $('#nav').innerHTML = NAV.map((n) => `<button class="tab ${(view === n.id || (view === 'tenant' && n.id === 'tenants')) ? 'active' : ''}" data-action="nav" data-view="${n.id}">
    ${n.label}${n.id === 'reminders' && c ? `<span class="nav-badge">${toFa(c)}</span>` : ''}</button>`).join('');
  $('#sideDate').textContent = new Intl.DateTimeFormat('fa-IR', { weekday: 'long' }).format(new Date()) + ' ' + toFa(J.long(today()));
  $('#brandSub').textContent = db.settings.owner ? db.settings.owner : 'اجاره، شارژ و قبوض';
}
function go(v) { view = v; detailId = null; closeModal(); render(); window.scrollTo(0, 0); }

function render() {
  renderNav();
  if (view === 'tenant' && !tenantById(detailId)) { view = 'tenants'; detailId = null; }
  const views = { dashboard: viewDashboard, tenants: viewTenants, tenant: viewTenantPage, util: viewUtil, pays: viewPays, report: viewReport, entries: viewEntries, reminders: viewReminders, settings: viewSettings };
  $('#main').innerHTML = views[view]();
  if (view === 'util') updateUtil();
  if (view === 'settings' && window.api.getLogin) window.api.getLogin().then((v) => { const c = $('#setLogin'); if (c) c.checked = v; }).catch(() => {});
}
function refresh() { render(); }

const pageHead = (title, sub, actions = '') => `<div class="page-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="head-actions">${actions}</div></div>`;
const emptyBox = (t, s) => `<div class="empty"><b>${t}</b>${s}</div>`;

/* ---------- داشبورد ---------- */
function tenantDueItem(g, kind) {
  const t = g.tenant;
  const d = J.diff(today(), g.due);
  const when = d < 0 ? `${toFa(-d)} روز تأخیر` : d === 0 ? 'امروز سررسید است' : `${toFa(d)} روز دیگر`;
  const label = kind === 'overdue' ? 'قدیمی‌ترین سررسید' : 'نزدیک‌ترین سررسید';
  return `<div class="list-item clickable" data-action="viewTenant" data-id="${g.tenantId}" title="باز کردن پرونده">
    <div class="avatar">${esc((t?.name || '؟').trim()[0] || '؟')}</div>
    <div class="li-main"><div class="li-title">${tenantLabel(t)}</div>
      <div class="li-sub">${toFa(g.items.length)} مورد • ${label} ${fd(g.due)} • ${when}</div></div>
    <div class="li-amount">${money(g.total)} <span class="hint">تومان</span></div>
    <span class="pill ${kind === 'overdue' ? 'overdue' : 'soon'}">${kind === 'overdue' ? STATUS_LABEL.overdue : STATUS_LABEL.soon}</span>
  </div>`;
}

function viewDashboard() {
  const active = db.tenants.filter((t) => t.active);
  const unpaid = db.entries.filter((e) => !e.paid);
  const a = alerts();
  const sum = (arr) => arr.reduce((s, e) => s + rem(e), 0);
  const [cy, cm] = J.parse(today());
  const prefix = `${cy}/${J.pad(cm)}`;
  const received = db.payments.filter((p) => (p.date || '').startsWith(prefix)).reduce((s, p) => s + p.amount, 0)
    + db.entries.filter((e) => e.paid && (e.paidDate || '').startsWith(prefix)).reduce((s, e) => s + Math.max(0, e.amount - (e.paidAmount || 0)), 0);

  const upcoming = a.soonG;
  const leaseHtml = a.leases.map((l) => `<div class="alert-strip ${l.days < 0 ? 'red' : 'amber'}">
      ${icon('calendar')}<div><b>${esc(l.tenant.name)}</b> — ${l.days < 0 ? `قرارداد ${toFa(-l.days)} روز پیش به پایان رسیده` : l.days === 0 ? 'قرارداد امروز تمام می‌شود' : `قرارداد ${toFa(l.days)} روز دیگر تمام می‌شود`} (${fd(l.tenant.end)})</div></div>`).join('');

  return pageHead('داشبورد', `امروز ${toFa(J.long(today()))} • وضعیت کلی ساختمان`,
    `<button class="btn ghost" data-action="generate">${icon('calendar')} صدور اجاره و شارژ ماهانه</button>
     <button class="btn ghost" data-action="split">${icon('receipt')} تقسیم قبض</button>
     <button class="btn ok" data-action="addPayment">${icon('wallet')} ثبت پرداخت</button>
     <button class="btn" data-action="addEntry">${icon('plus')} ثبت بدهی</button>`) + `
  <div class="grid g4 mb">
    <div class="card stat"><div class="ico teal">${icon('users')}</div><div class="label">مستاجران فعال</div>
      <div class="value">${toFa(active.length)}<span class="unit">نفر</span></div></div>
    <div class="card stat"><div class="ico amber">${icon('wallet')}</div><div class="label">مجموع مطالبات</div>
      <div class="value">${money(sum(unpaid))}<span class="unit">تومان</span></div></div>
    <div class="card stat"><div class="ico red">${icon('alert')}</div><div class="label">مطالبات معوق (${toFa(a.overdueG.length)} مستاجر)</div>
      <div class="value" style="color:var(--danger)">${money(sum(a.overdue))}<span class="unit">تومان</span></div></div>
    <div class="card stat"><div class="ico green">${icon('check')}</div><div class="label">دریافتی این ماه</div>
      <div class="value" style="color:var(--ok)">${money(received)}<span class="unit">تومان</span></div></div>
  </div>
  ${leaseHtml}
  <div class="grid g2" style="margin-top:8px">
    <div class="card"><h3>${icon('alert').replace('<svg', '<svg style="width:20px;color:var(--danger)"')} پرداخت‌های معوق</h3>
      <div class="list">${a.overdueG.length ? a.overdueG.slice(0, 8).map((g) => tenantDueItem(g, 'overdue')).join('') : emptyBox('همه‌چیز به‌روز است', 'هیچ پرداخت معوقی وجود ندارد.')}</div></div>
    <div class="card"><h3>${icon('clock').replace('<svg', '<svg style="width:20px;color:#b45309"')} سررسیدهای نزدیک (${toFa(db.settings.remindDays)} روز آینده)</h3>
      <div class="list">${upcoming.length ? upcoming.slice(0, 8).map((g) => tenantDueItem(g, 'soon')).join('') : emptyBox('موردی نیست', 'سررسید نزدیکی ثبت نشده است.')}</div></div>
  </div>
  ${db.tenants.length === 0 ? `<div class="card" style="margin-top:18px;text-align:center">
    <h3 style="justify-content:center">خوش آمدید 👋</h3>
    <p class="hint">برای شروع، اولین مستاجر را ثبت کنید. بعد از آن می‌توانید اجاره و شارژ ماهانه را با یک کلیک برای همه صادر کنید.</p>
    <button class="btn" data-action="addTenant">${icon('plus')} ثبت اولین مستاجر</button></div>` : ''}`;
}

/* ---------- مستاجران ---------- */
const balBadge = (b) => `<span class="bal ${b > 0 ? 'debt' : b < 0 ? 'cred' : 'ok'}">${b > 0 ? money(b) + ' بدهکار' : b < 0 ? money(-b) + ' بستانکار' : 'تسویه'}</span>`;
function viewTenants() {
  const q = tenantQuery.trim();
  const all = db.tenants.map((t) => ({ t, b: ledgerOf(t.id).balance }));
  const list = all.filter(({ t }) => !q || (t.name + ' ' + (t.unit || '') + ' ' + (t.phone || '')).includes(q))
    .sort((a, b) => unitKey(a.t) - unitKey(b.t) || a.t.name.localeCompare(b.t.name, 'fa'));
  const debt = all.filter((x) => x.b > 0).reduce((a, x) => a + x.b, 0);
  const rows = list.map(({ t, b }) => `<tr class="click" data-action="viewTenant" data-id="${t.id}">
      <td><b>${esc(t.unit || '—')}</b></td>
      <td><b>${esc(t.name)}</b> ${t.role === 'owner' ? '<span class="pill teal">مالک</span>' : ''} ${t.active ? '' : '<span class="pill gray">خالی</span>'}</td>
      <td>${fd(t.phone)}</td><td>${t.role === 'owner' ? '—' : money(t.rent)}</td><td>${fd(t.end)}</td>
      <td>${balBadge(b)}</td><td><button class="btn sm ghost" data-action="viewTenant" data-id="${t.id}">باز کردن</button></td></tr>`).join('');
  return `<section class="stats">
      <div class="stat main"><b>${money(debt)}</b><span>جمع بدهی ساکنین (تومان)</span></div>
      <div class="stat"><b>${toFa(all.filter((x) => x.b > 0).length)}</b><span>ساکن بدهکار از ${toFa(all.filter((x) => x.t.active).length)} ساکن فعال</span></div>
    </section>
    <section class="card">
      <div class="toolbar"><input type="search" class="grow" id="tenantSearch" placeholder="جستجوی نام، واحد یا تلفن…" value="${esc(tenantQuery)}" style="max-width:300px">
        <button class="btn" data-action="addTenant">${icon('plus')} ساکن جدید</button>
        <button class="btn ghost" data-action="generate">${icon('calendar')} ثبت اجاره و شارژ ماه</button>
        <button class="btn ghost" data-action="printAll">🖨️ چاپ صورتحساب همه‌ی واحدها</button>
        <button class="btn ghost" data-action="printResidents">${icon('print')} لیست ساکنین</button>
        <button class="btn ghost" data-action="printBalances">${icon('print')} بدهکاران و بستانکاران</button>
        <button class="btn ghost" data-action="sms">${icon('send')} پیامک</button></div>
      <div class="table-wrap">${list.length ? `<table><thead><tr><th>واحد</th><th>نام</th><th>تلفن</th><th>اجاره ماهانه</th><th>پایان قرارداد</th><th>وضعیت حساب</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : emptyBox('ساکنی پیدا نشد', 'با دکمه‌ی «ساکن جدید» اولین ساکن را ثبت کنید.')}</div>
      <p class="hint">روی هر ردیف بزنید تا صفحه‌ی حساب همان ساکن باز شود. شارژ ماهانه‌ی همه‌ی واحدها (${money(chargeOf())} تومان) از «تنظیمات» عوض می‌شود.</p>
    </section>`;
}

function tenantForm(id) {
  const t = id ? tenantById(id) : { role: 'tenant', name: '', unit: '', phone: '', rent: 0, charge: 0, deposit: 0, dueDay: 1, start: today(), end: (() => { const [y, m, d] = J.parse(today()); return J.clampDate(y + 1, m, d); })(), notes: '', active: true };
  const m = openModal(id ? 'ویرایش ساکن' : 'ساکن جدید', `<form id="f">
    <div class="form-grid">
      <div class="field"><label>نام و نام خانوادگی</label><input type="text" name="name" value="${esc(t.name)}" placeholder="برای واحد خالی می‌توانید خالی بگذارید"></div>
      <div class="field"><label>نوع ساکن</label><select name="role"><option value="tenant" ${t.role !== 'owner' ? 'selected' : ''}>مستاجر (اجاره + شارژ + قبوض)</option><option value="owner" ${t.role === 'owner' ? 'selected' : ''}>مالک (فقط شارژ و قبوض، بدون اجاره)</option></select></div>
      <div class="field"><label>شماره واحد / پلاک</label><input type="text" name="unit" value="${esc(t.unit)}"></div>
      <div class="field"><label>شماره تماس</label><input type="text" name="phone" value="${esc(t.phone)}" inputmode="tel"></div>
      <div class="field"><label>روز سررسید ماهانه (۱ تا ۳۱)</label><input type="number" name="dueDay" min="1" max="31" value="${t.dueDay}"></div>
      <div class="field" id="rentField"><label>اجاره ماهانه (تومان)</label><input type="text" class="money" name="rent" value="${t.rent ? money(t.rent) : ''}" inputmode="numeric"></div>
      <div class="field"><label>شارژ ماهانه</label><div class="hint" style="padding:9px 0">برای همه‌ی واحدهای پر یکسان است: ${money(chargeOf())} تومان (از تنظیمات یا هنگام صدور ماهانه عوض می‌شود)</div></div>
      <div class="field"><label>مبلغ ودیعه / رهن (تومان)</label><input type="text" class="money" name="deposit" value="${t.deposit ? money(t.deposit) : ''}" inputmode="numeric"></div>
      <div class="field"><label>وضعیت</label><label class="check" style="margin-top:8px"><input type="checkbox" name="active" ${t.active ? 'checked' : ''}> ساکن فعال است (واحد خالی نیست)</label></div>
      <div class="field full"><label>شرکت در تقسیم قبض</label><div style="display:flex;gap:18px;flex-wrap:wrap">
        <label class="check"><input type="checkbox" name="mw" ${(t.meters ? t.meters.water !== false : true) ? 'checked' : ''}> آب</label>
        <label class="check"><input type="checkbox" name="me" ${(t.meters ? t.meters.electric !== false : true) ? 'checked' : ''}> برق</label>
        <label class="check"><input type="checkbox" name="mg" ${(t.meters ? t.meters.gas !== false : true) ? 'checked' : ''}> گاز</label></div></div>
      <div class="field"><label>شروع قرارداد</label>${dateInput('start', t.start)}</div>
      <div class="field"><label>پایان قرارداد (پیش‌فرض: یک سال بعد از شروع، قابل ویرایش)</label>${dateInput('end', t.end)}</div>
      <div class="field full"><label>یادداشت</label><textarea name="notes">${esc(t.notes)}</textarea></div>
    </div>
    <div class="form-actions"><button class="btn" type="submit">ذخیره</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  {
    const ff = $('#f', m);
    const sw = ff.querySelector('[data-date="start"]'), ew = ff.querySelector('[data-date="end"]');
    let endAuto = !id || !t.end;
    ew.addEventListener('input', () => { if (!ew.dataset.auto) endAuto = false; delete ew.dataset.auto; });
    ew.addEventListener('change', () => { if (!ew.dataset.auto) endAuto = false; delete ew.dataset.auto; });
    const onStart = () => {
      if (!endAuto) return;
      const sd = readDate(ff, 'start', false);
      if (!sd) return;
      const [y, mo, d] = J.parse(sd);
      const e = J.parse(J.clampDate(y + 1, mo, d));
      ew.dataset.auto = '1';
      ew.querySelector('.dy').value = e[0]; ew.querySelector('.dm').value = e[1]; ew.querySelector('.dd').value = e[2];
      delete ew.dataset.auto;
    };
    sw.addEventListener('input', onStart); sw.addEventListener('change', onStart);
  }
  const syncRole = () => { $('#rentField', m).style.display = $('#f', m).role.value === 'owner' ? 'none' : ''; };
  $('#f', m).role.addEventListener('change', syncRole); syncRole();
  $('#f', m).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    let name = f.elements['name'].value.trim();
    if (!name && !f.active.checked && f.unit.value.trim()) name = 'واحد خالی';
    if (!name) return toast('نام را وارد کنید (برای واحد خالی، تیک «ساکن فعال است» را بردارید و شماره واحد بنویسید)', 'err');
    const start = readDate(f, 'start', false);
    const end = readDate(f, 'end', false);
    if (start === undefined || end === undefined) return toast('تاریخ قرارداد معتبر نیست', 'err');
    const unit = f.unit.value.trim();
    if (unit && f.active.checked) {
      const dup = db.tenants.find((x) => x.id !== id && x.active && x.unit && digits(x.unit) === digits(unit));
      if (dup) return toast(`واحد ${unit} قبلاً برای «${dup.name}» ثبت شده است. شماره واحد نباید تکراری باشد.`, 'err');
    }
    const role = f.role.value === 'owner' ? 'owner' : 'tenant';
    const data = {
      role, name, unit, phone: f.phone.value.trim(),
      rent: role === 'owner' ? 0 : parseNum(f.rent.value), deposit: parseNum(f.deposit.value),
      dueDay: Math.min(31, Math.max(1, parseInt(f.dueDay.value, 10) || 1)),
      start, end, notes: f.notes.value.trim(), active: f.active.checked,
      meters: { water: f.mw.checked, electric: f.me.checked, gas: f.mg.checked }
    };
    if (id) Object.assign(tenantById(id), data);
    else { const nt = { id: uid(), ...data }; db.tenants.push(nt); id = nt.id; }
    save(); closeModal(); toast('ذخیره شد');
    refresh();
  });
}

function tenantDetail(id) {
  if (detailId !== id) { S.lf.from = ''; S.lf.to = ''; S.lf.issue = ''; }
  detailId = id; view = 'tenant'; closeModal(); render(); window.scrollTo(0, 0);
}
function viewTenantPage() {
  const id = detailId, t = tenantById(id);
  const bal = balanceOf(id), L = ledgerOf(id);
  const R = rangeOf(L, S.lf.from, S.lf.to);
  const filtered = !!(S.lf.from || S.lf.to);
  const entryMap = Object.fromEntries(entriesOf(id).map((e) => [e.id, e]));
  const rows = R.rows.map((r) => {
    let desc = '', actions = '';
    if (r.kind === 'debt') {
      const e = entryMap[r.id];
      desc = `<b>${esc(e.title)}</b> ${pill(e)}<div class="hint">${TYPES[e.type] || ''}${e.note ? ' • ' + esc(e.note) : ''}${e.paidAmount && !e.paid ? ` • مانده‌ی این بدهی: ${money(rem(e))}` : ''}</div>`;
      actions = `<button class="icon-btn" title="ویرایش" data-action="editEntry" data-id="${e.id}">${icon('edit')}</button>
        <button class="icon-btn" title="حذف" data-action="delEntry" data-id="${e.id}">${icon('trash')}</button>`;
    } else if (r.kind === 'payment') {
      desc = `<b>${r.xfer ? 'انتقال بدهی' : 'پرداخت'}</b>${r.method ? ` <span class="pill gray">${esc(r.method)}</span>` : ''}<div class="hint">${esc(r.note || '—')}${r.left ? ` • ${money(r.left)} تومان پیش‌پرداخت` : ''}</div>`;
      actions = `<button class="icon-btn" title="حذف پرداخت" data-action="delPayment" data-id="${r.id}">${icon('trash')}</button>`;
    } else {
      desc = `<b>دریافت: ${esc(r.title)}</b><div class="hint">دریافت کامل</div>`;
      actions = `<button class="icon-btn" title="ویرایش" data-action="editEntry" data-id="${r.id}">${icon('edit')}</button>`;
    }
    return `<tr><td>${fd(r.date)}</td><td class="wrap">${desc}</td>
      <td class="debit">${r.debit ? money(r.debit) : ''}</td><td class="credit">${r.credit ? money(r.credit) : ''}</td>
      <td><b>${balText(r.balance)}</b></td><td><div class="row-actions">${actions}</div></td></tr>`;
  }).join('');
  const myRems = db.reminders.filter((r) => r.tenantId === id).sort((a, b) => (a.done - b.done) || J.diff(b.date, a.date));
  const remBox = `<div class="remind"><h3>🔔 یادآوری برای این مستاجر</h3>
    ${myRems.map((r) => `<div class="rem"><input type="checkbox" ${r.done ? 'checked' : ''} data-action="toggleRem" data-id="${r.id}">
      <span style="${r.done ? 'text-decoration:line-through;opacity:.55' : ''}">${esc(r.title)} <small class="hint">(${fd(r.date)})</small></span>
      <button class="icon-btn" data-action="delRem" data-id="${r.id}">${icon('trash')}</button></div>`).join('')}
    <form id="tRemForm" class="remform" autocomplete="off"><input type="text" name="title" placeholder="یادآوری تازه بنویسید (مثلاً: چک آخر ماه را بگیر)" required>
      <div style="width:230px">${dateInput('date', today())}</div><button class="btn sm" type="submit">افزودن یادآوری</button></form></div>`;
  return `<div class="toolbar">
      <button class="btn ghost" data-action="nav" data-view="tenants">← بازگشت به فهرست</button>
      <button class="btn sm ghost" data-action="editTenant" data-id="${id}">${icon('edit')} ویرایش مشخصات</button>
      <button class="btn sm del" data-action="delTenant" data-id="${id}">${icon('trash')} حذف</button></div>
    <h2 class="pg-name">${esc(t.name)} ${t.role === 'owner' ? '<span class="pill teal">مالک</span>' : ''} ${t.active ? '' : '<span class="pill gray">واحد خالی / تخلیه‌شده</span>'}</h2>
    <div class="contract">${t.unit ? 'واحد ' + esc(t.unit) + ' • ' : ''}تلفن: ${fd(t.phone)} • قرارداد: ${t.start ? 'از ' + fd(t.start) : '—'}${t.end ? ' تا ' + fd(t.end) : ''}</div>
    <div class="kv">
      <div>اجاره ماهانه<b>${t.role === 'owner' ? 'ندارد (مالک)' : money(t.rent)}</b></div><div>شارژ ماهانه<b>${t.active ? money(chargeOf()) : 'واحد خالی'}</b></div>
      <div>ودیعه / رهن<b>${money(t.deposit)}</b></div><div>سررسید هر ماه<b>روز ${toFa(t.dueDay)}</b></div>
      <div style="grid-column:span 4">یادداشت<b style="font-weight:400">${t.notes ? esc(t.notes) : '—'}</b></div></div>
    ${remBox}
    <section class="stats3">
      <div class="stat"><b>${money(L.totalDebit)}</b><span>جمع بدهی‌ها</span></div>
      <div class="stat"><b>${money(L.totalCredit)}</b><span>جمع پرداخت‌ها</span></div>
      <div class="stat main"><b class="${bal ? 'neg' : 'posv'}">${bal ? money(bal) : money(creditOf(id))}</b><span>${bal ? 'مانده بدهی (تومان)' : creditOf(id) ? 'پیش‌پرداخت (بستانکار)' : 'تسویه کامل ✓'}</span></div>
    </section>
    <div class="toolbar">
      <button class="btn debt" data-action="addEntry" data-tenant="${id}">➕ ثبت بدهی</button>
      <button class="btn pay" data-action="addPayment" data-tenant="${id}">💵 ثبت پرداخت</button>
      <button class="btn ghost" data-action="xfer" data-id="${id}">🔁 انتقال بدهی به واحد دیگر</button>
      <button class="btn ghost" data-action="remind" data-id="${id}" ${bal ? '' : 'disabled'}>${icon('send')} پیام یادآوری</button></div>
    <section class="card">
      ${rangeBar('lf', S.lf)}
      <div class="row" style="margin-bottom:12px"><label>تاریخ صدور روی برگه (خالی = امروز)${dayField('lf.issue', S.lf.issue, '۱۴۰۵/۰۹/۳۰')}</label>
        <button class="btn" data-action="print" data-id="${id}">🖨️ چاپ صورتحساب</button></div>
      <div class="table-wrap ledger">${(R.rows.length || R.opening) ? `<table><thead><tr><th>تاریخ</th><th>شرح</th><th>بدهی</th><th>پرداخت</th><th>مانده</th><th></th></tr></thead>
        <tbody>${filtered && R.opening ? `<tr class="open-row"><td></td><td colspan="3"><b>مانده از قبل از ${fd(S.lf.from)}</b></td><td><b>${balText(R.opening)}</b></td><td></td></tr>` : ''}${rows}</tbody>
        <tfoot><tr><td colspan="2">${filtered ? 'جمع این بازه' : 'جمع'}</td><td class="debit">${money(R.debit)}</td><td class="credit">${money(R.credit)}</td><td><b>${balText(R.closing)}</b></td><td></td></tr></tfoot></table>`
        : emptyBox(filtered ? 'در این بازه موردی نیست' : 'هنوز موردی ثبت نشده', 'با «ثبت بدهی» یا «ثبت پرداخت» شروع کنید.')}</div>
    </section>`;
}

/* ---------- اجاره / شارژ / قبوض ---------- */
function viewEntries() {
  const f = filters;
  let list = db.entries.filter((e) => {
    const t = tenantById(e.tenantId);
    if (f.type !== 'all' && e.type !== f.type) return false;
    if (f.tenant !== 'all' && e.tenantId !== f.tenant) return false;
    const s = status(e);
    if (f.status === 'unpaid' && e.paid) return false;
    if (f.status !== 'all' && f.status !== 'unpaid' && s !== f.status) return false;
    if (f.q && !((t?.name || '') + ' ' + e.title + ' ' + (t?.unit || '')).includes(f.q.trim())) return false;
    return true;
  }).sort(sortEntries);
  const total = list.filter((e) => !e.paid).reduce((s, e) => s + rem(e), 0);
  const rows = list.map((e) => {
    const t = tenantById(e.tenantId);
    return `<tr><td>${tenantLabel(t)}</td><td><b>${esc(e.title)}</b><div class="hint">${TYPES[e.type] || ''}</div></td>
      <td>${fd(e.due)}</td><td class="num"><b>${money(e.amount)}</b>${e.paidAmount && !e.paid ? `<div class="hint">مانده: ${money(rem(e))}</div>` : ''}</td><td>${pill(e)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" title="ویرایش" data-action="editEntry" data-id="${e.id}">${icon('edit')}</button>
        <button class="icon-btn" title="حذف" data-action="delEntry" data-id="${e.id}">${icon('trash')}</button></div></td></tr>`;
  }).join('');
  const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  return pageHead('اجاره، شارژ و قبوض', `${toFa(list.length)} مورد • مجموع پرداخت‌نشده در این نما: ${money(total)} تومان`,
    `<button class="btn ghost" data-action="generate">${icon('calendar')} صدور ماهانه</button>
     <button class="btn ghost" data-action="split">${icon('receipt')} تقسیم قبض</button>
     <button class="btn ok" data-action="addPayment">${icon('wallet')} ثبت پرداخت</button>
     <button class="btn" data-action="addEntry">${icon('plus')} ثبت بدهی</button>`) + `
    <div class="toolbar">
      <input type="search" class="grow" id="entryQ" placeholder="جستجوی مستاجر یا شرح…" value="${esc(f.q)}">
      <select data-filter="status" style="width:170px">${opt('all', 'همه وضعیت‌ها', f.status)}${opt('unpaid', 'پرداخت‌نشده', f.status)}${opt('overdue', 'معوق', f.status)}${opt('soon', 'سررسید نزدیک', f.status)}${opt('pending', 'در انتظار', f.status)}${opt('paid', 'پرداخت‌شده', f.status)}</select>
      <select data-filter="type" style="width:150px">${opt('all', 'همه انواع', f.type)}${Object.entries(TYPES).map(([k, v]) => opt(k, v, f.type)).join('')}</select>
      <select data-filter="tenant" style="width:190px">${opt('all', 'همه مستاجران', f.tenant)}${db.tenants.map((t) => opt(t.id, esc(t.name), f.tenant)).join('')}</select>
    </div>
    <div class="card"><div class="table-wrap">${list.length ? `<table><thead><tr><th>مستاجر</th><th>شرح</th><th>سررسید</th><th class="num">مبلغ (تومان)</th><th>وضعیت</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : emptyBox('موردی پیدا نشد', 'فیلترها را تغییر دهید یا مورد جدیدی ثبت کنید.')}</div></div>`;
}

function entryForm(id, tenantId) {
  if (!db.tenants.length) return toast('اول یک مستاجر ثبت کنید', 'err');
  const e = id ? db.entries.find((x) => x.id === id) : { tenantId: tenantId || db.tenants[0].id, type: 'rent', title: '', amount: 0, due: today(), paid: false, paidDate: '', paidAmount: 0, note: '' };
  const m = openModal(id ? 'ویرایش مورد' : 'ثبت بدهی', `<form id="f">
    <div class="form-grid">
      <div class="field"><label>مستاجر *</label><select name="tenant">${db.tenants.map((t) => `<option value="${t.id}" ${t.id === e.tenantId ? 'selected' : ''}>${esc(t.name)}${t.unit ? ' — ' + esc(t.unit) : ''}</option>`).join('')}</select></div>
      <div class="field"><label>نوع *</label><select name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === e.type ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field full"><label>شرح (اختیاری — اگر خالی باشد نوع ثبت می‌شود)</label><input type="text" name="title" value="${esc(e.title)}" placeholder="مثلاً قبض برق دوره‌ی آذر"></div>
      <div class="field"><label>مبلغ (تومان) *</label><input type="text" class="money" name="amount" value="${e.amount ? money(e.amount) : ''}" inputmode="numeric" required></div>
      <div class="field"><label>تاریخ سررسید *</label>${dateInput('due', e.due)}</div>
      <div class="field full"><label>یادداشت</label><input type="text" name="note" value="${esc(e.note)}"></div>
      <div class="field"><label class="check"><input type="checkbox" name="paid" ${e.paid ? 'checked' : ''}> پرداخت شده است</label></div>
      <div class="field"><label>تاریخ پرداخت</label>${dateInput('paidDate', e.paidDate || (e.paid ? '' : today()))}</div>
    </div>
    <div class="form-actions"><button class="btn" type="submit">ذخیره</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  $('#f', m).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const amount = parseNum(f.amount.value);
    if (!amount) return toast('مبلغ را وارد کنید', 'err');
    const due = readDate(f, 'due');
    if (!due) return toast('تاریخ سررسید معتبر نیست', 'err');
    let paidDate = readDate(f, 'paidDate', false);
    if (paidDate === undefined) return toast('تاریخ پرداخت معتبر نیست', 'err');
    const paid = f.paid.checked;
    if (paid && !paidDate) paidDate = today();
    const data = { tenantId: f.tenant.value, type: f.type.value, title: f.elements['title'].value.trim() || TYPES[f.type.value], amount, due, paid, paidDate: paid ? paidDate : '', note: f.note.value.trim() };
    if (id) Object.assign(db.entries.find((x) => x.id === id), data);
    else db.entries.push({ id: uid(), period: '', paidAmount: 0, ...data });
    applyCredit(data.tenantId);
    save(); closeModal(); toast('ذخیره شد'); refresh();
  });
}

function txnForm(mode, tenantId) {
  if (!db.tenants.length) return toast('اول یک مستاجر ثبت کنید', 'err');
  let cur = mode;
  const first = tenantId || (db.tenants.find((t) => t.active) || db.tenants[0]).id;
  const m = openModal('ثبت بدهی یا پرداخت', `
    <div class="seg"><button type="button" class="seg-btn" data-mode="debt">ثبت بدهی</button><button type="button" class="seg-btn" data-mode="payment">ثبت پرداخت</button></div>
    <form id="f"></form>`);
  const f = $('#f', m);

  function tenantOptions(sel, withInfo) {
    return db.tenants.map((t) => {
      const bal = balanceOf(t.id), cr = creditOf(t.id);
      const info = withInfo ? ` (${bal ? 'مانده ' + money(bal) : cr ? 'اعتبار ' + money(cr) : 'تسویه'})` : '';
      return `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}${t.unit ? ' — واحد ' + esc(t.unit) : ''}${t.active ? '' : ' (خالی)'}${info}</option>`;
    }).join('');
  }
  function paint(selTenant) {
    m.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === cur));
    const sel = selTenant || first;
    if (cur === 'debt') {
      f.innerHTML = `<div class="form-grid">
        <div class="field full"><label>مستاجر *</label><select name="tenant">${tenantOptions(sel, false)}</select></div>
        <div class="field"><label>نوع</label><select name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === 'other' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label>بابت (شرح بدهی)</label><input type="text" name="title" placeholder="مثلاً: تعمیر کولر، جریمه تأخیر…"></div>
        <div class="field"><label>مبلغ (تومان) *</label><input type="text" class="money" name="amount" inputmode="numeric" required></div>
        <div class="field"><label>تاریخ سررسید *</label>${dateInput('date', today())}</div>
      </div>
      <div class="form-actions"><button class="btn" type="submit">ثبت بدهی</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div>`;
    } else {
      const bal = balanceOf(sel);
      f.innerHTML = `<div class="form-grid">
        <div class="field full"><label>مستاجر *</label><select name="tenant">${tenantOptions(sel, true)}</select></div>
        <div class="field"><label>مبلغ پرداختی (تومان) *</label><input type="text" class="money" name="amount" value="${bal ? money(bal) : ''}" inputmode="numeric" required></div>
        <div class="field"><label>تاریخ پرداخت *</label>${dateInput('date', today())}</div>
        <div class="field"><label>روش پرداخت</label><select name="method"><option value="">—</option><option>نقد</option><option>کارت</option><option>حواله</option><option>چک</option></select></div>
        <div class="field"><label>بابت (اختیاری)</label><input type="text" name="note" placeholder="مثلاً: اجاره‌ی آذر"></div>
      </div>
      <p class="hint">پرداخت از قدیمی‌ترین بدهی شروع به تسویه می‌شود. اگر مبلغ از مانده بیشتر باشد، باقی‌مانده به‌عنوان پیش‌پرداخت نگه داشته می‌شود و از بدهی‌های بعدی کم می‌شود.</p>
      <div class="form-actions"><button class="btn ok" type="submit">ثبت پرداخت</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div>`;
    }
  }
  paint(first);
  m.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
    const t = f.elements['tenant'] ? f.elements['tenant'].value : first;
    cur = b.dataset.mode; paint(t);
  }));
  f.addEventListener('change', (ev) => {
    if (cur === 'payment' && ev.target.name === 'tenant') {
      const bal = balanceOf(ev.target.value);
      f.elements['amount'].value = bal ? money(bal) : '';
    }
  });
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const tid = f.elements['tenant'].value;
    const amount = parseNum(f.elements['amount'].value);
    const date = readDate(f, 'date');
    if (!amount) return toast('مبلغ را وارد کنید', 'err');
    if (!date) return toast('تاریخ معتبر نیست', 'err');
    if (cur === 'debt') {
      const type = f.elements['type'].value;
      db.entries.push({ id: uid(), tenantId: tid, type, title: f.elements['title'].value.trim() || TYPES[type], amount, due: date, paid: false, paidDate: '', paidAmount: 0, note: '', period: '' });
      applyCredit(tid);
      toast('بدهی ثبت شد');
    } else {
      applyPayment(tid, amount, date, f.elements['note'].value.trim());
      db.payments[db.payments.length - 1].method = f.elements['method'].value;
      const extra = Math.max(0, amount - Math.max(0, balanceOf(tid)));
      toast(creditOf(tid) > 0 ? `پرداخت ثبت شد • ${money(creditOf(tid))} تومان پیش‌پرداخت` : 'پرداخت ثبت شد ✓');
    }
    save(); closeModal(); refresh();
  });
}

function generateForm() {
  const active = db.tenants.filter((t) => t.active);
  if (!active.length) return toast('مستاجر فعالی وجود ندارد', 'err');
  const [cy, cm] = J.parse(today());
  const m = openModal('صدور اجاره و شارژ ماهانه', `<form id="f">
    <p class="hint">برای ${toFa(active.length)} واحد دارای مستاجر فعال، اجاره (به مبلغ هر مستاجر؛ مالکین اجاره ندارند) و شارژ (یک مبلغ برای همه) صادر می‌شود. واحدهای خالی شارژ نمی‌گیرند. اگر برای همان ماه قبلاً صادر شده باشد، تکرار نمی‌شود.</p>
    <div class="form-grid">
      <div class="field"><label>سال</label><input type="number" name="y" value="${cy}" min="1300" max="1600"></div>
      <div class="field"><label>ماه</label><select name="m">${J.months.map((n, i) => `<option value="${i + 1}" ${i + 1 === cm ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field full"><label>تاریخ سررسید</label>
        <select name="dueMode"><option value="each">طبق روز سررسید هر ساکن (در پرونده‌اش)</option><option value="fixed">یک تاریخ مشخص برای همه</option></select></div>
      <div class="field full" id="dueFixed" style="display:none"><label>تاریخ سررسید همه</label>${dateInput('due', J.clampDate(cy, cm, 1))}</div>
      <div class="field full"><label>شارژ ماهانه‌ی هر واحد (تومان)</label><input type="text" class="money" name="charge" value="${chargeOf() ? money(chargeOf()) : ''}" inputmode="numeric"></div>
    </div>
    <div class="form-actions"><button class="btn" type="submit">صدور</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  const ff = $('#f', m);
  ff.dueMode.addEventListener('change', () => { $('#dueFixed', m).style.display = ff.dueMode.value === 'fixed' ? '' : 'none'; });
  const syncDue = () => {
    if (ff.dueMode.value !== 'fixed') return;
    const w = ff.querySelector('[data-date="due"]'); const y = parseInt(ff.y.value, 10), mo = parseInt(ff.m.value, 10);
    if (y >= 1300 && y <= 1600) { w.querySelector('.dy').value = y; w.querySelector('.dm').value = mo; }
  };
  ff.y.addEventListener('input', syncDue); ff.m.addEventListener('change', syncDue);
  ff.dueMode.addEventListener('change', syncDue);
  ff.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const y = parseInt(f.y.value, 10), mo = parseInt(f.m.value, 10);
    if (!(y >= 1300 && y <= 1600)) return toast('سال معتبر نیست', 'err');
    const fixedDue = f.dueMode.value === 'fixed' ? readDate(f, 'due') : null;
    if (f.dueMode.value === 'fixed' && !fixedDue) return toast('تاریخ سررسید معتبر نیست', 'err');
    db.settings.charge = parseNum(f.elements['charge'].value);
    const period = `${y}/${J.pad(mo)}`;
    let n = 0;
    for (const t of active) {
      const due = fixedDue || J.clampDate(y, mo, t.dueDay || 1);
      const make = (type, amount) => {
        if (!amount) return;
        if (db.entries.some((e) => e.tenantId === t.id && e.type === type && e.period === period)) return;
        db.entries.push({ id: uid(), tenantId: t.id, type, title: `${TYPES[type]} ${J.months[mo - 1]} ${toFa(y)}`, amount, due, paid: false, paidDate: '', paidAmount: 0, note: '', period });
        n++;
      };
      if (t.role !== 'owner') make('rent', t.rent);
      make('charge', db.settings.charge);
      applyCredit(t.id);
    }
    save(); closeModal(); toast(n ? `${toFa(n)} مورد صادر شد` : 'مورد جدیدی برای صدور نبود'); refresh();
  });
}

/* ---------- پیام و صورتحساب ---------- */
const DEFAULT_MSG = 'سلام {نام} عزیز 🌿\nیادآوری پرداخت{واحد}:\n{فهرست}\n\nمانده قابل پرداخت: {مبلغ} تومان\nلطفاً در اولین فرصت پرداخت فرمایید. با تشکر\n{مالک}';
function msgParts(t) {
  const list = unpaidOf(t.id).sort(sortEntries);
  const total = list.reduce((s, e) => s + rem(e), 0);
  return {
    name: t.name,
    unit: t.unit ? ' واحد ' + t.unit : '',
    list: list.map((e, i) => `${toFa(i + 1)}) ${e.title} — ${money(rem(e))} تومان (سررسید ${toFa(e.due)})`).join('\n'),
    total: money(total),
    owner: db.settings.owner || ''
  };
}
function fillTemplate(tpl, p) {
  const map = { 'نام': p.name, 'واحد': p.unit, 'فهرست': p.list, 'مبلغ': p.total, 'مالک': p.owner };
  return tpl.replace(/\{(نام|واحد|فهرست|مبلغ|مالک)\}/g, (_, k) => map[k]).replace(/\s+$/, '');
}
// متن ویرایش‌شده را دوباره به قالب (با جاگذارها) تبدیل می‌کند؛ اگر فهرست دست‌خورده باشد null برمی‌گرداند
function toTemplate(text, p) {
  if (!p.list || !text.includes(p.list)) return null;
  const T = { list: '\uE000', unit: '\uE001', name: '\uE002', owner: '\uE003', total: '\uE004' };
  let r = text.split(p.list).join(T.list);
  if (p.unit) r = r.split(p.unit).join(T.unit);
  if (p.name && p.name.length >= 2) r = r.split(p.name).join(T.name);
  if (p.owner) r = r.split(p.owner).join(T.owner);
  if (p.total) r = r.split(p.total).join(T.total);
  return r.split(T.list).join('{فهرست}').split(T.unit).join('{واحد}').split(T.name).join('{نام}')
    .split(T.owner).join('{مالک}').split(T.total).join('{مبلغ}');
}
function reminderText(t) { return fillTemplate(db.settings.msgTemplate || DEFAULT_MSG, msgParts(t)); }
function remindModal(id) {
  const t = tenantById(id);
  const phone = digits(t.phone);
  const wa = phone ? (phone.startsWith('0') ? '98' + phone.slice(1) : phone) : '';
  const m = openModal('پیام یادآوری برای ' + esc(t.name), `
    <div class="field"><label>متن پیام (قابل ویرایش)</label><textarea id="msg" style="min-height:220px">${esc(reminderText(t))}</textarea>
      <div class="hint" id="msgStat">هر تغییری که در متن بدهید برای پیام‌های بعدیِ همه‌ی مستاجران هم ذخیره می‌شود.</div></div>
    <div class="form-actions">
      <button class="btn" id="mCopy">کپی متن</button>
      <button class="btn ghost" id="mWa" ${wa ? '' : 'disabled'}>ارسال در واتساپ</button>
      <button class="btn ghost" id="mTg">ارسال در تلگرام</button>
      <button class="btn ghost" id="mReset">بازگشت به متن پیش‌فرض</button>
      <button class="btn ghost" data-action="cancelForm">بازگشت</button></div>`);
  const ta = $('#msg', m), stat = $('#msgStat', m);
  let timer;
  ta.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const tpl = toTemplate(ta.value, msgParts(t));
      if (tpl === null) { stat.textContent = 'فهرست بدهی‌ها را تغییر داده‌اید؛ این تغییر فقط برای همین پیام است.'; return; }
      db.settings.msgTemplate = tpl === DEFAULT_MSG ? null : tpl;
      save(); stat.textContent = '✓ ذخیره شد برای پیام‌های بعدی';
    }, 400);
  });
  $('#mReset', m).onclick = () => {
    clearTimeout(timer);
    db.settings.msgTemplate = null; save();
    ta.value = reminderText(t); stat.textContent = 'متن پیش‌فرض برگردانده شد.';
  };
  $('#mCopy', m).onclick = async () => { await window.api.copy(ta.value); toast('متن کپی شد'); };
  $('#mWa', m).onclick = () => window.api.openExternal(`https://wa.me/${wa}?text=${encodeURIComponent(ta.value)}`);
  $('#mTg', m).onclick = () => window.api.openExternal(`https://t.me/share/url?url=%20&text=${encodeURIComponent(ta.value)}`);
}
// دفتر حساب یک مستاجر: بدهی‌ها و پرداخت‌ها به ترتیب تاریخ، همراه با مانده‌ی جاری
function ledgerOf(id) {
  const ev = [];
  entriesOf(id).forEach((e) => {
    ev.push({ kind: 'debt', id: e.id, date: e.due, order: 0, xfer: !!e.xferFrom, desc: e.title + (e.note ? ` (${e.note})` : ''), debit: e.amount, credit: 0 });
    if (e.paid) {
      const direct = e.amount - (e.paidAmount || 0);
      if (direct > 0) ev.push({ kind: 'direct', id: e.id, date: e.paidDate || e.due, order: 1, desc: 'دریافت: ' + e.title, title: e.title, debit: 0, credit: direct });
    }
  });
  paymentsOf(id).forEach((p) => ev.push({ kind: 'payment', id: p.id, date: p.date, order: 1, desc: 'پرداخت' + (p.note ? ' — ' + p.note : ''), note: p.note || '', method: p.method || '', xfer: !!p.xfer, left: p.left || 0, debit: 0, credit: p.amount }));
  ev.sort((a, b) => J.diff(b.date, a.date) || a.order - b.order);
  let bal = 0, td = 0, tc = 0;
  ev.forEach((r) => { bal += r.debit - r.credit; r.balance = bal; td += r.debit; tc += r.credit; });
  return { rows: ev, totalDebit: td, totalCredit: tc, balance: bal };
}
const balText = (b) => (b > 0 ? `${money(b)} بدهکار` : b < 0 ? `${money(-b)} بستانکار` : 'تسویه');

function statementHtml(id, o = {}) {
  const t = tenantById(id);
  const L = ledgerOf(id);
  const { from = '', to = '', issue = '' } = o;
  const R = rangeOf(L, from, to);
  const body = R.rows.map((r, i) => `<tr><td>${toFa(i + 1)}</td><td>${toFa(r.date)}</td><td>${esc(r.desc)}${r.method ? ' (' + esc(r.method) + ')' : ''}</td>
    <td class="debit">${r.debit ? money(r.debit) : ''}</td><td class="credit">${r.credit ? money(r.credit) : ''}</td>
    <td><b>${balText(r.balance)}</b></td></tr>`).join('');
  const open = from && R.opening ? `<tr><td></td><td colspan="4"><b>مانده از قبل از ${toFa(from)}</b></td><td><b>${balText(R.opening)}</b></td></tr>` : '';
  const period = from || to ? ` • بازه: ${from ? 'از ' + toFa(from) : ''} ${to ? 'تا ' + toFa(to) : ''}` : '';
  return `<h1>صورتحساب ${esc(db.settings.owner || '')}</h1>
    <div class="meta"><span>${t.role === 'owner' ? 'مالک' : 'مستاجر'}: <b>${esc(t.name)}</b>${t.unit ? ' — واحد ' + esc(t.unit) : ''}${esc('')}</span><span>تاریخ صدور: ${toFa(issue || J.long(today()))}${period}</span></div>
    ${(R.rows.length || open) ? `<table><thead><tr><th>ردیف</th><th>تاریخ</th><th>شرح</th><th>بدهی (افزایش)</th><th>پرداخت (کاهش)</th><th>مانده</th></tr></thead>
      <tbody>${open}${body}</tbody>
      <tfoot><tr class="tot"><td colspan="3">جمع</td><td class="debit">${money(R.debit)}</td><td class="credit">${money(R.credit)}</td><td><b>${balText(R.closing)}</b></td></tr></tfoot></table>`
      : '<p class="hint">در این بازه موردی ثبت نشده است.</p>'}
    <div class="total final">${R.closing > 0 ? `مانده قابل پرداخت: ${money(R.closing)} تومان` : R.closing < 0 ? `پیش‌پرداخت (بستانکار): ${money(-R.closing)} تومان` : 'حساب تسویه است'}</div>`;
}
const stmtOpts = () => ({ from: S.lf.from, to: S.lf.to, issue: S.lf.issue });
function statementModal(id) {
  const t = tenantById(id);
  const m = openModal('صورتحساب ' + esc(t.name), `<div class="stmt">${statementHtml(id, stmtOpts())}</div>
    <div class="form-actions"><button class="btn" id="stPrint">${icon('print')} چاپ / ذخیره PDF</button><button class="btn ghost" data-action="cancelForm">بازگشت</button></div>`, { wide: true });
  $('#stPrint', m).onclick = () => {
    $('#print-area').innerHTML = `<div class="stmt">${statementHtml(id, stmtOpts())}</div>`;
    setTimeout(() => window.print(), 80);
  };
}

/* ---------- گزارش‌های چاپی ---------- */
function printModal(title, html) {
  const m = openModal(title, `<div class="stmt">${html}</div>
    <div class="form-actions"><button class="btn" id="rpPrint">${icon('print')} چاپ / ذخیره PDF</button><button class="btn ghost" data-action="closeModal">بستن</button></div>`, { wide: true });
  $('#rpPrint', m).onclick = () => {
    $('#print-area').innerHTML = `<div class="stmt">${html}</div>`;
    setTimeout(() => window.print(), 80);
  };
}
const unitKey = (t) => { const n = parseInt(digits(t.unit || ''), 10); return isNaN(n) ? 1e9 : n; };
const roleLabel = (t) => (t.role === 'owner' ? 'مالک' : 'مستاجر');
function residentsReport() {
  const occupied = new Set(db.tenants.filter((t) => t.active && t.unit).map((t) => digits(t.unit)));
  // واحد خالی: ساکن تخلیه‌شده‌ای که هنوز کسی در آن واحد نیست (هر واحد یک بار)
  const seen = new Set();
  const vacant = db.tenants.filter((t) => !t.active && t.unit && !occupied.has(digits(t.unit)))
    .sort((a, b) => (b.end || '').localeCompare(a.end || '')).filter((t) => { const k = digits(t.unit); if (seen.has(k)) return false; seen.add(k); return true; });
  const list = [...db.tenants.filter((t) => t.active).map((t) => ({ t, vac: false })), ...vacant.map((t) => ({ t, vac: true }))]
    .sort((a, b) => unitKey(a.t) - unitKey(b.t) || a.t.name.localeCompare(b.t.name, 'fa'));
  const rows = list.map(({ t, vac }, i) => {
    if (vac) return `<tr><td>${toFa(i + 1)}</td><td>${esc(t.unit)}</td><td><i>خالی</i></td><td>—</td><td>—</td><td>—</td><td>${ledgerOf(t.id).balance ? '<b>' + balText(ledgerOf(t.id).balance) + '</b> <span class="hint">(' + esc(t.name) + ')</span>' : '—'}</td></tr>`;
    const b = ledgerOf(t.id).balance;
    return `<tr><td>${toFa(i + 1)}</td><td>${esc(t.unit || '—')}</td><td>${esc(t.name)}</td><td>${roleLabel(t)}</td><td>${fd(t.phone)}</td>
      <td>${t.role === 'owner' ? '—' : money(t.rent)}</td><td><b>${balText(b)}</b></td></tr>`;
  }).join('');
  const nT = list.filter((x) => !x.vac && x.t.role !== 'owner').length, nO = list.filter((x) => !x.vac && x.t.role === 'owner').length, nV = vacant.length;
  return `<h1>لیست ساکنین ${esc(db.settings.owner || '')}</h1>
    <div class="meta">تاریخ: ${toFa(J.long(today()))} • ${toFa(nT)} مستاجر، ${toFa(nO)} مالک، ${toFa(nV)} واحد خالی</div>
    ${list.length ? `<table><thead><tr><th>ردیف</th><th>واحد</th><th>نام</th><th>نوع</th><th>تلفن</th><th>اجاره ماهانه</th><th>وضعیت حساب</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="hint">ساکنی ثبت نشده است.</p>'}`;
}
function balancesReport() {
  const all = db.tenants.map((t) => ({ t, b: ledgerOf(t.id).balance })).filter((x) => x.b !== 0);
  const deb = all.filter((x) => x.b > 0).sort((a, b) => b.b - a.b);
  const cre = all.filter((x) => x.b < 0).sort((a, b) => a.b - b.b);
  const table = (arr, sign) => arr.length ? `<table><thead><tr><th>ردیف</th><th>واحد</th><th>نام</th><th>نوع</th><th>تلفن</th><th>مبلغ (تومان)</th></tr></thead><tbody>
    ${arr.map((x, i) => `<tr><td>${toFa(i + 1)}</td><td>${esc(x.t.unit || '—')}</td><td>${esc(x.t.name)}${x.t.active ? '' : ' (تخلیه‌شده)'}</td><td>${roleLabel(x.t)}</td><td>${fd(x.t.phone)}</td><td class="${sign > 0 ? 'debit' : 'credit'}"><b>${money(Math.abs(x.b))}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="5">جمع</td><td class="${sign > 0 ? 'debit' : 'credit'}"><b>${money(arr.reduce((s, x) => s + Math.abs(x.b), 0))}</b></td></tr></tfoot></table>` : '<p class="hint">موردی نیست.</p>';
  return `<h1>گزارش بدهکاران و بستانکاران ${esc(db.settings.owner || '')}</h1>
    <div class="meta">تاریخ: ${toFa(J.long(today()))}</div>
    <h2 style="margin:16px 0 0;font-size:16px">بدهکاران (${toFa(deb.length)} نفر)</h2>${table(deb, 1)}
    <h2 style="margin:22px 0 0;font-size:16px">بستانکاران — پیش‌پرداخت (${toFa(cre.length)} نفر)</h2>${table(cre, -1)}`;
}

/* ---------- تقسیم قبض با درصد سهم ---------- */
const utilParts = (type) => db.tenants.filter((t) => t.active && (!t.meters || t.meters[type] !== false)).sort((a, b) => unitKey(a) - unitKey(b));
const pctStr = (p) => String(Math.round(p * 100) / 100);
const numIn = (v) => parseFloat(String(v).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace('٫', '.').replace(',', '.')) || 0;
function utilPcts(type) {
  const parts = utilParts(type);
  const stored = (db.settings.pcts || {})[type] || {};
  const eq = parts.length ? 100 / parts.length : 0;
  const haveAll = parts.length && parts.every((t) => stored[t.id] != null);
  const useStored = haveAll && Math.abs(parts.reduce((a, t) => a + stored[t.id], 0) - 100) < 0.05;
  return parts.map((t) => ({ t, pct: useStored ? stored[t.id] : eq }));
}
function utilShares(total, list, round) {
  const sum = list.reduce((a, x) => a + x.pct, 0);
  if (!total || !sum) return list.map(() => 0);
  const out = list.map((x) => { const v = total * x.pct / sum; return round ? Math.round(v / 1000) * 1000 : Math.round(v); });
  const k = out.length - 1;
  out[k] = total - out.slice(0, k).reduce((a, b) => a + b, 0);
  return out;
}
function viewUtil() {
  const [cy, cm] = J.parse(today());
  if (!us.month) us.month = cm;
  if (!us.year) us.year = cy;
  if (!us.date) us.date = today();
  const list = utilPcts(us.type);
  const shares = utilShares(parseNum(us.total), list, us.round);
  const rows = list.map((x, i) => `<tr><td><b>${esc(x.t.unit || '—')}</b></td><td>${esc(x.t.name)}</td>
    <td><input type="text" class="uin" data-pct="${x.t.id}" value="${toFa(pctStr(x.pct))}"> ٪</td><td class="num"><b data-share="${x.t.id}">${money(shares[i])}</b></td></tr>`).join('');
  const bills = db.bills.slice().sort((a, b) => J.diff(b.date, a.date)).map((b) => `<tr><td>${fd(b.date)}</td><td><b>${esc(b.title)}</b></td>
    <td class="num">${money(b.total)}</td><td>${toFa(b.shares.length)} واحد</td><td><button class="icon-btn" title="حذف این قبض و سهم‌ها" data-action="delBill" data-id="${b.id}">${icon('trash')}</button></td></tr>`).join('');
  return `<section class="card"><h2>تقسیم قبض ساختمان بین واحدها</h2>
    <div class="row">
      <label>نوع قبض<select data-st="us.type"><option value="water" ${us.type === 'water' ? 'selected' : ''}>آب</option><option value="electric" ${us.type === 'electric' ? 'selected' : ''}>برق</option><option value="gas" ${us.type === 'gas' ? 'selected' : ''}>گاز</option></select></label>
      <label>ماه<select data-st="us.month" data-num="1">${J.months.map((n, i) => `<option value="${i + 1}" ${us.month === i + 1 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>سال<input type="text" data-st="us.year" data-num="1" value="${toFa(us.year)}" style="direction:ltr;text-align:center;max-width:110px"></label>
      <label>مبلغ کل قبض (تومان)<input type="text" class="money" id="uTotal" value="${parseNum(us.total) ? money(parseNum(us.total)) : ''}" inputmode="numeric" style="direction:ltr;text-align:center;font-weight:700"></label>
      <label>تاریخ ثبت بدهی<div style="min-width:240px">${dateInput('udate', us.date)}</div></label></div>
    <div class="table-wrap" style="margin-top:12px">${list.length ? `<table><thead><tr><th>واحد</th><th>نام</th><th>درصد سهم</th><th>سهم (تومان)</th></tr></thead><tbody>${rows}</tbody></table>`
      : emptyBox('واحدی در این قبض شریک نیست', 'در مشخصات هر ساکن می‌توانید «شرکت در تقسیم قبض» را تیک بزنید.')}</div>
    <p class="hint" id="uSum"></p>
    <label class="check" style="margin:8px 0"><input type="checkbox" id="uRound" ${us.round ? 'checked' : ''}> گرد کردن سهم هر واحد به نزدیک‌ترین ۱٬۰۰۰ تومان (آخرین واحد باقی‌مانده را می‌گیرد)</label>
    <p class="hint">چون کنتور جدا ندارید، سهم هر واحد درصدی است. درصدها برای آب، برق و گاز جدا ذخیره می‌شوند. جمع درصدها باید ۱۰۰ باشد. واحد خالی یا ساکنی که تیک آن قبض را ندارد در تقسیم نمی‌آید.</p>
    <div class="toolbar"><button class="btn" data-action="utilOk" ${list.length ? '' : 'disabled'}>ثبت و افزودن به حساب واحدها</button><button class="btn ghost" data-action="utilEq">درصدها را مساوی کن</button></div></section>
    <section class="card"><h2>قبض‌های تقسیم‌شده</h2>
      <div class="table-wrap">${db.bills.length ? `<table><thead><tr><th>تاریخ</th><th>عنوان</th><th>مبلغ کل</th><th>تعداد</th><th></th></tr></thead><tbody>${bills}</tbody></table>` : emptyBox('هنوز قبضی تقسیم نشده', '')}</div></section>`;
}
function updateUtil() {
  const inputs = [...document.querySelectorAll('[data-pct]')];
  const list = inputs.map((i) => ({ id: i.dataset.pct, pct: numIn(i.value) }));
  us.total = $('#uTotal') ? $('#uTotal').value : us.total;
  us.round = $('#uRound') ? $('#uRound').checked : us.round;
  const total = parseNum(us.total);
  const shares = utilShares(total, list, us.round);
  list.forEach((x, i) => { const el = document.querySelector(`[data-share="${x.id}"]`); if (el) el.textContent = money(shares[i]); });
  const sum = list.reduce((a, x) => a + x.pct, 0), ssum = shares.reduce((a, b) => a + b, 0);
  const ok = Math.abs(sum - 100) < 0.05;
  const el = $('#uSum');
  if (el) { el.innerHTML = `جمع درصدها: <b style="color:var(${ok ? '--ok' : '--danger'})">${toFa(ok ? '100' : pctStr(sum))}٪</b>${ok ? '' : ' — باید ۱۰۰ باشد'} • جمع سهم‌ها: <b>${money(ssum)}</b> از ${money(total)} تومان`; }
}
function utilOk() {
  const total = parseNum($('#uTotal').value);
  if (!total) return toast('مبلغ کل قبض را وارد کنید', 'err');
  const date = readDate(document, 'udate');
  if (!date) return toast('تاریخ معتبر نیست', 'err');
  const list = [...document.querySelectorAll('[data-pct]')].map((i) => ({ id: i.dataset.pct, pct: numIn(i.value) }));
  if (!list.length) return toast('واحدی برای تقسیم نیست', 'err');
  if (Math.abs(list.reduce((a, x) => a + x.pct, 0) - 100) >= 0.05) return toast('جمع درصدها باید ۱۰۰ باشد', 'err');
  const type = us.type, round = $('#uRound').checked;
  const shares = utilShares(total, list, round);
  const title = `${TYPES[type]} ${J.months[us.month - 1]} ${toFa(us.year)}`;
  const bill = { id: uid(), type, title, total, date, shares: [] };
  list.forEach((x, i) => {
    if (shares[i] <= 0) return;
    const e = { id: uid(), tenantId: x.id, type, title, amount: shares[i], due: date, paid: false, paidDate: '', paidAmount: 0, note: `سهم ${toFa(pctStr(x.pct))}٪ از قبض ${money(total)} تومان`, period: '', billId: bill.id };
    db.entries.push(e); applyCredit(x.id);
    bill.shares.push({ tenantId: x.id, pct: x.pct, amount: shares[i], entryId: e.id });
  });
  db.bills.push(bill);
  db.settings.pcts[type] = Object.fromEntries(list.map((x) => [x.id, x.pct]));
  us.total = ''; us.date = date;
  save(); toast(`قبض بین ${toFa(bill.shares.length)} واحد تقسیم شد`); render();
}

/* ---------- گزارش واریزی‌ها ---------- */
function payRows() {
  const rows = [];
  db.payments.forEach((p) => rows.push({ date: p.date, tenantId: p.tenantId, method: p.method || '', note: p.note || '', amount: p.amount, xfer: !!p.xfer }));
  db.entries.forEach((e) => {
    if (!e.paid) return;
    const direct = e.amount - (e.paidAmount || 0);
    if (direct > 0) rows.push({ date: e.paidDate || e.due, tenantId: e.tenantId, method: '', note: 'دریافت: ' + e.title, amount: direct, xfer: false });
  });
  return rows.sort((a, b) => J.diff(a.date, b.date));
}
function filteredPays() {
  const f = S.pf;
  return payRows().filter((r) => (!f.from || J.diff(f.from, r.date) >= 0) && (!f.to || J.diff(r.date, f.to) >= 0)
    && (f.tenant === 'all' || r.tenantId === f.tenant)
    && (f.method === 'all' || (f.method === 'none' ? !r.method : r.method === f.method))
    && (f.xfer || !r.xfer));
}
function paysTable(rows, link) {
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const body = rows.map((r) => { const t = tenantById(r.tenantId);
    return `<tr><td>${fd(r.date)}</td><td>${esc(t?.unit || '—')}</td><td>${link && t ? `<a class="lnk" data-action="viewTenant" data-id="${t.id}">${esc(t.name)}</a>` : esc(t?.name || 'حذف‌شده')}</td>
      <td>${esc(r.method || '—')}</td><td class="wrap">${esc(r.note || '—')}</td><td class="num"><b>${money(r.amount)}</b></td></tr>`; }).join('');
  return rows.length ? `<table><thead><tr><th>تاریخ</th><th>واحد</th><th>نام</th><th>روش</th><th>شرح</th><th>مبلغ (تومان)</th></tr></thead><tbody>${body}</tbody>
    <tfoot><tr class="tot"><td colspan="5">جمع</td><td class="num"><b>${money(total)}</b></td></tr></tfoot></table>` : '<p class="hint">در این بازه واریزی‌ای نیست.</p>';
}
function viewPays() {
  const f = S.pf, rows = filteredPays();
  const methods = [...new Set(['نقد', 'کارت', 'حواله', 'چک', ...db.payments.map((p) => p.method).filter(Boolean)])];
  const total = rows.reduce((a, r) => a + r.amount, 0);
  return `<section class="card">${rangeBar('pf', f)}
    <div class="row" style="margin-bottom:12px">
      <label>ساکن<select data-st="pf.tenant"><option value="all">همه</option>${db.tenants.slice().sort((a, b) => unitKey(a) - unitKey(b)).map((t) => `<option value="${t.id}" ${f.tenant === t.id ? 'selected' : ''}>${esc(t.unit ? t.unit + ' — ' : '')}${esc(t.name)}</option>`).join('')}</select></label>
      <label>روش پرداخت<select data-st="pf.method"><option value="all">همه</option>${methods.map((m) => `<option ${f.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}<option value="none" ${f.method === 'none' ? 'selected' : ''}>نامشخص</option></select></label>
      <label class="check"><input type="checkbox" data-st="pf.xfer" ${f.xfer ? 'checked' : ''}> شامل انتقال بین واحدها</label>
      <button class="btn" data-action="printPays">🖨️ چاپ گزارش واریزی‌ها</button></div>
    <div class="stats"><div class="stat main"><b>${money(total)}</b><span>جمع واریزی‌ها (تومان)</span></div><div class="stat"><b>${toFa(rows.length)}</b><span>تعداد واریزی</span></div></div>
    <div class="table-wrap">${paysTable(rows, true)}</div>
    <p class="hint">فقط پرداخت‌های واقعی نمایش داده می‌شود. «انتقال بدهی» پول واریزی نیست و مگر تیک بزنید حساب نمی‌شود. روی نام ساکن بزنید تا صفحه‌ی حسابش باز شود.</p></section>`;
}
const rangeText = (o) => (o.from || o.to ? `بازه: ${o.from ? 'از ' + toFa(o.from) : ''} ${o.to ? 'تا ' + toFa(o.to) : ''}` : 'همه‌ی سابقه');
function paysReportHtml() {
  return `<h1>گزارش واریزی‌ها ${esc(db.settings.owner || '')}</h1><div class="meta"><span>${rangeText(S.pf)}</span><span>تاریخ صدور: ${toFa(J.long(today()))}</span></div>${paysTable(filteredPays(), false)}`;
}

/* ---------- گزارش بازه‌ی تاریخ ---------- */
function reportRows() {
  const f = S.rf;
  return db.tenants.map((t) => ({ t, R: rangeOf(ledgerOf(t.id), f.from, f.to) }))
    .filter((x) => x.R.rows.length || x.R.opening || x.R.closing)
    .filter((x) => !f.onlyDebt || x.R.closing > 0)
    .sort((a, b) => unitKey(a.t) - unitKey(b.t));
}
function reportTable(rows, link) {
  const sum = (k) => rows.reduce((a, x) => a + x.R[k], 0);
  const body = rows.map(({ t, R }) => `<tr><td>${esc(t.unit || '—')}</td><td>${link ? `<a class="lnk" data-action="viewTenant" data-id="${t.id}">${esc(t.name)}</a>` : esc(t.name)}</td>
    <td>${R.opening ? balText(R.opening) : '—'}</td><td class="debit">${R.debit ? money(R.debit) : ''}</td><td class="credit">${R.credit ? money(R.credit) : ''}</td><td><b>${balText(R.closing)}</b></td></tr>`).join('');
  return rows.length ? `<table><thead><tr><th>واحد</th><th>ساکن</th><th>مانده اول دوره</th><th>بدهی دوره</th><th>پرداخت دوره</th><th>مانده پایان دوره</th></tr></thead><tbody>${body}</tbody>
    <tfoot><tr class="tot"><td colspan="2">جمع</td><td>${sum('opening') ? balText(sum('opening')) : '—'}</td><td class="debit">${money(sum('debit'))}</td><td class="credit">${money(sum('credit'))}</td><td><b>${balText(sum('closing'))}</b></td></tr></tfoot></table>` : '<p class="hint">موردی در این بازه نیست.</p>';
}
function viewReport() {
  return `<section class="card">${rangeBar('rf', S.rf)}
    <div class="row" style="margin-bottom:12px"><label class="check"><input type="checkbox" data-st="rf.onlyDebt" ${S.rf.onlyDebt ? 'checked' : ''}> فقط ساکنین بدهکار (مانده پایان دوره)</label>
      <button class="btn" data-action="printReport">🖨️ چاپ گزارش</button></div>
    <div class="table-wrap ledger">${reportTable(reportRows(), true)}</div>
    <p class="hint">مانده اول دوره = جمع بدهی‌ها منهای پرداخت‌های قبل از تاریخ «از». اگر «از» خالی باشد از اولین ثبت و اگر «تا» خالی باشد تا امروز حساب می‌شود.</p></section>`;
}
function reportHtml() {
  return `<h1>گزارش بازه‌ی تاریخ ${esc(db.settings.owner || '')}</h1><div class="meta"><span>${rangeText(S.rf)}${S.rf.onlyDebt ? ' • فقط بدهکارها' : ''}</span><span>تاریخ صدور: ${toFa(J.long(today()))}</span></div>${reportTable(reportRows(), false)}`;
}

/* ---------- چاپ صورتحساب همه‌ی واحدها ---------- */
function printAllForm() {
  const m = openModal('چاپ صورتحساب همه‌ی واحدها', `<form id="f"><div class="form-grid">
    <div class="field"><label>از تاریخ (خالی = از ابتدا)</label><input type="text" name="from" placeholder="۱۴۰۵/۰۹/۰۱" style="direction:ltr;text-align:center"></div>
    <div class="field"><label>تا تاریخ (خالی = تا امروز)</label><input type="text" name="to" placeholder="۱۴۰۵/۰۹/۳۰" style="direction:ltr;text-align:center"></div>
    <div class="field"><label>تاریخ صدور روی برگه (خالی = امروز)</label><input type="text" name="issue" placeholder="۱۴۰۵/۰۹/۳۰" style="direction:ltr;text-align:center"></div>
    <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" name="only"> فقط بدهکارها</label></div></div>
    <p class="hint">برای هر واحد یک برگه‌ی جدا چاپ می‌شود.</p>
    <div class="form-actions"><button class="btn" type="submit">چاپ</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  $('#f', m).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const from = normDay(f.from.value), to = normDay(f.to.value), issue = normDay(f.issue.value);
    if (from === null || to === null || issue === null) return toast('تاریخ معتبر نیست. نمونه: ۱۴۰۵/۰۹/۰۱', 'err');
    const pages = db.tenants.slice().sort((a, b) => unitKey(a) - unitKey(b)).filter((t) => {
      const R = rangeOf(ledgerOf(t.id), from, to);
      return (R.rows.length || R.opening) && (!f.only.checked || R.closing > 0);
    }).map((t) => `<div class="stmt stmt-page">${statementHtml(t.id, { from, to, issue })}</div>`);
    if (!pages.length) return toast('موردی برای چاپ نیست', 'err');
    closeModal();
    $('#print-area').innerHTML = pages.join('');
    setTimeout(() => window.print(), 80);
  });
}

/* ---------- انتقال بدهی ---------- */
function xferForm(id) {
  const from = tenantById(id);
  const others = db.tenants.filter((t) => t.id !== id);
  const bal = balanceOf(id);
  if (!others.length) return toast('واحد دیگری ثبت نشده است', 'err');
  if (bal <= 0) return toast('این ساکن بدهی‌ای ندارد که منتقل شود', 'err');
  const m = openModal('انتقال بدهی به واحد دیگر', `<p class="hint">از: <b>${esc(from.name)}</b>${from.unit ? ' (واحد ' + esc(from.unit) + ')' : ''} — مانده بدهی ${money(bal)} تومان</p><form id="f"><div class="form-grid">
    <div class="field full"><label>انتقال به واحد *</label><select name="to">${others.slice().sort((a, b) => unitKey(a) - unitKey(b)).map((t) => `<option value="${t.id}">${esc(t.unit ? 'واحد ' + t.unit + ' — ' : '')}${esc(t.name)}</option>`).join('')}</select></div>
    <div class="field"><label>مبلغ (تومان) *</label><input type="text" class="money" name="amount" value="${money(bal)}" inputmode="numeric" required></div>
    <div class="field"><label>تاریخ *</label>${dateInput('date', today())}</div>
    <div class="field full"><label>توضیح بیشتر (اختیاری)</label><input type="text" name="note"></div></div>
    <p class="hint">در حساب این ساکن یک «انتقال (پرداخت)» و در حساب واحد مقصد یک «بدهی» ثبت می‌شود و در شرح هر دو نوشته می‌شود از کجا به کجا.</p>
    <div class="form-actions"><button class="btn" type="submit">انتقال</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  $('#f', m).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const to = tenantById(f.to.value), amount = parseNum(f.amount.value), date = readDate(f, 'date');
    if (!amount) return toast('مبلغ را وارد کنید', 'err');
    if (!date) return toast('تاریخ معتبر نیست', 'err');
    if (amount > balanceOf(id)) return toast('مبلغ بیشتر از مانده‌ی بدهی است', 'err');
    const extra = f.note.value.trim() ? ' — ' + f.note.value.trim() : '';
    const lbl = (t) => `${t.name}${t.unit ? ' (واحد ' + t.unit + ')' : ''}`;
    applyPayment(id, amount, date, `انتقال بدهی به ${lbl(to)}${extra}`);
    const p = db.payments[db.payments.length - 1];
    p.xfer = true; p.method = 'انتقال';
    const e = { id: uid(), tenantId: to.id, type: 'other', title: `انتقال بدهی از ${lbl(from)}`, amount, due: date, paid: false, paidDate: '', paidAmount: 0, note: extra.slice(3), period: '', xferFrom: p.id };
    db.entries.push(e); p.xferTo = e.id;
    applyCredit(to.id);
    save(); closeModal(); toast('بدهی منتقل شد'); refresh();
  });
}

/* ---------- پیامک ---------- */
const SMS_DEFAULT = 'سلام {نام} عزیز، مانده بدهی شما تا تاریخ {تاریخ} مبلغ {مبلغ} تومان است. لطفاً در اولین فرصت پرداخت فرمایید.';
function smsFill(tpl, t, bal) {
  const map = { 'نام': t.name, 'واحد': t.unit || '', 'مبلغ': money(Math.max(0, bal)), 'تاریخ': toFa(J.long(today())) };
  return tpl.replace(/\{(نام|واحد|مبلغ|تاریخ)\}/g, (_, k) => map[k]);
}
function buildSmsPage(items, tpl) {
  const cards = items.map(({ t, bal, phone }) => { const msg = smsFill(tpl, t, bal);
    return `<div class="c"><div class="n">${esc(t.name)}${t.unit ? ' <small>(واحد ' + esc(t.unit) + ')</small>' : ''} <span class="p">${esc(phone)}</span></div>
      <div class="m">${esc(msg)}</div><div class="b"><a href="sms:${esc(phone)}?&body=${encodeURIComponent(msg)}">ارسال پیامک</a><button data-m="${esc(msg)}" onclick="navigator.clipboard&&navigator.clipboard.writeText(this.dataset.m);this.textContent='کپی شد ✓'">کپی متن</button></div></div>`; }).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>پیامک ساکنین</title>
<style>body{font-family:Tahoma,sans-serif;background:#f3f5f8;margin:0;padding:14px;color:#1b2633}h1{font-size:18px}.c{background:#fff;border:1px solid #e2e8ef;border-radius:12px;padding:12px;margin-bottom:10px}.n{font-weight:700}.n small{font-weight:400;color:#68788a}.p{float:left;color:#68788a;direction:ltr}.m{margin:8px 0;white-space:pre-wrap;line-height:1.8}.b{display:flex;gap:8px}.b a,.b button{flex:1;text-align:center;padding:10px;border-radius:8px;border:1px solid #1f6feb;background:#1f6feb;color:#fff;text-decoration:none;font:inherit}.b button{background:#fff;color:#1f6feb}</style></head><body>
<h1>پیامک ساکنین (${toFa(items.length)} نفر) — ${toFa(J.long(today()))}</h1>${cards}</body></html>`;
}
function smsModal() {
  const people = db.tenants.filter((t) => t.active).sort((a, b) => unitKey(a) - unitKey(b)).map((t) => ({ t, bal: ledgerOf(t.id).balance, phone: digits(t.phone) }));
  if (!people.length) return toast('ساکنی ثبت نشده است', 'err');
  const m = openModal('پیامک به ساکنین', `
    <div class="field"><label>متن پیام (قابل تغییر؛ ذخیره می‌شود)</label><textarea id="smsTpl" rows="4">${esc(db.settings.smsTpl || SMS_DEFAULT)}</textarea>
      <div class="hint">این کلمه‌ها برای هر نفر خودکار پر می‌شوند: {نام} {واحد} {مبلغ} {تاریخ}</div></div>
    <div class="toolbar"><button class="btn sm ghost" data-sel="debt">فقط بدهکارها</button><button class="btn sm ghost" data-sel="all">همه</button><button class="btn sm ghost" data-sel="none">هیچ‌کس</button></div>
    <div class="split-list" style="max-height:230px">${people.map((x, i) => `<label class="split-row"><input type="checkbox" class="sp" data-i="${i}" ${x.phone && x.bal > 0 ? 'checked' : ''} ${x.phone ? '' : 'disabled'}>
      <span>${esc(x.t.unit ? 'واحد ' + x.t.unit + ' — ' : '')}${esc(x.t.name)} ${x.phone ? '' : '<small class="hint">(بدون شماره)</small>'}</span><b class="share">${x.bal > 0 ? money(x.bal) : ''}</b></label>`).join('')}</div>
    <div id="smsPrev" class="sms-prev"></div>
    <p class="hint">فایل ساخته‌شده را با تلگرام یا واتساپ برای خودتان بفرستید و روی گوشی باز کنید؛ کنار هر نفر دکمه‌ی «ارسال پیامک» است که پیام آماده را در برنامه‌ی پیامک گوشی باز می‌کند.</p>
    <div class="form-actions"><button class="btn" id="smsMake">ساخت فایل برای گوشی</button><button class="btn ghost" data-action="cancelForm">بستن</button></div>`, { wide: true });
  const picked = () => [...m.querySelectorAll('.sp:checked')].map((c) => people[+c.dataset.i]);
  const refresh2 = () => { const it = picked(); $('#smsPrev', m).textContent = it.length ? 'نمونه: ' + smsFill($('#smsTpl', m).value || SMS_DEFAULT, it[0].t, it[0].bal) + `  (${toFa(it.length)} نفر انتخاب شده)` : 'کسی انتخاب نشده است.'; };
  $('#smsTpl', m).addEventListener('input', () => { db.settings.smsTpl = $('#smsTpl', m).value; save(); refresh2(); });
  m.addEventListener('change', (e) => { if (e.target.classList.contains('sp')) refresh2(); });
  m.querySelectorAll('[data-sel]').forEach((b) => b.addEventListener('click', () => {
    m.querySelectorAll('.sp').forEach((c) => { const x = people[+c.dataset.i]; c.checked = !c.disabled && (b.dataset.sel === 'all' || (b.dataset.sel === 'debt' && x.bal > 0)); });
    refresh2();
  }));
  $('#smsMake', m).onclick = () => {
    const it = picked(); if (!it.length) return toast('کسی انتخاب نشده است', 'err');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buildSmsPage(it, $('#smsTpl', m).value || SMS_DEFAULT)], { type: 'text/html' }));
    a.download = 'sms-' + today().replace(/\//g, '-') + '.html';
    document.body.appendChild(a); a.click(); a.remove();
    toast('فایل ساخته شد؛ آن را برای خودتان بفرستید و روی گوشی باز کنید');
  };
  refresh2();
}

/* ---------- یادآوری‌ها ---------- */
function viewReminders() {
  const a = alerts();
  const mine = db.reminders.slice().sort((x, y) => (x.done - y.done) || J.diff(y.date, x.date));
  const leaseRows = a.leases.map((l) => `<div class="alert-strip ${l.days < 0 ? 'red' : 'amber'}">${icon('calendar')}
    <div><b>${esc(l.tenant.name)}</b> — ${l.days < 0 ? `قرارداد ${toFa(-l.days)} روز پیش تمام شده` : l.days === 0 ? 'قرارداد امروز تمام می‌شود' : `قرارداد ${toFa(l.days)} روز دیگر تمام می‌شود`} (${fd(l.tenant.end)})</div></div>`).join('');
  return pageHead('یادآوری‌ها', 'موارد نیازمند اقدام و یادآوری‌های شخصی شما') + `
  <div class="grid g2">
    <div>
      <div class="card mb"><h3>${icon('alert').replace('<svg', '<svg style="width:20px;color:var(--danger)"')} معوق (${toFa(a.overdueG.length)} مستاجر)</h3>
        <div class="list">${a.overdueG.length ? a.overdueG.map((g) => tenantDueItem(g, 'overdue')).join('') : emptyBox('معوقه‌ای نیست', '')}</div></div>
      <div class="card"><h3>${icon('clock').replace('<svg', '<svg style="width:20px;color:#b45309"')} سررسید نزدیک (${toFa(a.soonG.length)} مستاجر)</h3>
        <div class="list">${a.soonG.length ? a.soonG.map((g) => tenantDueItem(g, 'soon')).join('') : emptyBox('موردی نیست', '')}</div></div>
    </div>
    <div>
      ${leaseRows ? `<div class="card mb"><h3>${icon('calendar').replace('<svg', '<svg style="width:20px"')} قراردادها</h3>${leaseRows}</div>` : ''}
      <div class="card"><h3>${icon('bell').replace('<svg', '<svg style="width:20px"')} یادآوری‌های شخصی</h3>
        <form id="remForm" style="margin-bottom:14px">
          <div class="field"><input type="text" name="title" placeholder="عنوان یادآوری، مثلاً: تعویض کنتور واحد ۳" required></div>
          <div class="field">${dateInput('date', today())}</div>
          <button class="btn sm" type="submit">${icon('plus')} افزودن</button></form>
        <div class="list">${mine.length ? mine.map((r) => {
    const d = J.diff(today(), r.date);
    return `<div class="list-item"><input type="checkbox" ${r.done ? 'checked' : ''} data-action="toggleRem" data-id="${r.id}" style="width:18px;height:18px;accent-color:var(--primary)">
      <div class="li-main"><div class="li-title" style="${r.done ? 'text-decoration:line-through;opacity:.55' : ''}">${r.tenantId && tenantById(r.tenantId) ? '<b>' + esc(tenantById(r.tenantId).name) + ':</b> ' : ''}${esc(r.title)}</div>
      <div class="li-sub">${fd(r.date)} • ${r.done ? 'انجام شد' : d < 0 ? toFa(-d) + ' روز گذشته' : d === 0 ? 'امروز' : toFa(d) + ' روز دیگر'}</div></div>
      <button class="icon-btn" data-action="delRem" data-id="${r.id}">${icon('trash')}</button></div>`;
  }).join('') : emptyBox('یادآوری ثبت نشده', 'برای کارهایی مثل تمدید قرارداد یا تعمیرات اضافه کنید.')}</div></div>
    </div>
  </div>`;
}

/* ---------- ورود اطلاعات از برنامه‌ی «مدیریت مجتمع» ---------- */
const isComplexBackup = (d) => !!d && Array.isArray(d.tenants) && Array.isArray(d.entries) && !Array.isArray(d.payments)
  && (d.version != null || d.entries.some((e) => e && (e.kind === 'debt' || e.kind === 'pay')) || d.tenants.some((t) => t && (t.kind || t.cStart !== undefined)));
function convertComplex(d) {
  const prev = db;
  const nd = { ...DEFAULT_DB(), tenants: [], entries: [], reminders: [], payments: [], bills: [] };
  const cs = d.settings || {};
  const pc = cs.pcts || {};
  nd.settings = { ...DEFAULT_DB().settings, ...prev.settings, charge: Math.max(0, Math.round(cs.charge) || 0),
    pcts: { water: { ...(pc.water || {}) }, electric: { ...(pc.elec || {}) }, gas: { ...(pc.gas || {}) } } };
  const dueDay = Math.min(31, Math.max(1, Math.round(cs.dueDay) || 1));
  (d.tenants || []).forEach((t) => {
    if (!t || !t.name) return;
    const m = t.meters || {};
    nd.tenants.push({ id: String(t.id), name: String(t.name), unit: String(t.unit || ''), phone: String(t.phone || ''), rent: Math.max(0, +t.rent || 0), deposit: 0, dueDay,
      start: normDay(t.cStart || '') || '', end: normDay(t.cEnd || '') || '', notes: '', active: t.active !== false, role: t.kind === 'owner' ? 'owner' : 'tenant',
      meters: { water: m.water !== false, electric: m.elec !== false, gas: m.gas !== false } });
  });
  const ids = new Set(nd.tenants.map((t) => t.id));
  const billMap = {};
  (d.bills || []).forEach((b) => {
    if (!b) return;
    const type = b.type === 'elec' ? 'electric' : b.type;
    const [y, mo] = String(b.month || '').split('/').map(Number);
    const bill = { id: String(b.id), type, title: `${TYPES[type] || ''} ${J.months[(mo || 1) - 1] || ''} ${toFa(y || '')}`.trim(), total: Math.round(b.total) || 0, date: normDay(b.day) || today(), shares: [], rows: b.rows || [] };
    nd.bills.push(bill); billMap[b.id] = bill;
  });
  const ev = (d.entries || []).filter((e) => e && ids.has(e.tenantId) && normDay(e.day) && e.amount > 0 && (e.kind === 'debt' || e.kind === 'pay'))
    .map((e) => ({ ...e, day: normDay(e.day) }))
    .sort((a, b) => J.diff(b.day, a.day) || (a.kind === b.kind ? 0 : a.kind === 'debt' ? -1 : 1) || (a.t || 0) - (b.t || 0));
  const xp = {}, xe = {};
  db = nd;
  try {
    for (const e of ev) {
      if (e.kind === 'debt') {
        const a = String(e.auto || '');
        let type = 'other', period = '', m;
        if ((m = a.match(/^(rent|charge):(\d{4}\/\d{2})$/))) { type = m[1]; period = m[2]; }
        else if ((m = a.match(/^util:(water|elec|gas):/))) type = m[1] === 'elec' ? 'electric' : m[1];
        const ent = { id: String(e.id), tenantId: e.tenantId, type, title: e.desc || TYPES[type], amount: Math.round(e.amount), due: e.day, paid: false, paidDate: '', paidAmount: 0, note: '', period };
        const b = e.bill && billMap[e.bill];
        if (b) { ent.billId = b.id; const r = b.rows.find((x) => x.tenantId === e.tenantId); b.shares.push({ tenantId: e.tenantId, pct: r ? r.use : 0, amount: ent.amount, entryId: ent.id }); }
        if (e.xfer) xe[e.xfer] = ent;
        nd.entries.push(ent); applyCredit(e.tenantId);
      } else {
        applyPayment(e.tenantId, Math.round(e.amount), e.day, e.desc || '');
        const p = nd.payments[nd.payments.length - 1];
        p.method = e.method || '';
        if (e.method === 'انتقال' || e.xfer) p.xfer = true;
        if (e.xfer) xp[e.xfer] = p;
      }
    }
  } finally { db = prev; }
  Object.keys(xp).forEach((k) => { if (xe[k]) { xp[k].xferTo = xe[k].id; xe[k].xferFrom = xp[k].id; } });
  nd.bills.forEach((b) => { delete b.rows; });
  (d.reminders || []).forEach((r) => { if (r && ids.has(r.tenantId) && r.text) nd.reminders.push({ id: String(r.id || uid()), tenantId: r.tenantId, title: String(r.text), date: today(), done: false }); });
  return nd;
}
function importComplexFlow(d) {
  const nd = convertComplex(d);
  const nDebt = nd.entries.length, nPay = nd.payments.length;
  const warn = db.tenants.length ? ` اطلاعات فعلی این برنامه (${toFa(db.tenants.length)} ساکن) پاک می‌شود و جایگزین آن می‌گردد.` : '';
  confirmBox(`از برنامه‌ی مدیریت مجتمع وارد می‌شود: ${toFa(nd.tenants.length)} ساکن، ${toFa(nDebt)} بدهی، ${toFa(nPay)} پرداخت، ${toFa(nd.bills.length)} قبض تقسیم‌شده.${warn} ادامه می‌دهید؟`, () => {
    db = nd; migrateDb(); save(); view = 'tenants'; detailId = null; closeModal();
    toast('اطلاعات برنامه‌ی مجتمع وارد شد ✓'); render();
  }, 'بله، وارد شود');
}

/* ---------- تنظیمات ---------- */
function autoSaveCard() {
  const A = window.api.autosave;
  if (!A) return '';
  const st = A.state();
  let body;
  if (!A.supported) body = `<p class="hint"><b>توجه:</b> این مرورگر ذخیره‌ی خودکار در فایل را ندارد. برنامه را با Edge یا Chrome باز کنید، یا گاهی «گرفتن فایل پشتیبان» را بزنید.</p>`;
  else if (st.perm === 'granted') body = `<p class="hint" style="color:var(--ok)">✓ ذخیره‌ی خودکار روشن است. هر تغییر در فایل «${esc(st.name)}» هم نوشته می‌شود${st.last ? ' (آخرین نوشتن: ' + toFa(st.last) + ')' : ''}.</p>
      <button class="btn ghost" data-action="autoEnable">تغییر فایل</button>`;
  else if (st.name) body = `<p class="hint" style="color:#b45309">فایل ذخیره‌ی خودکار «${esc(st.name)}» قبلاً انتخاب شده، ولی بعد از باز کردن برنامه باید دوباره اجازه بدهید.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" data-action="autoResume">ادامه‌ی ذخیره‌ی خودکار</button><button class="btn ghost" data-action="autoEnable">تغییر فایل</button></div>`;
  else body = `<p class="hint">اطلاعات برنامه داخل خود مرورگر ذخیره می‌شود و اگر اطلاعات مرورگر پاک شود از بین می‌رود. پیشنهاد می‌شود یک فایل انتخاب کنید (مثلاً در پوشه‌ی Documents) تا هر تغییر خودکار در آن هم نوشته شود.</p>
      <button class="btn" data-action="autoEnable">انتخاب فایل ذخیره‌ی خودکار</button>`;
  return `<div class="card mb"><h3>ذخیره‌ی خودکار در فایل (پیشنهادی)</h3>${body}</div>`;
}
function viewSettings() {
  const s = db.settings;
  return pageHead('تنظیمات و پشتیبان‌گیری', 'شخصی‌سازی برنامه و نگهداری از اطلاعات') + `
  ${autoSaveCard()}
  <div class="grid g2">
    <div class="card"><h3>عمومی</h3>
      <div class="field"><label>نام ساختمان / مالک (روی پیام‌ها و صورتحساب می‌آید)</label><input type="text" id="setOwner" value="${esc(s.owner)}" placeholder="مثلاً: ساختمان آرمان"></div>
      <div class="field"><label>شارژ ماهانه‌ی هر واحد (تومان) — برای واحدهای خالی گرفته نمی‌شود</label><input type="text" class="money" id="setCharge" value="${s.charge ? money(s.charge) : ''}" inputmode="numeric"></div>
      <div class="field"><label>یادآوری سررسید از چند روز قبل</label><input type="number" id="setDays" min="0" max="30" value="${s.remindDays}"></div>
      <div class="switch-row"><div>اعلان ویندوز<small>روزی یک‌بار، هنگام باز بودن برنامه، موارد معوق و نزدیک را اعلام می‌کند.</small></div>
        <input type="checkbox" id="setNotify" ${s.notify ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary)"></div>
      ${window.api.getLogin ? `<div class="switch-row"><div>اجرای خودکار با روشن شدن ویندوز<small>برای اینکه اعلان‌ها را از دست ندهید.</small></div>
        <input type="checkbox" id="setLogin" style="width:20px;height:20px;accent-color:var(--primary)"></div>` : ''}
      <div style="margin-top:14px;display:flex;gap:10px"><button class="btn" data-action="saveSettings">ذخیره تنظیمات</button>
        <button class="btn ghost" data-action="testNotify">آزمایش اعلان</button></div></div>
    <div class="card"><h3>پشتیبان‌گیری</h3>
      <p class="hint">اطلاعات فقط روی همین کامپیوتر ذخیره می‌شود. از آن‌ها گاهی فایل پشتیبان بگیرید و برای انتقال به کامپیوتر دیگر هم می‌توانید از همین فایل استفاده کنید.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn" data-action="exportBackup">گرفتن فایل پشتیبان</button>
        <button class="btn ghost" data-action="importBackup">بازیابی از فایل پشتیبان</button>
        <button class="btn ghost" data-action="importComplex">📥 ورود اطلاعات از برنامه‌ی مدیریت مجتمع</button></div>
      <p class="hint" style="margin-top:16px">آمار: ${toFa(db.tenants.length)} مستاجر • ${toFa(db.entries.length)} ردیف مالی • ${toFa(db.payments.length)} پرداخت • ${toFa(db.reminders.length)} یادآوری</p></div>
  </div>`;
}

/* ---------- رویدادها ---------- */
const actions = {
  nav: (d) => go(d.view),
  closeModal: () => closeModal(),
  cancelForm: () => closeModal(),
  addTenant: () => tenantForm(null),
  editTenant: (d) => tenantForm(d.id),
  viewTenant: (d) => tenantDetail(d.id),
  split: () => go('util'),
  delTenant: (d) => {
    const t = tenantById(d.id);
    confirmBox(`مستاجر «${esc(t.name)}» و تمام ردیف‌های مالی او حذف شود؟ این کار قابل بازگشت نیست.`, () => {
      db.tenants = db.tenants.filter((x) => x.id !== d.id);
      db.entries = db.entries.filter((e) => e.tenantId !== d.id);
      db.payments = db.payments.filter((p) => p.tenantId !== d.id);
      detailId = null; view = 'tenants'; save(); toast('حذف شد'); render();
    });
  },
  addEntry: (d) => txnForm('debt', d.tenant),
  addPayment: (d) => txnForm('payment', d.tenant),
  delPayment0: (d) => confirmBox('این پرداخت حذف شود؟ بدهی‌هایی که با آن تسویه شده بودند دوباره باز می‌شوند.', () => { revertPayment(d.id); save(); toast('حذف شد'); refresh(); }),
  editEntry: (d) => entryForm(d.id),
  delPayment: (d) => {
    const p = db.payments.find((x) => x.id === d.id);
    if (p && p.xfer) {
      return confirmBox('این انتقال بدهی حذف شود؟ بدهی ثبت‌شده در واحد مقصد هم برداشته می‌شود و بدهی‌های این واحد دوباره باز می‌شوند.', () => {
        const e = db.entries.find((x) => x.id === p.xferTo);
        if (e && (e.paidAmount || 0) > 0) return toast('بدهی واحد مقصد (یا بخشی از آن) پرداخت شده؛ اول آن پرداخت‌ها را حذف کنید', 'err');
        revertPayment(p.id);
        if (e) db.entries = db.entries.filter((x) => x.id !== e.id);
        save(); toast('حذف شد'); refresh();
      });
    }
    actions.delPayment0(d);
  },
  delEntry: (d) => {
    const e0 = db.entries.find((x) => x.id === d.id);
    if (e0 && e0.xferFrom && db.payments.some((p) => p.id === e0.xferFrom)) return actions.delPayment({ id: e0.xferFrom });
    actions.delEntry0(d);
  },
  delEntry0: (d) => confirmBox('این مورد حذف شود؟', () => {
    db.entries = db.entries.filter((e) => e.id !== d.id); save(); toast('حذف شد'); refresh();
  }),
  pay: (d) => { const e = db.entries.find((x) => x.id === d.id); e.paid = true; e.paidDate = today(); save(); toast('دریافت ثبت شد ✓'); refresh(); },
  unpay: (d) => { const e = db.entries.find((x) => x.id === d.id); e.paid = false; e.paidDate = ''; e.paidAmount = 0; save(); refresh(); },
  generate: () => generateForm(),
  range: (d) => { setRange(ST[d.st], d.r); render(); },
  xfer: (d) => xferForm(d.id),
  sms: () => smsModal(),
  printAll: () => printAllForm(),
  printPays: () => printModal('گزارش واریزی‌ها', paysReportHtml()),
  printReport: () => printModal('گزارش بازه‌ی تاریخ', reportHtml()),
  utilOk: () => utilOk(),
  utilEq: () => { const n = document.querySelectorAll('[data-pct]').length; document.querySelectorAll('[data-pct]').forEach((i) => { i.value = toFa(pctStr(100 / n)); }); updateUtil(); },
  delBill: (d) => {
    const b = db.bills.find((x) => x.id === d.id);
    if (!b) return;
    confirmBox(`قبض «${esc(b.title)}» و سهم همه‌ی واحدها از حساب‌ها حذف شود؟`, () => {
      const es = db.entries.filter((e) => e.billId === b.id);
      if (es.some((e) => (e.paidAmount || 0) > 0)) return toast('بخشی از این سهم‌ها پرداخت شده؛ اول آن پرداخت‌ها را حذف کنید', 'err');
      db.entries = db.entries.filter((e) => e.billId !== b.id);
      db.bills = db.bills.filter((x) => x.id !== b.id);
      save(); toast('حذف شد'); render();
    });
  },
  remind: (d) => remindModal(d.id),
  print: (d) => statementModal(d.id),
  printResidents: () => printModal('لیست ساکنین', residentsReport()),
  printBalances: () => printModal('بدهکاران و بستانکاران', balancesReport()),
  toggleRem: (d, el) => { const r = db.reminders.find((x) => x.id === d.id); r.done = el.checked; save(); render(); },
  delRem: (d) => { db.reminders = db.reminders.filter((x) => x.id !== d.id); save(); render(); },
  saveSettings: () => {
    db.settings.owner = $('#setOwner').value.trim();
    db.settings.charge = parseNum($('#setCharge').value);
    db.settings.remindDays = Math.min(30, Math.max(0, parseInt($('#setDays').value, 10) || 0));
    db.settings.notify = $('#setNotify').checked;
    if (window.api.setLogin && $('#setLogin')) window.api.setLogin($('#setLogin').checked).catch(() => {});
    save(); toast('تنظیمات ذخیره شد'); render();
  },
  testNotify: () => { try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission().then(() => checkNotifications(true)); else checkNotifications(true); } catch (e) { checkNotifications(true); } },
  autoEnable: async () => { await window.api.autosave.enable(); render(); },
  autoResume: async () => { await window.api.autosave.resume(); render(); },
  importComplex: async () => {
    const d = await window.api.importBackup();
    if (d === null) return;
    if (!isComplexBackup(d)) return toast('این فایل، پشتیبانِ برنامه‌ی مدیریت مجتمع نیست', 'err');
    importComplexFlow(d);
  },
  exportBackup: async () => { if (await window.api.exportBackup(db)) toast('فایل پشتیبان ذخیره شد'); },
  importBackup: async () => {
    const d = await window.api.importBackup();
    if (d === null) return;
    if (isComplexBackup(d)) return importComplexFlow(d);
    if (!d || !Array.isArray(d.tenants) || !Array.isArray(d.entries)) return toast('فایل پشتیبان معتبر نیست', 'err');
    if (d.entries.some((e) => !e || !e.due || !(e.amount > 0))) return toast('این فایل پشتیبان RentManager نیست. اگر از برنامه‌ی مدیریت مجتمع است، دکمه‌ی «ورود اطلاعات از برنامه‌ی مدیریت مجتمع» را بزنید', 'err');
    confirmBox(`با بازیابی، اطلاعات فعلی جایگزین می‌شود (${toFa(d.tenants.length)} مستاجر در فایل). ادامه می‌دهید؟`, () => {
      const base = DEFAULT_DB();
      db = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
      db.entries = db.entries || []; db.reminders = db.reminders || []; db.payments = db.payments || [];
      migrateDb();
      save(); toast('بازیابی شد'); render();
    }, 'بله، جایگزین شود');
  }
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  if (el.type === 'checkbox') return; // با رویداد change مدیریت می‌شود
  const fn = actions[el.dataset.action];
  if (fn) fn(el.dataset, el);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.type === 'checkbox' && el.dataset.action) actions[el.dataset.action]?.(el.dataset, el);
  if (el.dataset.filter) { filters[el.dataset.filter] = el.value; render(); }
  if (el.dataset.st) setSt(el);
  if (el.id === 'uRound') updateUtil();
});
function setSt(el) {
  const [k, f] = el.dataset.st.split('.');
  const o = ST[k];
  if (!o) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.kind === 'day') {
    const n = normDay(v);
    if (n === null) { toast('تاریخ معتبر نیست. نمونه: ۱۴۰۵/۰۹/۰۱', 'err'); render(); return; }
    v = n;
  }
  if (el.dataset.num) v = parseInt(digits(v), 10) || 0;
  if (k === 'us') { const d = readDate(document, 'udate', false); if (d) us.date = d; if ($('#uTotal')) us.total = $('#uTotal').value; }
  o[f] = v;
  render();
}
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.classList.contains('money')) { const n = parseNum(el.value); el.value = n ? money(n) : ''; }
  if (el.id === 'tenantSearch') { tenantQuery = el.value; renderKeepFocus('tenantSearch'); }
  if (el.id === 'entryQ') { filters.q = el.value; renderKeepFocus('entryQ'); }
  if (el.id === 'uTotal' || el.dataset.pct) updateUtil();
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'remForm') {
    e.preventDefault();
    const f = e.target;
    const date = readDate(f, 'date');
    if (!date) return toast('تاریخ معتبر نیست', 'err');
    db.reminders.push({ id: uid(), title: f.elements['title'].value.trim(), date, done: false });
    save(); toast('افزوده شد'); render();
  }
  if (e.target.id === 'tRemForm') {
    e.preventDefault();
    const f = e.target;
    const date = readDate(f, 'date');
    if (!date) return toast('تاریخ معتبر نیست', 'err');
    db.reminders.push({ id: uid(), tenantId: detailId, title: f.elements['title'].value.trim(), date, done: false });
    save(); toast('افزوده شد'); render();
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function renderKeepFocus(id) {
  render();
  const el = document.getElementById(id);
  if (el) { el.focus(); const l = el.value.length; el.setSelectionRange(l, l); }
}

/* ---------- شروع ---------- */
(async function init() {
  await loadDb();
  render();
  setTimeout(() => checkNotifications(), 1500);
  setInterval(() => { renderNav(); checkNotifications(); }, 30 * 60 * 1000);
})();
