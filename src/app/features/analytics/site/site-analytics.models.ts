// Response shapes of content-api's GET /admin/analytics (content-api/src/analytics-reports.ts and analytics-focus.ts).

/** null = unknown or withheld by GA4. Never show it as zero. */
export interface Pair { current: number | null; prior: number | null }
export interface TrendPoint { date: string; current: number | null; prior: number | null }
export type Trend = TrendPoint[] | null;

export type PageStatus = 'growing' | 'declining' | 'opportunity' | 'steady' | 'low-evidence';
export interface Landing { sessions: Pair; engagementRate: Pair; bounceRate: Pair; keyEventRate: Pair }
export interface PageRow {
  path: string;
  group: string;
  users: Pair;
  views: Pair;
  engagementTime: Pair;
  keyEvents: Pair;
  landing: Landing | null;
  status: PageStatus;
}
export interface EventRow { name: string; kind: 'product' | 'technical' | 'automatic'; count: Pair; users: Pair; keyEvents: Pair }
export interface SessionRow { name: string; sessions: Pair; engagementRate: Pair; keyEvents: Pair; keyEventRate: Pair }
export interface BreakdownRow { name: string; count: Pair; users: Pair }

export type Category = 'fix' | 'investigate' | 'grow' | 'measure' | 'monitor';
export type Priority = 'P0' | 'P1' | 'P2' | 'P3';
export interface Recommendation {
  id: string;
  category: Category;
  priority: Priority;
  title: string;
  evidence: string;
  impact: string;
  /** Possible causes to test. Not findings. */
  hypotheses: string[];
  action: string;
  steps: string[];
  verification: string;
  confidence: 'low' | 'medium' | 'high';
  sample: number;
  rule: string;
  source: 'Google Analytics' | 'Site check';
  link: { view: 'pages' | 'events' | 'acquisition' | 'journeys' | 'focus'; path?: string; event?: string };
}

export type Vital = 'LCP' | 'INP' | 'CLS';
export interface TechnicalSummary {
  name: string;
  /** False = no health events arrived, so health is unknown (not good). */
  received: boolean;
  uiErrors: number;
  chunkErrors: number;
  notFound: number;
  apiRequests: number | null;
  apiFailures: { server: number; client: number; network: number };
  searches: number;
  emptySearches: number;
  vitals: { metric: Vital; good: number; mid: number; poor: number; p75: 'good' | 'needs-improvement' | 'poor' | null }[];
}
export interface Funnel {
  id: string;
  label: string;
  /** False = separate totals per stage. They must not be read as a funnel. */
  ordered: boolean;
  steps: { name: string; users: number | null }[];
}
export interface JourneysData {
  funnels: Funnel[];
  /** Users of each weekly group, by weeks since their first visit. null = that week has not finished. */
  retention: { week: string; users: (number | null)[] }[] | null;
  audience: BreakdownRow[] | null;
}

export interface OverviewData {
  totals: Record<
    'activeUsers' | 'totalUsers' | 'newUsers' | 'sessions' | 'views' | 'engagementRate' | 'engagementTime' | 'keyEvents' | 'keyEventRate',
    Pair
  > | null;
  trends: { activeUsers: Trend; sessions: Trend; views: Trend };
  audience: BreakdownRow[] | null;
  events: EventRow[] | null;
  devices: SessionRow[] | null;
  channels: SessionRow[] | null;
  pages: PageRow[] | null;
  moving: PageRow[] | null;
  focus: Recommendation[] | null;
  technical: TechnicalSummary | null;
  technicalPrior: TechnicalSummary | null;
  technicalPages: TechnicalSummary[];
  technicalDevices: TechnicalSummary[];
  funnels: Funnel[];
}
export interface PagesData { pages: PageRow[] | null; unobserved: string[] | null }
export interface PageData {
  path: string;
  group: string;
  totals: { users: Pair; views: Pair; engagementTime: Pair; keyEvents: Pair } | null;
  landing: Landing | null;
  trend: Trend;
  devices: BreakdownRow[] | null;
  sources: BreakdownRow[] | null;
  events: BreakdownRow[] | null;
  audience: BreakdownRow[] | null;
  technical: TechnicalSummary | null;
  technicalDevices: TechnicalSummary[];
}
/** What the site is coded to send. `count` is null when absence cannot be told apart from filtered or withheld rows. */
export interface Coverage { name: string; fires: string; count: number | null }
export interface EventsData { events: EventRow[] | null; coverage: Coverage[] }
export interface EventData {
  event: string;
  fires: string | null;
  totals: { count: Pair; users: Pair; keyEvents: Pair } | null;
  trend: Trend;
  pages: BreakdownRow[] | null;
  devices: BreakdownRow[] | null;
}
export type AcquisitionData = Record<
  'channels' | 'sources' | 'campaigns' | 'devices' | 'browsers' | 'systems' | 'countries' | 'regions' | 'cities',
  SessionRow[] | null
> & { audience: BreakdownRow[] | null };

export interface LiveItem { name: string; value: number | null }
export interface LiveData {
  activeUsers: number | null;
  views: number | null;
  events: number | null;
  minutes: { minutesAgo: number; value: number | null }[] | null;
  titles: LiveItem[] | null;
  topEvents: LiveItem[] | null;
  devices: LiveItem[] | null;
  countries: LiveItem[] | null;
}

interface ReportMeta { fetchedAt: string; cache: 'hit' | 'miss' | 'stale' }
interface HistoricalMeta extends ReportMeta {
  timeZone: string;
  period: { start: string; end: string };
  previousPeriod: { start: string; end: string } | null;
  provisional: boolean;
  limitations: string[];
  hosts: string[];
}
export type HistoricalReport = HistoricalMeta & (
  | { view: 'overview'; data: OverviewData }
  | { view: 'pages'; data: PagesData }
  | { view: 'page'; data: PageData }
  | { view: 'events'; data: EventsData }
  | { view: 'event'; data: EventData }
  | { view: 'acquisition'; data: AcquisitionData }
  | { view: 'journeys'; data: JourneysData }
);
export type LiveReport = ReportMeta & { view: 'live'; data: LiveData };
export type SiteReport = HistoricalReport | LiveReport;
export type ReportView = SiteReport['view'];

// ----- Workspace: what the owner records (content-api/src/analytics-workspace.ts) -----

export const STATUSES = ['New', 'Investigating', 'In Progress', 'Fixed', 'Verified', 'Dismissed'] as const;
export type IssueStatus = (typeof STATUSES)[number];
export interface IssueState { status: IssueStatus; priority: Priority | null; note: string; title: string; evidence: string; updatedAt: string }
export interface NewChange {
  title: string;
  notes: string;
  date: string;
  path: string | null;
  metric: string;
  expected: 'up' | 'down';
  window: 7 | 14 | 28;
  issueId: string | null;
}
export interface SiteChange extends NewChange { id: string; fixConfirmed: boolean }
export interface HealthResult {
  path: string;
  ok: boolean;
  status: number | null;
  finalPath: string;
  ms: number;
  problems: string[];
  notes: string[];
  checkedAt: string;
}
export interface Workspace {
  goal: string;
  issues: Record<string, IssueState>;
  changes: SiteChange[];
  health: HealthResult[];
  healthIssues: Recommendation[];
  /** Public pages that can be checked. */
  checkable: string[];
}
export type Verdict = 'improved' | 'declined' | 'inconclusive' | 'awaiting';
export interface ChangeReport {
  view: 'change';
  change: SiteChange;
  /** Completed days compared on each side of the release day. */
  days: number;
  complete: boolean;
  fetchedAt: string;
  timeZone?: string;
  period?: { start: string; end: string };
  previousPeriod?: { start: string; end: string };
  limitations?: string[];
  data: {
    verdict: Verdict;
    reason: string;
    warnings: string[];
    metrics: Record<string, Pair | null>;
    technical: { before: TechnicalSummary | null; after: TechnicalSummary | null };
  } | null;
}

/** A recommendation together with what the owner recorded about it. */
export interface Issue extends Recommendation {
  status: IssueStatus;
  note: string;
  /** The priority the rule gave, when the owner chose another. */
  rulePriority: Priority | null;
  /** Marked fixed, but the rule still matches. The period may still include days before the fix. */
  stillDetected: boolean;
}
