import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import {
  buildPrompt, BuiltPrompt, PROMPT_MODES, PROMPT_SECTIONS, PromptDepth, PromptMode, PromptSection, PromptSource,
} from './analytics-prompt';
import { AnalyticsWorkspaceStore, clearedIssues, mergeIssues } from './analytics-workspace.store';
import { GA_STYLES } from './ga-shared.styles';
import { ChangeReport, HistoricalReport, Issue, SiteReport } from './site-analytics.models';
import { SiteAnalyticsService } from './site-analytics.service';
import { WeeklyEvidence } from './weekly-report';

export interface PromptRequest {
  mode: PromptMode;
  /** The filters in use, without a view: extra reports are loaded with exactly these. */
  params: Record<string, string>;
  /** The report on screen, reused as it is. */
  report: SiteReport | null;
  issue?: Issue;
  change?: ChangeReport;
  weekly?: WeeklyEvidence;
}
type Reports = Pick<PromptSource, 'overview' | 'page' | 'event' | 'pages' | 'events' | 'journeys'>;
type Wanted = [view: keyof Reports, extra: Record<string, string>];
const NONE: Reports = { overview: null, page: null, event: null, pages: null, events: null, journeys: null };

/** Preview of the prompt, with its options. Nothing is sent anywhere: the owner copies or downloads it. */
@Component({
  selector: 'ga-prompt-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="prompt-title" (close)="request.set(null)">
      @if (request()) {
        <div class="head">
          <h3 id="prompt-title">Copy AI Prompt</h3>
          <button type="button" class="btn-ghost btn-sm" (click)="dialog.close()">Close</button>
        </div>
        <p class="meta">Paste this into the AI assistant or coding agent of your choice. Nothing is sent automatically.</p>
        <div class="row">
          <select class="select" aria-label="Kind of analysis" (change)="mode.set($any($event.target).value); copied.set('')">
            @for (m of modes(); track m.id) { <option [value]="m.id" [selected]="m.id === mode()">{{ m.label }}</option> }
          </select>
          <select class="select" aria-label="Amount of evidence" (change)="setDepth($any($event.target).value)">
            <option value="essential">Essential evidence</option>
            <option value="deep" [selected]="depth() === 'deep'">Deep, with more rows</option>
          </select>
        </div>
        <fieldset>
          <legend class="visually-hidden">Include</legend>
          @for (s of allSections; track s.id) {
            <label><input type="checkbox" [checked]="sections().has(s.id)" (change)="toggle(s.id)" /> {{ s.label }}</label>
          }
        </fieldset>
        @if (loading()) {
          <p class="text" role="status">Gathering the figures…</p>
        } @else if (problem()) {
          <p class="alert" role="alert">{{ problem() }}</p>
        } @else if (built(); as b) {
          <textarea #preview class="input" readonly rows="14" aria-label="Prompt preview" [value]="b.text"></textarea>
          <p class="meta">
            {{ kb() }} KB. Contains aggregate business analytics, so review it before sharing it with an outside service.
            @if (b.omitted.length) { Left out: {{ b.omitted.join('; ') }}. }
          </p>
          <div class="row">
            <button type="button" class="btn-primary" (click)="copy(b.text, 'Prompt copied')">Copy prompt</button>
            <button type="button" class="btn-secondary" (click)="download(b.text)">Download .md</button>
            <button type="button" class="btn-ghost" (click)="copy(b.data, 'Data copied')">Copy data only</button>
            <span class="text" role="status">{{ copied() }}</span>
          </div>
        }
      }
    </dialog>
  `,
  styles: [GA_STYLES, `
    :host { display: contents; }
    dialog {
      width: min(820px, calc(100vw - 24px)); max-width: none; max-height: calc(100dvh - 24px); margin: auto; padding: 18px 20px; box-sizing: border-box;
      overflow-y: auto; color: var(--text-primary); background: var(--surface-overlay);
      border: 1px solid var(--border-default); border-radius: var(--r-2xl); box-shadow: var(--shadow-xl);
    }
    dialog[open] { display: grid; gap: 12px; }
    dialog > * { min-width: 0; }
    dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
    fieldset { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0; padding: 0; border: 0; font-size: 13px; color: var(--text-secondary); }
    label { display: inline-flex; align-items: center; gap: 6px; }
    textarea.input { width: 100%; box-sizing: border-box; font-family: ui-monospace, Consolas, monospace; font-size: 12px; line-height: 1.5; }
  `],
})
export class AnalyticsPromptDialogComponent {
  private readonly api = inject(SiteAnalyticsService);
  private readonly store = inject(AnalyticsWorkspaceStore);
  private readonly document = inject(DOCUMENT);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly preview = viewChild<ElementRef<HTMLTextAreaElement>>('preview');

  protected readonly allSections = PROMPT_SECTIONS;
  protected readonly request = signal<PromptRequest | null>(null);
  protected readonly mode = signal<PromptMode>('full');
  protected readonly depth = signal<PromptDepth>('essential');
  protected readonly sections = signal<ReadonlySet<PromptSection>>(new Set());
  protected readonly loading = signal(false);
  protected readonly copied = signal('');
  private readonly reports = signal<Reports>(NONE);
  private readonly failed = signal<string[]>([]);
  private loadId = 0;

  protected readonly modes = computed(() => PROMPT_MODES.filter(({ id }) =>
    id === 'page' ? !!this.reports().page : id === 'event' ? !!this.reports().event : id === 'change' ? !!this.request()?.change : id === 'weekly' ? !!this.request()?.weekly : true));

  private readonly result = computed((): { built: BuiltPrompt | null; problem: string } => {
    const request = this.request();
    if (!request || this.loading()) return { built: null, problem: '' };
    const reports = this.reports();
    const workspace = this.store.data();
    if (!Object.values(reports).some(Boolean) && !request.change && !workspace?.health.length) {
      return { built: null, problem: 'There are no figures to analyse yet. Connect Google Analytics or run a site check first.' };
    }
    const issues = mergeIssues(reports.overview?.data.focus ?? [], workspace);
    const source: PromptSource = {
      ...reports, workspace, issues, cleared: reports.overview ? clearedIssues(issues, workspace) : [],
      change: this.mode() === 'change' ? request.change ?? null : null,
      weekly: this.mode() === 'weekly' ? request.weekly ?? null : null,
      selected: issues.find(i => i.id === request.issue?.id) ?? request.issue ?? null,
      filters: { device: request.params['device'] ?? '', channel: request.params['channel'] ?? '' }, failed: this.failed(),
    };
    try {
      return { built: buildPrompt(source, { mode: this.mode(), depth: this.depth(), sections: this.sections() }), problem: '' };
    } catch (e) {
      return { built: null, problem: e instanceof Error ? e.message : 'The prompt could not be created.' };
    }
  });
  protected readonly built = computed(() => this.result().built);
  protected readonly problem = computed(() => this.result().problem);
  protected readonly kb = computed(() => ((this.built()?.bytes ?? 0) / 1000).toFixed(1));

  open(request: PromptRequest): void {
    this.request.set(request);
    this.depth.set('essential');
    // Notes stay private until the owner chooses to include them.
    this.sections.set(new Set(PROMPT_SECTIONS.map(s => s.id).filter(id => id !== 'notes')));
    this.copied.set('');
    const { report } = request;
    this.reports.set({ ...NONE, ...(report && report.view in NONE ? { [report.view]: report } : {}) });
    this.mode.set(request.mode);
    this.dialog().nativeElement.showModal();
    void this.gather();
  }

  protected setDepth(depth: PromptDepth): void {
    this.depth.set(depth);
    this.copied.set('');
    void this.gather();
  }

  protected toggle(id: PromptSection): void {
    const next = new Set(this.sections());
    if (!next.delete(id)) next.add(id);
    this.sections.set(next);
    this.copied.set('');
  }

  /** Loads only what is missing: the overview, the recommendation's page or event, and at most three more for a deep prompt. */
  private async gather(): Promise<void> {
    const id = ++this.loadId;
    const { params, issue } = this.request()!;
    const wanted: Wanted[] = [['overview', {}]];
    if (issue?.link.path) wanted.push(['page', { path: issue.link.path }]);
    if (issue?.link.event) wanted.push(['event', { event: issue.link.event }]);
    if (this.depth() === 'deep') wanted.push(['pages', {}], ['events', {}], ['journeys', {}]);
    const missing = wanted.filter(([view]) => !this.reports()[view]);
    this.failed.set([]);
    this.loading.set(true);
    const loaded = await Promise.allSettled(missing.map(([view, extra]) => this.api.load({ ...params, view, ...extra }) as Promise<HistoricalReport>));
    if (id !== this.loadId) return;
    loaded.forEach((r, i) => {
      const [view] = missing[i];
      if (r.status === 'fulfilled') this.reports.update(all => ({ ...all, [view]: r.value }));
      else this.failed.update(all => [...all, view]);
    });
    this.loading.set(false);
  }

  protected async copy(text: string, done: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(done);
    } catch {
      this.preview()?.nativeElement.select();
      this.copied.set('Your browser blocked copying. The prompt is selected: copy it yourself, or download it.');
    }
  }

  protected download(text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = `scholo-analytics-${this.mode()}-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
