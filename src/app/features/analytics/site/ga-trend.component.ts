import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TrendPoint } from './site-analytics.models';
import { formatValue, shortDate } from './site-analytics.format';

const W = 600;
const H = 160;

/** Smallest "clean" axis top at or above the maximum. */
function axisTop(max: number): number {
  if (max <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map(m => m * step).find(top => top >= max) ?? max;
}

/** Daily line for the current period with the previous period, aligned by day, in gray. */
@Component({
  selector: 'ga-trend',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legend">
      <span><i class="key now"></i>This period</span>
      @if (hasPrior()) { <span><i class="key was"></i>Previous period</span> }
    </div>
    <div class="chart">
      <div class="axis" aria-hidden="true"><span>{{ fmt(top()) }}</span><span>{{ fmt(top() / 2) }}</span><span>0</span></div>
      <div class="plot" tabindex="0" role="img" [attr.aria-label]="summary()"
           (pointermove)="track($event)" (pointerleave)="active.set(null)" (blur)="active.set(null)"
           (focus)="active.set(points().length - 1)" (keydown.arrowLeft)="step($event, -1)" (keydown.arrowRight)="step($event, 1)">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          @for (y of [0, 0.5, 1]; track y) { <line class="grid" x1="0" x2="${W}" [attr.y1]="y * ${H}" [attr.y2]="y * ${H}" /> }
          @if (hasPrior()) { <path class="was" [attr.d]="priorPath()" /> }
          <path class="now" [attr.d]="currentPath()" />
        </svg>
        @if (active() !== null) {
          @let p = points()[active()!];
          <span class="cross" [style.left.%]="left(active()!)"></span>
          @if (p.current !== null) { <span class="dot" [style.left.%]="left(active()!)" [style.top.%]="100 - p.current / top() * 100"></span> }
          <div class="tip" [class.flip]="left(active()!) > 60" [style.left.%]="left(active()!)">
            <span class="tip-date">{{ day(p.date) }}</span>
            <span><i class="key now"></i><b>{{ fmt(p.current) }}</b> {{ label() }}</span>
            @if (hasPrior()) { <span><i class="key was"></i><b>{{ fmt(p.prior) }}</b> previous</span> }
          </div>
        }
      </div>
    </div>
    <div class="days" aria-hidden="true"><span>{{ day(points()[0].date) }}</span><span>{{ day(points()[points().length - 1].date) }}</span></div>
    <details>
      <summary>View as table</summary>
      <div class="scroll">
        <table>
          <thead><tr><th>Date</th><th>{{ label() }}</th>@if (hasPrior()) { <th>Previous</th> }</tr></thead>
          <tbody>
            @for (p of points(); track p.date) {
              <tr><td>{{ day(p.date) }}</td><td>{{ fmt(p.current) }}</td>@if (hasPrior()) { <td>{{ fmt(p.prior) }}</td> }</tr>
            }
          </tbody>
        </table>
      </div>
    </details>
  `,
  styles: [`
    :host { display: block; font-size: 12px; color: var(--text-muted); }
    .legend { display: flex; gap: 14px; margin-bottom: 10px; }
    .key { display: inline-block; width: 14px; height: 2px; margin-right: 6px; vertical-align: middle; border-radius: 1px; }
    .key.now { background: var(--border-focus); }
    .key.was { background: var(--text-muted); }
    .chart { display: flex; gap: 8px; height: 160px; }
    .axis { display: flex; flex-direction: column; justify-content: space-between; text-align: right; line-height: 1; min-width: 24px; font-size: 11px; }
    .plot { position: relative; flex: 1; min-width: 0; outline: none; touch-action: pan-y; }
    .plot:focus-visible { box-shadow: 0 0 0 2px var(--border-focus); border-radius: 2px; }
    svg { width: 100%; height: 100%; overflow: visible; }
    path { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    path, line { vector-effect: non-scaling-stroke; }
    path.now { stroke: var(--border-focus); }
    path.was { stroke: var(--text-muted); }
    .grid { stroke: var(--border-default); stroke-width: 1; }
    .cross { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--border-strong); }
    .dot { position: absolute; width: 12px; height: 12px; margin: -6px; border-radius: 50%; background: var(--border-focus); border: 2px solid var(--surface-primary); }
    .tip {
      position: absolute; top: 0; margin-left: 10px; padding: 8px 10px; display: grid; gap: 3px; white-space: nowrap; pointer-events: none; z-index: 1;
      background: var(--surface-overlay); border: 1px solid var(--border-default); border-radius: var(--r-sm); box-shadow: var(--shadow-md);
    }
    .tip.flip { transform: translateX(calc(-100% - 20px)); }
    .tip b { color: var(--text-primary); }
    .days { display: flex; justify-content: space-between; margin: 6px 0 0 32px; font-size: 11px; }
    details { margin-top: 8px; }
    summary { cursor: pointer; }
    .scroll { max-height: 220px; overflow: auto; margin-top: 6px; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 4px 8px; text-align: right; border-bottom: 1px solid var(--border-default); }
    th:first-child, td:first-child { text-align: left; }
  `],
})
export class GaTrendComponent {
  /** At least two points. */
  readonly points = input.required<TrendPoint[]>();
  readonly label = input.required<string>();

  protected readonly active = signal<number | null>(null);
  protected readonly hasPrior = computed(() => this.points().some(p => p.prior !== null));
  protected readonly top = computed(() => axisTop(Math.max(0, ...this.points().flatMap(p => [p.current ?? 0, p.prior ?? 0]))));
  protected readonly currentPath = computed(() => this.path(p => p.current));
  protected readonly priorPath = computed(() => this.path(p => p.prior));
  protected readonly summary = computed(() => {
    const points = this.points();
    const best = points.reduce((a, b) => ((b.current ?? 0) > (a.current ?? 0) ? b : a));
    return `${this.label()} per day, ${this.day(points[0].date)} to ${this.day(points[points.length - 1].date)}. ` +
      `Highest: ${this.fmt(best.current)} on ${this.day(best.date)}. Use the arrow keys or the table below for daily values.`;
  });

  protected fmt = (value: number | null) => formatValue(value);
  protected day = shortDate;
  protected left = (index: number) => (index / (this.points().length - 1)) * 100;

  /** Unknown days break the line instead of dropping to zero. */
  private path(value: (p: TrendPoint) => number | null): string {
    let pen = 'M';
    return this.points().map((p, i) => {
      const v = value(p);
      if (v === null) { pen = 'M'; return ''; }
      const command = `${pen}${(this.left(i) / 100) * W},${H - (v / this.top()) * H}`;
      pen = 'L';
      return command;
    }).join('');
  }

  protected track(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.activate(Math.round(((event.clientX - box.left) / box.width) * (this.points().length - 1)));
  }

  protected step(event: Event, by: number): void {
    event.preventDefault();
    this.activate((this.active() ?? this.points().length - 1) + by);
  }

  private activate(index: number): void {
    this.active.set(Math.min(this.points().length - 1, Math.max(0, index)));
  }
}
