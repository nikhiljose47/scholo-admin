import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { GA_STYLES } from './ga-shared.styles';
import { formatValue, shortDate } from './site-analytics.format';
import { JourneysData } from './site-analytics.models';

/** Step-by-step journeys, and how many new visitors come back. */
@Component({
  selector: 'ga-journeys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (f of funnels(); track f.id) {
      <section class="panel">
        <h3>{{ f.label }}</h3>
        <p class="meta">
          {{ f.ordered ? 'People who did these steps in this order.' : 'Google Analytics could not provide this as a journey. These are separate totals, so they do not show drop-off.' }}
        </p>
        <ol>
          @for (s of f.steps; track s.name) {
            <li>
              <span>{{ s.name }}</span>
              <span class="bar"><i [style.width.%]="s.width"></i></span>
              <span class="num">{{ s.users }}</span>
              <span class="meta">{{ s.share }}</span>
            </li>
          }
        </ol>
      </section>
    }
    <section class="panel">
      <h3>Do new visitors come back?</h3>
      @if (retention(); as weeks) {
        <p class="meta">People by the week of their first visit, and how many were active in later weeks. Always the last five full weeks, whatever dates are chosen above.</p>
        <div class="scroll">
          <table>
            <thead><tr><th>First visit, week from</th><th>That week</th><th>1 week later</th><th>2 weeks</th><th>3 weeks</th><th>4 weeks</th></tr></thead>
            <tbody>@for (w of weeks; track w.week) { <tr><td>{{ w.week }}</td>@for (c of w.cells; track $index) { <td>{{ c }}</td> }</tr> }</tbody>
          </table>
        </div>
      } @else { <p class="text">Google Analytics did not provide this report.</p> }
    </section>
  `,
  styles: [GA_STYLES, `
    ol { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
    li { display: grid; grid-template-columns: minmax(110px, 200px) 1fr 48px 92px; align-items: center; gap: 10px; color: var(--text-secondary); }
    .bar { height: 12px; }
    .bar i { display: block; height: 100%; border-radius: 0 4px 4px 0; background: var(--border-focus); }
    .num { text-align: right; font-weight: 600; color: var(--text-primary); }
    @media (max-width: 560px) { li { grid-template-columns: 1fr 40px 84px; } .bar { grid-column: 1 / -1; grid-row: 2; } }
  `],
})
export class GaJourneysComponent {
  readonly data = input.required<JourneysData>();

  protected readonly funnels = computed(() => this.data().funnels.map(f => {
    const max = Math.max(1, ...f.steps.map(s => s.users ?? 0));
    return {
      ...f,
      steps: f.steps.map((s, i) => {
        const before = i ? f.steps[i - 1].users : null;
        return {
          name: s.name, users: formatValue(s.users), width: ((s.users ?? 0) / max) * 100,
          share: f.ordered && before && s.users !== null ? `${Math.round((s.users / before) * 100)}% went on` : '',
        };
      }),
    };
  }));

  protected readonly retention = computed(() => this.data().retention?.map(r => ({
    week: shortDate(r.week),
    cells: r.users.map((n, i) => (n === null ? '–' : i && r.users[0] ? `${n} (${Math.round((n / r.users[0]) * 100)}%)` : String(n))),
  })) ?? null);
}
