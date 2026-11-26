import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDocumentPricePaise,
  DEFAULT_SHOP_PRICING,
  getAllowedNextStatuses,
  isValidOrderTransition,
  suggestShopSlug,
  validateShopSlug,
} from '../dist/index.js';

test('integer paise pricing calculates PER_PAGE_SIDE and PER_PHYSICAL_SHEET accurately', () => {
  // 3 pages double-sided A4 B&W: 1 sheet (₹3 = 300p) + 1 odd page (₹2 = 200p) = 500p
  const perPageSide = calculateDocumentPricePaise(
    {
      colourMode: 'BW',
      duplexMode: 'DOUBLE_SIDED',
      paperSize: 'A4',
      orientation: 'PORTRAIT',
      copies: 2,
      pageRange: '1-3',
    },
    5,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(perPageSide.selectedPages, 3);
  assert.equal(perPageSide.totalPricePaise, 1000);
  assert.equal(perPageSide.snapshot.policy, 'PER_PAGE_SIDE');

  // 3 pages double-sided A4 B&W with PER_PHYSICAL_SHEET: ceil(3/2)=2 sheets * 300p = 600p
  const perSheet = calculateDocumentPricePaise(
    {
      colourMode: 'BW',
      duplexMode: 'DOUBLE_SIDED',
      paperSize: 'A4',
      orientation: 'PORTRAIT',
      copies: 1,
      pageRange: '1-3',
    },
    5,
    { ...DEFAULT_SHOP_PRICING, policy: 'PER_PHYSICAL_SHEET' },
  );
  assert.equal(perSheet.totalPricePaise, 600);
});

test('order state machine permits valid transitions and blocks terminal transitions', () => {
  assert.equal(isValidOrderTransition('WAITING_IN_QUEUE', 'PRINTING'), true);
  assert.equal(isValidOrderTransition('PRINTING', 'READY_FOR_COLLECTION'), true);
  assert.equal(isValidOrderTransition('COMPLETED', 'PRINTING'), false);
  assert.equal(isValidOrderTransition('CANCELLED', 'WAITING_IN_QUEUE'), false);
  assert.deepEqual(getAllowedNextStatuses('COMPLETED'), []);
  assert.deepEqual(getAllowedNextStatuses('CANCELLED'), []);
});

test('shop slug validation rejects reserved words and formats suggestions', () => {
  assert.equal(suggestShopSlug('JK Stationary & Prints!'), 'jk-stationary-prints');
  assert.equal(validateShopSlug('admin').valid, false);
  assert.equal(validateShopSlug('jk-stationary').valid, true);
  assert.equal(validateShopSlug('ab').valid, false);
});
