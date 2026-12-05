import { expect, test } from '@playwright/test';

const qrToken = process.env.QRA_TEST_QR_TOKEN;

test('real browser request, public status, explicit live consent and recovery', async ({ page, context }) => {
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
  await expect(page.getByText('Location captured', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Request assistance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
  await expect(page.getByText('Initial location sent', { exact: true })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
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
});
