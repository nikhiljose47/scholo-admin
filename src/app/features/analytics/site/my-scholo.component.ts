import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, output, signal } from '@angular/core';
import { Meeting, sessionState } from '../../../models/schedule/meeting.model';
import { ScheduleCounts, ScheduleService, toISTDateLabel, toISTTime12Str } from '../../schedule/schedule.service';
import { PromptRequest } from './analytics-prompt-dialog.component';
import { AnalyticsWorkspaceStore, mergeIssues } from './analytics-workspace.store';
import { GaMetric, GaMetricsComponent } from './ga-metrics.component';
import { GA_STYLES } from './ga-shared.styles';
import { GaColumn, GaTableComponent } from './ga-table.component';
import { formatValue, shortDate } from './site-analytics.format';
import { BreakdownRow, HistoricalReport, Issue, PageRow, Pair, SiteReport } from './site-analytics.models';
import { SiteAnalyticsError, SiteAnalyticsService } from './site-analytics.service';
import {
  addDays, dailyAverage, dailyLines, eventCount, forecast, growthActions, growthText, isExternal, learningPages, OverviewReport, pageName, returningUsers, trafficNote,
} from './weekly-report';

type Of<V extends HistoricalReport['view']> = Extract<HistoricalReport, { view: V }>;
interface Extras { pages: Of<'pages'> | null; events: Of<'events'> | null; chapters: Of<'event'> | null }
const NO_EXTRAS: Extras = { pages: null, events: null, chapters: null };

const LIVE_POLL_MS = 60_000;
const MAX_WEEKS_BACK = 52;
const now = (current: number | null | undefined): Pair => ({ current: current ?? null, prior: null });

/** The default tab: how the site is growing, day by day, and what to do next. A week is 7 complete days. */
@Component({
  selector: 'ga-my-scholo',
  standalone: true,
  imports: [GaMetricsComponent, GaTableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (latest()) { <ga-metrics [metrics]="headline()" /> }

    @if (period(); as p) {
      <section class="panel" [attr.aria-busy]="loading()">
        <div class="head">
          <h3>{{ date(p.start) }} – {{ date(p.end) }} {{ p.end.slice(0, 4) }}</h3>
          <div class="row">
            <button type="button" class="btn-secondary btn-sm" [disabled]="loading() || offset() >= maxBack" (click)="load(offset() + 1)">← Previous week</button>
            <button type="button" class="btn-secondary btn-sm" [disabled]="loading() || !offset()" (click)="load(0)">Current week</button>
            <button type="button" class="btn-secondary btn-sm" [disabled]="loading() || !offset()" (click)="load(offset() - 1)">Next week →</button>
          </div>
        </div>
        @if (week(); as w) {
          <ul class="days" [class.busy]="loading()">
            @for (d of days(); track d.date) {
              <li>
                <strong>{{ date(d.date) }}</strong>
                <span>{{ d.text }}
                  @if (details()[d.date]; as detail) { <span class="meta">{{ detail }}</span> }
                  @else { <button type="button" class="link" [attr.aria-label]="'Returning users and engagement on ' + date(d.date)" (click)="showDay(d.date)">Details</button> }
                </span>
              </li>
            } @empty { <li>Google Analytics did not provide daily figures.</li> }
          </ul>
          <p class="meta" [class.warn]="!external()">{{ note() }}</p>
          <p class="meta">Counted by browser or account, so one person on two devices can count twice. Google removes known bots. This is not an estimate of real people.</p>
          @if (w.limitations.length) { <p class="meta warn">Google Analytics withheld or grouped some figures in this week, so small numbers may be missing.</p> }
          @if (w.cache === 'stale') { <p class="meta warn">Google Analytics is unavailable, so these are the last saved figures.</p> }
        }
        <div class="row">
          <button type="button" class="btn-primary btn-sm" [disabled]="loading() || !week()" (click)="copyPrompt()">Copy AI Prompt</button>
          <button type="button" class="btn-ghost btn-sm" [disabled]="loading()" (click)="refresh()">{{ loading() ? 'Loading…' : 'Refresh' }}</button>
        </div>
      </section>
    } @else if (loading()) { <p class="meta" role="status">Loading your week…</p> }

    @if (week(); as w) {
      <div class="two" [class.busy]="loading()">
        <section class="panel">
          <h3>This week in short</h3>
          <dl>
            @for (f of summary(); track f.label) { <div><dt>{{ f.label }}</dt><dd>{{ f.value }}</dd></div> }
          </dl>
          @if (!offset()) {
            <p class="text">
              <strong>Next three days (estimate):</strong>
              @if (outlook(); as o) { about {{ o.low }}–{{ o.high }} users a day, {{ date(o.start) }} – {{ date(o.end) }}. }
              @else { too little traffic to estimate. }
            </p>
            @if (outlook()) { <p class="meta">The average of the last 7 days, give or take the usual daily spread over 14 days. Not a promise.</p> }
          }
        </section>
        <section class="panel">
          <h3>Three things to do</h3>
          <ol class="actions">
            @for (a of actions(); track a.title) {
              <li>
                @if (a.issue; as issue) { <button type="button" class="link" (click)="openIssue.emit(issue)">{{ a.title }}</button> }
                @else { <strong>{{ a.title }}</strong> }
                <span>{{ a.evidence }} {{ a.action }}</span>
              </li>
            } @empty { <li>There is too little data this week to suggest anything.</li> }
          </ol>
          <button type="button" class="link" (click)="openView.emit('focus')">All findings</button>
        </section>
      </div>

      @if (activity().length) {
        <h3>Learning activity</h3>
        <ga-metrics [metrics]="activity()" [compare]="!!w.previousPeriod" />
      }

      <div class="two" [class.busy]="loading()">
        <section class="panel">
          <div class="head"><h3>Popular learning pages</h3><button type="button" class="link" (click)="openView.emit('pages')">All pages</button></div>
          @if (extrasReady()) {
            <ga-table [rows]="popular()" [columns]="pageColumns" [compare]="!!w.previousPeriod" [clickable]="true" empty="No learning pages were viewed this week." (open)="openPage.emit($event.path)" />
          } @else { <p class="meta">Loading…</p> }
        </section>
        <section class="panel">
          <h3>Classes where chapters were opened</h3>
          @if (extrasReady()) {
            <ga-table [rows]="chapterPages()" [columns]="chapterColumns" [clickable]="true" empty="No chapters were opened this week." (open)="openPage.emit($event.name)" />
            <p class="meta">Google Analytics does not report which chapter was opened, only the class page it was on.</p>
          } @else { <p class="meta">Loading…</p> }
        </section>
        <section class="panel">
          <div class="head"><h3>Learning journeys</h3><button type="button" class="link" (click)="openView.emit('journeys')">Details</button></div>
          @for (j of w.data.funnels; track j.id) {
            <p class="text"><strong>{{ j.label }}:</strong> @for (s of j.steps; track s.name; let last = $last) { {{ s.name }} {{ format(s.users) }}{{ last ? '' : ' → ' }} }</p>
            @if (!j.ordered) { <p class="meta">Separate totals, so they do not show drop-off.</p> }
          } @empty { <p class="meta">Not available.</p> }
        </section>
        <section class="panel">
          <h3>Upcoming classes</h3>
          @if (classes(); as list) {
            <ul class="days">
              @for (m of list; track m.id) { <li><strong>{{ when(m) }}</strong><span>{{ m.className || m.classId }}: {{ m.chapterName || m.chapterCode }}</span></li> }
              @empty { <li>No upcoming classes are scheduled.</li> }
            </ul>
          } @else { <p class="meta">{{ classesFailed() ? "Couldn't load the schedule." : 'Loading…' }}</p> }
          @if (counts(); as c) { <p class="meta">Scheduled: {{ c.week }} this week (Mon–Sun), {{ c.month }} this month, {{ c.total }} in all.</p> }
        </section>
      </div>
    }
  `,
  styles: [GA_STYLES, `
    .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 14px; }
    .busy { opacity: 0.55; }
    ul, ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; font-size: 13px; color: var(--text-secondary); }
    .days li { display: grid; grid-template-columns: 62px 1fr; gap: 8px; }
    .days li:only-child:not(:has(strong)) { display: block; }
    strong { font-weight: 600; color: var(--text-primary); }
    .actions { padding-left: 18px; list-style: decimal; }
    .actions span { display: block; }
    dl { display: grid; gap: 6px; margin: 0; font-size: 13px; }
    dl div { display: flex; justify-content: space-between; gap: 12px; }
    dt { color: var(--text-muted); }
    dd { margin: 0; text-align: right; font-weight: 600; color: var(--text-primary); }
  `],
})
export class MyScholoComponent implements OnInit {
  private readonly api = inject(SiteAnalyticsService);
  private readonly workspace = inject(AnalyticsWorkspaceStore);
  private readonly schedule = inject(ScheduleService);

  readonly openPage = output<string>();
  readonly openIssue = output<Issue>();
  readonly openView = output<'pages' | 'journeys' | 'focus'>();
  readonly prompt = output<PromptRequest>();
  /** Null when the last load worked. */
  readonly problem = output<{ code: string; message: string } | null>();

  protected readonly maxBack = MAX_WEEKS_BACK;
  protected readonly date = shortDate;
  protected readonly format = formatValue;

  /** Weeks back from the last 7 complete days. */
  protected readonly offset = signal(0);
  protected readonly loading = signal(false);
  /** The last 7 complete days. Its dates, in the property's time zone, anchor every other week. */
  protected readonly latest = signal<OverviewReport | null>(null);
  protected readonly week = signal<OverviewReport | null>(null);
  protected readonly extrasReady = signal(false);
  private readonly extras = signal<Extras>(NO_EXTRAS);
  private readonly today = signal<OverviewReport | null>(null);
  private readonly activeNow = signal<number | null>(null);
  protected readonly details = signal<Record<string, string>>({});
  protected readonly classes = signal<Meeting[] | null>(null);
  protected readonly classesFailed = signal(false);
  protected readonly counts = signal<ScheduleCounts | null>(null);
  private requestId = 0;
  private destroyed = false;

  protected readonly period = computed(() => {
    const p = this.latest()?.period;
    const back = -7 * this.offset();
    return p ? { start: addDays(p.start, back), end: addDays(p.end, back) } : null;
  });
  protected readonly external = computed(() => isExternal(this.week()?.period.start ?? ''));
  protected readonly note = computed(() => trafficNote(this.week()?.period.start ?? ''));

  protected readonly headline = computed((): GaMetric[] => {
    const latest = this.latest()!;
    const name = (start: string, rest: string) => (isExternal(start) ? `External users ${rest}` : `Users ${rest}`);
    const today = this.today();
    return [
      { label: name(today?.period.start ?? '', 'today'), help: 'Measured so far today. Still rising, and can lag by some hours.', value: now(today?.data.totals?.activeUsers.current) },
      { label: name(latest.period.start, 'this week'), help: 'Different users in the last 7 complete days', value: now(latest.data.totals?.activeUsers.current) },
      { label: 'Returning users', help: 'Users in the last 7 complete days who had visited before, as Google Analytics counts them', value: now(returningUsers(latest)) },
      { label: 'Active now', help: 'Last 30 minutes. Covers the whole Google Analytics property.', value: now(this.activeNow()) },
    ];
  });

  protected readonly days = computed(() => { const w = this.week(); return w ? dailyLines(w.data, this.extras().chapters?.data.trend ?? null) : []; });
  protected readonly outlook = computed(() => { const l = this.latest(); return l && forecast(l); });
  protected readonly summary = computed(() => {
    const w = this.week();
    const users = w?.data.totals?.activeUsers;
    if (!w || !users) return [];
    const chapters = this.extras().events?.data.events?.find(e => e.name === 'chapter_view');
    return [
      { label: 'Different users', value: formatValue(users.current) },
      { label: 'Average a day', value: formatValue(dailyAverage(w.data)) },
      { label: 'Growth', value: growthText(users) },
      { label: 'Returning users', value: formatValue(returningUsers(w)) },
      ...(chapters?.users.current ? [{ label: 'Chapters opened per learner', value: ((chapters.count.current ?? 0) / chapters.users.current).toFixed(1) }] : []),
    ];
  });

  private readonly learning = computed(() => learningPages(this.extras().pages?.data.pages ?? null));
  protected readonly popular = computed(() => this.learning()?.slice(0, 6) ?? null);
  protected readonly chapterPages = computed(() => this.extras().chapters?.data.pages?.slice(0, 6) ?? null);
  protected readonly actions = computed(() => {
    const w = this.week();
    return w ? growthActions(mergeIssues(w.data.focus ?? [], this.workspace.data()), w, this.learning()) : [];
  });

  protected readonly activity = computed((): GaMetric[] => {
    const events = this.extras().events?.data;
    if (!events) return [];
    const metric = (label: string, name: string, help: string, downIsGood = false): GaMetric[] => {
      const value = eventCount(events, name);
      return value ? [{ label, help, value, downIsGood }] : [];
    };
    return [
      ...metric('Chapters opened', 'chapter_view', 'Times a chapter was opened on a class page'),
      ...metric('Lessons studied', 'lesson_engaged', 'Lessons played or read for at least 30 seconds'),
      ...metric('Quizzes submitted', 'quiz_submit', 'Daily quiz or puzzle answers accepted'),
      ...metric('AI tutor questions', 'ai_tutor_question', 'Questions sent to the AI tutor'),
      ...metric('Class join clicks', 'join_class_click', 'Clicks on the join button of a live class'),
      ...metric('Tutor requests', 'tutor_request', 'Requests by chat, connect or booking'),
      ...metric('Searches with no result', 'search_no_results', 'The words typed are not recorded', true),
    ];
  });

  protected readonly pageColumns: GaColumn<PageRow>[] = [
    { label: 'Page', value: r => pageName(r.path) },
    { label: 'Users', value: r => r.users, delta: true },
    { label: 'Time per user', kind: 'time', value: r => r.engagementTime },
  ];
  protected readonly chapterColumns: GaColumn<BreakdownRow>[] = [
    { label: 'Class and subject', value: r => pageName(r.name) },
    { label: 'Opened', value: r => r.count },
    { label: 'Users', value: r => r.users },
  ];

  constructor() {
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && this.latest()) void this.loadLive(); }, LIVE_POLL_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.destroyed = true;
      this.requestId++;
    });
  }

  ngOnInit(): void {
    void this.refresh(false);
    void this.loadClasses();
  }

  protected async refresh(fresh = true): Promise<void> {
    // The week goes first: if Google Analytics is not connected, nothing else needs to be asked.
    if (!(await this.load(this.offset(), fresh))) return;
    void this.loadLive();
    const today = await this.optional<OverviewReport>({ view: 'overview', range: 'today' }, fresh);
    if (today) this.today.set(today);
  }

  protected async load(offset: number, fresh = false): Promise<boolean> {
    const id = ++this.requestId;
    this.offset.set(offset);
    this.loading.set(true);
    const params = this.params();
    try {
      const report = (await this.api.load({ ...params, view: 'overview', ...(fresh ? { fresh: '1' } : {}) })) as OverviewReport;
      if (id !== this.requestId) return false;
      this.extrasReady.set(false);
      this.extras.set(NO_EXTRAS);
      this.details.set({});
      this.week.set(report);
      if (!offset) this.latest.set(report);
      this.problem.emit(null);
    } catch (e) {
      if (id !== this.requestId) return false;
      // Another week's figures under these dates would be misleading.
      this.week.set(null);
      this.problem.emit(e instanceof SiteAnalyticsError ? e : { code: 'UNKNOWN', message: "Couldn't load site analytics. Try again." });
      return false;
    } finally {
      if (id === this.requestId) this.loading.set(false);
    }
    void this.loadExtras(id, params, fresh);
    return true;
  }

  private async loadExtras(id: number, params: Record<string, string>, fresh: boolean): Promise<void> {
    const [pages, events, chapters] = await Promise.all([
      this.optional<Of<'pages'>>({ ...params, view: 'pages' }, fresh),
      this.optional<Of<'events'>>({ ...params, view: 'events' }, fresh),
      this.optional<Of<'event'>>({ ...params, view: 'event', event: 'chapter_view' }, fresh),
    ]);
    if (id !== this.requestId) return;
    this.extras.set({ pages, events, chapters });
    this.extrasReady.set(true);
  }

  private async loadLive(): Promise<void> {
    const report = await this.optional<Extract<SiteReport, { view: 'live' }>>({ view: 'live' });
    this.activeNow.set(report?.data.activeUsers ?? null);
  }

  private async loadClasses(): Promise<void> {
    const [list, counts] = await Promise.all([this.schedule.listForCurrentUser(), this.schedule.getCounts()]);
    if (list.ok && list.data) {
      this.classes.set(list.data.filter(m => sessionState(m) !== 'past').sort((a, b) => a.date.toMillis() - b.date.toMillis()).slice(0, 5));
    } else this.classesFailed.set(true);
    if (counts.ok && counts.data) this.counts.set(counts.data);
  }

  /** New and returning users are not in the daily figures, so they are loaded only for a day that is opened. */
  protected async showDay(date: string): Promise<void> {
    const id = this.requestId;
    const show = (text: string) => this.details.update(all => ({ ...all, [date]: text }));
    show('Loading…');
    const report = await this.optional<OverviewReport>({ view: 'overview', range: 'custom', start: date, end: date, compare: '0' });
    if (id !== this.requestId) return;
    const totals = report?.data.totals;
    if (!report || !totals) return show('Details are not available right now.');
    const source = report.data.channels?.find(c => c.sessions.current)?.name;
    show(`Returning users: ${formatValue(returningUsers(report))}. Engaged sessions: ${formatValue(totals.engagementRate.current, 'rate')}. Time per user: ${formatValue(totals.engagementTime.current, 'time')}.`
      + (source ? ` Largest source: ${source}.` : ''));
  }

  protected copyPrompt(): void {
    const report = this.week()!;
    const outlook = this.offset() ? null : this.outlook();
    this.prompt.emit({
      mode: 'weekly', params: this.params(), report,
      weekly: {
        days: this.days().map(d => `${d.date}: ${d.text}`), averageDailyUsers: dailyAverage(report.data), returningUsers: returningUsers(report),
        forecast: outlook ? `Estimate only: ${outlook.low} to ${outlook.high} users a day, ${outlook.start} to ${outlook.end}` : 'none',
        trafficQuality: this.note(),
      },
    });
  }

  protected when(m: Meeting): string {
    return `${toISTDateLabel(m.date).replace(/^\w+, | \d{4}$/g, '')}, ${toISTTime12Str(m.date)}`;
  }

  private params(): Record<string, string> {
    const p = this.period();
    return this.offset() && p ? { range: 'custom', start: p.start, end: p.end } : { range: '7d' };
  }

  /** A report the tab can do without. */
  private async optional<T extends SiteReport>(params: Record<string, string>, fresh = false): Promise<T | null> {
    if (this.destroyed) return null;
    try {
      return (await this.api.load({ ...params, ...(fresh ? { fresh: '1' } : {}) })) as T;
    } catch {
      return null;
    }
  }
}
