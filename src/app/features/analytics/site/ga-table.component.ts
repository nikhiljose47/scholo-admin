import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Pair } from './site-analytics.models';
import { formatDelta, formatValue, ValueKind } from './site-analytics.format';

export interface GaColumn<T> {
  label: string;
  /** Shown as a tooltip on the header: what the number means and its scope. */
  help?: string;
  kind?: ValueKind;
  /** Text and plain numbers render as they are; a Pair renders its current value. */
  value: (row: T) => string | Pair | null;
  /** Show the change from the previous period next to the value. */
  delta?: boolean;
  /** True for rows where a fall is an improvement, such as errors. */
  downIsGood?: (row: T) => boolean;
}

const PAGE_SIZE = 25;

/** Sortable table. The first column names the row and, when `clickable`, opens its details. */
@Component({
  selector: 'ga-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows() === null) {
      <p class="note">Google Analytics did not provide this report.</p>
    } @else if (!rows()!.length) {
      <p class="note">{{ empty() }}</p>
    } @else {
      <div class="scroll">
        <table>
          <thead>
            <tr>
              @for (column of columns(); track column.label; let i = $index) {
                <th [attr.aria-sort]="sort()?.index === i ? (sort()!.down ? 'descending' : 'ascending') : null">
                  <button type="button" [title]="column.help ?? ''" (click)="sortBy(i)">
                    {{ column.label }}@if (sort()?.index === i) { <span aria-hidden="true">{{ sort()!.down ? '↓' : '↑' }}</span> }
                  </button>
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (row of visible(); track $index) {
              <tr>
                @for (cell of row.cells; track $index; let first = $first) {
                  <td>
                    @if (first && clickable()) {
                      <button type="button" class="open" (click)="open.emit(row.row)">{{ cell.text }}</button>
                    } @else { {{ cell.text }} }
                    @if (cell.delta; as d) { <small [class]="d.tone" [title]="d.detail">{{ d.text }}</small> }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (sorted().length > visible().length) {
        <button type="button" class="btn-ghost btn-sm" (click)="limit.set(limit() + 100)">Show more ({{ sorted().length - visible().length }} left)</button>
      }
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
    th, td { padding: 7px 10px; text-align: right; white-space: nowrap; border-bottom: 1px solid var(--border-default); }
    th:first-child, td:first-child { text-align: left; padding-left: 0; white-space: normal; overflow-wrap: anywhere; min-width: 140px; }
    tr:last-child td { border-bottom: 0; }
    td { color: var(--text-secondary); }
    td:first-child { color: var(--text-primary); }
    th button, .open { border: 0; background: none; padding: 0; text-align: inherit; }
    th button { font-size: 12px; font-weight: 600; color: var(--text-muted); }
    th button:hover { color: var(--text-primary); }
    .open { color: var(--text-link); overflow-wrap: anywhere; }
    .open:hover { text-decoration: underline; }
    button:focus-visible { outline: 2px solid var(--border-focus); outline-offset: 2px; }
    small { display: inline-block; min-width: 44px; margin-left: 6px; font-size: 11px; color: var(--text-muted); }
    small.up { color: var(--success-text); }
    small.down { color: var(--danger-text); }
    .note { margin: 0; font-size: 13px; color: var(--text-muted); }
  `],
})
export class GaTableComponent<T> {
  readonly rows = input.required<T[] | null>();
  readonly columns = input.required<GaColumn<T>[]>();
  readonly compare = input(false);
  readonly clickable = input(false);
  readonly empty = input('No data in this period.');
  readonly open = output<T>();

  protected readonly sort = signal<{ index: number; down: boolean } | null>(null);
  protected readonly limit = signal(PAGE_SIZE);

  protected readonly sorted = computed(() => {
    const rows = [...(this.rows() ?? [])];
    const sort = this.sort();
    if (!sort) return rows; // the API's order: largest first
    const value = this.columns()[sort.index].value;
    const key = (row: T) => {
      const v = value(row);
      return v !== null && typeof v === 'object' ? v.current : v;
    };
    return rows.sort((a, b) => {
      const [x, y] = [key(a), key(b)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // unknown values always go last
      const order = typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
      return sort.down ? -order : order;
    });
  });

  protected readonly visible = computed(() => this.sorted().slice(0, this.limit()).map(row => ({
    row,
    cells: this.columns().map(column => {
      const v = column.value(row);
      if (typeof v === 'string') return { text: v, delta: null };
      return { text: formatValue(v?.current, column.kind), delta: column.delta && this.compare() && v ? formatDelta(v, column.kind, column.downIsGood?.(row)) : null };
    }),
  })));

  protected sortBy(index: number): void {
    const now = this.sort();
    this.sort.set({ index, down: now?.index === index ? !now.down : index > 0 });
  }
}
