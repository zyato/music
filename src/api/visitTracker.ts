import { getVisitEndpoint } from './transport';

export const VISIT_SESSION_KEY = 'music.visit.reported.v1';

let reportedInPage = false;

export interface VisitTrackerDeps {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  fetchImpl?: typeof fetch;
  endpoint?: string;
}

export function resetVisitTrackerForTest(): void {
  reportedInPage = false;
}

/**
 * Reports one visit per browser tab session to the Worker `/visit` endpoint.
 * Uses a CORS-simple POST (no custom headers / no JSON content-type) to avoid
 * an extra OPTIONS preflight request.
 */
export function reportSessionVisit(deps: VisitTrackerDeps = {}): boolean {
  const useDefaultState = deps.storage === undefined;
  if (useDefaultState && reportedInPage) {
    return false;
  }

  let storage: Pick<Storage, 'getItem' | 'setItem'> | null = null;
  if (deps.storage !== undefined) {
    storage = deps.storage;
  } else if (typeof window !== 'undefined') {
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
  }

  if (storage) {
    try {
      if (storage.getItem(VISIT_SESSION_KEY) === '1') {
        if (useDefaultState) reportedInPage = true;
        return false;
      }
      storage.setItem(VISIT_SESSION_KEY, '1');
    } catch {
      // Ignore storage errors in private/restricted browser modes.
    }
  }

  if (useDefaultState) {
    reportedInPage = true;
  }

  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) {
    return false;
  }

  const endpoint = deps.endpoint ?? getVisitEndpoint();
  try {
    void Promise.resolve(
      fetchImpl(endpoint, {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
      })
    ).catch(() => {
      // Analytics failures must never surface to the user.
    });
    return true;
  } catch {
    return false;
  }
}
