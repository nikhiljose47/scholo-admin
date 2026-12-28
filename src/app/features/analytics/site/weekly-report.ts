// The rules behind the My Scholo tab: daily sentences, weekly summary, forecast and suggested actions.
// Pure functions over reports that are already loaded. Unknown stays unknown (null), and nothing is ever subtracted.
import { formatValue, shortDate } from './site-analytics.format';
import { EventsData, HistoricalReport, Issue, OverviewData, PageRow, Pair, Trend } from './site-analytics.models';

/**
 * The first full day on which the public site left out the owner, test browsers and previews before sending anything
 * (analytics-policy.ts in free-online-tutor), as YYYY-MM-DD. That version went live on 29 December 2026 at 01:11 IST. Earlier days cannot be
 * corrected, so they are never called "external".
 */
export const EXCLUSION_LIVE_SINCE = '2026-12-30' as string | null;

export type OverviewReport = Extract<HistoricalReport, { view: 'overview' }>;
export interface Period { start: string; end: string }
export interface DayLine { date: string; text: string }
export interface Forecast { start: string; end: string; low: number; high: number }
export interface Action { title: string; evidence: string; action: string; issue: Issue | null }
/** What the weekly AI prompt adds to the ordinary evidence. */
export interface WeeklyEvidence { days: string[]; averageDailyUsers: number | null; returningUsers: number | null; forecast: string; trafficQuality: string }

export const addDays = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const isExternal = (start: string, since = EXCLUSION_LIVE_SINCE): boolean => since !== null && start >= since;

export function trafficNote(start: string, since = EXCLUSION_LIVE_SINCE): string {
  if (isExternal(start, since)) return 'Your own visits, test browsers and previews are left out before anything is recorded.';
  return since === null
    ? 'These figures may include your own and test visits. The public site version that leaves them out is not live yet.'
    : `Days before ${shortDate(since)} may include your own and test visits, because they were not left out yet.`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${formatValue(n)} ${n === 1 ? one : many}`;
const known = (n: number | null | undefined): n is number => n !== null && n !== undefined;

/** One sentence per day. The remark compares measured counts only; it never guesses a reason. */
export function dailyLines(data: OverviewData, chapters: Trend, since = EXCLUSION_LIVE_SINCE): DayLine[] {
  const days = data.trends.activeUsers ?? [];
  const counts = days.map(d => d.current);
  const max = Math.max(0, ...counts.filter(known));
  const strongest = max > 1 && counts.filter(n => n === max).length === 1 && counts.every(known);
  return days.map(({ date, current: users }, i) => {
    if (users === null) return { date, text: 'Figure withheld or not available.' };
    if (users === 0) return { date, text: 'No users recorded.' };
    const sessions = data.trends.sessions?.find(d => d.date === date)?.current;
    const opened = chapters?.find(d => d.date === date)?.current;
    // Periods are aligned by position, so the last earlier point is the day before this week began.
    const before = i ? counts[i - 1] : days[days.length - 1].prior;
    const text = plural(users, isExternal(date, since) ? 'external user' : 'measured user')
      + (known(sessions) ? ` in ${plural(sessions, 'session')}` : '')
      + (known(opened) ? `, ${plural(opened, 'chapter')} opened` : '');
    return { date, text: `${text}${strongest && users === max ? ' — strongest day of the week' : remark(users, before)}.` };
  });
}

function remark(users: number, before: number | null): string {
  if (before === null) return '';
  const change = Math.abs(users - before);
  if (change < 2 || change < before * 0.25) return ' — about the same as the day before';
  return users > before ? ` — up from ${before} the day before` : ` — down from ${before} the day before`;
}

/** Null when any day is unknown. Days cannot be added up to weekly users: one person may come on several days. */
export function dailyAverage(data: OverviewData): number | null {
  const counts = data.trends.activeUsers?.map(d => d.current) ?? [];
  return counts.length && counts.every(known) ? Math.round((counts.reduce((a, b) => a + b, 0) / counts.length) * 10) / 10 : null;
}

/** Percentages of very small numbers mislead, so those are shown as a difference in people. */
export function growthText({ current, prior }: Pair): string {
  if (current === null || prior === null) return 'No comparable week';
  const diff = current - prior;
  if (!diff) return `Same as the week before (${formatValue(prior)})`;
  const sign = diff > 0 ? '+' : '−';
  const size = prior < 10 ? plural(Math.abs(diff), 'user') : `${Math.round(Math.abs(diff / prior) * 100)}%`;
  return `${sign}${size} (${formatValue(prior)} the week before)`;
}

/** Users with an earlier session, by Google's own new/returning split. A missing row is zero only if nothing was withheld. */
export function returningUsers(report: OverviewReport): number | null {
  const { audience } = report.data;
  if (!audience) return null;
  const row = audience.find(r => r.name === 'returning');
  return row ? row.users.current : report.limitations.some(l => l !== 'sampled') ? null : 0;
}

const MIN_FORECAST_DAYS = 10;
const MIN_FORECAST_USERS = 10;
/** The average of the last 7 days, give or take the usual day-to-day spread of the last 14. */
export function forecast({ data, period }: OverviewReport): Forecast | null {
  const trend = data.trends.activeUsers ?? [];
  const recent = trend.map(d => d.current).filter(known);
  const all = [...trend.map(d => d.prior).filter(known), ...recent];
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  if (recent.length < 7 || all.length < MIN_FORECAST_DAYS || sum(all) < MIN_FORECAST_USERS) return null;
  const level = sum(recent) / recent.length;
  const mean = sum(all) / all.length;
  const spread = Math.sqrt(sum(all.map(n => (n - mean) ** 2)) / all.length);
  return { start: addDays(period.end, 1), end: addDays(period.end, 3), low: Math.max(0, Math.round(level - spread)), high: Math.round(level + spread) };
}

const LEARNING_GROUPS = new Set(['Class study', 'Class details', 'Problem', 'Question', 'Community topic', 'Library book', 'Puzzle book', 'Exam', 'TV', 'Study tool']);
export const learningPages = (pages: PageRow[] | null): PageRow[] | null => pages && pages.filter(p => LEARNING_GROUPS.has(p.group));

const SUBJECTS: Record<string, string> = { MATH: 'Maths', SCI: 'Science', ENG: 'English', PHY: 'Physics', CHEM: 'Chemistry', BIO: 'Biology' };
/** /tuition-centers/scholo-basic/CL09_MATH -> Class 9 Maths. Anything else keeps its path. */
export function pageName(path: string): string {
  const [, grade, subject] = /\/CL0?(\d{1,2})_([A-Za-z_]+)\/?$/.exec(path) ?? [];
  return grade ? `Class ${grade} ${SUBJECTS[subject] ?? subject.replaceAll('_', ' ')}` : path;
}

/** Null when the event is unknown, or undefined when this version of the site does not send it. */
export function eventCount(data: EventsData, name: string): Pair | undefined {
  const row = data.events?.find(e => e.name === name);
  if (row) return row.count;
  const expected = data.coverage.find(c => c.name === name);
  return expected && { current: expected.count, prior: null };
}

/** Up to three things to do: growth findings first, then other findings, then simple suggestions from this week's figures. */
export function growthActions(issues: Issue[], report: OverviewReport, learning: PageRow[] | null): Action[] {
  const { data } = report;
  const open = issues.filter(i => i.status === 'New' || i.status === 'Investigating' || i.status === 'In Progress');
  const urgent = (i: Issue) => i.priority === 'P0' || i.priority === 'P1';
  const rank = (i: Issue) => (urgent(i) ? 0 : i.category === 'grow' ? 1 : 2);
  const actions: Action[] = [...open].sort((a, b) => rank(a) - rank(b)).map(issue => ({ title: issue.title, evidence: issue.evidence, action: issue.action, issue }));

  const add = (title: string, evidence: string, action: string) => actions.push({ title, evidence, action, issue: null });
  const users = data.totals?.activeUsers.current ?? 0;
  const returning = returningUsers(report);
  const { searches = 0, emptySearches = 0 } = data.technical ?? {};
  if (emptySearches) {
    add('Fill the gaps in search', `${emptySearches} of ${plural(searches, 'search', 'searches')} found nothing.`, 'Search the site for the topics you teach and add or rename what is missing. The words people typed are not recorded.');
  }
  if (users >= 5 && returning !== null && returning / users < 0.3) {
    add('Give new visitors a reason to come back', `${returning} of ${plural(users, 'user')} had visited before.`, 'End each lesson with one clear next step, such as the next chapter or the daily quiz.');
  }
  const top = learning?.[0];
  if (top?.users.current) {
    add(`Build on ${pageName(top.path)}`, `${plural(top.users.current, 'user')}, the busiest learning page this week.`, 'Link it from the home page, and link the next chapter and a quiz from it.');
  }
  const channel = data.channels?.find(c => c.name !== 'Direct' && c.name !== 'Unassigned' && c.sessions.current);
  if (channel) {
    add(`Do more of what works on ${channel.name}`, `${plural(channel.sessions.current!, 'session')}, the largest known source.`, 'See which pages these visitors land on in Pages, and publish one more like the best of them.');
  }
  return actions.slice(0, 3);
}
