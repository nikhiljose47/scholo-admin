import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { AnalyticsWorkspaceStore } from './analytics-workspace.store';
import { GA_STYLES } from './ga-shared.styles';
import { Category, Issue, IssueStatus, Priority, STATUSES } from './site-analytics.models';

const CATEGORY_LABELS: Record<Category, string> = { fix: 'Fix', investigate: 'Investigate', grow: 'Grow', measure: 'Measure', monitor: 'Monitor' };
const PRIORITY_BADGE: Record<Priority, string> = { P0: 'badge-danger', P1: 'badge-danger', P2: 'badge-warning', P3: 'badge-neutral' };

/** The ranked queue of recommendations, with evidence, status, notes and a prompt button on each. */
@Component({
  selector: 'ga-issues',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!compact()) {
      <div class="row">
        <select class="select" aria-label="Kind of work" (change)="category.set($any($event.target).value)">
          <option value="">All kinds of work</option>
          @for (c of categories(); track c) { <option [value]="c">{{ labels[c] }}</option> }
        </select>
        <select class="select" aria-label="Status" (change)="status.set($any($event.target).value)">
          <option value="open">Not dismissed</option>
          @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
        </select>
        <span class="meta">{{ shown().length }} of {{ issues().length }}</span>
      </div>
    }
    <ol class="list">
      @for (issue of shown(); track issue.id) {
        <li [class.panel]="!compact()">
          <div class="row">
            <span class="badge" [class]="badge[issue.priority]" [title]="issue.rulePriority ? 'You changed this from ' + issue.rulePriority : ''">{{ issue.priority }}</span>
            <span class="badge badge-neutral">{{ labels[issue.category] }}</span>
            <button type="button" class="link title" (click)="open.emit(issue)">{{ issue.title }}</button>
          </div>
          <p class="text">{{ issue.evidence }}</p>
          @if (compact()) {
            <p class="text">{{ issue.action }}</p>
          } @else {
            <p class="meta">Impact: {{ issue.impact }}. Confidence: {{ issue.confidence }}. Sample: {{ issue.sample }}. Source: {{ issue.source }}.</p>
            @if (issue.stillDetected) { <p class="meta warn">Marked {{ issue.status.toLowerCase() }}, but still detected. The period may include days before the fix.</p> }
            <p class="text"><strong>Next step:</strong> {{ issue.action }}</p>
            <details>
              <summary>How to investigate and verify</summary>
              @if (issue.hypotheses.length) {
                <h4>Possible causes, not confirmed</h4>
                <ul>@for (h of issue.hypotheses; track h) { <li>{{ h }}</li> }</ul>
              }
              <h4>Steps</h4>
              <ol class="steps">@for (s of issue.steps; track s) { <li>{{ s }}</li> }</ol>
              <h4>It worked if</h4>
              <p class="text">{{ issue.verification }}</p>
              <p class="meta">Rule: {{ issue.rule }}.</p>
            </details>
          }
          <div class="row">
            @if (!compact()) {
              <select class="select small" [attr.aria-label]="'Status of ' + issue.title" [disabled]="locked()" (change)="setStatus(issue, $event)">
                @for (s of statuses; track s) { <option [value]="s" [selected]="s === issue.status">{{ s }}</option> }
              </select>
              <select class="select small" [attr.aria-label]="'Priority of ' + issue.title" [disabled]="locked()" (change)="setPriority(issue, $event)">
                @for (p of priorities; track p) { <option [value]="p" [selected]="p === issue.priority">{{ p }}</option> }
              </select>
              <button type="button" class="btn-ghost btn-sm" [disabled]="locked()" (click)="edit(issue)">{{ issue.note ? 'Edit note' : 'Add note' }}</button>
              <button type="button" class="btn-ghost btn-sm" [disabled]="locked()" (click)="release.emit(issue)">Register a change</button>
            } @else if (issue.status !== 'New') {
              <span class="badge badge-info">{{ issue.status }}</span>
            }
            <button type="button" class="btn-secondary btn-sm" [attr.aria-label]="'Copy AI Prompt for ' + issue.title" (click)="copy.emit(issue)">Copy AI Prompt</button>
          </div>
          @if (!compact()) {
            @if (editing() === issue.id) {
              <textarea class="input" rows="3" maxlength="1000" aria-label="Note" [value]="draft()" (input)="draft.set($any($event.target).value)"></textarea>
              <div class="row">
                <button type="button" class="btn-primary btn-sm" [disabled]="locked()" (click)="saveNote(issue)">Save note</button>
                <button type="button" class="btn-ghost btn-sm" (click)="editing.set('')">Cancel</button>
              </div>
            } @else if (issue.note) { <p class="text"><strong>Note:</strong> {{ issue.note }}</p> }
          }
        </li>
      } @empty {
        <li class="meta">{{ issues().length ? 'Nothing matches these filters.' : 'Nothing crossed the thresholds in this period. Try a longer range.' }}</li>
      }
    </ol>
  `,
  styles: [GA_STYLES, `
    ol, ul { margin: 0; padding: 0; list-style: none; }
    .list { display: grid; gap: 14px; }
    .list > li { display: grid; gap: 6px; min-width: 0; }
    .title { flex: 1 1 200px; font-weight: 600; }
    .small { height: var(--ctrl-sm); font-size: 12px; }
    summary { font-size: 13px; color: var(--text-link); cursor: pointer; }
    details h4 { margin-top: 8px; }
    details ul, .steps { display: grid; gap: 2px; padding-left: 20px; list-style: disc; font-size: 13px; color: var(--text-secondary); }
    .steps { list-style: decimal; }
  `],
})
export class GaIssuesComponent {
  private readonly store = inject(AnalyticsWorkspaceStore);

  readonly issues = input.required<Issue[]>();
  /** Short form for the overview: no filters or editing. */
  readonly compact = input(false);
  readonly open = output<Issue>();
  readonly copy = output<Issue>();
  readonly release = output<Issue>();

  protected readonly statuses = STATUSES;
  protected readonly priorities: Priority[] = ['P0', 'P1', 'P2', 'P3'];
  protected readonly labels = CATEGORY_LABELS;
  protected readonly badge = PRIORITY_BADGE;
  protected readonly category = signal('');
  protected readonly status = signal('open');
  protected readonly editing = signal('');
  protected readonly draft = signal('');
  protected readonly locked = computed(() => !this.store.data() || !!this.store.busy());

  protected readonly categories = computed(() => [...new Set(this.issues().map(i => i.category))]);
  protected readonly shown = computed(() => {
    if (this.compact()) return this.issues();
    const [category, status] = [this.category(), this.status()];
    return this.issues().filter(i => (!category || i.category === category) && (status === 'open' ? i.status !== 'Dismissed' : i.status === status));
  });

  /** A refused save puts the old choice back. */
  protected async setStatus(issue: Issue, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    if (!(await this.store.saveIssue(issue, { status: select.value as IssueStatus }))) select.value = issue.status;
  }

  protected async setPriority(issue: Issue, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const chosen = select.value as Priority;
    const byRule = issue.rulePriority ?? issue.priority;
    if (!(await this.store.saveIssue(issue, { priority: chosen === byRule ? null : chosen }))) select.value = issue.priority;
  }

  protected edit(issue: Issue): void {
    this.draft.set(issue.note);
    this.editing.set(issue.id);
  }

  protected async saveNote(issue: Issue): Promise<void> {
    if (await this.store.saveIssue(issue, { note: this.draft().trim() })) this.editing.set('');
  }
}
