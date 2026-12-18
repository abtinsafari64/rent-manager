// تقویم شمسی بر پایه‌ی Intl (بدون کتابخانه‌ی خارجی)
const J = (() => {
  const DAY = 864e5;
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
    year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'
  });
  const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];

  const pad = (n) => String(n).padStart(2, '0');
  const key = (y, m, d) => y * 10000 + m * 100 + d;

  function g2j(date) {
    const o = {};
    for (const p of fmt.formatToParts(date)) o[p.type] = p.value;
    return [parseInt(o.year, 10), parseInt(o.month, 10), parseInt(o.day, 10)];
  }

  // تاریخ شمسی را به Date (UTC ساعت ۱۲) تبدیل می‌کند؛ برای تاریخ نامعتبر null
  function toDate(y, m, d) {
    if (!(y >= 1200 && y <= 1700 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const target = key(y, m, d);
    let t = Date.UTC(y + 621, 2, 21, 12) + Math.floor((m - 1) * 30.5 + (d - 1)) * DAY;
    for (let i = 0; i < 80; i++) {
      const dt = new Date(t);
      const [a, b, c] = g2j(dt);
      const k = key(a, b, c);
      if (k === target) return dt;
      t += (k < target ? 1 : -1) * DAY;
    }
    return null;
  }

  const valid = (y, m, d) => toDate(y, m, d) !== null;
  const str = (y, m, d) => `${y}/${pad(m)}/${pad(d)}`;
  const parse = (s) => String(s).split('/').map((x) => parseInt(x, 10));

  function today() {
    const n = new Date();
    const u = new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), 12));
    const [y, m, d] = g2j(u);
    return str(y, m, d);
  }

  function dateOf(s) {
    const [y, m, d] = parse(s);
    return toDate(y, m, d);
  }

  // تعداد روز از a تا b (اگر b بعد از a باشد مثبت)
  function diff(a, b) {
    const da = dateOf(a), db = dateOf(b);
    if (!da || !db) return 0;
    return Math.round((db - da) / DAY);
  }

  function addDays(s, n) {
    const dt = new Date(dateOf(s).getTime() + n * DAY);
    const [y, m, d] = g2j(dt);
    return str(y, m, d);
  }

  function daysInMonth(y, m) {
    if (m <= 6) return 31;
    if (m <= 11) return 30;
    return valid(y, 12, 30) ? 30 : 29;
  }

  // ساخت تاریخ با روز مشخص در ماه؛ اگر روز از ماه بیشتر بود به آخر ماه می‌رود
  function clampDate(y, m, d) {
    return str(y, m, Math.min(d, daysInMonth(y, m)));
  }

  function long(s) {
    if (!s) return '—';
    const [y, m, d] = parse(s);
    return `${d} ${months[m - 1]} ${y}`;
  }

  return { months, today, str, parse, valid, toDate, dateOf, diff, addDays, daysInMonth, clampDate, long, pad };
})();

if (typeof module !== 'undefined') module.exports = J;
