import test from 'node:test';
import assert from 'node:assert/strict';

const API_URL = process.env.API_URL || 'http://localhost:4000';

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

test('Referral system: code generation, validation, threshold reward activation, and pre-shop reward claim', async () => {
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

  // 2. Check /referrals/me initial state
  const summary0 = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summary0.status, 200);
  assert.equal(summary0.body.referralCode, codeA);
  assert.equal(summary0.body.qualifiedCount, 0);
  assert.equal(summary0.body.freeMonthsEarned, 0);
  const threshold = summary0.body.threshold;
  assert.ok(threshold >= 1);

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

  // 4. Register `threshold` users using Referrer A's code
  for (let i = 1; i <= threshold; i++) {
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
  }

  // 5. Verify Referrer A earned 1 free month and Shop A is now ACTIVE for ~30 days
  const summaryAfter = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(summaryAfter.status, 200);
  assert.equal(summaryAfter.body.qualifiedCount, threshold);
  assert.equal(summaryAfter.body.freeMonthsEarned, 1);
  assert.equal(summaryAfter.body.freeMonthsClaimed, 1);
  assert.equal(summaryAfter.body.freeMonthsAvailable, 0);
  assert.equal(summaryAfter.body.referrals.length, threshold);

  const shopsA = await apiJson('/shops/my', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(shopsA.status, 200);
  assert.equal(shopsA.body[0].subscriptionStatus, 'ACTIVE');
  assert.ok(shopsA.body[0].subscriptionPeriodEnd);
  const daysRemaining =
    (new Date(shopsA.body[0].subscriptionPeriodEnd).getTime() - Date.now()) /
    (24 * 60 * 60 * 1000);
  assert.ok(daysRemaining > 28 && daysRemaining <= 31, `Expected ~30 days, got ${daysRemaining}`);

  // 6. Referrer B earns a reward BEFORE creating a shop -> auto-applied when shop is created
  const regB = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: `Referrer B ${unique}`,
      email: `ref-b-${unique}@smartprint.test`,
      password: 'password123',
    }),
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.body.accessToken;
  const codeB = regB.body.user.referralCode;

  for (let i = 1; i <= threshold; i++) {
    const r = await apiJson('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: `Referred B${i} ${unique}`,
        email: `ref-b-u${i}-${unique}@smartprint.test`,
        password: 'password123',
        referralCode: codeB,
      }),
    });
    assert.equal(r.status, 201);
  }

  const summaryB = await apiJson('/referrals/me', {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert.equal(summaryB.body.freeMonthsEarned, 1);
  assert.equal(summaryB.body.freeMonthsClaimed, 0);
  assert.equal(summaryB.body.freeMonthsAvailable, 1);

  const shopBRes = await apiJson('/shops', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({
      name: `Ref Shop B ${unique}`,
      slug: `ref-shop-b-${unique}`,
    }),
  });
  assert.equal(shopBRes.status, 201);
  assert.equal(shopBRes.body.subscriptionStatus, 'ACTIVE');
  assert.ok(shopBRes.body.subscriptionPeriodEnd);
});
