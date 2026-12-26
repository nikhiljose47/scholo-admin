import { Pair } from './site-analytics.models';

export type ValueKind = 'count' | 'rate' | 'time';

const number = new Intl.NumberFormat('en-IN');

export function formatValue(value: number | null | undefined, kind: ValueKind = 'count'): string {
  if (value === null || value === undefined) return 'N/A';
  if (kind === 'rate') return `${(value * 100).toFixed(1)}%`;
  if (kind === 'time') {
    const seconds = Math.round(value);
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  return number.format(value);
}

/** `tone` is good (up), bad (down) or neither, which for errors is the opposite of the direction. */
export interface Delta { text: string; detail: string; tone: 'up' | 'down' | 'flat' }

/** Rates change in percentage points. Growth from zero has no percentage, so it is labelled "New". */
export function formatDelta({ current, prior }: Pair, kind: ValueKind = 'count', downIsGood = false): Delta {
  if (current === null || prior === null) return { text: 'N/A', detail: 'No comparable earlier value', tone: 'flat' };
  const diff = current - prior;
  const tone = diff === 0 ? 'flat' : diff > 0 !== downIsGood ? 'up' : 'down';
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  const detail = `Previously ${formatValue(prior, kind)}`;
  if (kind === 'rate') return { text: `${sign}${Math.abs(diff * 100).toFixed(1)} pp`, detail, tone };
  const change = `${detail}, ${sign}${formatValue(Math.abs(diff), kind)}`;
  if (prior === 0) return { text: current === 0 ? '0%' : 'New', detail: change, tone };
  const percent = Math.round(Math.abs(diff / prior) * 100);
  return percent ? { text: `${sign}${percent}%`, detail: change, tone } : { text: '0%', detail: change, tone: 'flat' };
}

/** 2026-12-25 -> 25 Dec */
export function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Events that record something going wrong: fewer is better. */
export const isFailureEvent = (name: string): boolean => /error|fail|not_found|no_results|_mid$|_poor$/.test(name);
