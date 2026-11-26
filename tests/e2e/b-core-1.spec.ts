import { test, expect } from '@playwright/test';

const API_URL = 'http://localhost:4000';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF',
);

async function setupShopWithOrder(request: any, suffix: string) {
  const email = `bc1-${suffix}@smartprint.test`;
  const password = 'password123';
  const reg = await request.post(`${API_URL}/auth/register`, {
    data: { name: `B-Core Owner ${suffix}`, email, password },
  });
  expect(reg.ok()).toBeTruthy();
  const { accessToken } = await reg.json();

  const shop = await (
    await request.post(`${API_URL}/shops`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { name: `BC1 Shop ${suffix}`, slug: `bc1-shop-${suffix}` },
    })
  ).json();

  const doc = await (
    await request.post(`${API_URL}/documents/upload/${shop.id}`, {
      multipart: {
        file: { name: 'notes.pdf', mimeType: 'application/pdf', buffer: MINIMAL_PDF },
      },
    })
  ).json();

  const order = await (
    await request.post(`${API_URL}/orders`, {
      data: {
        shopId: shop.id,
        customerReference: 'Aarav',
        notes: 'Staple top-left',
        items: [
          {
            documentId: doc.id,
            colourMode: 'COLOUR',
            duplexMode: 'DOUBLE_SIDED',
            paperSize: 'A3',
            orientation: 'PORTRAIT',
            copies: 2,
          },
        ],
      },
    })
  ).json();

  return { email, password, accessToken, shop, order };
}

test.describe('Milestone B-core part 1: Queue Tabs, Order Cards, Primary Actions & Undo', () => {
  test('dashboard displays order card chips, tab counts, clickable stat cards, undo toast, hold reason on tracking, and zero actions on terminal orders', async ({
    request,
    page,
  }) => {
    const unique = `${Date.now().toString().slice(-6)}-b1`;
    const { email, password, order } = await setupShopWithOrder(request, unique);

    // Sign in via /login
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/dashboard', { timeout: 15_000 });

    // B2: Order card shows ticket #, customer, distinct chips, and customer note
    const card = page.getByTestId(`order-card-${order.ticketNumber}`);
    await expect(card).toBeVisible();
    await expect(card.getByText('Aarav')).toBeVisible();
    await expect(card.getByText('COLOUR')).toBeVisible();
    await expect(card.getByText('DOUBLE-SIDED')).toBeVisible();
    await expect(card.getByText('A3')).toBeVisible();
    await expect(card.getByText('Customer note: Staple top-left')).toBeVisible();

    // B1: Tabs with counts & clickable stat cards
    await expect(page.getByRole('tab', { name: /Active \(1\)/ })).toBeVisible();
    await page.getByRole('button', { name: /Ready/ }).first().click();
    await expect(page.getByText('No orders waiting for collection')).toBeVisible();
    await page.getByRole('tab', { name: /Active \(1\)/ }).click();

    // B3: Primary action Start printing + 10s Undo toast
    await card.getByRole('button', { name: 'Start printing' }).click();
    await expect(page.getByRole('status')).toContainText('moved to PRINTING');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(card.getByText('WAITING IN QUEUE')).toBeVisible();

    // B3: Hold with reason -> reflected on customer tracking page
    await page.getByLabel(`More actions for ticket #${order.ticketNumber}`).click();
    await page.getByRole('button', { name: 'Hold order...' }).click();
    await page.getByPlaceholder('e.g. Waiting for A3 paper refill').fill('Refilling A3 tray');
    await page.getByRole('button', { name: 'Put On Hold' }).click();
    await expect(card.getByText('ON HOLD')).toBeVisible();

    const custPage = await page.context().newPage();
    await custPage.goto(`/track/${order.publicToken}`, { waitUntil: 'networkidle' });
    await expect(custPage.getByText('Your order is on hold')).toBeVisible();
    await expect(custPage.getByText('Refilling A3 tray')).toBeVisible();
    await custPage.close();

    // Resume -> Start printing -> Mark ready -> Collect & take payment -> terminal COMPLETED has no actions
    await card.getByRole('button', { name: 'Resume' }).click();
    await card.getByRole('button', { name: 'Start printing' }).click();
    await page.getByRole('button', { name: 'Mark Order Ready for Collection' }).click();

    await page.getByRole('tab', { name: /Ready for collection \(1\)/ }).click();
    await card.getByRole('button', { name: 'Collect & take payment' }).click();
    await page.getByRole('button', { name: 'Confirm Payment' }).click();
    await page.getByRole('button', { name: 'Confirm Collection' }).click();

    await page.getByRole('tab', { name: /Completed today \(1\)/ }).click();
    await expect(card.getByText('COMPLETED')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Print' })).toHaveCount(0);
    await expect(
      card.getByLabel(`More actions for ticket #${order.ticketNumber}`),
    ).toHaveCount(0);
  });
});
