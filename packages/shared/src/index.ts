export type ColourMode = 'BW' | 'COLOUR';
export type DuplexMode = 'SINGLE_SIDED' | 'DOUBLE_SIDED';
export type PaperSize = 'A4' | 'A3';
export type Orientation = 'PORTRAIT' | 'LANDSCAPE';
export type PricingPolicy = 'PER_PAGE_SIDE' | 'PER_PHYSICAL_SHEET';

export type OrderStatus =
  | 'SUBMITTED'
  | 'WAITING_IN_QUEUE'
  | 'PROCESSING'
  | 'PRINTING'
  | 'READY_FOR_COLLECTION'
  | 'COLLECTED'
  | 'COMPLETED'
  | 'ON_HOLD'
  | 'FAILED'
  | 'CANCELLED';

export type PaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'REFUNDED'
  | 'DISPUTED';

export type PaymentMethod = 'CASH' | 'UPI' | 'OTHER';

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'COMPLETED',
  'CANCELLED',
] as const;

export const WAIT_TIME_THRESHOLDS = {
  AMBER_MINUTES: 10,
  RED_MINUTES: 20,
} as const;

export const ACTIVE_QUEUE_STATUSES: readonly OrderStatus[] = [
  'SUBMITTED',
  'WAITING_IN_QUEUE',
  'PROCESSING',
  'PRINTING',
  'ON_HOLD',
  'FAILED',
] as const;

/**
 * Formal order state machine.
 * Enforced on both the backend API and the shopkeeper dashboard UI.
 */
export const ORDER_STATE_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  SUBMITTED: ['WAITING_IN_QUEUE', 'PRINTING', 'CANCELLED'],
  WAITING_IN_QUEUE: ['PROCESSING', 'PRINTING', 'ON_HOLD', 'CANCELLED'],
  PROCESSING: ['PRINTING', 'ON_HOLD', 'FAILED', 'CANCELLED'],
  PRINTING: ['READY_FOR_COLLECTION', 'FAILED', 'ON_HOLD'],
  ON_HOLD: ['WAITING_IN_QUEUE', 'PRINTING', 'CANCELLED'],
  FAILED: ['WAITING_IN_QUEUE', 'PRINTING', 'CANCELLED'],
  READY_FOR_COLLECTION: ['COLLECTED', 'ON_HOLD'],
  COLLECTED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function isValidOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getAllowedNextStatuses(status: OrderStatus): readonly OrderStatus[] {
  return ORDER_STATE_TRANSITIONS[status] ?? [];
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

export const RESERVED_SHOP_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'auth',
  'dashboard',
  'health',
  'login',
  'register',
  'settings',
  'shop',
  'shops',
  'track',
  'orders',
  'documents',
  'public',
  'static',
  'www',
]);

export function suggestShopSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function validateShopSlug(slug: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = slug.toLowerCase().trim();
  if (normalized.length < 3 || normalized.length > 50) {
    return { valid: false, normalized, error: 'Slug must be 3–50 characters long.' };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Slug may only contain lowercase letters, numbers, and single hyphens.',
    };
  }
  if (RESERVED_SHOP_SLUGS.has(normalized)) {
    return { valid: false, normalized, error: `The slug "${normalized}" is reserved.` };
  }
  return { valid: true, normalized };
}

export interface VolumeTier {
  minPages: number;
  discountPercent: number;
}

export interface ShopAddon {
  id: string;
  label: string;
  pricePaise: number;
}

export interface ShopPricingConfig {
  policy: PricingPolicy;
  minOrderPaise?: number;
  volumeTiers?: VolumeTier[];
  rates: {
    A4_BW_SINGLE: number;
    A4_BW_DOUBLE: number;
    A4_COLOUR_SINGLE: number;
    A4_COLOUR_DOUBLE: number;
    A3_BW_SINGLE: number;
    A3_BW_DOUBLE: number;
    A3_COLOUR_SINGLE: number;
    A3_COLOUR_DOUBLE: number;
  };
}

export const DEFAULT_SHOP_PRICING: ShopPricingConfig = {
  policy: 'PER_PAGE_SIDE',
  rates: {
    A4_BW_SINGLE: 2,
    A4_BW_DOUBLE: 3,
    A4_COLOUR_SINGLE: 10,
    A4_COLOUR_DOUBLE: 18,
    A3_BW_SINGLE: 5,
    A3_BW_DOUBLE: 8,
    A3_COLOUR_SINGLE: 20,
    A3_COLOUR_DOUBLE: 35,
  },
};

export interface PrintSettingsInput {
  colourMode: ColourMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  pageRange?: string;
}

export interface DocumentPricingSnapshot {
  policy: PricingPolicy;
  singleRatePaise: number;
  doubleRatePaise: number;
  unitPricePaise: number;
  selectedPages: number;
  copies: number;
  totalPricePaise: number;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round((rupees || 0) * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Parses a page range string (e.g., "1-5, 8") and returns the number of selected pages.
 * Falls back to totalPages if empty, "all", or invalid.
 */
export function countSelectedPages(pageRange: string | undefined, totalPages: number): number {
  if (totalPages <= 0) return 0;
  if (!pageRange || pageRange.trim().toLowerCase() === 'all' || pageRange.trim() === '') {
    return totalPages;
  }

  const selected = new Set<number>();
  const parts = pageRange.split(',').map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 1 && end >= start) {
        const clampedEnd = Math.min(end, totalPages);
        for (let p = start; p <= clampedEnd; p++) {
          selected.add(p);
        }
      }
    } else {
      const page = parseInt(part, 10);
      if (!Number.isNaN(page) && page >= 1 && page <= totalPages) {
        selected.add(page);
      }
    }
  }

  return selected.size > 0 ? selected.size : totalPages;
}

/**
 * Calculates document price using integer paise internally.
 */
export function calculateDocumentPricePaise(
  settings: PrintSettingsInput,
  totalPages: number,
  pricing: ShopPricingConfig = DEFAULT_SHOP_PRICING,
): {
  selectedPages: number;
  unitPricePaise: number;
  totalPricePaise: number;
  snapshot: DocumentPricingSnapshot;
} {
  const selectedPages = countSelectedPages(settings.pageRange, totalPages);
  const copies = Math.max(1, Math.floor(settings.copies || 1));
  const { rates, policy } = pricing;

  const isA3 = settings.paperSize === 'A3';
  const isColour = settings.colourMode === 'COLOUR';
  const isDouble = settings.duplexMode === 'DOUBLE_SIDED';

  const singleRateRupees = isA3
    ? isColour
      ? rates.A3_COLOUR_SINGLE
      : rates.A3_BW_SINGLE
    : isColour
      ? rates.A4_COLOUR_SINGLE
      : rates.A4_BW_SINGLE;

  const doubleRateRupees = isA3
    ? isColour
      ? rates.A3_COLOUR_DOUBLE
      : rates.A3_BW_DOUBLE
    : isColour
      ? rates.A4_COLOUR_DOUBLE
      : rates.A4_BW_DOUBLE;

  const singleRatePaise = rupeesToPaise(singleRateRupees);
  const doubleRatePaise = rupeesToPaise(doubleRateRupees);

  let perCopyPaise: number;
  if (!isDouble) {
    perCopyPaise = selectedPages * singleRatePaise;
  } else if (policy === 'PER_PHYSICAL_SHEET') {
    const sheets = Math.ceil(selectedPages / 2);
    perCopyPaise = sheets * doubleRatePaise;
  } else {
    const fullSheets = Math.floor(selectedPages / 2);
    const remainderPages = selectedPages % 2;
    perCopyPaise = fullSheets * doubleRatePaise + remainderPages * singleRatePaise;
  }

  const unitPricePaise = isDouble ? doubleRatePaise : singleRatePaise;
  const totalPricePaise = perCopyPaise * copies;

  return {
    selectedPages,
    unitPricePaise,
    totalPricePaise,
    snapshot: {
      policy,
      singleRatePaise,
      doubleRatePaise,
      unitPricePaise,
      selectedPages,
      copies,
      totalPricePaise,
    },
  };
}

export function calculateDocumentPrice(
  settings: PrintSettingsInput,
  totalPages: number,
  pricing: ShopPricingConfig = DEFAULT_SHOP_PRICING,
): { selectedPages: number; unitPrice: number; totalPrice: number } {
  const res = calculateDocumentPricePaise(settings, totalPages, pricing);
  return {
    selectedPages: res.selectedPages,
    unitPrice: paiseToRupees(res.unitPricePaise),
    totalPrice: paiseToRupees(res.totalPricePaise),
  };
}

export function calculateOrderTotalsPaise(
  docsSubtotalPaise: number,
  totalBilledPages: number,
  pricing: ShopPricingConfig = DEFAULT_SHOP_PRICING,
  addonsPaise = 0,
): {
  subtotalPaise: number;
  discountPaise: number;
  minOrderSurchargePaise: number;
  totalAmountPaise: number;
} {
  let discountPercent = 0;
  if (pricing.volumeTiers && pricing.volumeTiers.length > 0) {
    for (const tier of pricing.volumeTiers) {
      if (totalBilledPages >= tier.minPages && tier.discountPercent > discountPercent) {
        discountPercent = Math.min(90, Math.max(0, tier.discountPercent));
      }
    }
  }

  const discountPaise = Math.round((docsSubtotalPaise * discountPercent) / 100);
  const afterDiscount = Math.max(0, docsSubtotalPaise - discountPaise) + Math.max(0, addonsPaise);
  const minOrderPaise = Math.max(0, Math.round(pricing.minOrderPaise || 0));
  const minOrderSurchargePaise =
    afterDiscount > 0 && afterDiscount < minOrderPaise
      ? minOrderPaise - afterDiscount
      : 0;

  return {
    subtotalPaise: docsSubtotalPaise + Math.max(0, addonsPaise),
    discountPaise,
    minOrderSurchargePaise,
    totalAmountPaise: afterDiscount + minOrderSurchargePaise,
  };
}

export function buildUpiDeepLink(params: {
  upiId: string;
  shopName: string;
  amountPaise: number;
  ticketNumber: number;
}): string {
  const amount = (Math.max(0, params.amountPaise) / 100).toFixed(2);
  const qs = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.shopName.trim(),
    am: amount,
    cu: 'INR',
    tn: `SmartPrint Ticket #${params.ticketNumber}`,
  });
  return `upi://pay?${qs.toString()}`;
}

export function estimateWaitMinutes(pagesAhead: number, secondsPerPage = 6): number {
  if (pagesAhead <= 0) return 0;
  return Math.max(1, Math.ceil((pagesAhead * Math.max(1, secondsPerPage)) / 60));
}

export type SupportedLocale = 'en' | 'hi' | 'kn';

export const STOREFRONT_I18N: Record<
  SupportedLocale,
  {
    uploadTap: string;
    submitOrder: string;
    payAtCounter: string;
    privacyLine: string;
    closedBanner: string;
    pausedBanner: string;
  }
> = {
  en: {
    uploadTap: 'Tap or drop files to upload',
    submitOrder: 'Submit Print Order',
    payAtCounter: 'Pay at counter (Cash / UPI)',
    privacyLine: 'Files are private and automatically deleted after collection.',
    closedBanner: 'This shop is currently closed and not accepting new orders.',
    pausedBanner: 'New orders are temporarily paused.',
  },
  hi: {
    uploadTap: 'दस्तावेज़ अपलोड करने के लिए टैप करें',
    submitOrder: 'प्रिंट ऑर्डर भेजें',
    payAtCounter: 'काउंटर पर भुगतान करें (नकद / UPI)',
    privacyLine: 'फ़ाइलें निजी हैं और संग्रह के बाद स्वतः हटा दी जाती हैं।',
    closedBanner: 'यह दुकान अभी बंद है और नए ऑर्डर नहीं ले रही है।',
    pausedBanner: 'नए ऑर्डर अस्थायी रूप से रोके गए हैं।',
  },
  kn: {
    uploadTap: 'ದಾಖಲೆಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    submitOrder: 'ಪ್ರಿಂಟ್ ಆರ್ಡರ್ ಸಲ್ಲಿಸಿ',
    payAtCounter: 'ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿಸಿ (ನಗದು / UPI)',
    privacyLine: 'ಫೈಲ್‌ಗಳು ಖಾಸಗಿಯಾಗಿದ್ದು ಸಂಗ್ರಹಣೆಯ ನಂತರ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಅಳಿಸಲಾಗುತ್ತದೆ.',
    closedBanner: 'ಈ ಅಂಗಡಿ ಪ್ರಸ್ತುತ ಮುಚ್ಚಿದೆ ಮತ್ತು ಹೊಸ ಆರ್ಡರ್‌ಗಳನ್ನು ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ.',
    pausedBanner: 'ಹೊಸ ಆರ್ಡರ್‌ಗಳನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ.',
  },
};

export const DEFAULT_REFERRAL_THRESHOLD = 3;
export const REFERRAL_FREE_SUBSCRIPTION_DAYS = 30;

export type ReferralStatus = 'PENDING' | 'QUALIFIED';

export interface ReferralEntry {
  id: string;
  referredName: string;
  status: ReferralStatus;
  createdAt: string;
  qualifiedAt: string | null;
}

export interface ReferralSummary {
  referralCode: string;
  referralLink: string;
  threshold: number;
  freeDaysPerReward: number;
  qualifiedCount: number;
  pendingCount: number;
  progressInCurrentCycle: number;
  referralsUntilNextReward: number;
  freeMonthsEarned: number;
  freeMonthsClaimed: number;
  freeMonthsAvailable: number;
  referrals: ReferralEntry[];
}
