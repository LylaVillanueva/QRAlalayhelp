import { expect, test } from '@playwright/test';

const qrToken = process.env.QRA_TEST_QR_TOKEN;

test('real browser request, status, live consent, stop and independent cancellation', async ({ page, context, request }) => {
  expect(qrToken, 'the isolated database fixture must provide a QR token').toMatch(/^[A-Za-z0-9_-]{32,64}$/);
  await context.grantPermissions(['geolocation']);
  await page.addInitScript(() => {
    let capturedAt = Date.now();
    let nextWatchId = 1;
    const watchers = new Map();
    const position = () => {
      capturedAt += 1_000;
      return {
        coords: { latitude: 14.6012, longitude: 120.9714, accuracy: 11 },
        timestamp: capturedAt,
      };
    };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(success) { setTimeout(() => success(position()), 0); },
        watchPosition(success) {
          const id = nextWatchId++;
          const timer = setTimeout(() => {
            if (watchers.has(id)) success(position());
          }, 0);
          watchers.set(id, timer);
          return id;
        },
        clearWatch(id) {
          clearTimeout(watchers.get(id));
          watchers.delete(id);
        },
      },
    });
  });

  let startCalls = 0;
  let publicStatus = null;
  let stoppedStatus = null;
  let qrViewResult = null;
  const consentDecisions = [];
  let addressLookupCalls = 0;
  await page.route('**/functions/v1/location-share', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'consent') {
      consentDecisions.push({
        type: body.consentType,
        granted: body.granted,
        idempotencyKey: body.idempotencyKey,
        requestToken: body.requestToken,
        locationToken: body.locationToken,
      });
      // Exercise the real local Edge Function so the database records the
      // consent before request creation. A mock acknowledgment here made the
      // request RPC correctly discard the test GPS point.
      await route.continue();
      return;
    }
    if (body?.action === 'resolve_initial_address') {
      addressLookupCalls += 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        data: { resolved: true, saved: true, estimatedAddress: '[SYNTHETIC] Juan Luna Street, Tondo, Manila' },
      }) });
      return;
    }
    await route.continue();
  });
  page.on('request', (request) => {
    if (!request.url().endsWith('/functions/v1/location-share')) return;
    try {
      if (request.postDataJSON()?.action === 'start') startCalls += 1;
    } catch { /* Ignore requests without JSON bodies. */ }
  });
  page.on('response', async (response) => {
    if (response.url().endsWith('/functions/v1/public-qr-view')) {
      try {
        const body = await response.json();
        qrViewResult = { status: response.status(), active: body?.data?.active === true, errorCode: body?.error?.code ?? null };
      } catch { qrViewResult = { status: response.status(), active: false, errorCode: 'INVALID_JSON' }; }
    }
    if (response.status() !== 200) return;
    if (response.url().endsWith('/functions/v1/public-assistance-status')) {
      try { publicStatus = (await response.json())?.data ?? null; } catch { /* Ignore non-JSON error bodies. */ }
    }
    if (response.url().endsWith('/functions/v1/location-share')) {
      try {
        const body = (await response.json())?.data;
        if (body?.terminationReason === 'manual_stop') stoppedStatus = body;
      } catch { /* Ignore non-JSON error bodies. */ }
    }
  });

  await page.goto(`/scan/${qrToken}`);
  try {
    await expect(page.getByRole('heading', { name: 'Request assistance' })).toBeVisible();
  } catch (error) {
    const headings = await page.getByRole('heading').allTextContents().catch(() => []);
    const alerts = await page.getByRole('alert').allTextContents().catch(() => []);
    console.log(`Public QR browser diagnostic: ${JSON.stringify({ qrViewResult, headings, alerts })}`);
    throw error;
  }
  await page.getByRole('button', { name: 'Use my current location' }).click();
  const gpsConsentDialog = page.getByRole('dialog');
  await expect(gpsConsentDialog).toContainText('Share one location');
  await expect(gpsConsentDialog).toContainText('Kept for at most 30 minutes');
  await gpsConsentDialog.getByRole('checkbox', { name: 'Also find an approximate street address (optional).' }).check();
  await gpsConsentDialog.getByRole('button', { name: 'Use my current location', exact: true }).click();
  await expect(page.getByText('Location captured', { exact: true })).toBeVisible();
  const submitResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith('/functions/v1/submit-assistance-request'));
  await page.getByRole('button', { name: 'Request assistance', exact: true }).click();
  const submitResponse = await submitResponsePromise;
  expect(submitResponse.status()).toBe(200);
  const submitBody = await submitResponse.json();
  const requestToken = submitBody?.data?.requestToken;
  expect(requestToken).toMatch(/^[A-Za-z0-9_-]{40,64}$/);
  await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
  await expect(page.getByText('Initial location sent', { exact: true })).toBeVisible();
  await expect(page.getByText('[SYNTHETIC] Juan Luna Street, Tondo, Manila')).toBeVisible();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  expect(addressLookupCalls).toBe(1);
  expect(consentDecisions.map((decision) => decision.type)).toEqual(['one_time_gps', 'external_address_lookup']);
  const firstConsent = consentDecisions[0];
  expect(consentDecisions.every((decision) => decision.granted === true
    && decision.idempotencyKey === firstConsent.idempotencyKey
    && decision.requestToken === firstConsent.requestToken
    && decision.locationToken === firstConsent.locationToken)).toBe(true);
  expect(startCalls).toBe(0);

  let failNextStatus = true;
  await page.route('**/functions/v1/public-assistance-status', async (route) => {
    if (failNextStatus) {
      failNextStatus = false;
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(() => publicStatus?.initialLocationSubmitted).toBe(true);
  expect(publicStatus?.initialLocationRetained).toBe(true);
  expect(Object.keys(publicStatus ?? {}).some((key) => /latitude|longitude|coordinate|token/i.test(key))).toBe(false);
  await expect(page.getByText('The initial location is still retained temporarily.', { exact: true })).toBeVisible();

  await page.unroute('**/functions/v1/public-assistance-status');
  await page.reload();
  try {
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
  } catch (error) {
    const reloadState = await page.evaluate(() => {
      const savedEntries = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith('qralalay.public-request.')) continue;
        try {
          const saved = JSON.parse(localStorage.getItem(key) || 'null');
          savedEntries.push({ hasRequest: Boolean(saved?.requestToken), hasLocation: Boolean(saved?.locationToken) });
        } catch { savedEntries.push({ unreadable: true }); }
      }
      return {
        headings: [...document.querySelectorAll('h1,h2,h3')].map((element) => element.textContent?.trim()).filter(Boolean),
        alerts: [...document.querySelectorAll('[role="alert"]')].map((element) => element.textContent?.trim()).filter(Boolean),
        savedEntries,
      };
    });
    const statusSummary = publicStatus ? {
      status: ['new', 'in_progress', 'escalated', 'closed'].includes(publicStatus.status) ? publicStatus.status : 'other',
      cancelled: publicStatus.cancelled === true,
      initialSubmitted: publicStatus.initialLocationSubmitted === true,
      initialRetained: publicStatus.initialLocationRetained === true,
    } : null;
    console.log(`Safe reload state: ${JSON.stringify({ qrViewResult, statusSummary, reloadState })}`);
    throw error;
  }
  await expect(page.getByText('Initial location sent', { exact: true })).toBeVisible();
  expect(startCalls).toBe(0);

  await page.getByRole('button', { name: 'Start live location', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Start sharing', exact: true }).click();
  await expect(page.getByText('Sharing live location', { exact: true })).toBeVisible();
  expect(startCalls).toBe(1);

  await page.reload();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  expect(startCalls).toBe(1);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await expect(page.getByText('Live location stopped', { exact: true })).toBeVisible();
  await expect.poll(() => stoppedStatus?.terminationReason).toBe('manual_stop');
  expect(typeof stoppedStatus?.terminatedAt).toBe('string');
  expect(Object.keys(stoppedStatus ?? {}).some((key) => /latitude|longitude|coordinate|token/i.test(key))).toBe(false);

  const cancelResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith('/functions/v1/cancel-assistance-request'));
  await page.getByRole('button', { name: /Cancel request/ }).click();
  const cancellationDialog = page.getByRole('alertdialog');
  await expect(cancellationDialog).toContainText('Canceling stops updates and removes temporary location.');
  await cancellationDialog.getByRole('button', { name: 'Cancel request', exact: true }).click();
  const cancelResponse = await cancelResponsePromise;
  expect(cancelResponse.status()).toBe(200);
  expect((await cancelResponse.json())?.data?.cancelled).toBe(true);
  await expect(page.getByText('Your previous request was cancelled. You can send a new one if needed.', { exact: true })).toBeVisible();

  const supabaseUrl = process.env.PLAYWRIGHT_SUPABASE_URL;
  const anonKey = process.env.PLAYWRIGHT_SUPABASE_ANON_KEY;
  expect(supabaseUrl).toBeTruthy();
  expect(anonKey).toBeTruthy();
  const statusResponse = await request.post(`${supabaseUrl}/functions/v1/public-assistance-status`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    data: { requestToken },
  });
  expect(statusResponse.status()).toBe(200);
  const cancelledStatus = (await statusResponse.json())?.data;
  expect(cancelledStatus?.cancelled).toBe(true);
  expect(cancelledStatus?.status).toBe('closed');
  expect(cancelledStatus?.initialLocationSubmitted).toBe(true);
  expect(cancelledStatus?.initialLocationRetained).toBe(false);
  expect(Object.keys(cancelledStatus ?? {}).some((key) => /latitude|longitude|coordinate|token/i.test(key))).toBe(false);
});
