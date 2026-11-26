import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { DocumentsService } from '../../apps/api/dist/documents/documents.service.js';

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
  const body = await res.json().catch(() => ({}));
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
      email: `a1-${suffix}@smartprint.test`,
      password: 'password123',
    }),
  });
  assert.equal(reg.status, 201);
  const { accessToken, user } = reg.body;

  const shopRes = await apiJson('/shops', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      name: `A1 Shop ${suffix}`,
      slug: `a1-shop-${suffix}`,
    }),
  });
  assert.equal(shopRes.status, 201);
  return { accessToken, user, shop: shopRes.body };
}

test('A.1-3: DocumentsService refuses to start if DOCUMENT_SIGNING_SECRET is missing or < 32 chars', () => {
  const original = process.env.DOCUMENT_SIGNING_SECRET;
  try {
    delete process.env.DOCUMENT_SIGNING_SECRET;
    assert.throws(
      () => new DocumentsService({}),
      /DOCUMENT_SIGNING_SECRET.*at least 32 characters/,
    );

    process.env.DOCUMENT_SIGNING_SECRET = 'too-short-secret';
    assert.throws(
      () => new DocumentsService({}),
      /DOCUMENT_SIGNING_SECRET.*at least 32 characters/,
    );
  } finally {
    process.env.DOCUMENT_SIGNING_SECRET = original;
  }
});

test('A.1-1a: 50 concurrent order submissions produce 50 unique and gapless ticket numbers', async () => {
  const unique = `${Date.now().toString().slice(-6)}-c50`;
  const { shop } = await registerAndCreateShop(unique);

  // Upload 50 documents first
  const docs = await Promise.all(
    Array.from({ length: 50 }, () => uploadPdf(shop.id)),
  );

  // Submit 50 orders concurrently
  const results = await Promise.all(
    docs.map((doc, idx) =>
      apiJson('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shopId: shop.id,
          customerReference: `Concurrent #${idx + 1}`,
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
        }),
      }),
    ),
  );

  for (const r of results) {
    assert.equal(r.status, 201, `Expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
  }

  const tickets = results.map((r) => r.body.ticketNumber).sort((a, b) => a - b);
  assert.equal(tickets.length, 50);
  assert.deepEqual(
    tickets,
    Array.from({ length: 50 }, (_, i) => i + 1),
  );
});

test('A.1-1b: 20 concurrent submissions with same idempotencyKey create exactly 1 order with zero 500s', async () => {
  const unique = `${Date.now().toString().slice(-6)}-i20`;
  const { shop } = await registerAndCreateShop(unique);
  const doc = await uploadPdf(shop.id);
  const idempotencyKey = `race-key-${unique}`;

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      apiJson('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shopId: shop.id,
          customerReference: 'Race Customer',
          idempotencyKey,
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
        }),
      }),
    ),
  );

  for (const r of results) {
    assert.equal(r.ok, true, `Expected 2xx, got ${r.status}: ${JSON.stringify(r.body)}`);
  }

  const orderIds = new Set(results.map((r) => r.body.id));
  const ticketNumbers = new Set(results.map((r) => r.body.ticketNumber));
  assert.equal(orderIds.size, 1);
  assert.equal(ticketNumbers.size, 1);
});

test('A.1-1c: Cross-tenant access denied across orders, documents, payments, and shop settings', async () => {
  const unique = `${Date.now().toString().slice(-6)}-xt`;
  const tenantA = await registerAndCreateShop(`a-${unique}`);
  const tenantB = await registerAndCreateShop(`b-${unique}`);
  const doc = await uploadPdf(tenantA.shop.id);

  const orderRes = await apiJson('/orders', {
    method: 'POST',
    body: JSON.stringify({
      shopId: tenantA.shop.id,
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
    }),
  });
  const order = orderRes.body;

  const authB = { Authorization: `Bearer ${tenantB.accessToken}` };

  // Orders
  assert.equal((await apiJson(`/orders/shop/${tenantA.shop.id}`, { headers: authB })).status, 403);
  assert.equal(
    (await apiJson(`/orders/${order.id}/skip`, { method: 'POST', headers: authB })).status,
    403,
  );
  assert.equal(
    (
      await apiJson(`/orders/${order.id}/reorder`, {
        method: 'POST',
        headers: authB,
        body: JSON.stringify({ direction: 'DOWN' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (await apiJson(`/orders/${order.id}/reprint`, { method: 'POST', headers: authB })).status,
    403,
  );
  assert.equal(
    (
      await apiJson(`/orders/${order.id}/status`, {
        method: 'PATCH',
        headers: authB,
        body: JSON.stringify({ status: 'PRINTING' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (await apiJson(`/orders/${order.id}/revert-status`, { method: 'POST', headers: authB }))
      .status,
    403,
  );
  assert.equal(
    (
      await apiJson(`/orders/${order.id}/adjust-price`, {
        method: 'POST',
        headers: authB,
        body: JSON.stringify({ amountPaise: 100, reason: 'test' }),
      })
    ).status,
    403,
  );
  // Payments
  assert.equal(
    (
      await apiJson(`/orders/${order.id}/payments`, {
        method: 'POST',
        headers: authB,
        body: JSON.stringify({ amount: 2, paymentMethod: 'CASH' }),
      })
    ).status,
    403,
  );
  // Documents
  assert.equal((await apiJson(`/documents/${doc.id}/signed-url`, { headers: authB })).status, 403);
  assert.equal((await apiJson(`/documents/${doc.id}/preview`, { headers: authB })).status, 403);
  // Shop settings & QR
  assert.equal(
    (
      await apiJson(`/shops/${tenantA.shop.id}`, {
        method: 'PATCH',
        headers: authB,
        body: JSON.stringify({ name: 'Hacked' }),
      })
    ).status,
    403,
  );
  assert.equal((await apiJson(`/shops/${tenantA.shop.id}/qrcode`, { headers: authB })).status, 403);
});

test('A.1-4: Socket.IO room auth blocks unauthenticated/cross-tenant shop joins and invalid order joins', async () => {
  const unique = `${Date.now().toString().slice(-6)}-ws`;
  const tenantA = await registerAndCreateShop(`ws-a-${unique}`);
  const tenantB = await registerAndCreateShop(`ws-b-${unique}`);
  const doc = await uploadPdf(tenantA.shop.id);
  const order = (
    await apiJson('/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopId: tenantA.shop.id,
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
      }),
    })
  ).body;

  const anonSocket = io(API_URL, { transports: ['websocket'] });
  const tenantBSocket = io(API_URL, {
    transports: ['websocket'],
    auth: { token: tenantB.accessToken },
  });
  const tenantASocket = io(API_URL, {
    transports: ['websocket'],
    auth: { token: tenantA.accessToken },
  });

  try {
    await Promise.all([
      new Promise((r) => anonSocket.on('connect', r)),
      new Promise((r) => tenantBSocket.on('connect', r)),
      new Promise((r) => tenantASocket.on('connect', r)),
    ]);

    const anonShopJoin = await anonSocket.emitWithAck('join-shop', {
      shopId: tenantA.shop.id,
    });
    assert.equal(anonShopJoin.ok, false);

    const crossShopJoin = await tenantBSocket.emitWithAck('join-shop', {
      shopId: tenantA.shop.id,
    });
    assert.equal(crossShopJoin.ok, false);

    const badOrderJoin = await anonSocket.emitWithAck('join-order', {
      publicToken: order.orderCode,
    });
    assert.equal(badOrderJoin.ok, false);

    const validOrderJoin = await anonSocket.emitWithAck('join-order', {
      publicToken: order.publicToken,
    });
    assert.equal(validOrderJoin.ok, true);

    const validShopJoin = await tenantASocket.emitWithAck('join-shop', {
      shopId: tenantA.shop.id,
    });
    assert.equal(validShopJoin.ok, true);

    let anonGotShopEvent = false;
    anonSocket.on('order:created', () => {
      anonGotShopEvent = true;
    });

    const receivedByOwner = new Promise((resolve) => {
      tenantASocket.once('order:created', resolve);
    });

    const doc2 = await uploadPdf(tenantA.shop.id);
    await apiJson('/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopId: tenantA.shop.id,
        items: [
          {
            documentId: doc2.id,
            colourMode: 'BW',
            duplexMode: 'SINGLE_SIDED',
            paperSize: 'A4',
            orientation: 'PORTRAIT',
            copies: 1,
          },
        ],
      }),
    });

    await receivedByOwner;
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(anonGotShopEvent, false);
  } finally {
    anonSocket.disconnect();
    tenantBSocket.disconnect();
    tenantASocket.disconnect();
  }
});

test('A.1-6: Tracking privacy headers, revert-status payment lock, and OWNER-only adjust-price', async () => {
  const unique = `${Date.now().toString().slice(-6)}-a16`;
  const owner = await registerAndCreateShop(`own-${unique}`);

  // Register an OPERATOR user and attach to owner's shop
  const opReg = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: `Operator ${unique}`,
      email: `op-${unique}@smartprint.test`,
      password: 'password123',
    }),
  });
  const opToken = opReg.body.accessToken;

  const addStaffRes = await apiJson(`/shops/${owner.shop.id}/staff`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({
      email: `op-${unique}@smartprint.test`,
      role: 'OPERATOR',
    }),
  });
  assert.equal(addStaffRes.status, 201);

  const doc = await uploadPdf(owner.shop.id);
  const order = (
    await apiJson('/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopId: owner.shop.id,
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
      }),
    })
  ).body;

  // Tracking API headers
  const trackRes = await apiJson(`/orders/track/${order.publicToken}`);
  assert.equal(trackRes.status, 200);
  assert.equal(trackRes.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(trackRes.headers.get('x-robots-tag'), 'noindex');

  // OPERATOR cannot adjust price (403); OWNER can (201)
  const opAdj = await apiJson(`/orders/${order.id}/adjust-price`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opToken}` },
    body: JSON.stringify({ amountPaise: 500, reason: 'Spiral binding' }),
  });
  assert.equal(opAdj.status, 403);

  const ownerAdj = await apiJson(`/orders/${order.id}/adjust-price`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amountPaise: 500, reason: 'Spiral binding' }),
  });
  assert.equal(ownerAdj.status, 201);
  assert.equal(ownerAdj.body.totalAmountPaise, 700); // 200 + 500

  // Customer tracking shows price adjustment and reason
  const trackAfterAdj = await apiJson(`/orders/track/${order.publicToken}`);
  assert.equal(trackAfterAdj.body.totalAmountPaise, 700);
  assert.equal(trackAfterAdj.body.priceAdjustments.length, 1);
  assert.equal(trackAfterAdj.body.priceAdjustments[0].reason, 'Spiral binding');

  // Move to PRINTING -> READY_FOR_COLLECTION -> COLLECTED + record payment -> revert-status blocked (400)
  await apiJson(`/orders/${order.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ status: 'PRINTING' }),
  });
  await apiJson(`/orders/${order.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ status: 'READY_FOR_COLLECTION' }),
  });
  await apiJson(`/orders/${order.id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ status: 'COLLECTED' }),
  });
  await apiJson(`/orders/${order.id}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amount: 7, paymentMethod: 'CASH' }),
  });

  const revertBlocked = await apiJson(`/orders/${order.id}/revert-status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
  });
  assert.equal(revertBlocked.status, 400);
});

test('A.2-3: Three partial payments (3333 + 3333 + 3334), Rs 2.50 x odd copies, non-negative balance, and exact dashboard paise stats', async () => {
  const unique = `${Date.now().toString().slice(-6)}-paise`;
  const owner = await registerAndCreateShop(`p-${unique}`);

  // Configure Rs 2.50/page for A4_BW_SINGLE
  const priceRes = await apiJson(`/shops/${owner.shop.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({
      pricingConfig: {
        policy: 'PER_PAGE_SIDE',
        rates: {
          A4_BW_SINGLE: 2.5,
          A4_BW_DOUBLE: 4,
          A4_COLOUR_SINGLE: 10,
          A4_COLOUR_DOUBLE: 18,
          A3_BW_SINGLE: 5,
          A3_BW_DOUBLE: 8,
          A3_COLOUR_SINGLE: 20,
          A3_COLOUR_DOUBLE: 35,
        },
      },
    }),
  });
  assert.equal(priceRes.status, 200);

  // Order 1: 1 page x 3 copies @ Rs 2.50 = 750 paise
  const doc1 = await uploadPdf(owner.shop.id);
  const order1 = (
    await apiJson('/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopId: owner.shop.id,
        items: [
          {
            documentId: doc1.id,
            colourMode: 'BW',
            duplexMode: 'SINGLE_SIDED',
            paperSize: 'A4',
            orientation: 'PORTRAIT',
            copies: 3,
          },
        ],
      }),
    })
  ).body;
  assert.equal(order1.totalAmountPaise, 750);

  // Order 2: 1 page x 40 copies @ Rs 2.50 = 10000 paise (Rs 100.00)
  const doc2 = await uploadPdf(owner.shop.id);
  const order2 = (
    await apiJson('/orders', {
      method: 'POST',
      body: JSON.stringify({
        shopId: owner.shop.id,
        items: [
          {
            documentId: doc2.id,
            colourMode: 'BW',
            duplexMode: 'SINGLE_SIDED',
            paperSize: 'A4',
            orientation: 'PORTRAIT',
            copies: 40,
          },
        ],
      }),
    })
  ).body;
  assert.equal(order2.totalAmountPaise, 10000);

  // Partial payment 1: 3333p
  const p1 = await apiJson(`/orders/${order2.id}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amountPaise: 3333, paymentMethod: 'CASH' }),
  });
  assert.equal(p1.body.paymentStatus, 'PARTIALLY_PAID');

  let t2 = (await apiJson(`/orders/track/${order2.publicToken}`)).body;
  assert.equal(t2.paidAmountPaise, 3333);
  assert.equal(t2.remainingBalancePaise, 6667);

  // Partial payment 2: 3333p
  const p2 = await apiJson(`/orders/${order2.id}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amountPaise: 3333, paymentMethod: 'UPI' }),
  });
  assert.equal(p2.body.paymentStatus, 'PARTIALLY_PAID');

  // Partial payment 3: 3334p -> exact 10000p -> PAID, balance = 0
  const p3 = await apiJson(`/orders/${order2.id}/payments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.accessToken}` },
    body: JSON.stringify({ amountPaise: 3334, paymentMethod: 'CASH' }),
  });
  assert.equal(p3.body.paymentStatus, 'PAID');

  t2 = (await apiJson(`/orders/track/${order2.publicToken}`)).body;
  assert.equal(t2.paidAmountPaise, 10000);
  assert.equal(t2.remainingBalancePaise, 0);

  // Dashboard stats match independent paise sum
  const queueRes = await apiJson(`/orders/shop/${owner.shop.id}?view=all`, {
    headers: { Authorization: `Bearer ${owner.accessToken}` },
  });
  assert.equal(queueRes.status, 200);
  assert.equal(queueRes.body.stats.unpaidOrders, 1); // order1 unpaid, order2 paid
  assert.equal(queueRes.body.stats.totalCollectedTodayPaise, 3333 + 3333 + 3334);
});

test('A.2-4: Login sets httpOnly SameSite=Lax cookie and enforces rate limiting', async () => {
  const unique = `${Date.now().toString().slice(-6)}-rl`;
  const email = `rl-${unique}@smartprint.test`;
  const reg = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Rate User',
      email,
      password: 'password123',
    }),
  });
  assert.equal(reg.status, 201);
  const setCookie = reg.headers.get('set-cookie') || '';
  assert.match(setCookie, /smartprint_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  // Trigger rate limit (>10 attempts in 60s)
  let got429 = false;
  for (let i = 0; i < 12; i++) {
    const res = await apiJson('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'wrong-password' }),
    });
    if (res.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true);
});
