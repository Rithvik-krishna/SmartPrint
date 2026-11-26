import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDocumentPricePaise,
  countSelectedPages,
  DEFAULT_SHOP_PRICING,
  getAllowedNextStatuses,
  isTerminalOrderStatus,
  isValidOrderTransition,
  paiseToRupees,
  rupeesToPaise,
  suggestShopSlug,
  validateShopSlug,
} from '../dist/index.js';

const base = {
  colourMode: 'BW',
  duplexMode: 'SINGLE_SIDED',
  paperSize: 'A4',
  orientation: 'PORTRAIT',
  copies: 1,
};

// 1-8: Page range parsing
test('1. countSelectedPages handles empty and "all"', () => {
  assert.equal(countSelectedPages(undefined, 10), 10);
  assert.equal(countSelectedPages('', 10), 10);
  assert.equal(countSelectedPages('all', 10), 10);
  assert.equal(countSelectedPages(' ALL ', 10), 10);
});

test('2. countSelectedPages parses complex range "1-5, 8, 10-12"', () => {
  assert.equal(countSelectedPages('1-5, 8, 10-12', 15), 9);
});

test('3. countSelectedPages deduplicates overlapping ranges "1-5, 3-7"', () => {
  assert.equal(countSelectedPages('1-5, 3-7', 10), 7);
});

test('4. countSelectedPages clamps out-of-range end to totalPages', () => {
  assert.equal(countSelectedPages('8-20', 10), 3);
});

test('5. countSelectedPages falls back to totalPages when range is completely out of range', () => {
  assert.equal(countSelectedPages('99-120', 10), 10);
});

test('6. countSelectedPages ignores reversed or invalid ranges and falls back cleanly', () => {
  assert.equal(countSelectedPages('5-2', 10), 10);
  assert.equal(countSelectedPages('abc, 0, -3', 10), 10);
});

test('7. countSelectedPages handles whitespace around commas and hyphens', () => {
  assert.equal(countSelectedPages(' 2 , 4 - 6 ', 10), 4);
});

test('8. countSelectedPages returns 0 for zero or negative totalPages', () => {
  assert.equal(countSelectedPages('1-5', 0), 0);
  assert.equal(countSelectedPages('1-5', -3), 0);
});

// 9-18: Pricing policies, paper sizes, colour, odd/even pages, copies
test('9. A4 B&W single-sided 1 page = 200p', () => {
  const res = calculateDocumentPricePaise(base, 1, DEFAULT_SHOP_PRICING);
  assert.equal(res.totalPricePaise, 200);
});

test('10. A4 B&W single-sided 7 pages x 3 copies = 4200p', () => {
  const res = calculateDocumentPricePaise({ ...base, copies: 3 }, 7, DEFAULT_SHOP_PRICING);
  assert.equal(res.totalPricePaise, 4200);
});

test('11. A4 B&W double-sided even (4 pages) PER_PAGE_SIDE = 600p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, duplexMode: 'DOUBLE_SIDED' },
    4,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 600);
});

test('12. A4 B&W double-sided odd (5 pages) PER_PAGE_SIDE = 2*300 + 200 = 800p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, duplexMode: 'DOUBLE_SIDED' },
    5,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 800);
});

test('13. A4 B&W double-sided odd (5 pages) PER_PHYSICAL_SHEET = 3*300 = 900p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, duplexMode: 'DOUBLE_SIDED' },
    5,
    { ...DEFAULT_SHOP_PRICING, policy: 'PER_PHYSICAL_SHEET' },
  );
  assert.equal(res.totalPricePaise, 900);
});

test('14. A4 B&W double-sided 1 page PER_PAGE_SIDE charges single rate (200p)', () => {
  const res = calculateDocumentPricePaise(
    { ...base, duplexMode: 'DOUBLE_SIDED' },
    1,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 200);
});

test('15. A4 B&W double-sided 1 page PER_PHYSICAL_SHEET charges double rate (300p)', () => {
  const res = calculateDocumentPricePaise(
    { ...base, duplexMode: 'DOUBLE_SIDED' },
    1,
    { ...DEFAULT_SHOP_PRICING, policy: 'PER_PHYSICAL_SHEET' },
  );
  assert.equal(res.totalPricePaise, 300);
});

test('16. A4 Colour single-sided 3 pages x 2 copies = 6000p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, colourMode: 'COLOUR', copies: 2 },
    3,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 6000);
});

test('17. A4 Colour double-sided 3 pages PER_PAGE_SIDE = 1800 + 1000 = 2800p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, colourMode: 'COLOUR', duplexMode: 'DOUBLE_SIDED' },
    3,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 2800);
});

test('18. A3 B&W single-sided 4 pages = 2000p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, paperSize: 'A3' },
    4,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 2000);
});

test('19. A3 B&W double-sided 3 pages PER_PAGE_SIDE = 800 + 500 = 1300p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, paperSize: 'A3', duplexMode: 'DOUBLE_SIDED' },
    3,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 1300);
});

test('20. A3 Colour single-sided 2 pages = 4000p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, paperSize: 'A3', colourMode: 'COLOUR' },
    2,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.totalPricePaise, 4000);
});

test('21. A3 Colour double-sided 3 pages PER_PHYSICAL_SHEET = 2*3500 = 7000p', () => {
  const res = calculateDocumentPricePaise(
    { ...base, paperSize: 'A3', colourMode: 'COLOUR', duplexMode: 'DOUBLE_SIDED' },
    3,
    { ...DEFAULT_SHOP_PRICING, policy: 'PER_PHYSICAL_SHEET' },
  );
  assert.equal(res.totalPricePaise, 7000);
});

test('22. Zero or negative copies are clamped to 1 copy', () => {
  const zeroCopies = calculateDocumentPricePaise({ ...base, copies: 0 }, 2, DEFAULT_SHOP_PRICING);
  const negCopies = calculateDocumentPricePaise({ ...base, copies: -5 }, 2, DEFAULT_SHOP_PRICING);
  assert.equal(zeroCopies.totalPricePaise, 400);
  assert.equal(negCopies.totalPricePaise, 400);
});

test('23. Zero or negative totalPages yields 0 paise', () => {
  assert.equal(calculateDocumentPricePaise(base, 0, DEFAULT_SHOP_PRICING).totalPricePaise, 0);
  assert.equal(calculateDocumentPricePaise(base, -2, DEFAULT_SHOP_PRICING).totalPricePaise, 0);
});

test('24. Fractional rupee rates round cleanly to integer paise without float drift', () => {
  const customPricing = {
    ...DEFAULT_SHOP_PRICING,
    rates: { ...DEFAULT_SHOP_PRICING.rates, A4_BW_SINGLE: 1.335 },
  };
  assert.equal(rupeesToPaise(1.335), 134);
  assert.equal(paiseToRupees(134), 1.34);
  const res = calculateDocumentPricePaise(base, 3, customPricing);
  assert.equal(res.totalPricePaise, 402);
  assert.equal(res.snapshot.unitPricePaise, 134);
});

test('25. Complex page range "1-5, 8, 10-12" with landscape & 2 copies', () => {
  const res = calculateDocumentPricePaise(
    {
      ...base,
      orientation: 'LANDSCAPE',
      copies: 2,
      pageRange: '1-5, 8, 10-12',
    },
    12,
    DEFAULT_SHOP_PRICING,
  );
  assert.equal(res.selectedPages, 9);
  assert.equal(res.totalPricePaise, 3600);
});

// 26-28: State machine & slug validation
test('26. Order state machine permits valid transitions and blocks terminal ones', () => {
  assert.equal(isValidOrderTransition('WAITING_IN_QUEUE', 'PRINTING'), true);
  assert.equal(isValidOrderTransition('PRINTING', 'READY_FOR_COLLECTION'), true);
  assert.equal(isValidOrderTransition('READY_FOR_COLLECTION', 'COLLECTED'), true);
  assert.equal(isValidOrderTransition('COLLECTED', 'COMPLETED'), true);
  assert.equal(isValidOrderTransition('COMPLETED', 'PRINTING'), false);
  assert.equal(isValidOrderTransition('CANCELLED', 'WAITING_IN_QUEUE'), false);
  assert.equal(isTerminalOrderStatus('COMPLETED'), true);
  assert.equal(isTerminalOrderStatus('CANCELLED'), true);
  assert.equal(isTerminalOrderStatus('PRINTING'), false);
  assert.deepEqual(getAllowedNextStatuses('COMPLETED'), []);
});

test('27. Shop slug validation rejects reserved words, short slugs, and invalid characters', () => {
  assert.equal(validateShopSlug('admin').valid, false);
  assert.equal(validateShopSlug('track').valid, false);
  assert.equal(validateShopSlug('ab').valid, false);
  assert.equal(validateShopSlug('bad_slug!').valid, false);
  assert.equal(validateShopSlug('jk-stationary').valid, true);
});

test('28. suggestShopSlug normalizes arbitrary shop names', () => {
  assert.equal(suggestShopSlug('JK Stationary & Prints!'), 'jk-stationary-prints');
});
