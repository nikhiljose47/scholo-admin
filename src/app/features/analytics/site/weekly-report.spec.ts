import { EventsData, Issue, OverviewData, PageRow } from './site-analytics.models';
import { dailyAverage, dailyLines, eventCount, forecast, growthActions, growthText, OverviewReport, pageName, returningUsers, trafficNote } from './weekly-report';

// Fixture numbers only.
function report(current: (number | null)[], prior: (number | null)[] = current, over: Partial<OverviewData> = {}, limitations: string[] = []): OverviewReport {
  return {
    view: 'overview', period: { start: '2026-12-22', end: '2026-12-28' }, limitations,
    data: {
      totals: { activeUsers: { current: 20, prior: 15 } }, audience: [], channels: [], technical: null,
      trends: { activeUsers: current.map((n, i) => ({ date: `2026-12-${22 + i}`, current: n, prior: prior[i] })), sessions: null, views: null }, ...over,
    },
  } as unknown as OverviewReport;
}
const text = (r: OverviewReport, since: string | null = null) => dailyLines(r.data, null, since).map(d => d.text);

describe('weekly report', () => {
  it('describes each day only by comparing measured counts', () => {
    expect(text(report([1, 4, 4, 0, 3, 9, 5], [2, 2, 2, 2, 2, 2, 8]))).toEqual([
      '1 measured user — down from 8 the day before.', '4 measured users — up from 1 the day before.', '4 measured users — about the same as the day before.',
      'No users recorded.', '3 measured users — up from 0 the day before.', '9 measured users — strongest day of the week.', '5 measured users — down from 9 the day before.',
    ]);
  });

  it('keeps unknown days unknown and claims no strongest day or average then', () => {
    const r = report([3, null, 5, 4, 4, 4, 4]);
    expect(text(r)[1]).toBe('Figure withheld or not available.');
    expect(text(r).join()).not.toContain('strongest');
    expect(dailyAverage(r.data)).toBeNull();
  });

  it('calls users external only from the day exclusion went live', () => {
    const lines = text(report([4, 4, 4, 4, 4, 4, 4]), '2026-12-25');
    expect(lines[2]).toContain('measured users');
    expect(lines[3]).toContain('external users');
    expect(trafficNote('2026-12-22', null)).toContain('not live yet');
    expect(trafficNote('2026-12-22', '2026-12-25')).toContain('Days before 25 Dec');
  });

  it('estimates three days from recent figures, and nothing from too little data', () => {
    expect(forecast(report([4, 6, 4, 6, 4, 6, 5]))).toEqual({ start: '2026-12-29', end: '2026-12-31', low: 4, high: 6 });
    expect(forecast(report([0, 0, 1, 0, 0, 1, 0]))).toBeNull();
    expect(forecast(report([4, null, 4, 6, 4, 6, 5]))).toBeNull();
  });

  it('shows small changes as people and larger ones as a percentage', () => {
    expect(growthText({ current: 7, prior: 4 })).toBe('+3 users (4 the week before)');
    expect(growthText({ current: 15, prior: 20 })).toBe('−25% (20 the week before)');
    expect(growthText({ current: 7, prior: null })).toBe('No comparable week');
  });

  it('counts missing returning users as zero only when nothing was withheld', () => {
    expect(returningUsers(report([1]))).toBe(0);
    expect(returningUsers(report([1], [1], {}, ['thresholded']))).toBeNull();
  });

  it('tells unused events from events the site does not send', () => {
    const data = { events: [], coverage: [{ name: 'tutor_request', fires: '', count: 0 }] } as EventsData;
    expect(eventCount(data, 'tutor_request')).toEqual({ current: 0, prior: null });
    expect(eventCount(data, 'quiz_submit')).toBeUndefined();
  });

  it('puts growth findings before suggestions and stops at three', () => {
    const issue = { title: 'Promote /tv', evidence: '', action: '', category: 'grow', priority: 'P2', status: 'New' } as unknown as Issue;
    const top = { path: '/tuition-centers/scholo-basic/CL09_MATH', users: { current: 6, prior: 1 } } as PageRow;
    const channels = [{ name: 'Organic Search', sessions: { current: 9, prior: 1 } }] as unknown as OverviewData['channels'];
    const titles = growthActions([{ ...issue, title: 'Done', status: 'Fixed' }, issue], report([1], [1], { channels }), [top]).map(a => a.title);
    expect(titles).toEqual(['Promote /tv', 'Give new visitors a reason to come back', 'Build on Class 9 Maths']);
    expect(pageName('/tv')).toBe('/tv');
  });
});
