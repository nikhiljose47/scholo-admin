import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AnalyticsWorkspaceStore } from './analytics-workspace.store';
import { GaMetric, GaMetricsComponent } from './ga-metrics.component';
import { GA_STYLES } from './ga-shared.styles';
import { isFailureEvent, shortDate } from './site-analytics.format';
import { ChangeReport, Issue, NewChange, SiteChange, Verdict } from './site-analytics.models';
import { SiteAnalyticsService } from './site-analytics.service';

const METRICS: Record<string, string> = {
  users: 'Active users', views: 'Views', sessions: 'Sessions', engagementRate: 'Engagement rate', keyEvents: 'Key events',
};
const VERDICTS: Record<Verdict, [label: string, badge: string]> = {
  improved: ['Improved', 'badge-success'], declined: ['Declined', 'badge-danger'], inconclusive: ['Inconclusive', 'badge-neutral'], awaiting: ['Too early to say', 'badge-info'],
};
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const blank = (): NewChange => ({ title: '', notes: '', date: today(), path: null, metric: 'users', expected: 'up', window: 7, issueId: null });

/** A sensible measure for a recommendation: failures should go down, everything else up. */
function measureFor({ id, link }: Issue): Pick<NewChange, 'metric' | 'expected'> {
  const event = id === 'ui-errors' ? 'ui_error' : link.event;
  if (event) return { metric: `event:${event}`, expected: isFailureEvent(event) ? 'down' : 'up' };
  return { metric: /^(landing-weak|mobile-gap|channel-weak)/.test(id) ? 'engagementRate' : 'users', expected: 'up' };
}

/** The owner's list of website changes, and what happened before and after each. */
@Component({
  selector: 'ga-changes',
  standalone: true,
  imports: [GaMetricsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (draft(); as d) {
      <form class="panel" (submit)="$event.preventDefault(); save()">
        <h3>Register a website change</h3>
        <div class="grid">
          <label class="wide">What changed<input class="input" required maxlength="160" [value]="d.title" (input)="set('title', $event)" /></label>
          <label>Release date<input class="input" type="date" required [max]="latest" [value]="d.date" (input)="set('date', $event)" /></label>
          <label>Page (empty for the whole site)<input class="input" placeholder="/tv" maxlength="300" [value]="d.path ?? ''" (input)="set('path', $event)" /></label>
          <label>Measure
            <select class="select" (change)="set('metric', $event)">
              @for (m of metricOptions; track m[0]) { <option [value]="m[0]" [selected]="m[0] === d.metric">{{ m[1] }}</option> }
              @for (e of events(); track e) { <option [value]="'event:' + e" [selected]="'event:' + e === d.metric">Event: {{ e }}</option> }
            </select>
          </label>
          <label>It should
            <select class="select" (change)="set('expected', $event)"><option value="up">Go up</option><option value="down" [selected]="d.expected === 'down'">Go down</option></select>
          </label>
          <label>Compare
            <select class="select" (change)="setWindow($event)"><option value="7">7 days each side</option><option value="14">14 days each side</option><option value="28">28 days each side</option></select>
          </label>
          <label class="wide">Notes<textarea class="input" rows="2" maxlength="1000" [value]="d.notes" (input)="set('notes', $event)"></textarea></label>
        </div>
        <div class="row">
          <button type="submit" class="btn-primary" [disabled]="!!store.busy()">{{ store.busy() === 'change' ? 'Saving…' : 'Save change' }}</button>
          <button type="button" class="btn-ghost" (click)="draft.set(null)">Cancel</button>
        </div>
      </form>
    } @else {
      <div class="head">
        <p class="meta">Register each release to see whether the numbers moved. This shows what happened next, not proof of the cause.</p>
        <button type="button" class="btn-secondary btn-sm" [disabled]="!store.data()" (click)="draft.set(blank())">Register a change</button>
      </div>
    }
    @for (c of store.data()?.changes ?? []; track c.id) {
      <section class="panel">
        <div class="head">
          <h3>{{ c.title }}</h3>
          <div class="row">
            <button type="button" class="btn-secondary btn-sm" [disabled]="loading() === c.id" (click)="compare(c)">{{ loading() === c.id ? 'Comparing…' : 'Compare before and after' }}</button>
            <button type="button" class="btn-ghost btn-sm" [disabled]="!!store.busy()" (click)="store.editChange(c.id, { archived: true })">Remove</button>
          </div>
        </div>
        <p class="meta">Released {{ date(c.date) }}, {{ c.path ?? 'whole site' }}. {{ label(c.metric) }} should go {{ c.expected }} within {{ c.window }} days.</p>
        @if (c.notes) { <p class="text">{{ c.notes }}</p> }
        <label class="check"><input type="checkbox" [checked]="c.fixConfirmed" [disabled]="!!store.busy()" (change)="store.editChange(c.id, { fixConfirmed: !c.fixConfirmed })" /> I tested it and it works as intended</label>
        @if (errors()[c.id]; as e) { <p class="alert" role="alert">{{ e }}</p> }
        @if (reports()[c.id]; as r) {
          <div class="row">
            <span class="badge" [class]="verdicts[r.data?.verdict ?? 'awaiting'][1]">{{ verdicts[r.data?.verdict ?? 'awaiting'][0] }}</span>
            <span class="text">{{ r.data?.reason ?? 'No full day has passed since the release.' }}</span>
          </div>
          @if (r.data; as d) {
            <p class="meta">{{ date(r.period!.start) }} – {{ date(r.period!.end) }}, compared with {{ date(r.previousPeriod!.start) }} – {{ date(r.previousPeriod!.end) }}. The release day is left out.</p>
            <ga-metrics [metrics]="metrics(r)" [compare]="true" />
            @for (w of d.warnings; track w) { <p class="meta warn">{{ w }}</p> }
          }
          <div class="row"><button type="button" class="btn-secondary btn-sm" (click)="copy.emit(r)">Copy AI Prompt</button></div>
        }
      </section>
    } @empty {
      @if (store.data()) { <p class="text">No changes registered yet.</p> }
    }
  `,
  styles: [GA_STYLES, `
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
    .grid label { display: grid; gap: 4px; min-width: 0; font-size: 12px; color: var(--text-muted); }
    .grid .input, .grid .select { width: 100%; min-width: 0; box-sizing: border-box; }
    .grid .wide { grid-column: 1 / -1; }
    .check { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary); }
  `],
})
export class GaChangesComponent {
  private readonly api = inject(SiteAnalyticsService);
  protected readonly store = inject(AnalyticsWorkspaceStore);

  /** Event names that can be chosen as the measure. */
  readonly events = input<string[]>([]);
  /** A recommendation to register a change for: the form opens filled in. */
  readonly issue = input<Issue | null>(null);
  readonly copy = output<ChangeReport>();

  protected readonly draft = signal<NewChange | null>(null);
  protected readonly loading = signal('');
  protected readonly reports = signal<Record<string, ChangeReport>>({});
  protected readonly errors = signal<Record<string, string>>({});

  protected readonly metricOptions = Object.entries(METRICS);
  protected readonly verdicts = VERDICTS;
  protected readonly blank = blank;
  protected readonly date = shortDate;
  protected readonly latest = today();

  constructor() {
    effect(() => {
      const issue = this.issue();
      if (!issue || untracked(this.draft)) return;
      this.draft.set({
        ...blank(), title: issue.title.slice(0, 160), path: issue.link.path ?? null, issueId: issue.id,
        ...measureFor(issue),
      });
    });
  }

  protected set(field: 'title' | 'notes' | 'date' | 'path' | 'metric' | 'expected', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update(d => d && { ...d, [field]: field === 'path' ? value.trim() || null : value });
  }

  protected setWindow(event: Event): void {
    this.draft.update(d => d && { ...d, window: Number((event.target as HTMLSelectElement).value) as NewChange['window'] });
  }

  protected async save(): Promise<void> {
    if (await this.store.addChange(this.draft()!)) this.draft.set(null);
  }

  protected async compare({ id }: SiteChange): Promise<void> {
    this.loading.set(id);
    this.errors.update(e => ({ ...e, [id]: '' }));
    try {
      const report = await this.api.change(id);
      this.reports.update(r => ({ ...r, [id]: report }));
    } catch (e) {
      this.errors.update(all => ({ ...all, [id]: e instanceof Error ? e.message : "Couldn't compare the periods." }));
    } finally {
      this.loading.set('');
    }
  }

  protected label(metric: string): string {
    return METRICS[metric] ?? (metric === 'engagementTime' ? 'Time per user' : metric.replace('event:', 'Event '));
  }

  protected metrics(report: ChangeReport): GaMetric[] {
    return Object.entries(report.data!.metrics).flatMap(([id, value]): GaMetric[] => value ? [{
      label: this.label(id), help: id === report.change.metric ? 'The measure you chose' : 'For context', value,
      downIsGood: id === report.change.metric && report.change.expected === 'down',
      kind: id === 'engagementRate' ? 'rate' : id === 'engagementTime' ? 'time' : 'count',
    }] : []);
  }
}
