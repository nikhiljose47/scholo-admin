import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { AnalyticsPromptDialogComponent, PromptRequest } from './analytics-prompt-dialog.component';
import { PromptMode } from './analytics-prompt';
import { AnalyticsWorkspaceStore, clearedIssues, mergeIssues } from './analytics-workspace.store';
import { GaChangesComponent } from './ga-changes.component';
import { GaIssuesComponent } from './ga-issues.component';
import { GaJourneysComponent } from './ga-journeys.component';
import { GaMetric, GaMetricsComponent } from './ga-metrics.component';
import { GaSiteCheckComponent } from './ga-site-check.component';
import { GaColumn, GaTableComponent } from './ga-table.component';
import { GaTechnicalComponent } from './ga-technical.component';
import { GaTrendComponent } from './ga-trend.component';
import { MyScholoComponent } from './my-scholo.component';
import { formatValue, isFailureEvent, shortDate } from './site-analytics.format';
import {
  BreakdownRow, ChangeReport, Coverage, EventRow, Issue, LiveItem, PageRow, PageStatus, Pair, ReportView, SessionRow, SiteReport,
} from './site-analytics.models';
import { SiteAnalyticsError, SiteAnalyticsService } from './site-analytics.service';
import { isExternal, trafficNote } from './weekly-report';

type View = ReportView | 'my' | 'focus' | 'changes';
type Tab = 'my' | 'pages' | 'acquisition' | 'focus' | 'more';
type TrendMetric = 'activeUsers' | 'sessions' | 'views';

const LIVE_POLL_MS = 60_000;
const PUBLIC_SITE = 'https://scholo.co.in';

const STATUS: Record<PageStatus, string> = {
  growing: 'Growing', declining: 'Declining', opportunity: 'Needs improvement', steady: 'Steady', 'low-evidence': 'Too little data',
};
const NOTES: Record<string, string> = {
  thresholded: 'Google Analytics withheld some rows to protect privacy, so small numbers may be missing.',
  'other-row': 'Google Analytics grouped some less common rows into "(other)".',
  truncated: 'Only the largest rows are listed.',
  sampled: 'Some figures are estimates based on a sample.',
  unsupported: 'Google Analytics could not provide some of the reports in this view.',
};

/** Google Analytics for the public site. Admins only; content-api enforces that on every request. */
@Component({
  selector: 'app-site-analytics',
  standalone: true,
  imports: [
    NgTemplateOutlet, AnalyticsPromptDialogComponent, GaChangesComponent, GaIssuesComponent, GaJourneysComponent, GaMetricsComponent, GaSiteCheckComponent,
    GaTableComponent, GaTechnicalComponent, GaTrendComponent, MyScholoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-analytics.component.html',
  styleUrl: './site-analytics.component.scss',
})
export class SiteAnalyticsComponent implements OnInit {
  private readonly api = inject(SiteAnalyticsService);
  protected readonly workspace = inject(AnalyticsWorkspaceStore);
  private readonly promptDialog = viewChild.required(AnalyticsPromptDialogComponent);

  /** More opens on its first view. */
  protected readonly tabs: { id: Tab; label: string; view: View }[] = [
    { id: 'my', label: 'My Scholo', view: 'my' }, { id: 'pages', label: 'Pages', view: 'pages' }, { id: 'acquisition', label: 'Acquisition', view: 'acquisition' },
    { id: 'focus', label: 'Focus & Health', view: 'focus' }, { id: 'more', label: 'More', view: 'overview' },
  ];
  protected readonly moreViews: { id: View; label: string }[] = [
    { id: 'overview', label: 'Detailed overview' }, { id: 'live', label: 'Live' }, { id: 'events', label: 'Events' },
    { id: 'journeys', label: 'Journeys' }, { id: 'changes', label: 'Changes' },
  ];
  protected readonly ranges = [
    { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: '7d', label: 'Last 7 days' },
    { id: '28d', label: 'Last 28 days' }, { id: '90d', label: 'Last 90 days' }, { id: 'custom', label: 'Custom dates' },
  ];
  /** GA4's own channel names. */
  protected readonly channelNames = ['Direct', 'Organic Search', 'Organic Social', 'Organic Video', 'Referral', 'Email', 'Paid Search', 'Paid Social', 'Unassigned'];
  protected readonly setupCodes = ['NOT_CONFIGURED', 'INVALID_PROPERTY', 'CREDENTIALS_INVALID', 'API_DISABLED', 'PERMISSION_DENIED'];

  protected readonly view = signal<View>('my');
  protected readonly tab = computed((): Tab => {
    const view = this.view();
    return view === 'page' ? 'pages' : view === 'my' || view === 'pages' || view === 'acquisition' || view === 'focus' ? view : 'more';
  });
  protected readonly range = signal('7d');
  protected readonly start = signal('');
  protected readonly end = signal('');
  protected readonly device = signal('');
  protected readonly channel = signal('');
  protected readonly compare = signal(true);
  protected readonly paused = signal(false);
  protected readonly metric = signal<TrendMetric>('activeUsers');
  protected readonly search = signal('');
  protected readonly group = signal('');
  /** The page path or event name whose details are open. */
  private selected = '';
  /** The recommendation a change is being registered for. */
  protected readonly releaseFor = signal<Issue | null>(null);

  protected readonly report = signal<SiteReport | null>(null);
  protected readonly error = signal<{ code: string; message: string } | null>(null);
  protected readonly loading = signal(false);
  private requestId = 0;

  protected readonly overview = computed(() => { const r = this.report(); return r?.view === 'overview' ? r.data : null; });
  protected readonly pages = computed(() => { const r = this.report(); return r?.view === 'pages' ? r.data : null; });
  protected readonly page = computed(() => { const r = this.report(); return r?.view === 'page' ? r.data : null; });
  protected readonly events = computed(() => { const r = this.report(); return r?.view === 'events' ? r.data : null; });
  protected readonly event = computed(() => { const r = this.report(); return r?.view === 'event' ? r.data : null; });
  protected readonly acquisition = computed(() => { const r = this.report(); return r?.view === 'acquisition' ? r.data : null; });
  protected readonly journeys = computed(() => { const r = this.report(); return r?.view === 'journeys' ? r.data : null; });
  protected readonly live = computed(() => { const r = this.report(); return r?.view === 'live' ? r.data : null; });

  protected readonly comparing = computed(() => { const r = this.report(); return !!r && r.view !== 'live' && !!r.previousPeriod; });
  protected readonly notes = computed(() => {
    const r = this.report();
    if (!r || r.view === 'live') return [];
    return [...(isExternal(r.period.start) ? [] : [trafficNote(r.period.start)]), ...r.limitations.map(code => NOTES[code]).filter(Boolean)];
  });

  /** Rule findings and failed site checks, with the owner's statuses. Site checks count even when Google Analytics is unavailable. */
  protected readonly issues = computed(() => mergeIssues(this.overview()?.focus ?? [], this.workspace.data()));
  protected readonly topIssues = computed(() => this.issues().filter(i => i.status !== 'Dismissed' && i.status !== 'Verified').slice(0, 3));
  /** Only a loaded report can show that a finding is gone. */
  protected readonly cleared = computed(() => (this.overview() ? clearedIssues(this.issues(), this.workspace.data()) : []));
  protected readonly today = computed(() => {
    const open = this.issues().filter(i => i.status === 'New' || i.status === 'Investigating' || i.status === 'In Progress');
    const count = (...kinds: string[]) => open.filter(i => kinds.includes(i.category)).length;
    return `${count('fix')} to fix, ${count('investigate')} to investigate, ${count('grow')} to grow, ${count('measure', 'monitor')} to measure or watch.`;
  });

  protected readonly groups = computed(() => [...new Set(this.pages()?.pages?.map(p => p.group))].sort());
  protected readonly filteredPages = computed(() => {
    const [term, group] = [this.search().trim().toLowerCase(), this.group()];
    return this.pages()?.pages?.filter(p => p.path.toLowerCase().includes(term) && (!group || p.group === group)) ?? null;
  });
  protected readonly productEvents = computed(() => this.events()?.events?.filter(e => e.kind === 'product') ?? null);
  protected readonly technicalEvents = computed(() => this.events()?.events?.filter(e => e.kind === 'technical') ?? null);
  protected readonly automaticEvents = computed(() => this.events()?.events?.filter(e => e.kind === 'automatic') ?? null);
  protected readonly liveMax = computed(() => Math.max(0, ...(this.live()?.minutes?.map(m => m.value ?? 0) ?? [])));

  // ----- headline numbers -----

  protected readonly overviewMetrics = computed((): GaMetric[] => {
    const t = this.overview()?.totals;
    return t ? [
      { label: 'Active users', help: 'People who used the site in this period', value: t.activeUsers },
      { label: 'New users', help: 'People who visited for the first time', value: t.newUsers },
      { label: 'Sessions', help: 'Visits. One person can make several.', value: t.sessions },
      { label: 'Views', help: 'Page views, including repeats', value: t.views },
      { label: 'Engagement rate', help: 'Engaged sessions divided by all sessions', value: t.engagementRate, kind: 'rate' },
      { label: 'Time per user', help: 'Total engagement time divided by active users', value: t.engagementTime, kind: 'time' },
      { label: 'Key events', help: 'Times an action marked as a key event in GA4 happened', value: t.keyEvents },
      { label: 'Key event rate', help: 'Share of sessions with at least one key event', value: t.keyEventRate, kind: 'rate' },
    ] : [];
  });
  protected readonly pageMetrics = computed((): GaMetric[] => {
    const t = this.page()?.totals;
    return t ? [
      { label: 'Active users', help: 'People who used this page', value: t.users },
      { label: 'Views', help: 'Views of this page, including repeats', value: t.views },
      { label: 'Time per user', help: 'Engagement time on this page divided by its active users', value: t.engagementTime, kind: 'time' },
      { label: 'Key events', help: 'Key events on this page', value: t.keyEvents },
    ] : [];
  });
  protected readonly landingMetrics = computed((): GaMetric[] => {
    const l = this.page()?.landing;
    return l ? [
      { label: 'Sessions', help: 'Sessions that started on this page', value: l.sessions },
      { label: 'Engagement rate', help: 'Engaged sessions divided by sessions that started here', value: l.engagementRate, kind: 'rate' },
      { label: 'Bounce rate', help: 'Sessions that started here and were not engaged. This is not an exit rate.', value: l.bounceRate, kind: 'rate', downIsGood: true },
      { label: 'Key event rate', help: 'Share of these sessions with a key event', value: l.keyEventRate, kind: 'rate' },
    ] : [];
  });
  protected readonly eventMetrics = computed((): GaMetric[] => {
    const t = this.event()?.totals;
    const downIsGood = isFailureEvent(this.event()?.event ?? '');
    return t ? [
      { label: 'Times triggered', help: 'Number of events', value: t.count, downIsGood },
      { label: 'Users', help: 'People who triggered it', value: t.users, downIsGood },
      { label: 'Counted as key event', help: 'Zero unless it is marked as a key event in GA4', value: t.keyEvents },
    ] : [];
  });
  protected readonly liveMetrics = computed((): GaMetric[] => {
    const d = this.live();
    const now = (current: number | null): Pair => ({ current, prior: null });
    return d ? [
      { label: 'Active users', help: 'People active in the last 30 minutes', value: now(d.activeUsers) },
      { label: 'Views', help: 'Page views in the last 30 minutes', value: now(d.views) },
      { label: 'Events', help: 'All events in the last 30 minutes', value: now(d.events) },
    ] : [];
  });

  // ----- table columns -----

  protected readonly topPageColumns: GaColumn<PageRow>[] = [
    { label: 'Page', value: r => r.path },
    { label: 'Users', value: r => r.users, delta: true },
    { label: 'Views', value: r => r.views },
    { label: 'Time per user', kind: 'time', value: r => r.engagementTime },
    { label: 'Key events', value: r => r.keyEvents },
    { label: 'Status', value: r => STATUS[r.status] },
  ];
  protected readonly movingColumns: GaColumn<PageRow>[] = [
    { label: 'Page', value: r => r.path },
    { label: 'Users', value: r => r.users, delta: true },
    { label: 'Previously', value: r => ({ current: r.users.prior, prior: null }) },
  ];
  protected readonly pageColumns: GaColumn<PageRow>[] = [
    { label: 'Page', value: r => r.path },
    { label: 'Type', value: r => r.group },
    { label: 'Users', help: 'Active users on this page', value: r => r.users, delta: true },
    { label: 'Views', value: r => r.views, delta: true },
    { label: 'Time per user', kind: 'time', help: 'Engagement time divided by active users', value: r => r.engagementTime },
    { label: 'Key events', value: r => r.keyEvents },
    { label: 'Landing sessions', help: 'Sessions that started on this page', value: r => r.landing?.sessions ?? null },
    { label: 'Landing engagement', kind: 'rate', help: 'Engaged share of sessions that started here', value: r => r.landing?.engagementRate ?? null },
    { label: 'Landing bounce', kind: 'rate', help: 'Not-engaged share of sessions that started here', value: r => r.landing?.bounceRate ?? null },
    { label: 'Status', value: r => STATUS[r.status] },
  ];
  protected readonly eventColumns: GaColumn<EventRow>[] = [
    { label: 'Event', value: r => r.name },
    { label: 'Count', value: r => r.count, delta: true, downIsGood: r => isFailureEvent(r.name) },
    { label: 'Users', value: r => r.users },
    { label: 'Key events', help: 'Zero unless it is marked as a key event in GA4', value: r => r.keyEvents },
  ];
  protected readonly coverageColumns: GaColumn<Coverage>[] = [
    { label: 'Event', value: r => r.name },
    { label: 'Sent when', value: r => r.fires },
    { label: 'Recorded', value: r => (r.count === 0 ? 'Not seen' : formatValue(r.count)) },
  ];
  private readonly sessionBase: GaColumn<SessionRow>[] = [
    { label: 'Sessions', value: r => r.sessions, delta: true },
    { label: 'Engagement', kind: 'rate', help: 'Engaged sessions divided by sessions', value: r => r.engagementRate },
  ];
  protected readonly channelColumns: GaColumn<SessionRow>[] = [{ label: 'Channel', value: r => r.name }, ...this.sessionBase];
  protected readonly deviceColumns: GaColumn<SessionRow>[] = [{ label: 'Device', value: r => r.name }, ...this.sessionBase];
  protected readonly sessionColumns: GaColumn<SessionRow>[] = [
    { label: 'Name', value: r => r.name },
    ...this.sessionBase,
    { label: 'Key events', value: r => r.keyEvents },
    { label: 'Key event rate', kind: 'rate', help: 'Share of sessions with a key event', value: r => r.keyEventRate },
  ];
  private breakdown(count: string): GaColumn<BreakdownRow>[] {
    return [
      { label: 'Name', value: r => r.name || '(not set)' },
      { label: count, value: r => r.count, delta: true, downIsGood: r => isFailureEvent(r.name) },
      { label: 'Users', value: r => r.users },
    ];
  }
  protected readonly countColumns = this.breakdown('Count');
  protected readonly viewColumns = this.breakdown('Views');
  protected readonly audienceColumns = this.breakdown('Sessions');

  protected readonly acquisitionBlocks = [
    { key: 'channels', label: 'Channels' }, { key: 'sources', label: 'Source and medium' }, { key: 'campaigns', label: 'Campaigns' },
    { key: 'cities', label: 'Cities' },
  ] as const;
  protected readonly visitorBlocks = [
    { key: 'devices', label: 'Devices' }, { key: 'browsers', label: 'Browsers' }, { key: 'systems', label: 'Operating systems' },
    { key: 'countries', label: 'Countries' }, { key: 'regions', label: 'Regions' },
  ] as const;
  private liveColumns(value: string): GaColumn<LiveItem>[] {
    return [{ label: 'Name', value: r => r.name || '(not set)' }, { label: value, value: r => ({ current: r.value, prior: null }) }];
  }
  protected readonly liveBlocks = [
    { key: 'titles', label: 'Page titles', columns: this.liveColumns('Users') },
    { key: 'topEvents', label: 'Events', columns: this.liveColumns('Count') },
    { key: 'devices', label: 'Devices', columns: this.liveColumns('Users') },
    { key: 'countries', label: 'Countries', columns: this.liveColumns('Users') },
  ] as const;

  /** Product events a change can be judged by. */
  protected readonly changeEvents = ['join_class_click', 'chapter_view', 'ai_tutor_question', 'tutor_request', 'search_no_results', 'feedback_submit_success', 'feedback_submit_failure', 'ui_error', 'page_not_found'];

  protected readonly metricLabels: Record<TrendMetric, string> = { activeUsers: 'Active users', sessions: 'Sessions', views: 'Views' };
  protected readonly format = formatValue;
  protected readonly date = shortDate;

  constructor() {
    const timer = setInterval(() => {
      if (this.view() === 'live' && !this.paused() && !this.loading() && document.visibilityState === 'visible') void this.load();
    }, LIVE_POLL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnInit(): void {
    void this.workspace.load();
    void this.load();
  }

  protected show(view: View): void {
    this.view.set(view);
    this.search.set('');
    this.group.set('');
    void this.load();
  }

  /** Event details belong to Events. */
  protected isOpen(view: View): boolean {
    return this.view() === view || (this.view() === 'event' && view === 'events');
  }

  protected openPage(path: string): void {
    this.selected = path;
    this.show('page');
  }

  protected openEvent(name: string): void {
    this.selected = name;
    this.show('event');
  }

  protected registerChange(issue: Issue): void {
    this.releaseFor.set(issue);
    this.show('changes');
  }

  protected follow({ link }: Issue): void {
    if (link.path) this.openPage(link.path);
    else if (link.event) this.openEvent(link.event);
    else this.show(link.view);
  }

  /** The prompt starts from what is on screen: the open page or event, the health tab, or the whole site. */
  protected openPrompt(): void {
    const view = this.view();
    const mode: PromptMode = view === 'page' || view === 'event' ? view : view === 'focus' ? 'fix' : view === 'acquisition' ? 'growth' : 'full';
    this.promptDialog().open({ mode, params: this.filters(), report: this.report() });
  }

  protected openRequest(request: PromptRequest): void {
    this.promptDialog().open(request);
  }

  protected promptForIssue(issue: Issue): void {
    const mode: PromptMode = issue.category === 'fix' ? 'fix' : issue.category === 'grow' ? 'growth' : issue.link.path ? 'page' : issue.link.event ? 'event' : 'full';
    this.promptDialog().open({ mode, params: this.filters(), report: this.report(), issue });
  }

  protected promptForChange(change: ChangeReport): void {
    this.promptDialog().open({ mode: 'change', params: this.filters(), report: null, change });
  }

  protected setRange(range: string): void {
    this.range.set(range);
    if (range === 'custom' && !this.start()) {
      const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
      this.start.set(day(14));
      this.end.set(day(1));
    }
    void this.load();
  }

  private filters(): Record<string, string> {
    return {
      range: this.range(),
      ...(this.range() === 'custom' ? { start: this.start(), end: this.end() } : {}),
      ...(this.device() ? { device: this.device() } : {}),
      ...(this.channel() ? { channel: this.channel() } : {}),
      ...(this.compare() ? {} : { compare: '0' }),
    };
  }

  protected async load(fresh = false): Promise<void> {
    const id = ++this.requestId;
    if (this.view() === 'changes' || this.view() === 'my') {
      // These load their own periods, so there is no report to load here.
      this.report.set(null);
      this.error.set(null);
      this.loading.set(false);
      return;
    }
    const view: ReportView = this.view() === 'focus' ? 'overview' : (this.view() as ReportView);
    const params: Record<string, string> = { view, ...(view === 'live' ? {} : this.filters()) };
    if (view === 'page') params['path'] = this.selected;
    if (view === 'event') params['event'] = this.selected;
    if (fresh) params['fresh'] = '1';

    // Keep showing the same view while it refreshes, but never another view's numbers.
    if (this.report()?.view !== view) this.report.set(null);
    this.loading.set(true);
    this.error.set(null);
    try {
      const report = await this.api.load(params);
      if (id === this.requestId) this.report.set(report);
    } catch (e) {
      if (id !== this.requestId) return;
      // Old numbers under new filters would be misleading.
      this.report.set(null);
      this.error.set(e instanceof SiteAnalyticsError ? e : { code: 'UNKNOWN', message: "Couldn't load site analytics. Try again." });
    } finally {
      if (id === this.requestId) this.loading.set(false);
    }
  }

  protected time(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  protected publicUrl(path: string): string | null {
    return path.startsWith('/') ? PUBLIC_SITE + path : null;
  }
}
