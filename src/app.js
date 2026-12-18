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
  settings: { owner: '', remindDays: 3, notify: true, lastNotify: '', charge: null, msgTemplate: null }
});

let db = DEFAULT_DB();
let view = 'dashboard';
let detailId = null;
const filters = { status: 'all', type: 'all', tenant: 'all', q: '' };
let tenantQuery = '';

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
  m.addEventListener('mousedown', (e) => { if (e.target === m) { detailId = null; closeModal(); } });
  return m;
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }

function confirmBox(msg, onYes, yesLabel = 'بله، حذف شود') {
  const m = openModal('تأیید', `<p>${msg}</p>
    <div class="form-actions"><button class="btn danger" id="cYes">${yesLabel}</button><button class="btn ghost" id="cNo">انصراف</button></div>`);
  $('#cYes', m).onclick = () => { closeModal(); onYes(); };
  $('#cNo', m).onclick = () => { closeModal(); if (detailId) tenantDetail(detailId); };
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
  { id: 'dashboard', label: 'داشبورد', icon: 'grid' },
  { id: 'tenants', label: 'ساکنین', icon: 'users' },
  { id: 'entries', label: 'اجاره، شارژ و قبوض', icon: 'receipt' },
  { id: 'reminders', label: 'یادآوری‌ها', icon: 'bell' },
  { id: 'settings', label: 'تنظیمات و پشتیبان', icon: 'sliders' }
];
function renderNav() {
  const c = alertCount();
  $('#nav').innerHTML = NAV.map((n) => `<button class="nav-item ${view === n.id ? 'active' : ''}" data-action="nav" data-view="${n.id}">
    ${icon(n.icon)}<span>${n.label}</span>${n.id === 'reminders' && c ? `<span class="nav-badge">${toFa(c)}</span>` : ''}</button>`).join('');
  $('#sideDate').textContent = new Intl.DateTimeFormat('fa-IR', { weekday: 'long' }).format(new Date()) + ' ' + toFa(J.long(today()));
  $('#brandSub').textContent = db.settings.owner ? db.settings.owner : 'اجاره، شارژ و قبوض';
}
function go(v) { view = v; detailId = null; closeModal(); render(); $('.content').scrollTop = 0; }

function render() {
  renderNav();
  const views = { dashboard: viewDashboard, tenants: viewTenants, entries: viewEntries, reminders: viewReminders, settings: viewSettings };
  $('#main').innerHTML = views[view]();
  if (view === 'settings') window.api.getLogin().then((v) => { const c = $('#setLogin'); if (c) c.checked = v; }).catch(() => {});
}
function refresh() { render(); if (detailId) tenantDetail(detailId); }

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
function viewTenants() {
  const q = tenantQuery.trim();
  const list = db.tenants.filter((t) => !q || (t.name + ' ' + (t.unit || '') + ' ' + (t.phone || '')).includes(q));
  const cards = list.map((t) => {
    const bal = balanceOf(t.id);
    const over = unpaidOf(t.id).some((e) => status(e) === 'overdue');
    return `<div class="card tenant-card ${t.active ? '' : 'inactive'}" data-action="viewTenant" data-id="${t.id}">
      <div class="top"><div class="avatar">${esc(t.name.trim()[0] || '؟')}</div>
        <div><div class="name">${esc(t.name)}</div><div class="hint">${t.role === 'owner' ? '<span class="pill gray">مالک</span> ' : ''}${t.unit ? 'واحد ' + esc(t.unit) : 'بدون شماره واحد'}${t.active ? '' : ' • تخلیه‌شده'}</div></div></div>
      <div class="meta">
        <div>اجاره ماهانه<b>${t.role === 'owner' ? 'ندارد (مالک)' : money(t.rent) + ' تومان'}</b></div>
        <div>شارژ ماهانه<b>${t.active ? money(chargeOf()) + ' تومان' : 'واحد خالی'}</b></div>
        <div>تلفن<b>${fd(t.phone)}</b></div>
        <div>پایان قرارداد<b>${fd(t.end)}</b></div>
      </div>
      <div class="foot"><span class="hint">مانده بدهی</span>
        <span class="pill ${bal === 0 ? 'paid' : over ? 'overdue' : 'pending'}">${bal === 0 ? (creditOf(t.id) ? 'اعتبار ' + money(creditOf(t.id)) : 'تسویه') : money(bal) + ' تومان'}</span></div>
    </div>`;
  }).join('');
  return pageHead('ساکنین (مستاجر و مالک)', `${toFa(db.tenants.length)} نفر ثبت شده`,
    `<button class="btn ghost" data-action="printResidents">${icon('print')} چاپ لیست ساکنین</button>
     <button class="btn ghost" data-action="printBalances">${icon('print')} چاپ بدهکاران و بستانکاران</button>
     <button class="btn" data-action="addTenant">${icon('plus')} ساکن جدید</button>`) +
    `<div class="toolbar"><input type="search" class="grow" id="tenantSearch" placeholder="جستجوی نام، واحد یا تلفن…" value="${esc(tenantQuery)}"></div>` +
    (list.length ? `<div class="tenant-grid">${cards}</div>` : `<div class="card">${emptyBox('مستاجری پیدا نشد', 'با دکمه‌ی «مستاجر جدید» اولین مستاجر را ثبت کنید.')}</div>`);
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
      start, end, notes: f.notes.value.trim(), active: f.active.checked
    };
    if (id) Object.assign(tenantById(id), data);
    else { const nt = { id: uid(), ...data }; db.tenants.push(nt); id = nt.id; }
    save(); closeModal(); toast('ذخیره شد');
    refresh();
  });
}

function tenantDetail(id) {
  const t = tenantById(id);
  if (!t) { detailId = null; return; }
  detailId = id;
  const bal = balanceOf(id);
  const L = ledgerOf(id);
  const entryMap = Object.fromEntries(entriesOf(id).map((e) => [e.id, e]));
  const rows = L.rows.map((r) => {
    let desc = '', actions = '';
    if (r.kind === 'debt') {
      const e = entryMap[r.id];
      desc = `<b>${esc(e.title)}</b> ${pill(e)}<div class="hint">${TYPES[e.type] || ''}${e.note ? ' • ' + esc(e.note) : ''}${e.paidAmount && !e.paid ? ` • مانده‌ی این بدهی: ${money(rem(e))}` : ''}</div>`;
      actions = `<button class="icon-btn" title="ویرایش" data-action="editEntry" data-id="${e.id}">${icon('edit')}</button>
        <button class="icon-btn" title="حذف" data-action="delEntry" data-id="${e.id}">${icon('trash')}</button>`;
    } else if (r.kind === 'payment') {
      desc = `<b>پرداخت</b><div class="hint">${esc(r.note || '—')}${r.left ? ` • ${money(r.left)} تومان پیش‌پرداخت` : ''}</div>`;
      actions = `<button class="icon-btn" title="حذف پرداخت" data-action="delPayment" data-id="${r.id}">${icon('trash')}</button>`;
    } else {
      desc = `<b>دریافت: ${esc(r.title)}</b><div class="hint">دریافت کامل</div>`;
      actions = `<button class="icon-btn" title="ویرایش" data-action="editEntry" data-id="${r.id}">${icon('edit')}</button>`;
    }
    return `<tr><td>${fd(r.date)}</td><td>${desc}</td>
      <td class="debit">${r.debit ? money(r.debit) : ''}</td><td class="credit">${r.credit ? money(r.credit) : ''}</td>
      <td><b>${balText(r.balance)}</b></td><td><div class="row-actions">${actions}</div></td></tr>`;
  }).join('');
  openModal('پرونده مستاجر', `
    <div class="detail-head"><div class="avatar lg">${esc(t.name.trim()[0] || '؟')}</div>
      <div class="grow"><div style="font-size:20px;font-weight:700">${esc(t.name)}</div>
        <div class="hint">${t.role === 'owner' ? 'مالک • ' : ''}${t.unit ? 'واحد ' + esc(t.unit) + ' • ' : ''}${fd(t.phone)} ${t.active ? '' : '• <span class="pill gray">تخلیه‌شده</span>'}</div></div>
      <div class="head-actions">
        <button class="btn sm ghost" data-action="editTenant" data-id="${id}">${icon('edit')} ویرایش</button>
        <button class="btn sm ghost" data-action="delTenant" data-id="${id}">${icon('trash')} حذف</button></div></div>
    <div class="kv">
      <div>اجاره ماهانه<b>${t.role === 'owner' ? 'ندارد (مالک)' : money(t.rent)}</b></div><div>شارژ ماهانه<b>${t.active ? money(chargeOf()) : 'واحد خالی'}</b></div>
      <div>ودیعه / رهن<b>${money(t.deposit)}</b></div><div>سررسید هر ماه<b>روز ${toFa(t.dueDay)}</b></div>
      <div>شروع قرارداد<b>${fd(t.start)}</b></div><div>پایان قرارداد<b>${fd(t.end)}</b></div>
      <div style="grid-column:span 2">یادداشت<b style="font-weight:400">${t.notes ? esc(t.notes) : '—'}</b></div></div>
    <div class="balance-box ${bal ? 'debt' : 'clear'}">
      <div><div class="hint">مانده بدهی</div><div class="amt">${bal ? money(bal) + ' تومان' : 'تسویه کامل ✓'}</div>${creditOf(id) ? `<div class="hint">پیش‌پرداخت (اعتبار): ${money(creditOf(id))} تومان — از بدهی‌های بعدی کم می‌شود</div>` : ''}</div>
      <div class="head-actions">
        <button class="btn sm" data-action="addEntry" data-tenant="${id}">${icon('plus')} ثبت بدهی</button>
        <button class="btn sm ok" data-action="addPayment" data-tenant="${id}">${icon('wallet')} ثبت پرداخت</button>
        <button class="btn sm ghost" data-action="remind" data-id="${id}" ${bal ? '' : 'disabled'}>${icon('send')} پیام یادآوری</button>
        <button class="btn sm ghost" data-action="print" data-id="${id}">${icon('print')} صورتحساب</button></div></div>
    <div class="table-wrap ledger">${L.rows.length ? `<table><thead><tr><th>تاریخ</th><th>شرح</th><th>بدهی (افزایش)</th><th>پرداخت (کاهش)</th><th>مانده</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="2">جمع</td><td class="debit">${money(L.totalDebit)}</td><td class="credit">${money(L.totalCredit)}</td><td><b>${balText(L.balance)}</b></td><td></td></tr></tfoot></table>`
      : emptyBox('هنوز موردی ثبت نشده', 'با «ثبت بدهی» یا «ثبت پرداخت» شروع کنید.')}</div>`, { wide: true });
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
        <div class="field full"><label>بابت (اختیاری)</label><input type="text" name="note" placeholder="مثلاً: واریز کارت به کارت، اجاره‌ی آذر"></div>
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
      const extra = Math.max(0, amount - Math.max(0, balanceOf(tid)));
      toast(creditOf(tid) > 0 ? `پرداخت ثبت شد • ${money(creditOf(tid))} تومان پیش‌پرداخت` : 'پرداخت ثبت شد ✓');
    }
    save(); closeModal(); refresh();
  });
}

function splitForm() {
  const active = db.tenants.filter((t) => t.active);
  if (!active.length) return toast('مستاجر فعالی وجود ندارد', 'err');
  const m = openModal('تقسیم قبض بین واحدها', `<form id="f">
    <div class="form-grid">
      <div class="field"><label>نوع قبض *</label><select name="type"><option value="water">${TYPES.water}</option><option value="electric">${TYPES.electric}</option><option value="gas">${TYPES.gas}</option><option value="other">${TYPES.other}</option></select></div>
      <div class="field"><label>مبلغ کل قبض (تومان) *</label><input type="text" class="money" name="total" inputmode="numeric" required></div>
      <div class="field"><label>تاریخ سررسید *</label>${dateInput('date', today())}</div>
      <div class="field"><label>بابت (اختیاری)</label><input type="text" name="title" placeholder="مثلاً: قبض برق آذر"></div>
      <div class="field full"><label>واحدهای شریک در این قبض — واحد خالی را بردارید</label>
        <div class="split-list">${active.map((t) => `<label class="split-row"><input type="checkbox" class="pick" value="${t.id}" checked>
          <span>${esc(t.name)}${t.unit ? ' — واحد ' + esc(t.unit) : ''}</span><b class="share" data-id="${t.id}"></b></label>`).join('')}</div></div>
      <div class="field full"><label class="check"><input type="checkbox" name="round" checked> گرد کردن سهم هر واحد به نزدیک‌ترین ۱٬۰۰۰ تومان</label></div>
    </div>
    <div id="splitSum" class="hint" style="margin-bottom:4px"></div>
    <div class="form-actions"><button class="btn" type="submit">ثبت سهم‌ها</button><button class="btn ghost" type="button" data-action="cancelForm">انصراف</button></div></form>`);
  const f = $('#f', m);
  let shares = {};
  function calc() {
    const ids = [...m.querySelectorAll('.pick:checked')].map((x) => x.value);
    const total = parseNum(f.elements['total'].value);
    const n = ids.length, round = f.elements['round'].checked;
    shares = {};
    if (n && total) {
      const base = round ? Math.round(total / n / 1000) * 1000 : Math.floor(total / n);
      ids.forEach((id, i) => { shares[id] = (!round && i === n - 1) ? total - base * (n - 1) : base; });
    }
    m.querySelectorAll('.share').forEach((el) => { el.textContent = shares[el.dataset.id] != null ? money(shares[el.dataset.id]) + ' تومان' : ''; });
    const sum = Object.values(shares).reduce((a, b) => a + b, 0);
    $('#splitSum', m).textContent = n && total
      ? `سهم هر واحد حدود ${money(sum / n)} تومان • ${toFa(n)} واحد • جمع سهم‌ها ${money(sum)} از ${money(total)} تومان` + (sum !== total ? ` (اختلاف ${money(Math.abs(sum - total))} تومان بخاطر گرد کردن)` : '')
      : (n ? '' : 'حداقل یک واحد را انتخاب کنید.');
  }
  f.addEventListener('input', calc);
  f.addEventListener('change', calc);
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const total = parseNum(f.elements['total'].value);
    const due = readDate(f, 'date');
    const ids = Object.keys(shares);
    if (!total) return toast('مبلغ کل قبض را وارد کنید', 'err');
    if (!due) return toast('تاریخ معتبر نیست', 'err');
    if (!ids.length) return toast('حداقل یک واحد را انتخاب کنید', 'err');
    const type = f.elements['type'].value;
    const base = f.elements['title'].value.trim() || TYPES[type];
    for (const id of ids) {
      if (shares[id] <= 0) continue;
      db.entries.push({ id: uid(), tenantId: id, type, title: base, amount: shares[id], due, paid: false, paidDate: '', paidAmount: 0,
        note: `سهم از قبض ${money(total)} تومان بین ${toFa(ids.length)} واحد`, period: '' });
      applyCredit(id);
    }
    save(); closeModal(); toast(`قبض بین ${toFa(ids.length)} واحد تقسیم شد`); refresh();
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
    ev.push({ kind: 'debt', id: e.id, date: e.due, order: 0, desc: e.title + (e.note ? ` (${e.note})` : ''), debit: e.amount, credit: 0 });
    if (e.paid) {
      const direct = e.amount - (e.paidAmount || 0);
      if (direct > 0) ev.push({ kind: 'direct', id: e.id, date: e.paidDate || e.due, order: 1, desc: 'دریافت: ' + e.title, title: e.title, debit: 0, credit: direct });
    }
  });
  paymentsOf(id).forEach((p) => ev.push({ kind: 'payment', id: p.id, date: p.date, order: 1, desc: 'پرداخت' + (p.note ? ' — ' + p.note : ''), note: p.note || '', left: p.left || 0, debit: 0, credit: p.amount }));
  ev.sort((a, b) => J.diff(b.date, a.date) || a.order - b.order);
  let bal = 0, td = 0, tc = 0;
  ev.forEach((r) => { bal += r.debit - r.credit; r.balance = bal; td += r.debit; tc += r.credit; });
  return { rows: ev, totalDebit: td, totalCredit: tc, balance: bal };
}
const balText = (b) => (b > 0 ? `${money(b)} بدهکار` : b < 0 ? `${money(-b)} بستانکار` : 'تسویه');

function statementHtml(id) {
  const t = tenantById(id);
  const L = ledgerOf(id);
  const rows = L.rows.map((r, i) => `<tr><td>${toFa(i + 1)}</td><td>${toFa(r.date)}</td><td>${esc(r.desc)}</td>
    <td class="debit">${r.debit ? money(r.debit) : ''}</td><td class="credit">${r.credit ? money(r.credit) : ''}</td>
    <td><b>${balText(r.balance)}</b></td></tr>`).join('');
  return `<h1>صورتحساب ${esc(db.settings.owner || '')}</h1>
    <div class="meta">مستاجر: <b>${esc(t.name)}</b>${t.unit ? ' — واحد ' + esc(t.unit) : ''} • تاریخ صدور: ${toFa(J.long(today()))}</div>
    ${L.rows.length ? `<table><thead><tr><th>ردیف</th><th>تاریخ</th><th>شرح</th><th>بدهی (افزایش)</th><th>پرداخت (کاهش)</th><th>مانده</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="3">جمع</td><td class="debit">${money(L.totalDebit)}</td><td class="credit">${money(L.totalCredit)}</td><td><b>${balText(L.balance)}</b></td></tr></tfoot></table>`
      : '<p class="hint">هنوز موردی ثبت نشده است.</p>'}
    <div class="total">${L.balance > 0 ? `مانده قابل پرداخت: ${money(L.balance)} تومان` : L.balance < 0 ? `پیش‌پرداخت (بستانکار): ${money(-L.balance)} تومان` : 'حساب تسویه است'}</div>`;
}
function statementModal(id) {
  const t = tenantById(id);
  const m = openModal('صورتحساب ' + esc(t.name), `<div class="stmt">${statementHtml(id)}</div>
    <div class="form-actions"><button class="btn" id="stPrint">${icon('print')} چاپ / ذخیره PDF</button><button class="btn ghost" data-action="cancelForm">بازگشت</button></div>`, { wide: true });
  $('#stPrint', m).onclick = () => {
    $('#print-area').innerHTML = `<div class="stmt">${statementHtml(id)}</div>`;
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
      <div class="li-main"><div class="li-title" style="${r.done ? 'text-decoration:line-through;opacity:.55' : ''}">${esc(r.title)}</div>
      <div class="li-sub">${fd(r.date)} • ${r.done ? 'انجام شد' : d < 0 ? toFa(-d) + ' روز گذشته' : d === 0 ? 'امروز' : toFa(d) + ' روز دیگر'}</div></div>
      <button class="icon-btn" data-action="delRem" data-id="${r.id}">${icon('trash')}</button></div>`;
  }).join('') : emptyBox('یادآوری ثبت نشده', 'برای کارهایی مثل تمدید قرارداد یا تعمیرات اضافه کنید.')}</div></div>
    </div>
  </div>`;
}

/* ---------- تنظیمات ---------- */
function viewSettings() {
  const s = db.settings;
  return pageHead('تنظیمات و پشتیبان‌گیری', 'شخصی‌سازی برنامه و نگهداری از اطلاعات') + `
  <div class="grid g2">
    <div class="card"><h3>عمومی</h3>
      <div class="field"><label>نام ساختمان / مالک (روی پیام‌ها و صورتحساب می‌آید)</label><input type="text" id="setOwner" value="${esc(s.owner)}" placeholder="مثلاً: ساختمان آرمان"></div>
      <div class="field"><label>شارژ ماهانه‌ی هر واحد (تومان) — برای واحدهای خالی گرفته نمی‌شود</label><input type="text" class="money" id="setCharge" value="${s.charge ? money(s.charge) : ''}" inputmode="numeric"></div>
      <div class="field"><label>یادآوری سررسید از چند روز قبل</label><input type="number" id="setDays" min="0" max="30" value="${s.remindDays}"></div>
      <div class="switch-row"><div>اعلان ویندوز<small>روزی یک‌بار، هنگام باز بودن برنامه، موارد معوق و نزدیک را اعلام می‌کند.</small></div>
        <input type="checkbox" id="setNotify" ${s.notify ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary)"></div>
      <div class="switch-row"><div>اجرای خودکار با روشن شدن ویندوز<small>برای اینکه اعلان‌ها را از دست ندهید.</small></div>
        <input type="checkbox" id="setLogin" style="width:20px;height:20px;accent-color:var(--primary)"></div>
      <div style="margin-top:14px;display:flex;gap:10px"><button class="btn" data-action="saveSettings">ذخیره تنظیمات</button>
        <button class="btn ghost" data-action="testNotify">آزمایش اعلان</button></div></div>
    <div class="card"><h3>پشتیبان‌گیری</h3>
      <p class="hint">اطلاعات فقط روی همین کامپیوتر ذخیره می‌شود. از آن‌ها گاهی فایل پشتیبان بگیرید و برای انتقال به کامپیوتر دیگر هم می‌توانید از همین فایل استفاده کنید.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn" data-action="exportBackup">گرفتن فایل پشتیبان</button>
        <button class="btn ghost" data-action="importBackup">بازیابی از فایل پشتیبان</button></div>
      <p class="hint" style="margin-top:16px">آمار: ${toFa(db.tenants.length)} مستاجر • ${toFa(db.entries.length)} ردیف مالی • ${toFa(db.payments.length)} پرداخت • ${toFa(db.reminders.length)} یادآوری</p></div>
  </div>`;
}

/* ---------- رویدادها ---------- */
const actions = {
  nav: (d) => go(d.view),
  closeModal: () => { detailId = null; closeModal(); },
  cancelForm: () => { closeModal(); if (detailId) tenantDetail(detailId); },
  addTenant: () => tenantForm(null),
  editTenant: (d) => tenantForm(d.id),
  viewTenant: (d) => tenantDetail(d.id),
  delTenant: (d) => {
    const t = tenantById(d.id);
    confirmBox(`مستاجر «${esc(t.name)}» و تمام ردیف‌های مالی او حذف شود؟ این کار قابل بازگشت نیست.`, () => {
      db.tenants = db.tenants.filter((x) => x.id !== d.id);
      db.entries = db.entries.filter((e) => e.tenantId !== d.id);
      db.payments = db.payments.filter((p) => p.tenantId !== d.id);
      detailId = null; save(); toast('حذف شد'); render();
    });
  },
  addEntry: (d) => txnForm('debt', d.tenant),
  addPayment: (d) => txnForm('payment', d.tenant),
  split: () => splitForm(),
  delPayment: (d) => confirmBox('این پرداخت حذف شود؟ بدهی‌هایی که با آن تسویه شده بودند دوباره باز می‌شوند.', () => { revertPayment(d.id); save(); toast('حذف شد'); refresh(); }),
  editEntry: (d) => entryForm(d.id),
  delEntry: (d) => confirmBox('این مورد حذف شود؟', () => {
    db.entries = db.entries.filter((e) => e.id !== d.id); save(); toast('حذف شد'); refresh();
  }),
  pay: (d) => { const e = db.entries.find((x) => x.id === d.id); e.paid = true; e.paidDate = today(); save(); toast('دریافت ثبت شد ✓'); refresh(); },
  unpay: (d) => { const e = db.entries.find((x) => x.id === d.id); e.paid = false; e.paidDate = ''; e.paidAmount = 0; save(); refresh(); },
  generate: () => generateForm(),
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
    window.api.setLogin($('#setLogin').checked).catch(() => {});
    save(); toast('تنظیمات ذخیره شد'); render();
  },
  testNotify: () => checkNotifications(true),
  exportBackup: async () => { if (await window.api.exportBackup(db)) toast('فایل پشتیبان ذخیره شد'); },
  importBackup: async () => {
    const d = await window.api.importBackup();
    if (d === null) return;
    if (!d || !Array.isArray(d.tenants) || !Array.isArray(d.entries)) return toast('فایل پشتیبان معتبر نیست', 'err');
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
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.classList.contains('money')) { const n = parseNum(el.value); el.value = n ? money(n) : ''; }
  if (el.id === 'tenantSearch') { tenantQuery = el.value; renderKeepFocus('tenantSearch'); }
  if (el.id === 'entryQ') { filters.q = el.value; renderKeepFocus('entryQ'); }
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
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { detailId = null; closeModal(); } });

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
