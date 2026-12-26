import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { GA_STYLES } from './ga-shared.styles';
import { TechnicalSummary, Vital } from './site-analytics.models';

const VITALS: Record<Vital, string> = { LCP: 'Main content shown (LCP)', INP: 'Response to taps (INP)', CLS: 'Layout stability (CLS)' };
const RATING = { good: ['Good', 'badge-success'], 'needs-improvement': ['Needs improvement', 'badge-warning'], poor: ['Poor', 'badge-danger'] } as const;

/** Errors, API failures, searches and page speed, as measured in visitors' browsers. */
@Component({
  selector: 'ga-technical',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!total()?.received) {
      <p class="text">No error or speed measurements arrived in this period, so site health is unknown, not good. They start once the public site version that sends them is live.</p>
    } @else {
      <dl>
        @for (f of facts(); track f.label) { <div [title]="f.help"><dt>{{ f.label }}</dt><dd>{{ f.value }}</dd></div> }
      </dl>
      <div class="scroll">
        <table>
          <thead><tr><th>Page speed in real visits</th><th>Good</th><th>Middling</th><th>Poor</th><th>Rating</th></tr></thead>
          <tbody>
            @for (v of total()!.vitals; track v.metric) {
              <tr>
                <td>{{ vitals[v.metric] }}</td><td>{{ v.good }}</td><td>{{ v.mid }}</td><td>{{ v.poor }}</td>
                <td>@if (v.p75) { <span class="badge" [class]="rating[v.p75][1]">{{ rating[v.p75][0] }}</span> } @else { Too few }</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="meta">The rating is the level that at least 75% of visits reach, as Google defines it, and needs 20 measurements. Only the first page of a visit is measured.</p>
      @if (rows().length) {
        <div class="scroll">
          <table>
            <thead><tr><th>{{ scope() }}</th><th>Script errors</th><th>API failures</th><th>Not found</th><th>Lowest speed rating</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.name) {
                <tr>
                  <td>{{ r.name }}</td><td>{{ r.errors }}</td><td>{{ r.api }}</td><td>{{ r.notFound }}</td>
                  <td>@if (r.worst; as w) { <span class="badge" [class]="rating[w][1]">{{ rating[w][0] }}</span> } @else { Too few }</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
  styles: [GA_STYLES, `
    :host { gap: 10px; }
    dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin: 0; }
    dt { font-size: 12px; color: var(--text-muted); }
    dd { margin: 0; font-size: 15px; font-weight: 600; color: var(--text-primary); }
  `],
})
export class GaTechnicalComponent {
  readonly total = input.required<TechnicalSummary | null>();
  readonly parts = input<TechnicalSummary[]>([]);
  readonly scope = input('Page');

  protected readonly vitals = VITALS;
  protected readonly rating = RATING;

  protected readonly facts = computed(() => {
    const t = this.total()!;
    const failed = t.apiFailures.server + t.apiFailures.network;
    return [
      { label: 'Script errors', help: 'Errors in the page code. At most five are counted per page load.', value: String(t.uiErrors) },
      { label: 'Failed file loads', help: 'Parts of the site that could not be loaded', value: String(t.chunkErrors) },
      { label: 'API failures', help: 'Server and network failures, out of all measured requests', value: t.apiRequests === null ? `${failed}, total unknown` : `${failed} of ${t.apiRequests}` },
      { label: 'Refused requests', help: 'API answers with a 4xx status. Some are normal, such as when signed out.', value: String(t.apiFailures.client) },
      { label: 'Not-found pages', help: 'Times the not-found page was shown', value: String(t.notFound) },
      { label: 'Searches without results', help: 'What people typed is never recorded', value: `${t.emptySearches} of ${t.searches}` },
    ];
  });

  protected readonly rows = computed(() => this.parts().map(p => ({
    name: p.name, errors: p.uiErrors + p.chunkErrors, api: p.apiFailures.server + p.apiFailures.network, notFound: p.notFound,
    worst: (['poor', 'needs-improvement', 'good'] as const).find(level => p.vitals.some(v => v.p75 === level)) ?? null,
  })));
}
