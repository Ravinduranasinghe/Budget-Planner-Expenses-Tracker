// Phase 4 pure calculators (Requirements v2.6, section 6.1). No Firebase, no DOM.
// All money values are whole rupees (numbers). Dates are 'YYYY-MM-DD' strings.

const num = (v) => (Number.isFinite(v) ? v : 0);

/** Period-over-period change: (current - previous) / previous as a percentage, or null ("n/a") when previous is 0. */
export function pctChange(current, previous) {
  if (!previous) return null;
  return Math.round(((num(current) - previous) / previous) * 10000) / 100;
}

/** Average of up to the last 3 closed periods' totals (F-191). Fewer than 3 periods: average of those present; none: null. */
export function rollingAverage(totals, n = 3) {
  const last = totals.slice(-n);
  if (!last.length) return null;
  return Math.round(last.reduce((s, v) => s + num(v), 0) / last.length);
}

/**
 * F-191 / F-44: compare one period's category totals with the previous period,
 * the rolling 3-period average and the same period last year.
 * current/previous/lastYear: { [categoryId]: amount } (lastYear may be null)
 * closedHistory: array of { [categoryId]: amount }, oldest first (last 3 used)
 */
export function compareCategories({ current, previous = null, lastYear = null, closedHistory = [] }) {
  const ids = new Set([
    ...Object.keys(current || {}),
    ...Object.keys(previous || {}),
    ...Object.keys(lastYear || {}),
    ...closedHistory.flatMap((h) => Object.keys(h || {})),
  ]);
  const rows = [];
  for (const id of ids) {
    const cur = num((current || {})[id]);
    const base = (b) => {
      if (b === null || b === undefined) return { amount: null, change: null, pct: null };
      return { amount: b, change: cur - b, pct: pctChange(cur, b) };
    };
    const prev = previous ? num(previous[id]) : null;
    const ly = lastYear ? num(lastYear[id]) : null;
    const avg = closedHistory.length ? rollingAverage(closedHistory.map((h) => num((h || {})[id]))) : null;
    rows.push({
      categoryId: id,
      current: cur,
      previous: base(prev),
      rolling3: base(avg),
      lastYear: base(ly),
    });
  }
  return rows.sort((a, b) => a.categoryId.localeCompare(b.categoryId));
}

/**
 * F-63 / F-64 / F-75 (first step): goal progress. Shown only once an estimate exists (6.6).
 * Without an estimate the fund shows balance + average monthly contribution and status Collecting.
 */
export function goalProgress({ balance, estimate = null, monthlyContribution = 0, avgMonthlyContribution = null }) {
  const bal = num(balance);
  if (!estimate || estimate <= 0) {
    return { status: 'Collecting', balance: bal, avgMonthlyContribution, progress: null, monthsToGoal: null, ready: false };
  }
  const contrib = num(monthlyContribution);
  const gap = Math.max(0, estimate - bal);
  return {
    status: bal >= estimate ? 'Ready' : 'Collecting',
    balance: bal,
    avgMonthlyContribution,
    progress: Math.round((bal / estimate) * 10000) / 10000,
    monthsToGoal: gap === 0 ? 0 : contrib > 0 ? Math.ceil((gap / contrib) * 10) / 10 : null,
    gap,
    ready: bal >= estimate,
  };
}

/**
 * F-63 / F-64: how the gap changed since the previous estimate.
 * estimates: [{ date, amount }] oldest first; balanceAt: fund balance at each estimate date (same length), optional.
 */
export function gapChange(estimates, balances) {
  if (!estimates || estimates.length < 2 || !balances || balances.length !== estimates.length) return null;
  const n = estimates.length;
  const prevGap = Math.max(0, estimates[n - 2].amount - balances[n - 2]);
  const lastGap = Math.max(0, estimates[n - 1].amount - balances[n - 1]);
  return { previousGap: prevGap, latestGap: lastGap, change: lastGap - prevGap };
}

/**
 * F-66: price-gap alert when the estimate rises faster than contributions.
 * estimates: [{ date, amount }] oldest first (needs 2+).
 * contributionsSince: sum of Transferred contributions between the first and last estimate dates.
 */
export function priceGapAlert({ estimates, contributionsSince }) {
  if (!estimates || estimates.length < 2) return { alert: false, rise: 0, contributions: num(contributionsSince) };
  const rise = estimates[estimates.length - 1].amount - estimates[0].amount;
  const contributions = num(contributionsSince);
  return { alert: rise > 0 && rise > contributions, rise, contributions };
}

/**
 * F-193: savings projection from actual history. monthlyNet: net contributions (net of withdrawals) per period, oldest first.
 * Range uses the lowest and highest 6-period averages (sliding windows). Returns months or null when it never reaches target.
 */
export function savingsProjection({ estimate, balance, monthlyNet }) {
  const gap = Math.max(0, num(estimate) - num(balance));
  const series = (monthlyNet || []).map(num);
  if (!series.length) return { gap, average: null, range: null, months: null, assumptions: 'No contribution history yet' };
  const avgOf = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const windows = [];
  if (series.length <= 6) windows.push(avgOf(series));
  else for (let i = 0; i + 6 <= series.length; i++) windows.push(avgOf(series.slice(i, i + 6)));
  const lowAvg = Math.min(...windows);
  const highAvg = Math.max(...windows);
  const latestAvg = avgOf(series.slice(-6));
  const toMonths = (a) => (gap === 0 ? 0 : a > 0 ? Math.ceil(gap / a) : null);
  return {
    gap,
    average: Math.round(latestAvg),
    months: toMonths(latestAvg),
    range: { best: toMonths(highAvg), worst: toMonths(lowAvg), lowAvg: Math.round(lowAvg), highAvg: Math.round(highAvg) },
    assumptions: `Average net monthly contribution of the last ${Math.min(6, series.length)} period(s); the range uses the lowest and highest 6-period averages`,
  };
}

/** Emergency reserve target (F-78 formula): months x monthly living costs. */
export function emergencyTarget(months, livingCosts) {
  return Math.round(num(months) * num(livingCosts));
}

// ---- date helpers (UTC arithmetic on plain dates; avoids local time zone drift) ----
const toUtc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (s, n) => fmt(toUtc(s) + n * 86400000);

/**
 * F-201: day-by-day cash-flow forecast (default 60 days from startDate, inclusive).
 * openingFreeCash: free cash today. events: [{ date, amount, label }] where amount > 0 is income, < 0 is a payment
 * (bills, debt, lease, pawn, sinking-fund transfers). Events outside the window are ignored; overdue events are not moved.
 */
export function forecastCashFlow({ startDate, openingFreeCash, events = [], days = 60 }) {
  const byDate = new Map();
  for (const e of events) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const out = [];
  let balance = num(openingFreeCash);
  for (let i = 0; i < days; i++) {
    const date = addDays(startDate, i);
    const items = byDate.get(date) || [];
    const delta = items.reduce((s, e) => s + num(e.amount), 0);
    balance += delta;
    out.push({ date, delta, balance, negative: balance < 0, items });
  }
  const firstNegative = out.find((d) => d.negative) || null;
  return { days: out, firstNegative: firstNegative && firstNegative.date, lowest: Math.min(...out.map((d) => d.balance)) };
}

/**
 * F-142 / I.20: yearly summary built by summing the monthly (period) reports so the two always agree.
 * monthly: array of { income, spending: {catId: amount}, ... } -> { income, spending: {catId: total}, totalSpending }
 */
export function sumPeriodReports(monthly) {
  const spending = {};
  let income = 0;
  for (const m of monthly) {
    income += num(m.income);
    for (const [k, v] of Object.entries(m.spending || {})) spending[k] = (spending[k] || 0) + num(v);
  }
  const totalSpending = Object.values(spending).reduce((s, v) => s + v, 0);
  return { income, spending, totalSpending };
}
