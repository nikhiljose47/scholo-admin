import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AnalyticsWorkspaceStore } from './analytics-workspace.store';
import { GA_STYLES } from './ga-shared.styles';

/** The most pages content-api checks in one request. */
const BATCH = 12;

/** Opens known public pages from the server and reports the ones that do not answer properly. Works without any visitors. */
@Component({
  selector: 'ga-site-check',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <div class="head">
        <h3>Site check</h3>
        <button type="button" class="btn-secondary btn-sm" [disabled]="!store.data() || !!store.busy()" (click)="run()">{{ store.busy() === 'health' ? 'Checking…' : 'Check public pages' }}</button>
      </div>
      <p class="meta">Opens public pages and looks for a title and main heading. It changes nothing and is not counted as a visit.</p>
      @if (results().length) {
        <div class="row">
          <p class="text">{{ passed() }} of {{ results().length }} pages passed.</p>
          <button type="button" class="link" [attr.aria-expanded]="all()" (click)="all.set(!all())">{{ all() ? 'Show fewer' : 'Show all' }}</button>
        </div>
        @if (shown().length) {
        <div class="scroll">
          <table>
            <thead><tr><th>Page</th><th>Result</th><th>Server response</th><th>Checked</th></tr></thead>
            <tbody>
              @for (r of shown(); track r.path) {
                <tr>
                  <td>{{ r.path }} @if (r.details) { <span class="meta">{{ r.details }}</span> }</td>
                  <td><span class="badge" [class]="r.ok ? 'badge-success' : 'badge-danger'">{{ r.ok ? 'Passed' : 'Failed' }}</span></td>
                  <td>{{ r.ms }} ms</td>
                  <td>{{ r.time }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        }
      } @else if (store.data()) { <p class="text">Not run yet.</p> }
    </section>
  `,
  styles: [GA_STYLES, `td:first-child { white-space: normal; } td .meta { display: block; }`],
})
export class GaSiteCheckComponent {
  protected readonly store = inject(AnalyticsWorkspaceStore);
  protected readonly results = computed(() => [...(this.store.data()?.health ?? [])].sort((a, b) => Number(a.ok) - Number(b.ok)).map(r => ({
    path: r.path, ok: r.ok, ms: r.ms, details: [...r.problems, ...r.notes].join('. '),
    time: new Date(r.checkedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
  })));
  protected readonly all = signal(false);
  /** Problems and remarks first: a long list of passes is noise. */
  protected readonly shown = computed(() => (this.all() ? this.results() : this.results().filter(r => r.details)));
  protected readonly passed = computed(() => this.results().filter(r => r.ok).length);

  protected async run(): Promise<void> {
    const paths = this.store.data()?.checkable ?? [];
    for (let i = 0; i < paths.length; i += BATCH) {
      if (!(await this.store.checkSite(paths.slice(i, i + BATCH)))) return;
    }
  }
}
