import { Injectable, inject, signal } from '@angular/core';
import { Issue, IssueState, NewChange, Recommendation, Workspace } from './site-analytics.models';
import { SiteAnalyticsService } from './site-analytics.service';

/** Statuses, notes, registered changes and site checks, saved through content-api. */
@Injectable({ providedIn: 'root' })
export class AnalyticsWorkspaceStore {
  private readonly api = inject(SiteAnalyticsService);

  readonly data = signal<Workspace | null>(null);
  readonly error = signal('');
  /** What is being saved or checked right now, or ''. */
  readonly busy = signal('');

  load(): Promise<boolean> {
    return this.run('load', () => this.api.workspace('GET', 'workspace'));
  }

  saveIssue(issue: Issue, edit: Partial<Pick<IssueState, 'status' | 'priority' | 'note'>>): Promise<boolean> {
    return this.run(issue.id, () => this.api.workspace('PATCH', 'issues', {
      id: issue.id, title: issue.title, evidence: issue.evidence, status: issue.status, note: issue.note,
      priority: issue.rulePriority ? issue.priority : null, ...edit,
    }));
  }

  saveGoal(goal: string): Promise<boolean> {
    return this.run('goal', () => this.api.workspace('PATCH', 'workspace', { goal }));
  }

  addChange(change: NewChange): Promise<boolean> {
    return this.run('change', () => this.api.workspace('POST', 'changes', change));
  }

  editChange(id: string, edit: { fixConfirmed?: boolean; archived?: boolean }): Promise<boolean> {
    return this.run(id, () => this.api.workspace('PATCH', 'changes', { id, ...edit }));
  }

  checkSite(paths?: string[]): Promise<boolean> {
    return this.run('health', () => this.api.workspace('POST', 'health', paths ? { paths } : {}));
  }

  private async run(what: string, call: () => Promise<Workspace>): Promise<boolean> {
    this.busy.set(what);
    this.error.set('');
    try {
      this.data.set(await call());
      return true;
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Unexpected error.');
      return false;
    } finally {
      this.busy.set('');
    }
  }
}

const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];

/** Adds what the owner recorded to what the rules found, and puts failed site checks into the same queue. */
export function mergeIssues(found: Recommendation[], workspace: Workspace | null): Issue[] {
  return [...(workspace?.healthIssues ?? []), ...found]
    .map((r): Issue => {
      const saved = workspace?.issues[r.id];
      return {
        ...r,
        priority: saved?.priority ?? r.priority,
        rulePriority: saved?.priority && saved.priority !== r.priority ? r.priority : null,
        status: saved?.status ?? 'New',
        note: saved?.note ?? '',
        stillDetected: saved?.status === 'Fixed' || saved?.status === 'Verified',
      };
    })
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)); // stable: keeps the API's order within a priority
}

/** Issues being worked on, or fixed, that the current report no longer shows. */
export function clearedIssues(found: Issue[], workspace: Workspace | null): (IssueState & { id: string })[] {
  const seen = new Set(found.map(i => i.id));
  return Object.entries(workspace?.issues ?? {})
    .filter(([id, s]) => !seen.has(id) && s.status !== 'Dismissed' && s.status !== 'New')
    .map(([id, s]) => ({ id, ...s }));
}
