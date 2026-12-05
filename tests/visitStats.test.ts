import { describe, expect, it, vi } from 'vitest';
import {
  VISIT_SESSION_KEY,
  reportSessionVisit,
  resetVisitTrackerForTest,
} from '../src/api/visitTracker';
// @ts-expect-error Worker entry is plain ESM JS
import worker from '../workers/cors-proxy.js';

interface IpRow {
  ip: string;
  visits: number;
  country: string;
  city: string;
  asn: number;
  as_org: string;
  first_seen: string;
  last_seen: string;
}

interface MockBoundStmt {
  sql: string;
  params: unknown[];
  first: () => Promise<Record<string, unknown> | null>;
  all: () => Promise<{ results: Record<string, unknown>[] }>;
}

function createMockD1() {
  const ipMap = new Map<string, IpRow>();
  const dailyMap = new Map<string, number>();

  function executeWrite(sql: string, params: unknown[]) {
    if (sql.includes('INSERT INTO ip_visits')) {
      const [ip, country, city, asn, asOrg, nowIso] = params as [
        string,
        string,
        string,
        number,
        string,
        string,
      ];
      const existing = ipMap.get(ip);
      if (existing) {
        existing.visits += 1;
        if (country) existing.country = country;
        if (city) existing.city = city;
        if (asn > 0) existing.asn = asn;
        if (asOrg) existing.as_org = asOrg;
        existing.last_seen = nowIso;
      } else {
        ipMap.set(ip, {
          ip,
          visits: 1,
          country,
          city,
          asn,
          as_org: asOrg,
          first_seen: nowIso,
          last_seen: nowIso,
        });
      }
      return;
    }

    if (sql.includes('INSERT INTO daily_visits')) {
      const [day] = params as [string];
      dailyMap.set(day, (dailyMap.get(day) || 0) + 1);
    }
  }

  function makeStmt(sql: string, params: unknown[] = []): MockBoundStmt {
    return {
      sql,
      params,
      async first() {
        if (sql.includes('SUM(visits)')) {
          let totalVisits = 0;
          for (const row of ipMap.values()) totalVisits += row.visits;
          return { total_visits: totalVisits, unique_ips: ipMap.size };
        }
        return null;
      },
      async all() {
        if (sql.includes('FROM daily_visits')) {
          const limit = Number(params[0] ?? 30);
          const rows = Array.from(dailyMap.entries())
            .sort((a, b) => b[0].localeCompare(a[0]))
            .slice(0, limit)
            .map(([day, visits]) => ({ day, visits }));
          return { results: rows };
        }
        if (sql.includes('GROUP BY') && sql.includes('FROM ip_visits')) {
          const limit = Number(params[0] ?? 20);
          const grouped = new Map<
            string,
            { country: string; visits: number; unique_ips: number; last_seen: string }
          >();
          for (const row of ipMap.values()) {
            const key = row.country === '' ? 'UNKNOWN' : row.country;
            const prev = grouped.get(key);
            if (prev) {
              prev.visits += row.visits;
              prev.unique_ips += 1;
              if (row.last_seen > prev.last_seen) prev.last_seen = row.last_seen;
            } else {
              grouped.set(key, {
                country: key,
                visits: row.visits,
                unique_ips: 1,
                last_seen: row.last_seen,
              });
            }
          }
          const rows = Array.from(grouped.values())
            .sort(
              (a, b) =>
                b.visits - a.visits ||
                b.unique_ips - a.unique_ips ||
                a.country.localeCompare(b.country)
            )
            .slice(0, limit);
          return { results: rows };
        }
        if (sql.includes('FROM ip_visits') && sql.includes('WHERE ip = ?1')) {
          const row = ipMap.get(String(params[0] || ''));
          return { results: row ? [{ ...row }] : [] };
        }
        if (sql.includes('FROM ip_visits')) {
          const limit = Number(params[0] ?? 100);
          const offset = Number(params[1] ?? 0);
          const sortRecentAsc = sql.includes('ORDER BY last_seen ASC');
          const sortRecentDesc = sql.includes('ORDER BY last_seen DESC');
          const sortVisitsAsc = sql.includes('ORDER BY visits ASC');
          const rows = Array.from(ipMap.values()).sort((a, b) => {
            if (sortRecentAsc) {
              return a.last_seen.localeCompare(b.last_seen) || a.visits - b.visits;
            }
            if (sortRecentDesc) {
              return b.last_seen.localeCompare(a.last_seen) || b.visits - a.visits;
            }
            if (sortVisitsAsc) {
              return a.visits - b.visits || a.last_seen.localeCompare(b.last_seen);
            }
            return b.visits - a.visits || b.last_seen.localeCompare(a.last_seen);
          });
          return { results: rows.slice(offset, offset + limit).map((r) => ({ ...r })) };
        }
        return { results: [] };
      },
    };
  }

  return {
    prepare(sql: string) {
      const base = makeStmt(sql, []);
      return {
        ...base,
        bind(...params: unknown[]) {
          return makeStmt(sql, params);
        },
      };
    },
    async batch(stmts: MockBoundStmt[]) {
      for (const s of stmts) {
        executeWrite(s.sql, s.params);
      }
      return stmts.map(() => ({ success: true }));
    },
  };
}

function makeCfRequest(
  url: string,
  init: RequestInit,
  cf?: { country?: string; city?: string; asn?: number; asOrganization?: string }
): Request {
  const req = new Request(url, init);
  if (cf) {
    Object.defineProperty(req, 'cf', { value: cf, configurable: true });
  }
  return req;
}

describe('reportSessionVisit', () => {
  it('reports only once per browser session', () => {
    resetVisitTrackerForTest();
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    expect(
      reportSessionVisit({ storage, fetchImpl, endpoint: 'https://music-api.yato.top/visit' })
    ).toBe(true);
    expect(store.get(VISIT_SESSION_KEY)).toBe('1');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith('https://music-api.yato.top/visit', {
      method: 'POST',
      mode: 'cors',
      keepalive: true,
    });

    // Second call in the same session should be skipped.
    expect(
      reportSessionVisit({ storage, fetchImpl, endpoint: 'https://music-api.yato.top/visit' })
    ).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('silently tolerates storage errors and rejected fetches', () => {
    resetVisitTrackerForTest();
    const brokenStorage = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
    };
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'));

    expect(() =>
      reportSessionVisit({
        storage: brokenStorage,
        fetchImpl,
        endpoint: 'https://music-api.yato.top/visit',
      })
    ).not.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('Worker /visit and /stats endpoints', () => {
  const ALLOWED_ORIGIN = 'https://music.yato.top';
  const ADMIN_TOKEN = 'test-secret-token-123';

  it('rejects /visit from disallowed origins', async () => {
    const req = new Request('https://music-api.yato.top/visit', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    const resp = await worker.fetch(req, { ALLOWED_ORIGINS: ALLOWED_ORIGIN });
    expect(resp.status).toBe(403);
  });

  it('returns 204 unconfigured when STATS_DB is not bound', async () => {
    const req = new Request('https://music-api.yato.top/visit', {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '1.2.3.4' },
    });
    const resp = await worker.fetch(req, { ALLOWED_ORIGINS: ALLOWED_ORIGIN });
    expect(resp.status).toBe(204);
    expect(resp.headers.get('X-Stats-Status')).toBe('unconfigured');
  });

  it('records IP + country/city/asn and serves authenticated /stats without Origin', async () => {
    const db = createMockD1();
    const env = {
      ALLOWED_ORIGINS: ALLOWED_ORIGIN,
      STATS_DB: db,
      STATS_ADMIN_TOKEN: ADMIN_TOKEN,
    };

    // Two visits from IP A, one visit from IP B
    const r1 = await worker.fetch(
      makeCfRequest(
        'https://music-api.yato.top/visit',
        {
          method: 'POST',
          headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '203.0.113.10' },
        },
        { country: 'CN', city: 'Shanghai', asn: 4134, asOrganization: 'Chinanet' }
      ),
      env
    );
    expect(r1.status).toBe(204);

    const r2 = await worker.fetch(
      makeCfRequest(
        'https://music-api.yato.top/visit',
        {
          method: 'POST',
          headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '203.0.113.10' },
        },
        { country: 'CN', city: 'Shanghai', asn: 4134, asOrganization: 'Chinanet' }
      ),
      env
    );
    expect(r2.status).toBe(204);

    const r3 = await worker.fetch(
      makeCfRequest(
        'https://music-api.yato.top/visit',
        {
          method: 'POST',
          headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '198.51.100.7' },
        },
        { country: 'JP', city: 'Tokyo', asn: 2516, asOrganization: 'KDDI' }
      ),
      env
    );
    expect(r3.status).toBe(204);

    // Unauthorized /stats fails with 401
    const unauth = await worker.fetch(
      new Request('https://music-api.yato.top/stats', { method: 'GET' }),
      env
    );
    expect(unauth.status).toBe(401);

    // Authorized /stats (no Origin header, like curl) succeeds
    const statsResp = await worker.fetch(
      new Request('https://music-api.yato.top/stats', {
        method: 'GET',
        headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env
    );
    expect(statsResp.status).toBe(200);
    const data = (await statsResp.json()) as {
      summary: { totalVisits: number; uniqueIps: number };
      daily: { day: string; visits: number }[];
      ips: {
        ip: string;
        visits: number;
        country: string;
        city: string;
        asn: number;
        asOrg: string;
      }[];
    };

    expect(data.summary).toEqual({ totalVisits: 3, uniqueIps: 2 });
    expect(data.daily[0]?.visits).toBe(3);
    expect(data.ips[0]).toMatchObject({
      ip: '203.0.113.10',
      visits: 2,
      country: 'CN',
      city: 'Shanghai',
      asn: 4134,
      asOrg: 'Chinanet',
    });
    expect(data.ips[1]).toMatchObject({
      ip: '198.51.100.7',
      visits: 1,
      country: 'JP',
      city: 'Tokyo',
      asn: 2516,
      asOrg: 'KDDI',
    });

    // Exact IP filter via X-Admin-Token
    const filteredResp = await worker.fetch(
      new Request('https://music-api.yato.top/stats?ip=198.51.100.7', {
        method: 'GET',
        headers: { 'X-Admin-Token': ADMIN_TOKEN },
      }),
      env
    );
    expect(filteredResp.status).toBe(200);
    const filtered = (await filteredResp.json()) as { ips: { ip: string }[] };
    expect(filtered.ips).toHaveLength(1);
    expect(filtered.ips[0].ip).toBe('198.51.100.7');
  });

  it('fails closed with 503 when STATS_ADMIN_TOKEN is unset', async () => {
    const resp = await worker.fetch(
      new Request('https://music-api.yato.top/stats', {
        method: 'GET',
        headers: { Authorization: 'Bearer anything' },
      }),
      { ALLOWED_ORIGINS: ALLOWED_ORIGIN, STATS_DB: createMockD1() }
    );
    expect(resp.status).toBe(503);
  });

  it('buckets daily_visits by UTC+8 date across UTC midnight boundary', async () => {
    vi.useFakeTimers();
    try {
      // 2026-12-05 16:30:00 UTC === 2026-12-06 00:30:00 UTC+8
      vi.setSystemTime(new Date('2026-12-05T16:30:00.000Z'));

      const db = createMockD1();
      const env = {
        ALLOWED_ORIGINS: ALLOWED_ORIGIN,
        STATS_DB: db,
        STATS_ADMIN_TOKEN: ADMIN_TOKEN,
      };

      const visitResp = await worker.fetch(
        makeCfRequest(
          'https://music-api.yato.top/visit',
          {
            method: 'POST',
            headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '203.0.113.88' },
          },
          { country: 'CN', city: 'Beijing', asn: 4808, asOrganization: 'China169' }
        ),
        env
      );
      expect(visitResp.status).toBe(204);

      const statsResp = await worker.fetch(
        new Request('https://music-api.yato.top/stats', {
          method: 'GET',
          headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
        }),
        env
      );
      expect(statsResp.status).toBe(200);
      const data = (await statsResp.json()) as {
        daily: { day: string; visits: number }[];
        ips: { firstSeen: string; lastSeen: string }[];
      };
      expect(data.daily).toEqual([{ day: '2026-12-06', visits: 1 }]);
      expect(data.ips[0]?.firstSeen).toBe('2026-12-06T00:30:00.000+08:00');
      expect(data.ips[0]?.lastSeen).toBe('2026-12-06T00:30:00.000+08:00');
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports recent asc/desc pagination and top N country aggregation', async () => {
    vi.useFakeTimers();
    try {
      const db = createMockD1();
      const env = {
        ALLOWED_ORIGINS: ALLOWED_ORIGIN,
        STATS_DB: db,
        STATS_ADMIN_TOKEN: ADMIN_TOKEN,
      };

      const visitAt = async (
        iso: string,
        ip: string,
        cf: { country?: string; city?: string; asn?: number; asOrganization?: string }
      ) => {
        vi.setSystemTime(new Date(iso));
        const r = await worker.fetch(
          makeCfRequest(
            'https://music-api.yato.top/visit',
            {
              method: 'POST',
              headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': ip },
            },
            cf
          ),
          env
        );
        expect(r.status).toBe(204);
      };

      // CN: 2 IPs, 3 total visits; JP: 1 IP, 2 visits; US: 1 IP, 1 visit
      await visitAt('2026-12-05T01:00:00.000Z', '1.1.1.1', { country: 'US', city: 'LA', asn: 100 });
      await visitAt('2026-12-05T02:00:00.000Z', '2.2.2.2', { country: 'CN', city: 'Shanghai', asn: 4134 });
      await visitAt('2026-12-05T03:00:00.000Z', '2.2.2.2', { country: 'CN', city: 'Shanghai', asn: 4134 });
      await visitAt('2026-12-05T04:00:00.000Z', '3.3.3.3', { country: 'CN', city: 'Beijing', asn: 4808 });
      await visitAt('2026-12-05T05:00:00.000Z', '4.4.4.4', { country: 'JP', city: 'Tokyo', asn: 2516 });
      await visitAt('2026-12-05T06:00:00.000Z', '4.4.4.4', { country: 'JP', city: 'Tokyo', asn: 2516 });

      // Recent ASC page 2 (pageSize=2, offset=2 -> should return 3.3.3.3 then 4.4.4.4)
      const ascResp = await worker.fetch(
        new Request(
          'https://music-api.yato.top/stats?sort=recent&order=asc&limit=2&offset=2&countryLimit=2',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
          }
        ),
        env
      );
      expect(ascResp.status).toBe(200);
      const ascData = (await ascResp.json()) as {
        pagination: { total: number; offset: number; limit: number; sort: string; order: string };
        ips: { ip: string }[];
        countries: { country: string; visits: number; uniqueIps: number }[];
      };

      expect(ascData.pagination).toMatchObject({
        total: 4,
        offset: 2,
        limit: 2,
        sort: 'recent',
        order: 'asc',
      });
      expect(ascData.ips.map((x) => x.ip)).toEqual(['3.3.3.3', '4.4.4.4']);
      expect(ascData.countries).toEqual([
        expect.objectContaining({ country: 'CN', visits: 3, uniqueIps: 2 }),
        expect.objectContaining({ country: 'JP', visits: 2, uniqueIps: 1 }),
      ]);

      // Recent DESC page 1 (limit=2 -> 4.4.4.4 then 3.3.3.3)
      const descResp = await worker.fetch(
        new Request('https://music-api.yato.top/stats?sort=recent&order=desc&limit=2&offset=0', {
          method: 'GET',
          headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
        }),
        env
      );
      expect(descResp.status).toBe(200);
      const descData = (await descResp.json()) as { ips: { ip: string }[] };
      expect(descData.ips.map((x) => x.ip)).toEqual(['4.4.4.4', '3.3.3.3']);
    } finally {
      vi.useRealTimers();
    }
  });
});
