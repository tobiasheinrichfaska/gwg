import {
  ALLOWED_PATHS,
  KEY_HEADER,
  RETRY_WAITS_MS,
  datevUrl,
  fetchAll,
  fetchOne,
  isAllowedPath,
  type FetchFn,
  type Progress,
} from '../src/logic/datevClient.ts';
import {
  FAKE_BASE,
  createFakeWorker,
  defaultFakeData,
  type FakeOptions,
} from '../src/logic/datevFake.ts';

function run(options: FakeOptions = {}, extra: { maxParallel?: number; key?: string } = {}) {
  const w = createFakeWorker(defaultFakeData(), options);
  const sleeps: number[] = [];
  const progress: Progress[] = [];
  const result = fetchAll({
    baseUrl: FAKE_BASE,
    key: extra.key ?? 'test-key',
    fetchFn: w.fetchFn,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    onProgress: (p) => progress.push(p),
    ...(extra.maxParallel ? { maxParallel: extra.maxParallel } : {}),
  });
  return { w, sleeps, progress, result };
}

describe('path guard', () => {
  it('allows exactly the positive list', () => {
    for (const p of ALLOWED_PATHS) expect(isAllowedPath(p)).toBe(true);
    expect(isAllowedPath('master-data/v1/addressees/abc-123')).toBe(true);
  });

  it.each([
    'master-data/v1/documents',
    'document-management/v1/documents',
    'master-data/v1/addressees',
    'master-data/v1/addressees/',
    'master-data/v1/addressees/a/b',
    'master-data/v1/addressees/../clients',
    'master-data/v1/clients?expand=*',
    '/master-data/v1/clients',
    'master-data/v1/client-groups',
    '',
  ])('refuses %j', (p) => {
    expect(isAllowedPath(p)).toBe(false);
    expect(datevUrl(FAKE_BASE, p)).toEqual({ ok: false, reason: 'bad-id' });
  });

  it('builds the worker URL and wants a local address', () => {
    expect(datevUrl(`${FAKE_BASE}/`, 'master-data/v1/clients', 'x=1')).toEqual({
      ok: true,
      value: `${FAKE_BASE}/v1/datev/master-data/v1/clients?x=1`,
    });
    expect(datevUrl('http://example.com', 'master-data/v1/clients').ok).toBe(false);
  });

  it('never sends a request outside the list during a full fetch', async () => {
    const { w, result } = run();
    await result;
    for (const r of w.stats.requests) {
      if (r === '/v1/status') continue;
      expect(isAllowedPath(r.replace('/v1/datev/', '').split('?')[0] ?? '')).toBe(true);
    }
  });
});

describe('fetchAll', () => {
  it('follows the documented order and fetches every addressee once', async () => {
    const { w, result, progress } = run();
    const r = await result;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const reqs = w.stats.requests;
    const idx = (s: string) => reqs.findIndex((x) => x.includes(s));
    const last = (s: string) =>
      reqs
        .map((x, i) => (x.includes(s) ? i : -1))
        .filter((i) => i >= 0)
        .at(-1) ?? -1;
    expect(reqs[0]).toBe('/v1/status');
    expect(last('relationship-types')).toBeLessThan(idx('/clients'));
    expect(last('legal-forms')).toBeLessThan(idx('/clients'));
    expect(last('country-codes')).toBeLessThan(idx('/clients'));
    expect(reqs.find((x) => x.endsWith('/clients'))).toBeDefined();
    expect(last('/clients')).toBeLessThan(idx('/addressees/a-1'));
    // all client addressees before any relationship, relationships before the person addressees
    expect(
      Math.max(idx('/addressees/a-1'), idx('/addressees/a-2'), idx('/addressees/a-3')),
    ).toBeLessThan(idx('/relationships'));
    expect(last('/relationships')).toBeLessThan(
      Math.min(idx('/addressees/p-1'), idx('/addressees/p-2')),
    );
    // both filters per client addressee
    expect(reqs.filter((x) => x.includes('/relationships')).sort()).toEqual(
      ['a-1', 'a-2', 'a-3']
        .flatMap((id) => [`has_addressee_id eq ${id}`, `is_addressee_id eq ${id}`])
        .map((f) => `/v1/datev/master-data/v1/relationships?filter=${f}`)
        .sort(),
    );
    // each addressee once, with expand
    expect(w.stats.addresseeCalls).toEqual({ 'a-1': 1, 'a-2': 1, 'a-3': 1, 'p-1': 1, 'p-2': 1 });
    expect(reqs.filter((x) => x.includes('/addressees/') && !x.endsWith('?expand=*'))).toEqual([]);
    // the clients list is requested without expand
    expect(reqs.find((x) => x.endsWith('/clients'))).toBe('/v1/datev/master-data/v1/clients');
    expect(r.value.complete).toBe(true);
    expect(r.value.clients).toHaveLength(3);
    expect(Object.keys(r.value.addressees).sort()).toEqual(['a-1', 'a-2', 'a-3', 'p-1', 'p-2']);
    expect(r.value.relationships.length).toBe(5);
    expect(r.value.problems).toEqual([]);
    expect(progress.at(-1)?.step).toBe('done');
    expect(progress.some((p) => p.step === 'persons' && p.done === p.total && p.total === 2)).toBe(
      true,
    );
  });

  it('never has more than 4 requests in flight, whatever maxParallel says', async () => {
    const d = defaultFakeData();
    for (let i = 0; i < 30; i++) {
      d.clients.push({
        number: String(2000 + i),
        name: `Beispiel ${i} GmbH`,
        status: 'active',
        legal_person_id: `x-${i}`,
      });
      d.addressees[`x-${i}`] = { id: `x-${i}`, current_legal_form_id: 'lf-gmbh' };
    }
    for (const max of [undefined, 2, 50]) {
      const w = createFakeWorker(d, { latencyMs: 2 });
      const r = await fetchAll({
        baseUrl: FAKE_BASE,
        key: 'test-key',
        fetchFn: w.fetchFn,
        ...(max ? { maxParallel: max } : {}),
      });
      expect(r.ok).toBe(true);
      expect(w.stats.maxInFlight).toBeLessThanOrEqual(Math.min(4, max ?? 4));
      if ((max ?? 4) >= 4) expect(w.stats.maxInFlight).toBe(4);
    }
  });

  it('sends the key as header and never leaks it', async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const w = createFakeWorker(defaultFakeData());
    const spy: FetchFn = (url, init) => {
      seen.push({ url, headers: init.headers });
      return w.fetchFn(url, init);
    };
    const r = await fetchAll({ baseUrl: FAKE_BASE, key: 'test-key', fetchFn: spy });
    expect(r.ok).toBe(true);
    expect(
      seen.every((s) => s.headers[KEY_HEADER] === 'test-key' && !s.url.includes('test-key')),
    ).toBe(true);
    expect(JSON.stringify(r)).not.toContain('test-key');
  });
});

describe('406 on expand', () => {
  it('retries with 2 s, 5 s, 15 s and succeeds when the 406 goes away', async () => {
    const { w, sleeps, result } = run({ expand406: { 'p-1': 2 } });
    const r = await result;
    expect(r.ok && r.value.problems).toEqual([]);
    expect(sleeps).toEqual([2000, 5000]);
    expect(w.stats.addresseeCalls['p-1']).toBe(3);
    expect(RETRY_WAITS_MS).toEqual([2000, 5000, 15000]);
  });

  it('degrades after 3 retries: reported, no identity data, flagged incomplete', async () => {
    const { w, sleeps, result } = run({ expand406: { 'p-1': Infinity } });
    const r = await result;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(sleeps).toEqual([2000, 5000, 15000]);
    expect(w.stats.addresseeCalls['p-1']).toBe(5); // 1 + 3 retries + plain
    expect(r.value.incompleteAddressees).toEqual(['p-1']);
    expect(r.value.addressees['p-1']?.detail).toBeUndefined();
    expect(r.value.addressees['p-1']?.current_surname).toBe('Beispiel');
    expect(r.value.problems).toEqual([
      expect.objectContaining({
        where: 'addressee:p-1',
        reason: 'bad-status',
        incomplete: true,
        detail: expect.stringContaining('unvollständig abgerufen'),
      }),
    ]);
    // the rest carried on
    expect(Object.keys(r.value.addressees)).toContain('p-2');
  });
});

describe('errors', () => {
  it('reports a 400 on a relationship filter, not "no relationships"', async () => {
    const { result } = run({ filter400: ['a-1'] });
    const r = await result;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const probs = r.value.problems.filter((p) => p.where === 'relationships:a-1');
    expect(probs).toHaveLength(2);
    expect(probs[0]).toMatchObject({
      reason: 'bad-status',
      addresseeId: 'a-1',
      detail: expect.stringContaining('400'),
    });
    // other mandates' relationships still arrived
    expect(r.value.relationships.map((x) => x.id)).toContain('r-4');
  });

  it('401 on every call stops with bad-status and says why', async () => {
    const { result, progress, w } = run({}, { key: 'wrong' });
    expect(await result).toEqual({ ok: false, reason: 'bad-status' });
    expect(progress.at(-1)).toMatchObject({
      step: 'aborted',
      message: expect.stringContaining('401'),
    });
    expect(w.stats.requests).toEqual(['/v1/status']);
    expect(JSON.stringify(progress)).not.toContain('wrong');
  });

  it.each([401, 403, 502, 504] as const)(
    'worker error %i on data calls is fatal for the run',
    async (status) => {
      const { result, progress } = run({ workerError: status });
      expect(await result).toEqual({ ok: false, reason: 'bad-status' });
      expect(progress.at(-1)?.message).toContain(String(status));
    },
  );

  it('shows the worker text of a {fehler,text} body', async () => {
    const { result, progress } = run({ workerError: 502 });
    await result;
    expect(progress.at(-1)?.message).toContain('DATEVconnect ist nicht erreichbar');
  });

  it('a 502 only on single addressees becomes a problem entry', async () => {
    const w = createFakeWorker(defaultFakeData());
    const flaky: FetchFn = (url, init) =>
      url.includes('/addressees/p-2')
        ? Promise.resolve({
            status: 502,
            json: () => Promise.resolve({ fehler: 'datev-nicht-erreichbar', text: 'weg' }),
          })
        : w.fetchFn(url, init);
    const r = await fetchAll({ baseUrl: FAKE_BASE, key: 'test-key', fetchFn: flaky });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.problems).toEqual([
      expect.objectContaining({
        where: 'addressee:p-2',
        reason: 'bad-status',
        detail: expect.stringContaining('502'),
      }),
    ]);
    expect(r.value.addressees['p-2']).toBeUndefined();
  });

  it('datev "nicht erreichbar" stops after the status call', async () => {
    const { result, w, progress } = run({ datevDown: true });
    expect(await result).toEqual({ ok: false, reason: 'bad-status' });
    expect(w.stats.requests).toEqual(['/v1/status']);
    expect(progress.at(-1)).toMatchObject({
      step: 'aborted',
      message: expect.stringContaining('nichts geändert'),
    });
  });

  it('unreachable worker', async () => {
    const { result, progress } = run({ unreachable: true });
    expect(await result).toEqual({ ok: false, reason: 'bad-status' });
    expect(progress.at(-1)?.message).toContain('nicht erreichbar');
  });

  it('a client list that is no list fails with bad-list', async () => {
    const w = createFakeWorker(defaultFakeData());
    const odd: FetchFn = (url, init) =>
      url.endsWith('/master-data/v1/clients')
        ? Promise.resolve({ status: 200, json: () => Promise.resolve({ items: [] }) })
        : w.fetchFn(url, init);
    expect(await fetchAll({ baseUrl: FAKE_BASE, key: 'test-key', fetchFn: odd })).toEqual({
      ok: false,
      reason: 'bad-list',
    });
  });

  it('refuses a non-local base URL without a request', async () => {
    const w = createFakeWorker(defaultFakeData());
    const r = await fetchAll({
      baseUrl: 'http://example.com:1',
      key: 'test-key',
      fetchFn: w.fetchFn,
    });
    expect(r.ok).toBe(false);
    expect(w.stats.requests).toEqual([]);
  });

  it('stops when the caller aborts', async () => {
    const ctl = new AbortController();
    const w = createFakeWorker(defaultFakeData());
    const r = await fetchAll({
      baseUrl: FAKE_BASE,
      key: 'test-key',
      fetchFn: w.fetchFn,
      signal: ctl.signal,
      onProgress: (p) => {
        if (p.step === 'clients') ctl.abort();
      },
    });
    expect(r).toEqual({ ok: false, reason: 'bad-status' });
  });
});

describe('fetchOne', () => {
  it('refreshes one mandate with its persons and flags the result partial', async () => {
    const w = createFakeWorker(defaultFakeData());
    const r = await fetchOne('10001', { baseUrl: FAKE_BASE, key: 'test-key', fetchFn: w.fetchFn });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.complete).toBe(false);
    expect(r.value.clients.map((c) => c.number)).toEqual(['10001']);
    expect(Object.keys(r.value.addressees).sort()).toEqual(['a-1', 'p-1', 'p-2']);
    expect(Object.keys(w.stats.addresseeCalls).sort()).toEqual(['a-1', 'p-1', 'p-2']);
  });

  it('unknown number: bad-id', async () => {
    const w = createFakeWorker(defaultFakeData());
    expect(
      await fetchOne('424242', { baseUrl: FAKE_BASE, key: 'test-key', fetchFn: w.fetchFn }),
    ).toEqual({ ok: false, reason: 'bad-id' });
  });
});
