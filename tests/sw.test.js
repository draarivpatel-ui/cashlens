import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SW_SOURCE = readFileSync(join(ROOT, 'sw.js'), 'utf-8');
const ORIGIN = 'https://app.example';

// Minimal service worker harness: loads sw.js with a mocked Cache API and
// dispatches synthetic lifecycle events. The origin-wide caches.match()
// is wired to throw so any unscoped cache read fails loudly.
function createSwHarness() {
  const listeners = {};
  const stores = new Map(); // cacheName -> Map(url -> response)
  const fetchCalls = [];

  const stripSearch = (url) => {
    const u = new URL(url);
    u.search = '';
    return u.href;
  };

  const makeCache = (name) => ({
    addAll: async (assets) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      for (const a of assets) {
        const url = new URL(a, ORIGIN + '/').href;
        store.set(url, { url, ok: true, status: 200, from: 'precache' });
      }
    },
    match: async (request, options = {}) => {
      const store = stores.get(name);
      if (!store) return undefined;
      const raw = typeof request === 'string' ? new URL(request, ORIGIN + '/').href : request.url;
      if (options.ignoreSearch) {
        const target = stripSearch(raw);
        for (const [k, v] of store) {
          if (stripSearch(k) === target) return v;
        }
        return undefined;
      }
      return store.get(raw);
    },
    put: async (request, response) => {
      if (!stores.has(name)) stores.set(name, new Map());
      stores.get(name).set(request.url, response);
    }
  });

  const caches = {
    open: async (name) => makeCache(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async () => {
      throw new Error('origin-wide caches.match() must not be used');
    }
  };

  const fetchMock = async (request) => {
    const url = typeof request === 'string' ? request : request.url;
    fetchCalls.push(url);
    const response = {
      url,
      ok: true,
      status: 200,
      from: 'network',
      clone() { return { ...this, clone: this.clone }; }
    };
    return response;
  };

  const self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: () => {} },
    location: { origin: ORIGIN }
  };

  const ResponseMock = { error: () => ({ error: true }) };

  const load = new Function('self', 'caches', 'fetch', 'Response', SW_SOURCE);
  load(self, caches, fetchMock, ResponseMock);

  return { listeners, stores, fetchCalls };
}

function makeEvent(request) {
  const waits = [];
  const responds = [];
  const event = {
    request,
    waitUntil: (p) => { waits.push(p); },
    respondWith: (p) => { responds.push(p); }
  };
  return { event, waits, responds };
}

function getRequest(url, mode = 'same-origin') {
  return { url, mode, method: 'GET' };
}

async function installSw(harness) {
  const { event, waits } = makeEvent({ url: ORIGIN + '/', mode: 'navigate', method: 'GET' });
  harness.listeners.install(event);
  assert.equal(waits.length, 1, 'install must register waitUntil synchronously');
  await Promise.all(waits);
}

describe('service worker (sw.js)', () => {
  test('cache name is cashlens-v6', () => {
    assert.ok(SW_SOURCE.includes("'cashlens-v6'"), 'sw.js must use the cashlens-v6 cache');
  });

  test('never calls origin-wide caches.match()', () => {
    assert.ok(!SW_SOURCE.includes('caches.match('), 'cache reads must be scoped to caches.open(CACHE_NAME)');
  });

  test('passes ignoreSearch to cache match lookups', () => {
    assert.ok(SW_SOURCE.includes('ignoreSearch: true'), 'cache.match must use ignoreSearch: true');
  });

  test('install precaches all assets into cashlens-v6', async () => {
    const h = createSwHarness();
    await installSw(h);
    assert.ok(h.stores.has('cashlens-v6'), 'cashlens-v6 cache must exist after install');
    const store = h.stores.get('cashlens-v6');
    assert.ok(store.has(ORIGIN + '/index.html'), 'index.html must be precached');
    assert.ok(store.has(ORIGIN + '/css/styles.css'), 'styles.css must be precached');
  });

  test('activate deletes only old cashlens-* caches', async () => {
    const h = createSwHarness();
    h.stores.set('cashlens-v5', new Map());
    h.stores.set('other-app-v1', new Map());
    await installSw(h);
    const { event, waits } = makeEvent({ url: ORIGIN + '/', mode: 'navigate', method: 'GET' });
    h.listeners.activate(event);
    assert.equal(waits.length, 1, 'activate must register waitUntil synchronously');
    await Promise.all(waits);
    assert.ok(!h.stores.has('cashlens-v5'), 'old cashlens-v5 cache must be deleted');
    assert.ok(h.stores.has('other-app-v1'), 'other apps caches must be preserved');
    assert.ok(h.stores.has('cashlens-v6'), 'current cache must be preserved');
  });

  test('navigation requests serve index.html from the scoped cache', async () => {
    const h = createSwHarness();
    await installSw(h);
    const { event, responds } = makeEvent(getRequest(ORIGIN + '/', 'navigate'));
    h.listeners.fetch(event);
    assert.equal(responds.length, 1);
    const response = await responds[0];
    assert.equal(response.from, 'precache');
    assert.equal(response.url, ORIGIN + '/index.html');
    assert.equal(h.fetchCalls.length, 0, 'navigation must not hit the network when cached');
  });

  test('cache hit serves the asset without network', async () => {
    const h = createSwHarness();
    await installSw(h);
    const { event, responds } = makeEvent(getRequest(ORIGIN + '/css/styles.css'));
    h.listeners.fetch(event);
    const response = await responds[0];
    assert.equal(response.from, 'precache');
    assert.equal(h.fetchCalls.length, 0);
  });

  test('query-string requests match cached assets via ignoreSearch', async () => {
    const h = createSwHarness();
    await installSw(h);
    const { event, responds } = makeEvent(getRequest(ORIGIN + '/css/styles.css?v=2'));
    h.listeners.fetch(event);
    const response = await responds[0];
    assert.equal(response.from, 'precache', 'styles.css?v=2 must match cached styles.css');
    assert.equal(h.fetchCalls.length, 0);
  });

  test('cache miss fetches network and registers waitUntil synchronously', async () => {
    const h = createSwHarness();
    await installSw(h);
    const { event, waits, responds } = makeEvent(getRequest(ORIGIN + '/js/extra.js'));
    h.listeners.fetch(event);
    // waitUntil must be called during dispatch, before any promise resolves.
    // A fire-and-forget cache.put or a waitUntil inside .then() fails here.
    assert.equal(waits.length, 1, 'waitUntil must be registered synchronously during fetch dispatch');
    const response = await responds[0];
    assert.equal(response.from, 'network');
    assert.deepEqual(h.fetchCalls, [ORIGIN + '/js/extra.js']);
    await Promise.all(waits);
    const store = h.stores.get('cashlens-v6');
    assert.ok(store.has(ORIGIN + '/js/extra.js'), 'runtime response must be written to the cache');
  });

  test('cross-origin responses are not cached', async () => {
    const h = createSwHarness();
    await installSw(h);
    const { event, waits, responds } = makeEvent(getRequest('https://cdn.example.com/lib.js', 'cors'));
    h.listeners.fetch(event);
    await responds[0];
    await Promise.all(waits);
    const store = h.stores.get('cashlens-v6');
    assert.ok(!store.has('https://cdn.example.com/lib.js'), 'cross-origin response must not be cached');
  });
});
