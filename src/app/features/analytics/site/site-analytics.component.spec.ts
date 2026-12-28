import { provideZonelessChangeDetection } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ScheduleService } from '../../schedule/schedule.service';
import { SiteAnalyticsComponent } from './site-analytics.component';
import { formatDelta, formatValue } from './site-analytics.format';
import { SiteReport, Workspace } from './site-analytics.models';
import { SiteAnalyticsError, SiteAnalyticsService, toAnalyticsError } from './site-analytics.service';

// Fixture numbers only.
const pagesReport: SiteReport = {
  view: 'pages', fetchedAt: '2026-12-26T09:00:00Z', cache: 'miss', timeZone: 'Asia/Kolkata', provisional: false, limitations: ['thresholded'],
  hosts: ['scholo.co.in'], period: { start: '2026-12-19', end: '2026-12-25' }, previousPeriod: { start: '2026-12-12', end: '2026-12-18' },
  data: {
    unobserved: ['/roadmap'],
    pages: ['/tv', '/exams/ctet'].map((path, i) => ({
      path, group: i ? 'Exam' : 'Section', users: { current: 30 - i * 20, prior: 20 }, views: { current: 50, prior: null },
      engagementTime: { current: null, prior: null }, keyEvents: { current: 0, prior: 0 }, landing: null, status: 'steady' as const,
    })),
  },
};

describe('site analytics formatting', () => {
  it('never shows unknown values as zero', () => {
    expect(formatValue(null)).toBe('N/A');
    expect(formatDelta({ current: 5, prior: null }).text).toBe('N/A');
  });

  it('uses percentage points for rates and no percentage for growth from zero', () => {
    expect(formatDelta({ current: 0.45, prior: 0.5 }, 'rate')).toEqual(jasmine.objectContaining({ text: '−5.0 pp', tone: 'down' }));
    expect(formatDelta({ current: 30, prior: 20 }).text).toBe('+50%');
    expect(formatDelta({ current: 4, prior: 0 }).text).toBe('New');
    expect(formatDelta({ current: 5, prior: 10 }, 'count', true)).toEqual(jasmine.objectContaining({ text: '−50%', tone: 'up' }));
  });

  it('explains a missing deployment and passes on API messages', () => {
    expect(toAnalyticsError(new HttpErrorResponse({ status: 404 })).code).toBe('NOT_DEPLOYED');
    expect(toAnalyticsError(new HttpErrorResponse({ status: 503, error: { error: { code: 'API_DISABLED', message: 'Enable it' } } })).message).toBe('Enable it');
  });
});

describe('SiteAnalyticsComponent', () => {
  let load: jasmine.Spy;
  let workspace: jasmine.Spy;
  const empty: Workspace = { goal: '', issues: {}, changes: [], health: [], healthIssues: [], checkable: ['/', '/tv'] };
  const down: Workspace = {
    ...empty,
    healthIssues: [{
      id: 'page-down:/tv', category: 'fix', priority: 'P1', title: 'Repair /tv', evidence: 'Did not answer', impact: 'Every visitor', hypotheses: [], action: 'Open it', steps: ['Retest'],
      verification: 'Passes', confidence: 'high', sample: 2, rule: 'Failed twice', source: 'Site check', link: { view: 'focus' },
    }],
  };
  const schedule = { listForCurrentUser: async () => ({ ok: true, data: [] }), getCounts: async () => ({ ok: true, data: { week: 3, month: 9, total: 40 } }) };
  beforeEach(() => { workspace = jasmine.createSpy('workspace').and.resolveTo(empty); });

  async function render() {
    TestBed.configureTestingModule({
      imports: [SiteAnalyticsComponent],
      providers: [provideZonelessChangeDetection(), { provide: SiteAnalyticsService, useValue: { load, workspace } }, { provide: ScheduleService, useValue: schedule }],
    });
    const fixture = TestBed.createComponent(SiteAnalyticsComponent);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const click = async (text: string) => {
      [...element.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!.click();
      await fixture.whenStable();
    };
    return { element, click };
  }

  it('shows setup steps when Google Analytics is not connected', async () => {
    load = jasmine.createSpy().and.rejectWith(new SiteAnalyticsError('NOT_CONFIGURED', 'Google Analytics is not connected yet.'));
    const { element } = await render();
    expect(element.querySelector('[role=alert]')?.textContent).toContain('GA4_PROPERTY_ID');
    expect(element.querySelector('ga-metrics')).toBeNull();
  });

  it('lists pages with their limitations and opens page details', async () => {
    load = jasmine.createSpy().and.callFake(async (p: Record<string, string>) => {
      if (p['view'] !== 'pages') throw new SiteAnalyticsError('X', 'Not needed');
      return pagesReport;
    });
    const { element, click } = await render();
    await click('Pages');
    expect(element.textContent).toContain('+50%');
    expect(element.textContent).toContain('withheld some rows');
    expect(element.textContent).toContain('/roadmap');
    await click('/tv');
    expect(load.calls.mostRecent().args[0]).toEqual({ view: 'page', range: '7d', path: '/tv' });
  });

  it('opens on My Scholo with five tabs, and moves between weeks', async () => {
    const day = (i: number) => ({ date: `2026-12-${22 + i}`, current: i + 1, prior: 2 });
    const overview = {
      ...pagesReport, view: 'overview', limitations: [], period: { start: '2026-12-22', end: '2026-12-28' }, previousPeriod: { start: '2026-12-15', end: '2026-12-21' },
      data: {
        totals: {
          ...Object.fromEntries(['totalUsers', 'newUsers', 'sessions', 'views', 'keyEventRate'].map(k => [k, { current: null, prior: null }])),
          activeUsers: { current: 17, prior: 12 }, engagementRate: { current: 0.5, prior: null }, engagementTime: { current: 40, prior: null }, keyEvents: { current: 0, prior: 0 },
        },
        trends: { activeUsers: [0, 1, 2, 3, 4, 5, 6].map(day), sessions: null, views: null }, audience: [{ name: 'returning', count: { current: 6, prior: 4 }, users: { current: 5, prior: 3 } }],
        events: [], devices: [], channels: [], pages: [], moving: [], focus: [], technical: null, technicalPrior: null, technicalPages: [], technicalDevices: [], funnels: [],
      },
    } as unknown as SiteReport;
    load = jasmine.createSpy().and.callFake(async (p: Record<string, string>) => {
      if (p['view'] === 'overview') return overview;
      throw new SiteAnalyticsError('X', 'Not needed');
    });
    const { element, click } = await render();
    expect([...element.querySelectorAll('nav button')].map(b => b.textContent)).toEqual(['My Scholo', 'Pages', 'Acquisition', 'Focus & Health', 'More']);
    expect(element.textContent).toContain('7 measured users — strongest day of the week.');
    expect(element.textContent).toContain('Days before 30 Dec may include your own and test visits');
    expect(element.textContent).toContain('3 this week (Mon–Sun)');
    await click('Copy AI Prompt');
    const prompt = (element.querySelector('dialog textarea') as HTMLTextAreaElement).value;
    expect(prompt).toContain('"weeklyReport"');
    expect(prompt).toContain('Traffic quality:');
    element.querySelector('dialog')!.close();

    load.calls.reset();
    await click('← Previous week');
    expect(load.calls.first().args[0]).toEqual({ view: 'overview', range: 'custom', start: '2026-12-15', end: '2026-12-21' });
    await click('More');
    expect(load.calls.mostRecent().args[0]).toEqual({ view: 'overview', range: '7d' });
  });

  it('ignores a slow answer for a view that is no longer open', async () => {
    let finishFirst!: (r: SiteReport) => void;
    load = jasmine.createSpy().and.returnValues(new Promise(resolve => (finishFirst = resolve)), Promise.reject(new SiteAnalyticsError('X', 'Second failed')));
    const { element, click } = await render();
    await click('Pages');
    finishFirst(pagesReport);
    await Promise.resolve();
    expect(element.textContent).toContain('Second failed');
    expect(element.textContent).not.toContain('/tv');
  });

  it('copies exactly the previewed prompt for the open page, and never claims a copy that failed', async () => {
    const page: SiteReport = {
      ...pagesReport, view: 'page',
      data: {
        path: '/tv', group: 'Section', totals: { users: { current: 31, prior: 20 }, views: { current: 50, prior: 40 }, engagementTime: { current: 5, prior: 5 }, keyEvents: { current: 0, prior: 0 } },
        landing: null, trend: null, devices: [], sources: [], events: [], audience: [], technical: null, technicalDevices: [],
      },
    } as SiteReport;
    load = jasmine.createSpy().and.callFake(async (p: Record<string, string>) => {
      if (p['view'] === 'overview') throw new SiteAnalyticsError('X', 'Overview failed');
      return p['view'] === 'page' ? page : pagesReport;
    });
    const { element, click } = await render();
    await click('Pages');
    await click('/tv');
    await click('Copy AI Prompt');
    const preview = element.querySelector('dialog textarea') as HTMLTextAreaElement;
    expect(preview.value).toContain('"activeUsers":[31,20]');
    expect(preview.value).toContain('Page: /tv.');
    expect(preview.value).toContain('overview report","state":"unavailable"');

    const write = spyOn(navigator.clipboard, 'writeText').and.rejectWith(new Error('denied'));
    await click('Copy prompt');
    expect(element.querySelector('dialog')!.textContent).toContain('blocked copying');
    write.and.resolveTo();
    await click('Copy prompt');
    expect(write.calls.mostRecent().args[0]).toBe(preview.value);
    expect(element.querySelector('dialog')!.textContent).toContain('Prompt copied');
    element.querySelector('dialog')!.close();
  });

  it('shows failed site checks and saves statuses even without Google Analytics', async () => {
    load = jasmine.createSpy().and.rejectWith(new SiteAnalyticsError('NOT_CONFIGURED', 'Not connected'));
    workspace.and.resolveTo(down);
    const { element, click } = await render();
    await click('Focus & Health');
    expect(element.textContent).toContain('Repair /tv');
    const select = element.querySelector('select[aria-label^="Status of"]') as HTMLSelectElement;
    select.value = 'In Progress';
    select.dispatchEvent(new Event('change'));
    expect(workspace.calls.mostRecent().args).toEqual(['PATCH', 'issues', jasmine.objectContaining({ id: 'page-down:/tv', status: 'In Progress', priority: null })]);
  });
});
