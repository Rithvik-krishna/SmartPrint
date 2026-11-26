import { test, expect } from '@playwright/test';

const API_URL = 'http://localhost:4000';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF',
);

async function registerUserAndShop(request: any, suffix: string) {
  const regRes = await request.post(`${API_URL}/auth/register`, {
    data: {
      name: `Owner ${suffix}`,
      email: `e2e-${suffix}@smartprint.test`,
      password: 'password123',
    },
  });
  expect(regRes.ok()).toBeTruthy();
  const { accessToken } = await regRes.json();

  const shopRes = await request.post(`${API_URL}/shops`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: {
      name: `Shop ${suffix}`,
      slug: `e2e-shop-${suffix}`,
    },
  });
  expect(shopRes.ok()).toBeTruthy();
  const shop = await shopRes.json();
  return { accessToken, shop };
}

test.describe('Milestone A.1: Focused E2E Tests', () => {
  test('landing page has zero horizontal overflow at 360x640 and hides order-ID tracker', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    await expect(page.getByText('Track Your Print Order')).toHaveCount(0);
  });

  test('sequential orderCode enumeration returns 404 on tracking API', async ({ request }) => {
    const unique = `${Date.now().toString().slice(-6)}-enum`;
    const { shop } = await registerUserAndShop(request, unique);
    const uploadRes = await request.post(`${API_URL}/documents/upload/${shop.id}`, {
      multipart: {
        file: { name: 'doc.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
      },
    });
    const doc = await uploadRes.json();

    const orderRes = await request.post(`${API_URL}/orders`, {
      data: {
        shopId: shop.id,
        items: [
          {
            documentId: doc.id,
            colourMode: 'BW',
            duplexMode: 'SINGLE_SIDED',
            paperSize: 'A4',
            orientation: 'PORTRAIT',
            copies: 1,
          },
        ],
      },
    });
    const order = await orderRes.json();

    const enumRes = await request.get(`${API_URL}/orders/track/${order.orderCode}`);
    expect(enumRes.status()).toBe(404);
  });

  test('signed document URLs enforce shop ownership, no-store, and reject tampering', async ({
    request,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-sig`;
    const tenantA = await registerUserAndShop(request, `a-${unique}`);
    const tenantB = await registerUserAndShop(request, `b-${unique}`);

    const uploadRes = await request.post(`${API_URL}/documents/upload/${tenantA.shop.id}`, {
      multipart: {
        file: { name: 'priv.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
      },
    });
    const doc = await uploadRes.json();

    const crossRes = await request.get(`${API_URL}/documents/${doc.id}/signed-url`, {
      headers: { Authorization: `Bearer ${tenantB.accessToken}` },
    });
    expect(crossRes.status()).toBe(403);

    const signedRes = await request.get(`${API_URL}/documents/${doc.id}/signed-url`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
    });
    expect(signedRes.ok()).toBeTruthy();
    const { url, expiresInSeconds } = await signedRes.json();
    expect(expiresInSeconds).toBeLessThanOrEqual(300);

    const fileRes = await request.get(`${API_URL}${url}`);
    expect(fileRes.ok()).toBeTruthy();
    expect(fileRes.headers()['cache-control']).toBe('no-store');

    const tampered = await request.get(`${API_URL}${url}x`);
    expect(tampered.status()).toBe(401);
  });

  test('price snapshot remains immutable after shop pricing update', async ({ request }) => {
    const unique = `${Date.now().toString().slice(-6)}-snap`;
    const { accessToken, shop } = await registerUserAndShop(request, unique);
    const uploadRes = await request.post(`${API_URL}/documents/upload/${shop.id}`, {
      multipart: {
        file: { name: 'snap.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
      },
    });
    const doc = await uploadRes.json();

    const order = await (
      await request.post(`${API_URL}/orders`, {
        data: {
          shopId: shop.id,
          items: [
            {
              documentId: doc.id,
              colourMode: 'BW',
              duplexMode: 'SINGLE_SIDED',
              paperSize: 'A4',
              orientation: 'PORTRAIT',
              copies: 2,
            },
          ],
        },
      })
    ).json();
    expect(order.totalAmountPaise).toBe(400);

    await request.patch(`${API_URL}/shops/${shop.id}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        pricingConfig: {
          policy: 'PER_PAGE_SIDE',
          rates: {
            A4_BW_SINGLE: 50,
            A4_BW_DOUBLE: 80,
            A4_COLOUR_SINGLE: 100,
            A4_COLOUR_DOUBLE: 180,
            A3_BW_SINGLE: 90,
            A3_BW_DOUBLE: 150,
            A3_COLOUR_SINGLE: 200,
            A3_COLOUR_DOUBLE: 350,
          },
        },
      },
    });

    const tracked = await (
      await request.get(`${API_URL}/orders/track/${order.publicToken}`)
    ).json();
    expect(tracked.totalAmountPaise).toBe(400);
  });

  test('customer submission redirects to publicToken, shows one-time banner, sets privacy headers, and shows price adjustment', async ({
    request,
    page,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-ui`;
    const { accessToken, shop } = await registerUserAndShop(request, unique);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/shop/${shop.slug}`, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"]').first().setInputFiles({
      name: 'ui-test.pdf',
      mimeType: 'application/pdf',
      buffer: MINIMAL_PDF,
    });
    await page.getByRole('button', { name: /Review Order/i }).click();
    await page
      .getByPlaceholder('Required so the shopkeeper can call your name')
      .fill('Aarav');
    await page.getByRole('button', { name: /Submit Print Order/i }).click();
    await page.waitForURL('**/track/**', { timeout: 15_000 });

    const trackUrl = page.url();
    expect(trackUrl).not.toContain('submitted=1');
    expect(trackUrl).not.toContain('SP-');

    const publicToken = trackUrl.split('/track/')[1];
    await expect(
      page.getByText('Your printing order has been submitted!'),
    ).toBeVisible();

    // Verify page response headers on /track/<publicToken>
    const docResp = await page.reload({ waitUntil: 'networkidle' });
    expect(docResp?.headers()['referrer-policy']).toBe('no-referrer');
    expect(docResp?.headers()['x-robots-tag']).toBe('noindex');

    // Banner disappears on reload
    await expect(
      page.getByText('Your printing order has been submitted!'),
    ).toHaveCount(0);

    // Owner adds price adjustment -> visible to customer with reason
    const tracked = await (
      await request.get(`${API_URL}/orders/track/${publicToken}`)
    ).json();

    await request.post(`${API_URL}/orders/${tracked.id}/adjust-price`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { amountPaise: 1000, reason: 'Spiral binding' },
    });

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('Spiral binding')).toBeVisible();
    await expect(page.getByText('₹12.00', { exact: true })).toBeVisible();
  });
});
