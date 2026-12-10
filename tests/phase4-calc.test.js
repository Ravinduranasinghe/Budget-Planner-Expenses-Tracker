import {test,expect} from 'vitest';
// Keep the original node:test style calls; vitest runs this file with npm test.
const assert={equal:(a,b)=>expect(a).toBe(b),deepEqual:(a,b)=>expect(a).toEqual(b),ok:a=>expect(a).toBeTruthy()};
import {
  pctChange, rollingAverage, compareCategories, goalProgress, gapChange, priceGapAlert,
  savingsProjection, emergencyTarget, forecastCashFlow, sumPeriodReports, addDays,
} from '../src/phase4/calc.js';

test('pctChange: percent, and n/a when previous is 0', () => {
  assert.equal(pctChange(110, 100), 10);
  assert.equal(pctChange(50, 100), -50);
  assert.equal(pctChange(10, 0), null);
});

test('rollingAverage uses the last 3 only', () => {
  assert.equal(rollingAverage([100, 200, 300, 400]), 300);
  assert.equal(rollingAverage([100]), 100);
  assert.equal(rollingAverage([]), null);
});

test('compareCategories: previous, rolling 3, last year; n/a handling', () => {
  const rows = compareCategories({
    current: { food: 30000, fuel: 5000 },
    previous: { food: 25000 },
    lastYear: { food: 20000, fuel: 0 },
    closedHistory: [{ food: 24000 }, { food: 26000 }, { food: 25000 }],
  });
  const food = rows.find((r) => r.categoryId === 'food');
  assert.equal(food.previous.pct, 20);
  assert.equal(food.rolling3.amount, 25000);
  assert.equal(food.lastYear.change, 10000);
  const fuel = rows.find((r) => r.categoryId === 'fuel');
  assert.equal(fuel.previous.amount, 0);
  assert.equal(fuel.previous.pct, null); // previous 0 -> n/a
  assert.equal(fuel.lastYear.pct, null);
});

test('goalProgress: no estimate shows Collecting with no percentage (6.6)', () => {
  const g = goalProgress({ balance: 80000, avgMonthlyContribution: 25000 });
  assert.equal(g.status, 'Collecting');
  assert.equal(g.progress, null);
  assert.equal(g.monthsToGoal, null);
  assert.equal(g.avgMonthlyContribution, 25000);
});

test('goalProgress: with estimate, months to goal, Ready when covered', () => {
  const g = goalProgress({ balance: 100000, estimate: 400000, monthlyContribution: 25000 });
  assert.equal(g.progress, 0.25);
  assert.equal(g.monthsToGoal, 12);
  assert.equal(g.status, 'Collecting');
  const r = goalProgress({ balance: 450000, estimate: 400000, monthlyContribution: 25000 });
  assert.equal(r.status, 'Ready');
  assert.equal(r.monthsToGoal, 0);
  assert.equal(goalProgress({ balance: 1, estimate: 400000, monthlyContribution: 0 }).monthsToGoal, null);
});

test('gapChange since last estimate', () => {
  const c = gapChange([{ amount: 400000 }, { amount: 450000 }], [100000, 125000]);
  assert.deepEqual(c, { previousGap: 300000, latestGap: 325000, change: 25000 });
  assert.equal(gapChange([{ amount: 1 }], [1]), null);
});

test('priceGapAlert when estimate rises faster than contributions (F-66)', () => {
  const est = [{ date: '2026-09-01', amount: 400000 }, { date: '2026-12-01', amount: 460000 }];
  assert.equal(priceGapAlert({ estimates: est, contributionsSince: 50000 }).alert, true);
  assert.equal(priceGapAlert({ estimates: est, contributionsSince: 75000 }).alert, false);
  assert.equal(priceGapAlert({ estimates: est.slice(0, 1), contributionsSince: 0 }).alert, false);
});

test('savingsProjection: average, range and unreachable', () => {
  const p = savingsProjection({ estimate: 400000, balance: 100000, monthlyNet: [20000, 30000, 25000, 25000, 25000, 25000] });
  assert.equal(p.average, 25000);
  assert.equal(p.months, 12);
  const wide = savingsProjection({ estimate: 400000, balance: 100000, monthlyNet: [10000, 10000, 10000, 10000, 10000, 10000, 40000, 40000, 40000, 40000, 40000, 40000] });
  assert.ok(wide.range.best < wide.range.worst);
  assert.equal(savingsProjection({ estimate: 10, balance: 0, monthlyNet: [-5, 0] }).months, null);
  assert.equal(savingsProjection({ estimate: 10, balance: 20, monthlyNet: [1] }).months, 0);
  assert.equal(savingsProjection({ estimate: 10, balance: 0, monthlyNet: [] }).months, null);
});

test('emergencyTarget matches the 3 x 79,875 = 239,625 example', () => {
  assert.equal(emergencyTarget(3, 79875), 239625);
});

test('addDays crosses month and year ends', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('forecastCashFlow: 60 days, running balance, flags negative days (F-201)', () => {
  const f = forecastCashFlow({
    startDate: '2026-12-10',
    openingFreeCash: 20000,
    events: [
      { date: '2026-12-12', amount: -30000, label: 'Lease instalment' },
      { date: '2026-12-25', amount: 152000, label: 'Salary' },
      { date: '2026-12-25', amount: -5000, label: 'Bill' },
      { date: '2027-03-01', amount: -999, label: 'outside window' },
    ],
  });
  assert.equal(f.days.length, 60);
  assert.equal(f.days[0].date, '2026-12-10');
  assert.equal(f.days[59].date, '2027-02-07');
  assert.equal(f.days[2].balance, -10000);
  assert.equal(f.days[2].negative, true);
  assert.equal(f.firstNegative, '2026-12-12');
  assert.equal(f.days[15].balance, 137000);
  assert.equal(f.days[59].balance, 137000);
  assert.equal(f.lowest, -10000);
});

test('sumPeriodReports: yearly equals the sum of twelve monthly reports (I.20)', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ income: 152000, spending: { food: 20000 + i, fuel: 5000 } }));
  const y = sumPeriodReports(months);
  assert.equal(y.income, 152000 * 12);
  assert.equal(y.spending.food, 20000 * 12 + 66);
  assert.equal(y.totalSpending, y.spending.food + y.spending.fuel);
});
