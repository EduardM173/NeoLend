import { randomUUID } from 'node:crypto';

export function day(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

const bolivia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/La_Paz', dateStyle: 'short' });
export const businessDay = (value = new Date()) => bolivia.format(new Date(value));

export function monthAfter(value, months) {
  const parsed = new Date(value + 'T00:00:00Z');
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth() + months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return day(Date.UTC(year, month, Math.min(parsed.getUTCDate(), last)));
}

export function dateIsValid(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(+parsed) && day(parsed) === value;
}

export function installments(principal, annualBasisPoints, term, startingDate) {
  const quotient = Math.floor(principal / term);
  const remainder = principal % term;
  let balance = principal;
  return Array.from({ length: term }, (_, index) => {
    const position = index + 1;
    const principalCents = quotient + (index < remainder ? 1 : 0);
    const interestCents = Number((BigInt(balance) * BigInt(annualBasisPoints) + 60000n) / 120000n);
    balance -= principalCents;
    return { id: randomUUID(), position, due: monthAfter(startingDate, position), principalCents, interestCents,
      paidPrincipal: 0, paidInterest: 0 };
  });
}

export const outstandingPrincipal = row => row.principalCents - row.paidPrincipal;
export const outstandingInterest = row => row.interestCents - row.paidInterest;
export const installmentBalance = row => outstandingPrincipal(row) + outstandingInterest(row);
export const balanceOf = rows => rows.reduce((total, row) => total + installmentBalance(row), 0);
export const overdueOf = (rows, today = businessDay()) => balanceOf(rows.filter(row => row.due < today));

export function xirr(flows) {
  const daily = new Map();
  for (const flow of flows) daily.set(flow.date, (daily.get(flow.date) || 0) + flow.cents);
  const ordered = [...daily].sort(([a], [b]) => a.localeCompare(b)).filter(([, cents]) => cents !== 0);
  if (ordered.length < 2 || ordered[0][1] >= 0) return null;
  const first = Date.parse(ordered[0][0]);
  const points = ordered.map(([date, cents]) => [cents, (Date.parse(date) - first) / 31536000000]);
  const npv = rate => points.reduce((sum, [cents, years]) => sum + cents / (1 + rate) ** years, 0);
  const grid = [-.999, -.99, -.9, -.75, -.5, -.25, 0, .1, .25, .5, 1, 2, 5, 10, 100, 1000, 10000];
  const roots = [];
  for (let i = 1; i < grid.length; i++) {
    let a = grid[i - 1], b = grid[i];
    let fa = npv(a);
    const fb = npv(b);
    if (Math.abs(fa) < .000001) roots.push(a);
    if (fa * fb >= 0) continue;
    for (let j = 0; j < 80; j++) {
      const mid = (a + b) / 2;
      const fm = npv(mid);
      if (fa * fm <= 0) b = mid;
      else { a = mid; fa = fm; }
    }
    roots.push((a + b) / 2);
  }
  return roots.length === 1 ? roots[0] : null;
}
