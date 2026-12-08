import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const API_URL = process.env.API_URL || 'http://localhost:4000';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';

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
  return { status: res.status, ok: res.ok, body };
}

async function sendSignedSubscriptionWebhook(event, shopId, subscriptionId) {
  const payload = JSON.stringify({
    event,
    payload: {
      subscription: {
        entity: {
          id: subscriptionId,
          status: 'active',
          current_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
          notes: { shopId },
        },
      },
    },
  });
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
  return apiJson('/billing/webhook', {
    method: 'POST',
    headers: { 'x-razorpay-signature': sig },
    body: payload,
  });
}

test('Referral system: unpaid signups stay PENDING; 3 paid shopkeepers grant 1 free month without double-counting', async () => {
  const unique = `${Date.now().toString().slice(-6)}-ref`;

  // 1. Register Referrer A and create a shop (initially INACTIVE subscription)
  const regA = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: `Referrer A ${unique}`,
      email: `ref-a-${unique}@smartprint.test`,
      password: 'password123',
    }),
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.body.accessToken;
  const codeA = regA.body.user.referralCode;
  assert.ok(codeA && codeA.startsWith('SP'), 'Expected generated referralCode');

  const shopARes = await apiJson('/shops', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      name: `Ref Shop A ${unique}`,
      slug: `ref-shop-a-${unique}`,
    }),
  });
  assert.equal(shopARes.status, 201);
  assert.equal(shopARes.body.subscriptionStatus, 'INACTIVE');

  // 2. Check /referrals/me initial state (default threshold is 3)
  const summary0 = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summary0.status, 200);
  assert.equal(summary0.body.referralCode, codeA);
  assert.equal(summary0.body.threshold, 3);
  assert.equal(summary0.body.qualifiedCount, 0);
  assert.equal(summary0.body.pendingCount, 0);
  assert.equal(summary0.body.freeMonthsEarned, 0);

  // 3. Invalid referral code is rejected on register
  const badReg = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Bad Ref User',
      email: `bad-ref-${unique}@smartprint.test`,
      password: 'password123',
      referralCode: 'SPNOTEXIST999',
    }),
  });
  assert.equal(badReg.status, 400);

  // 4. Register 3 users using Referrer A's code (unpaid so far)
  const referredShops = [];
  for (let i = 1; i <= 3; i++) {
    const regReferred = await apiJson('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: `Referred ${i} ${unique}`,
        email: `ref-u${i}-${unique}@smartprint.test`,
        password: 'password123',
        referralCode: i === 1 ? codeA.toLowerCase() : codeA,
      }),
    });
    assert.equal(regReferred.status, 201);

    const shopRes = await apiJson('/shops', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regReferred.body.accessToken}` },
      body: JSON.stringify({
        name: `Referred Shop ${i} ${unique}`,
        slug: `ref-sub-shop-${i}-${unique}`,
      }),
    });
    assert.equal(shopRes.status, 201);
    referredShops.push(shopRes.body.id);
  }

  // 5. Verify unpaid signups stay PENDING and do NOT grant any free month
  const summaryPending = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summaryPending.status, 200);
  assert.equal(summaryPending.body.qualifiedCount, 0);
  assert.equal(summaryPending.body.pendingCount, 3);
  assert.equal(summaryPending.body.freeMonthsEarned, 0);

  const shopsABefore = await apiJson('/shops/my', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(shopsABefore.body[0].subscriptionStatus, 'INACTIVE');

  if (!WEBHOOK_SECRET) {
    return;
  }

  // 6. Referred shop 1 pays twice (activation + renewal) -> only counts ONCE
  const w1 = await sendSignedSubscriptionWebhook(
    'subscription.activated',
    referredShops[0],
    `sub_ref_1_${unique}`,
  );
  assert.equal(w1.status, 201);
  const w1Renewal = await sendSignedSubscriptionWebhook(
    'subscription.charged',
    referredShops[0],
    `sub_ref_1_${unique}`,
  );
  assert.equal(w1Renewal.status, 201);

  const summaryAfter1 = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summaryAfter1.body.qualifiedCount, 1);
  assert.equal(summaryAfter1.body.pendingCount, 2);
  assert.equal(summaryAfter1.body.freeMonthsEarned, 0);

  // 7. Referred shops 2 and 3 pay -> reaches threshold 3 -> Shop A gets 1 free month!
  const w2 = await sendSignedSubscriptionWebhook(
    'subscription.activated',
    referredShops[1],
    `sub_ref_2_${unique}`,
  );
  assert.equal(w2.status, 201);
  const w3 = await sendSignedSubscriptionWebhook(
    'subscription.activated',
    referredShops[2],
    `sub_ref_3_${unique}`,
  );
  assert.equal(w3.status, 201);

  const summaryAfter3 = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summaryAfter3.body.qualifiedCount, 3);
  assert.equal(summaryAfter3.body.pendingCount, 0);
  assert.equal(summaryAfter3.body.freeMonthsEarned, 1);
  assert.equal(summaryAfter3.body.freeMonthsClaimed, 1);
  assert.equal(summaryAfter3.body.freeMonthsAvailable, 0);

  const shopsAAfter = await apiJson('/shops/my', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(shopsAAfter.body[0].subscriptionStatus, 'ACTIVE');
  assert.ok(shopsAAfter.body[0].subscriptionPeriodEnd);
  const daysRemaining =
    (new Date(shopsAAfter.body[0].subscriptionPeriodEnd).getTime() - Date.now()) /
    (24 * 60 * 60 * 1000);
  assert.ok(daysRemaining > 28 && daysRemaining <= 31, `Expected ~30 days, got ${daysRemaining}`);
});
