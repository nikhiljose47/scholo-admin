import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Auth, getIdToken } from '@angular/fire/auth';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ChangeReport, SiteReport, Workspace } from './site-analytics.models';

export class SiteAnalyticsError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** Google Analytics reports through content-api, which holds the credentials and checks the admin allowlist. */
@Injectable({ providedIn: 'root' })
export class SiteAnalyticsService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly url = `${environment.contentApiBaseUrl.replace(/\/+$/, '')}/admin/analytics`;

  load(params: Record<string, string>): Promise<SiteReport> {
    return this.call('GET', '', { params });
  }

  workspace(method: 'GET' | 'PATCH' | 'POST', path: 'workspace' | 'issues' | 'changes' | 'health', body?: object): Promise<Workspace> {
    return this.call(method, `/${path}`, { body });
  }

  change(id: string): Promise<ChangeReport> {
    return this.call('GET', '/change', { params: { id } });
  }

  private async call<T>(method: string, path: string, options: { params?: Record<string, string>; body?: object }): Promise<T> {
    await this.auth.authStateReady();
    const user = this.auth.currentUser;
    if (!user) throw new SiteAnalyticsError('AUTH_REQUIRED', 'Sign in again to see site analytics.');
    try {
      const headers = { Authorization: `Bearer ${await getIdToken(user, false)}` };
      return await firstValueFrom(this.http.request<T>(method, this.url + path, { ...options, headers }));
    } catch (error) {
      throw toAnalyticsError(error);
    }
  }
}

export function toAnalyticsError(error: unknown): SiteAnalyticsError {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  const body = error instanceof HttpErrorResponse ? (error.error as { error?: { code?: string; message?: string } } | null)?.error : null;
  if (body?.code && body.message) return new SiteAnalyticsError(body.code, body.message);
  if (status === 401) return new SiteAnalyticsError('AUTH_REQUIRED', 'Your session has expired. Sign in again.');
  if (status === 403) return new SiteAnalyticsError('NOT_ALLOWED', 'This account is not on the content API admin list (ADMIN_UIDS).');
  if (status === 404) return new SiteAnalyticsError('NOT_DEPLOYED', 'The content API does not have the analytics route yet. Deploy content-api.');
  return new SiteAnalyticsError('NETWORK', "Couldn't reach the analytics service. Check your connection and try again.");
}
