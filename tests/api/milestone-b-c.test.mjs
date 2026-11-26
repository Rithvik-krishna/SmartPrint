import test from 'node:test';
import assert from 'node:assert/strict';

const API_URL = process.env.API_URL || 'http://localhost:4000';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF',
);

async function apiJson(path, opts = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  return { status: res.status, ok: res.ok, headers: res.headers, body };
}

async function uploadPdf(shopId) {
  const form = new FormData();
  form.append(
    'file',
    new Blob([MINIMAL_PDF], { type: 'application/pdf' }),
    'test.pdf',
  );
  const res = await fetch(`${API_URL}/documents/upload/${shopId}`, {
    method: 'POST',
    body: form,
  });
  assert.equal(res.status, 201);
  return res.json();
}

async function registerAndCreateShop(suffix) {
  const reg = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: `Owner ${suffix}`,
      email: `bc-${suffix}@smartprint.test`,
      password: 'password123',
    }),
  });
  assert.equal(reg.status, 201);
  const { accessToken, user } = reg.body;

  const shopRes = await apiJson('/shops', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      name: `BC Shop ${suffix}`,
      slug: `bc-shop-${suffix}`,
    }),
  });
  assert.equal(shopRes.status, 201);
  return { accessToken, user, shop: shopRes.body };
}

test('B4-B13 & C8: PrintJob recording, append-only payment corrections, walk-in, lookup/summary/CSV, customer cancel, and tenant isolation', async () => {
  const unique = `${Date.now().toString().slice(-6)}-bc`;
  const ownerA = await registerAndCreateShop(`${unique}-a`);
  const ownerB = await registerAndCreateShop(`${unique}-b`);

  // 1. Create a public order in Shop A
  const doc = await uploadPdf(ownerA.shop.id);
  const orderRes = await apiJson('/orders', {
    method: 'POST',
    body: JSON.stringify({
      shopId: ownerA.shop.id,
      customerReference: 'Riya',
      customerPhone: '9876543210',
      items: [
        {
          documentId: doc.id,
          colourMode: 'BW',
          duplexMode: 'SINGLE_SIDED',
          paperSize: 'A4',
          orientation: 'PORTRAIT',
          copies: 5, // 5 * Rs 2 = Rs 10 (1000 paise)
        },
      ],
    }),
  });
  assert.equal(orderRes.status, 201);
  const orderA = orderRes.body;
  assert.equal(orderA.totalAmountPaise, 1000);
  assert.ok(orderA.publicToken);

  // 2. B4: PrintJob recording + tenant isolation
  const printJobBad = await apiJson(`/orders/${orderA.id}/print-jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerB.accessToken}` },
    body: JSON.stringify({
      documentId: doc.id,
      printStatus: 'COMPLETED',
    }),
  });
  assert.equal(printJobBad.status, 403);

  const printJobOk = await apiJson(`/orders/${orderA.id}/print-jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({
      documentId: doc.id,
      printStatus: 'COMPLETED',
    }),
  });
  assert.equal(printJobOk.status, 201);
  assert.equal(printJobOk.body.printJobs?.[0]?.printStatus, 'COMPLETED');

  // 3. B5: Payment + append-only VOID/REFUND + exceeding paid rejected + tenant isolation
  const payRes = await apiJson(`/orders/${orderA.id}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({
      amountPaise: 1000,
      paymentMethod: 'UPI',
      notes: 'UPI-1234',
    }),
  });
  assert.equal(payRes.status, 201);
  assert.equal(payRes.body.paymentStatus, 'PAID');

  const voidForbidden = await apiJson(`/orders/${orderA.id}/payments/correction`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerB.accessToken}` },
    body: JSON.stringify({
      entryType: 'VOID',
      amountPaise: 500,
      paymentMethod: 'UPI',
      reason: 'Cross-tenant attempt',
    }),
  });
  assert.equal(voidForbidden.status, 403);

  const voidTooMuch = await apiJson(`/orders/${orderA.id}/payments/correction`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({
      entryType: 'REFUND',
      amountPaise: 1500,
      paymentMethod: 'CASH',
      reason: 'Exceeds paid',
    }),
  });
  assert.equal(voidTooMuch.status, 400);

  const refundOk = await apiJson(`/orders/${orderA.id}/payments/correction`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({
      entryType: 'REFUND',
      amountPaise: 400,
      paymentMethod: 'CASH',
      reason: '2 pages misprinted',
    }),
  });
  assert.equal(refundOk.status, 201);
  const netPaid = refundOk.body.payments.reduce((s, p) => s + p.amountPaise, 0);
  assert.equal(netPaid, 600);
  assert.equal(refundOk.body.paymentStatus, 'PARTIALLY_PAID');

  // 4. B10: Walk-in order + tenant isolation
  const walkInForbidden = await apiJson('/orders/walk-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerB.accessToken}` },
    body: JSON.stringify({
      shopId: ownerA.shop.id,
      customerReference: 'Counter',
      manualItems: [
        {
          label: 'Spiral binding',
          quantity: 1,
          unitPricePaise: 3000,
          reason: 'Walk-in binding',
        },
      ],
    }),
  });
  assert.equal(walkInForbidden.status, 403);

  const walkInOk = await apiJson('/orders/walk-in', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({
      shopId: ownerA.shop.id,
      customerReference: 'Walk-in Amit',
      manualItems: [
        {
          label: 'Spiral binding',
          quantity: 1,
          unitPricePaise: 3000,
          reason: 'Walk-in binding',
        },
      ],
    }),
  });
  assert.equal(walkInOk.status, 201);
  assert.equal(walkInOk.body.totalAmountPaise, 3000);
  assert.equal(walkInOk.body.manualItems.length, 1);

  // 5. B7 & B13: Lookup, Today Summary, CSV export + tenant isolation
  const lookupForbidden = await apiJson(
    `/orders/shop/${ownerA.shop.id}/lookup?q=${encodeURIComponent(orderA.orderCode)}`,
    { headers: { Authorization: `Bearer ${ownerB.accessToken}` } },
  );
  assert.equal(lookupForbidden.status, 403);

  const lookupOk = await apiJson(
    `/orders/shop/${ownerA.shop.id}/lookup?q=${encodeURIComponent(orderA.orderCode)}`,
    { headers: { Authorization: `Bearer ${ownerA.accessToken}` } },
  );
  assert.equal(lookupOk.status, 200);
  assert.equal(lookupOk.body.length, 1);
  assert.equal(lookupOk.body[0].id, orderA.id);

  const summaryForbidden = await apiJson(`/orders/shop/${ownerA.shop.id}/summary`, {
    headers: { Authorization: `Bearer ${ownerB.accessToken}` },
  });
  assert.equal(summaryForbidden.status, 403);

  const summaryOk = await apiJson(`/orders/shop/${ownerA.shop.id}/summary`, {
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
  });
  assert.equal(summaryOk.status, 200);
  assert.equal(summaryOk.body.totalOrders, 2);
  assert.equal(summaryOk.body.netCollectedPaise, 600);
  assert.equal(summaryOk.body.correctionsPaise, -400);

  const csvForbidden = await apiJson(`/orders/shop/${ownerA.shop.id}/export.csv`, {
    headers: { Authorization: `Bearer ${ownerB.accessToken}` },
  });
  assert.equal(csvForbidden.status, 403);

  const csvOk = await apiJson(`/orders/shop/${ownerA.shop.id}/export.csv`, {
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
  });
  assert.equal(csvOk.status, 200);
  assert.ok(csvOk.body.raw.includes(orderA.orderCode));
  assert.ok(csvOk.body.raw.includes(walkInOk.body.orderCode));

  // 6. C8: Customer self-cancel allowed in WAITING_IN_QUEUE, blocked in PRINTING
  const cancelOk = await apiJson(`/orders/track/${orderA.publicToken}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason: 'Wrong file uploaded' }),
  });
  assert.equal(cancelOk.status, 201);
  assert.equal(cancelOk.body.orderStatus, 'CANCELLED');

  // Move walk-in order to PRINTING, then public cancel must return 400
  const startPrinting = await apiJson(`/orders/${walkInOk.body.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${ownerA.accessToken}` },
    body: JSON.stringify({ status: 'PRINTING' }),
  });
  assert.equal(startPrinting.status, 200);

  const cancelBlocked = await apiJson(
    `/orders/track/${walkInOk.body.publicToken}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: 'Too late' }),
    },
  );
  assert.equal(cancelBlocked.status, 400);
});
