import { test, expect } from '@playwright/test';

const API_URL = 'http://localhost:4000';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF',
);

async function registerUserAndShop(request: any, suffix: string) {
  const regRes = await request.post(`${API_URL}/auth/register`, {
    data: {
      name: `Owner ${suffix}`,
      email: `owner-${suffix}@smartprint.test`,
      password: 'password123',
    },
  });
  expect(regRes.ok()).toBeTruthy();
  const { accessToken } = await regRes.json();

  const shopRes = await request.post(`${API_URL}/shops`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: {
      name: `Shop ${suffix}`,
      slug: `shop-${suffix}`,
    },
  });
  expect(shopRes.ok()).toBeTruthy();
  const shop = await shopRes.json();
  return { accessToken, shop };
}

test.describe('Milestone A: Correctness, Security & UX', () => {
  test('landing page has zero horizontal overflow at 360x640 and no dead order-ID tracker', async ({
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

  test('token enumeration returns 404, signed URLs enforce ownership & no-store, state machine & price snapshot immutability hold', async ({
    request,
    page,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`;
    const tenantA = await registerUserAndShop(request, `a-${unique}`);
    const tenantB = await registerUserAndShop(request, `b-${unique}`);

    // Upload document to Tenant A
    const uploadRes = await request.post(`${API_URL}/documents/upload/${tenantA.shop.id}`, {
      multipart: {
        file: {
          name: 'test.pdf',
          mimeType: 'application/pdf',
          buffer: MINIMAL_PDF,
        },
      },
    });
    expect(uploadRes.ok()).toBeTruthy();
    const doc = await uploadRes.json();

    // Idempotent order submission (same idempotencyKey twice -> 1 order, same ticketNumber)
    const idempotencyKey = `idem-${unique}`;
    const orderPayload = {
      shopId: tenantA.shop.id,
      customerReference: 'Test User',
      idempotencyKey,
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
    };

    const order1Res = await request.post(`${API_URL}/orders`, { data: orderPayload });
    expect(order1Res.ok()).toBeTruthy();
    const order1 = await order1Res.json();

    const order2Res = await request.post(`${API_URL}/orders`, { data: orderPayload });
    expect(order2Res.ok()).toBeTruthy();
    const order2 = await order2Res.json();

    expect(order2.id).toBe(order1.id);
    expect(order2.ticketNumber).toBe(order1.ticketNumber);
    expect(order1.publicToken.length).toBeGreaterThanOrEqual(24);
    expect(order1.totalAmountPaise).toBe(400); // 1p * ₹2 (200p) * 2 copies = 400p

    // A1: Sequential orderCode returns 404 on /orders/track/:token
    const enumRes = await request.get(`${API_URL}/orders/track/${order1.orderCode}`);
    expect(enumRes.status()).toBe(404);

    // Valid publicToken returns 200
    const validTrackRes = await request.get(`${API_URL}/orders/track/${order1.publicToken}`);
    expect(validTrackRes.ok()).toBeTruthy();

    // A7: Cross-tenant document access denied (403)
    const crossSignedRes = await request.get(`${API_URL}/documents/${doc.id}/signed-url`, {
      headers: { Authorization: `Bearer ${tenantB.accessToken}` },
    });
    expect(crossSignedRes.status()).toBe(403);

    const crossPreviewRes = await request.get(`${API_URL}/documents/${doc.id}/preview`, {
      headers: { Authorization: `Bearer ${tenantB.accessToken}` },
    });
    expect(crossPreviewRes.status()).toBe(403);

    // Valid signed URL works with Cache-Control: no-store, and tampered sig is 401
    const signedRes = await request.get(`${API_URL}/documents/${doc.id}/signed-url`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
    });
    expect(signedRes.ok()).toBeTruthy();
    const { url: signedPath, expiresInSeconds } = await signedRes.json();
    expect(expiresInSeconds).toBeLessThanOrEqual(300);

    const fileRes = await request.get(`${API_URL}${signedPath}`);
    expect(fileRes.ok()).toBeTruthy();
    expect(fileRes.headers()['cache-control']).toBe('no-store');

    const tamperedRes = await request.get(`${API_URL}${signedPath}tamper`);
    expect(tamperedRes.status()).toBe(401);

    // A6: Update shop pricing -> existing order's snapshot & totalAmountPaise remain unchanged
    const priceUpdateRes = await request.patch(`${API_URL}/shops/${tenantA.shop.id}`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
      data: {
        pricingConfig: {
          policy: 'PER_PAGE_SIDE',
          rates: {
            A4_BW_SINGLE: 99,
            A4_BW_DOUBLE: 99,
            A4_COLOUR_SINGLE: 99,
            A4_COLOUR_DOUBLE: 99,
            A3_BW_SINGLE: 99,
            A3_BW_DOUBLE: 99,
            A3_COLOUR_SINGLE: 99,
            A3_COLOUR_DOUBLE: 99,
          },
        },
      },
    });
    expect(priceUpdateRes.ok()).toBeTruthy();

    const afterPricingTrack = await request.get(
      `${API_URL}/orders/track/${order1.publicToken}`,
    );
    const afterPricingBody = await afterPricingTrack.json();
    expect(afterPricingBody.totalAmountPaise).toBe(400);

    // A3: State machine valid & invalid transitions
    const invalidTrans = await request.patch(`${API_URL}/orders/${order1.id}/status`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
      data: { status: 'COMPLETED' },
    });
    expect(invalidTrans.status()).toBe(400);

    const toPrinting = await request.patch(`${API_URL}/orders/${order1.id}/status`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
      data: { status: 'PRINTING' },
    });
    expect(toPrinting.ok()).toBeTruthy();

    // Non-financial revert-status works
    const reverted = await request.post(`${API_URL}/orders/${order1.id}/revert-status`, {
      headers: { Authorization: `Bearer ${tenantA.accessToken}` },
    });
    expect(reverted.ok()).toBeTruthy();
    const revertedBody = await reverted.json();
    expect(revertedBody.orderStatus).toBe('WAITING_IN_QUEUE');

    // UI check: customer storefront submits -> one-time submitted banner shows once and disappears on reload
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/shop/${tenantA.shop.slug}`, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'ui-test.pdf',
      mimeType: 'application/pdf',
      buffer: MINIMAL_PDF,
    });
    await page.getByRole('button', { name: /Submit Print Order/i }).click();
    await page.waitForURL('**/track/**', { timeout: 15_000 });
    expect(page.url()).not.toContain('submitted=1');
    expect(page.url()).not.toContain('SP-');

    await expect(
      page.getByText('Your printing order has been submitted!'),
    ).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(
      page.getByText('Your printing order has been submitted!'),
    ).toHaveCount(0);
  });
});
