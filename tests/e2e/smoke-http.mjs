import assert from 'node:assert/strict';

const BASE_URL = (process.env.BASE_URL ?? 'http://127.0.0.1:3099').replace(/\/$/, '');

const HTML_ROUTES = [
  '/',
  '/lots',
  '/lots/gedeb-worka-sakaro-g1-washed',
  '/origins',
  '/checkout',
  '/compliance',
  '/roasters',
  '/login',
  '/register',
];

function checkSecurityHeaders(headers, label) {
  const csp = headers.get('content-security-policy') ?? '';
  assert.ok(csp.length > 0, `${label}: missing Content-Security-Policy`);
  assert.ok(
    csp.includes('upgrade-insecure-requests'),
    `${label}: CSP missing upgrade-insecure-requests`,
  );
  assert.equal(headers.get('x-frame-options'), 'DENY', `${label}: X-Frame-Options must be DENY`);
  assert.equal(
    headers.get('x-content-type-options'),
    'nosniff',
    `${label}: X-Content-Type-Options must be nosniff`,
  );
  assert.ok(headers.get('referrer-policy'), `${label}: missing Referrer-Policy`);
  assert.ok(
    headers.get('strict-transport-security'),
    `${label}: missing Strict-Transport-Security`,
  );
  assert.equal(headers.get('x-powered-by'), null, `${label}: X-Powered-By must be stripped`);
}

async function run() {
  const results = [];

  for (const route of HTML_ROUTES) {
    const res = await fetch(`${BASE_URL}${route}`, { redirect: 'manual' });
    const body = await res.text();
    assert.equal(res.status, 200, `GET ${route} expected 200, got ${res.status}`);
    assert.ok(body.length > 200, `GET ${route} returned unexpectedly small HTML (${body.length}B)`);
    assert.ok(!body.includes('__next_error__'), `GET ${route} contains __next_error__`);
    checkSecurityHeaders(res.headers, `GET ${route}`);
    results.push({
      check: `GET ${route}`,
      status: res.status,
      bytes: body.length,
      cacheControl: res.headers.get('cache-control') ?? '-',
      cspUpgrade: (res.headers.get('content-security-policy') ?? '').includes('upgrade-insecure-requests'),
      xfo: res.headers.get('x-frame-options'),
      xcto: res.headers.get('x-content-type-options'),
      hsts: Boolean(res.headers.get('strict-transport-security')),
      referrerPolicy: res.headers.get('referrer-policy'),
    });
  }

  // API GET checks
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const healthJson = await healthRes.json();
  assert.equal(healthRes.status, 200, `GET /api/health expected 200, got ${healthRes.status}`);
  assert.equal(healthJson.status, 'ok', 'GET /api/health status must be ok');
  assert.equal(
    healthJson.stripeUsdEnabled,
    false,
    'GET /api/health stripeUsdEnabled must be false while ENABLE_STRIPE_USD=false',
  );
  results.push({
    check: 'GET /api/health',
    status: healthRes.status,
    cacheControl: healthRes.headers.get('cache-control') ?? '-',
    note: `db=${healthJson.db} driver=${healthJson.dbDriver} redis=${healthJson.redis} stripeUsdEnabled=${healthJson.stripeUsdEnabled}`,
  });

  const lotsRes = await fetch(`${BASE_URL}/api/lots`);
  const lotsJson = await lotsRes.json();
  assert.equal(lotsRes.status, 200, `GET /api/lots expected 200, got ${lotsRes.status}`);
  const lotsCC = lotsRes.headers.get('cache-control') ?? '';
  assert.ok(lotsCC.length > 0, 'GET /api/lots missing Cache-Control header');
  assert.ok(Array.isArray(lotsJson.lots) && lotsJson.lots.length >= 1, 'GET /api/lots returned empty lots');
  results.push({
    check: 'GET /api/lots',
    status: lotsRes.status,
    cacheControl: lotsCC,
    note: `count=${lotsJson.count}`,
  });

  const originsRes = await fetch(`${BASE_URL}/api/origins`);
  const originsJson = await originsRes.json();
  assert.equal(originsRes.status, 200, `GET /api/origins expected 200, got ${originsRes.status}`);
  const originsCC = originsRes.headers.get('cache-control') ?? '';
  assert.ok(originsCC.length > 0, 'GET /api/origins missing Cache-Control header');
  assert.ok(
    Array.isArray(originsJson.origins) && originsJson.origins.length >= 1,
    'GET /api/origins returned empty origins',
  );
  results.push({
    check: 'GET /api/origins',
    status: originsRes.status,
    cacheControl: originsCC,
    note: `origins=${originsJson.origins.length}`,
  });

  const fxRes = await fetch(`${BASE_URL}/api/fx-quotes/current`);
  const fxJson = await fxRes.json();
  assert.equal(fxRes.status, 200, `GET /api/fx-quotes/current expected 200, got ${fxRes.status}`);
  assert.ok(fxJson.quote, 'GET /api/fx-quotes/current missing quote');
  results.push({
    check: 'GET /api/fx-quotes/current',
    status: fxRes.status,
    cacheControl: fxRes.headers.get('cache-control') ?? '-',
    note: `pair=${fxJson.quote.pair ?? 'USD_ETB'} source=${fxJson.quote.source ?? 'seeded'}`,
  });

  // Fail-closed security & malformed-URI checks
  const cronRes = await fetch(`${BASE_URL}/api/cron/reorders`, { method: 'POST' });
  assert.equal(cronRes.status, 401, `POST /api/cron/reorders (no auth) expected 401, got ${cronRes.status}`);
  results.push({
    check: 'POST /api/cron/reorders (no auth)',
    status: cronRes.status,
    cacheControl: cronRes.headers.get('cache-control') ?? '-',
    note: 'fail-closed',
  });

  const stripeRes = await fetch(`${BASE_URL}/api/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(stripeRes.status, 503, `POST /api/webhooks/stripe expected 503, got ${stripeRes.status}`);
  results.push({
    check: 'POST /api/webhooks/stripe',
    status: stripeRes.status,
    cacheControl: stripeRes.headers.get('cache-control') ?? '-',
    note: 'ENABLE_STRIPE_USD=false gate',
  });

  const badUriRes = await fetch(`${BASE_URL}/origins/%E0%A4%A`);
  const badUriBody = await badUriRes.text();
  // Next.js 15 rejects malformed percent-encoding at the router boundary with 400 (or app-level 404); never 500.
  assert.ok(
    badUriRes.status === 404 || badUriRes.status === 400,
    `GET /origins/%E0%A4%A expected 400 or 404 (not 500), got ${badUriRes.status}`,
  );
  results.push({
    check: 'GET /origins/%E0%A4%A',
    status: badUriRes.status,
    cacheControl: badUriRes.headers.get('cache-control') ?? '-',
    note: `malformed URI safely rejected (not 500); bodyBytes=${badUriBody.length}`,
  });

  const badApiUriRes = await fetch(`${BASE_URL}/api/origins/%E0%A4%A`);
  assert.ok(
    badApiUriRes.status === 404 || badApiUriRes.status === 400,
    `GET /api/origins/%E0%A4%A expected 400 or 404 (not 500), got ${badApiUriRes.status}`,
  );
  results.push({
    check: 'GET /api/origins/%E0%A4%A',
    status: badApiUriRes.status,
    cacheControl: badApiUriRes.headers.get('cache-control') ?? '-',
    note: 'malformed API URI safely rejected (not 500)',
  });

  console.log(JSON.stringify({ ok: true, baseUrl: BASE_URL, checks: results }, null, 2));
}

run().catch((err) => {
  console.error('SMOKE_FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
