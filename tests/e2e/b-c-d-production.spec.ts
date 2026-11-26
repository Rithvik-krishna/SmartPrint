import { test, expect } from '@playwright/test';

const API_URL = 'http://localhost:4000';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF',
);

async function setupShop(request: any, suffix: string) {
  const email = `bcd-${suffix}@smartprint.test`;
  const password = 'password123';
  const reg = await request.post(`${API_URL}/auth/register`, {
    data: { name: `Prod Owner ${suffix}`, email, password },
  });
  expect(reg.ok(), `Register failed: ${reg.status()}`).toBeTruthy();
  const { accessToken } = await reg.json();

  const shop = await (
    await request.post(`${API_URL}/shops`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: {
        name: `Prod Shop ${suffix}`,
        slug: `prod-shop-${suffix}`,
      },
    })
  ).json();

  await request.patch(`${API_URL}/shops/${shop.id}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: {
      upiId: 'prodshop@okicici',
      customerUpiEnabled: true,
    },
  });

  return { email, password, accessToken, shop };
}

test.describe('Milestones B-core-2, B-rest, C & D Production E2E', () => {
  test('customer storefront presets, review step, tracking cancel, and 360px zero overflow', async ({
    request,
    page,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-cust`;
    const { shop } = await setupShop(request, unique);

    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/shop/${shop.slug}`, { waitUntil: 'networkidle' });

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);

    // Upload 2 files and test preset + Apply to all
    await page.locator('input[type="file"]').first().setInputFiles([
      { name: 'doc1.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
      { name: 'doc2.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
    ]);
    await expect(page.getByText('doc1.pdf')).toBeVisible();
    await expect(page.getByText('doc2.pdf')).toBeVisible();

    // Tap preset chip
    await page.getByRole('button', { name: 'Colour', exact: true }).first().click();
    await page.getByRole('button', { name: 'Apply to all' }).first().click();

    // Go to Review step -> require name -> submit
    await page.getByRole('button', { name: /Review Order/i }).click();
    await page
      .getByPlaceholder('Required so the shopkeeper can call your name')
      .fill('Neha');
    await page.getByRole('button', { name: /Submit Print Order/i }).click();
    await page.waitForURL('**/track/**', { timeout: 15_000 });

    await expect(
      page.getByText('Your printing order has been submitted!'),
    ).toBeVisible();

    // Cancel order from tracking page while in WAITING_IN_QUEUE
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Cancel Order' }).click();
    await expect(page.getByText('CANCELLED')).toBeVisible();

    // Landing page shows "My orders on this device"
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByText('My orders on this device')).toBeVisible();
    await expect(page.getByText(`Prod Shop ${unique}`)).toBeVisible();
  });

  test('dashboard Print Assistant, Collect & Pay with UPI verification + Void, Walk-in, Quick Find, Summary, Pricing, QR & Settings', async ({
    request,
    page,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-dash`;
    const { email, password, shop } = await setupShop(request, unique);

    // Upload & submit a customer order via API
    const doc = await (
      await request.post(`${API_URL}/documents/upload/${shop.id}`, {
        multipart: {
          file: {
            name: 'thesis.pdf',
            mimeType: 'application/pdf',
            buffer: MINIMAL_PDF,
          },
        },
      })
    ).json();

    const order = await (
      await request.post(`${API_URL}/orders`, {
        data: {
          shopId: shop.id,
          customerReference: 'Karan',
          items: [
            {
              documentId: doc.id,
              colourMode: 'BW',
              duplexMode: 'SINGLE_SIDED',
              paperSize: 'A4',
              orientation: 'PORTRAIT',
              copies: 5, // Rs 10 (1000 paise)
            },
          ],
        },
      })
    ).json();

    // Sign in
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    // B4: Start printing -> opens Print Assistant panel -> mark Printed OK
    const card = page.getByTestId(`order-card-${order.ticketNumber}`);
    await card.getByRole('button', { name: 'Start printing' }).click();
    await expect(card.getByText('PRINTING')).toBeVisible();
    await expect(page.getByText(/Print Assistant/i)).toBeVisible();
    await page.getByRole('button', { name: /Printed OK/i }).click();
    await expect(page.getByText(/Printed ✓/i)).toBeVisible();
    await page.getByRole('button', { name: 'Mark Order Ready for Collection' }).click();
    await expect(page.getByRole('tab', { name: /Ready for collection \(1\)/ })).toBeVisible();

    // B5 & B6: Collect & Pay modal -> partial cash + UPI with mandatory verification
    await page.getByRole('tab', { name: /Ready for collection \(1\)/ }).click();
    await card.getByRole('button', { name: 'Collect & take payment' }).click();
    await expect(page.getByText('Collect & Pay')).toBeVisible();

    // Record Rs 4 Cash first (modal stays open with Rs 6 balance)
    await page.getByRole('spinbutton').first().fill('4');
    await page.getByRole('button', { name: 'Confirm Payment' }).click();
    await expect(page.getByText('₹6.00').first()).toBeVisible();

    // Pay remaining Rs 6 via UPI QR (modal is still open)
    await page.getByRole('combobox').last().selectOption('UPI');
    await page.getByRole('button', { name: /Show UPI QR/i }).click();
    await expect(page.getByAltText('Counter UPI QR')).toBeVisible();
    await page
      .getByLabel(/I verified this in my UPI app/i)
      .check();
    await page.getByRole('button', { name: 'Confirm Payment' }).click();

    // Confirm collection -> COMPLETED
    await page.getByRole('button', { name: 'Confirm Collection' }).click();
    await page.getByRole('tab', { name: /Completed today \(1\)/ }).click();
    await expect(card.getByText('COMPLETED')).toBeVisible();
    await expect(card.getByText('PAID')).toBeVisible();

    // B10: Walk-in order
    await page.getByRole('button', { name: 'New walk-in order' }).click();
    await page.getByPlaceholder('Customer name').fill('Walk-in Priya');
    await page.getByPlaceholder('Item label').fill('Lamination');
    await page.getByPlaceholder('Unit price (₹)').fill('25');
    await page.getByRole('button', { name: 'Add to Queue' }).click();
    await page.getByRole('tab', { name: /Active \(1\)/ }).click();
    await expect(page.getByText('Walk-in Priya')).toBeVisible();

    // B7: Quick Find (/)
    await page.keyboard.press('/');
    await page.getByPlaceholder(/Quick find by ticket #/i).fill(order.orderCode);
    await page.getByRole('button', { name: 'Find' }).click();
    await expect(page.getByText('Karan').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // B13, D2, D3, B12: Navigate to Summary, Pricing, QR, Settings
    await page.goto('/dashboard/summary', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Summary/i).first()).toBeVisible();
    await expect(page.getByText('₹10.00').first()).toBeVisible();

    await page.goto('/dashboard/pricing', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Pricing/i).first()).toBeVisible();

    await page.goto('/dashboard/qr', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Shop QR/i).first()).toBeVisible();

    await page.goto('/dashboard/settings', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Shop Profile & UPI/i).first()).toBeVisible();
  });
});
