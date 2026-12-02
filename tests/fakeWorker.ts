import type {
  WorkerAddressee,
  WorkerApi,
  WorkerClient,
  WorkerFailure,
  WorkerHttpResponse,
  WorkerLegalForm,
  WorkerRelationship,
  WorkerResponse,
} from '../src/logic/index.ts';

export interface FakeData {
  clients: WorkerClient[];
  addressees: WorkerAddressee[];
  relationships: WorkerRelationship[];
  legalForms: WorkerLegalForm[];
  datev?: 'erreichbar' | 'nicht erreichbar';
  /** Addressee ids whose `expand=*` call answers 406 this many times before it works (99 = never). */
  flaky406?: Record<string, number>;
  /** Addressee ids whose relationship filter answers 400. */
  badFilter?: string[];
}

/** Test double of worker interface v1 (docs/uebergabe-datev.md): in-memory, invented data, no network. */
export function fakeWorker(data: FakeData): WorkerApi & { calls: string[] } {
  const calls: string[] = [];
  const failed406: Record<string, number> = {};
  const json = (status: number, body: unknown): WorkerHttpResponse => ({ status, body });
  return {
    calls,
    async status() {
      return json(200, {
        version: 'v1-test',
        datev: data.datev ?? 'erreichbar',
        pfade: ['master-data/v1/clients', 'master-data/v1/addressees/{id}'],
      });
    },
    async datev(path: string) {
      calls.push(path);
      if (path === 'master-data/v1/clients') return json(200, data.clients);
      if (path === 'master-data/v1/legal-forms') return json(200, data.legalForms);
      const a = /^master-data\/v1\/addressees\/([^?]+)\?expand=\*$/.exec(path);
      if (a) {
        const id = a[1]!;
        if ((failed406[id] ?? 0) < (data.flaky406?.[id] ?? 0)) {
          failed406[id] = (failed406[id] ?? 0) + 1;
          return json(406, { fehler: 'nicht-akzeptiert', text: 'erfundene 406' });
        }
        const found = data.addressees.find((x) => String(x.id) === id);
        return found ? json(200, found) : json(404, {});
      }
      const r = /^master-data\/v1\/relationships\?filter=(has|is)_addressee_id eq (.+)$/.exec(path);
      if (r) {
        if (data.badFilter?.includes(r[2]!)) return json(400, {});
        const side = r[1] === 'has' ? 'has_addressee_id' : 'is_addressee_id';
        return json(
          200,
          data.relationships.filter((x) => String(x[side]) === r[2]),
        );
      }
      return json(403, { fehler: 'pfad-nicht-erlaubt', text: 'erfunden' });
    },
  };
}

/**
 * The fetch order of section 4 of the handover, sequential, 406 retried 3 times (no waiting in tests).
 * `follow`: also fetch the relationships of every addressee that a relationship leads to (a company that holds a
 * company, the spouse of a shareholder; step 5 of the handover says "je Adressat beider Seiten"), until nothing new is
 * reached, so a chain up to the people is complete.
 */
export async function fetchAll(
  api: WorkerApi,
  options: { follow?: boolean } = {},
): Promise<WorkerResponse | { error: string }> {
  const st = await api.status();
  if ((st.body as { datev?: string }).datev !== 'erreichbar')
    return { error: 'datev-nicht-erreichbar' };
  const legalForms = (await api.datev('master-data/v1/legal-forms')).body as WorkerLegalForm[];
  const clients = (await api.datev('master-data/v1/clients')).body as WorkerClient[];
  const failures: WorkerFailure[] = [];
  const addressees = new Map<string, WorkerAddressee>();
  const relationships: WorkerRelationship[] = [];
  const fetchAddressee = async (id: string) => {
    if (addressees.has(id)) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await api.datev(`master-data/v1/addressees/${id}?expand=*`);
      if (r.status === 200) {
        addressees.set(id, r.body as WorkerAddressee);
        return;
      }
      if (r.status !== 406 || attempt === 3) {
        failures.push({ ref: `addressee ${id}`, status: r.status });
        return;
      }
    }
  };
  const expanded = new Set<string>();
  const queue: string[] = [];
  const expand = async (id: string) => {
    expanded.add(id);
    for (const side of ['has', 'is']) {
      const r = await api.datev(
        `master-data/v1/relationships?filter=${side}_addressee_id eq ${id}`,
      );
      if (r.status !== 200) {
        failures.push({ ref: `relationships ${id}`, status: r.status });
        continue;
      }
      for (const rel of r.body as WorkerRelationship[]) {
        relationships.push(rel);
        await fetchAddressee(String(rel.has_addressee_id));
        await fetchAddressee(String(rel.is_addressee_id));
        if (options.follow) queue.push(String(rel.has_addressee_id), String(rel.is_addressee_id));
      }
    }
  };
  for (const c of clients) {
    const id = String(c.natural_person_id ?? c.legal_person_id);
    await fetchAddressee(id);
    await expand(id);
  }
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (!expanded.has(id)) await expand(id);
  }
  return { clients, addressees: [...addressees.values()], relationships, legalForms, failures };
}
