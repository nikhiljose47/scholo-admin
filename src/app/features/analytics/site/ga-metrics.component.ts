import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Pair } from './site-analytics.models';
import { formatDelta, formatValue, ValueKind } from './site-analytics.format';

export interface GaMetric { label: string; help: string; value: Pair; kind?: ValueKind; downIsGood?: boolean }

/** A compact strip of headline numbers. */
@Component({
  selector: 'ga-metrics',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (item of items(); track item.label) {
      <div [title]="item.help">
        <span class="label">{{ item.label }}</span>
        <span class="value">{{ item.text }}</span>
        @if (item.delta; as d) { <span class="delta" [class]="d.tone" [title]="d.detail">{{ d.text }}</span> }
      </div>
    }
  `,
  styles: [`
    :host {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 1px; overflow: hidden;
      background: var(--surface-primary); border: 1px solid var(--border-default); border-radius: var(--r-xl);
    }
    div { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; box-shadow: 0 0 0 1px var(--border-default); }
    .label { font-size: 12px; color: var(--text-muted); }
    .value { font-size: 20px; font-weight: 600; line-height: 1.3; color: var(--text-primary); }
    .delta { font-size: 12px; color: var(--text-muted); }
    .delta.up { color: var(--success-text); }
    .delta.down { color: var(--danger-text); }
  `],
})
export class GaMetricsComponent {
  readonly metrics = input.required<GaMetric[]>();
  readonly compare = input(false);

  protected readonly items = computed(() => this.metrics().map(m => ({
    label: m.label,
    help: m.help,
    text: formatValue(m.value.current, m.kind),
    delta: this.compare() ? formatDelta(m.value, m.kind, m.downIsGood) : null,
  })));
}
