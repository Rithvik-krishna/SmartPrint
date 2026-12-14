'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  calculateDocumentPricePaise,
  DEFAULT_SHOP_PRICING,
  paiseToRupees,
  PricingPolicy,
  rupeesToPaise,
  ShopAddon,
  ShopPricingConfig,
} from '@smartprint/shared';
import { ArrowLeft, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { apiFetch, getAuthToken, getCached, updateShopInCache } from '@/lib/api';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface Shop {
  id: string;
  name: string;
  slug: string;
  pricingConfig: ShopPricingConfig;
  supportedServices?: Record<string, boolean>;
  addonsConfig?: ShopAddon[];
}

export default function PricingSettingsPage() {
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [pricing, setPricing] = useState<ShopPricingConfig>(DEFAULT_SHOP_PRICING);
  const [colourEnabled, setColourEnabled] = useState(true);
  const [a3Enabled, setA3Enabled] = useState(true);
  const [addons, setAddons] = useState<ShopAddon[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  // Example calculator state
  const [exPages, setExPages] = useState(5);

  useIsomorphicLayoutEffect(() => {
    if (!getAuthToken()) {
      router.push('/login');
      return;
    }

    const applyShops = (shops: Shop[]) => {
      if (shops.length === 0) {
        router.push('/dashboard');
        return;
      }
      const activeId = localStorage.getItem('smartprint_active_shop_id');
      const chosen = shops.find((s) => s.id === activeId) || shops[0];
      setShop(chosen);
      setPricing({
        policy: chosen.pricingConfig?.policy || 'PER_PAGE_SIDE',
        minOrderPaise: chosen.pricingConfig?.minOrderPaise || 0,
        volumeTiers: chosen.pricingConfig?.volumeTiers || [],
        rates: { ...DEFAULT_SHOP_PRICING.rates, ...(chosen.pricingConfig?.rates || {}) },
      });
      setColourEnabled(chosen.supportedServices?.colour !== false);
      setA3Enabled(chosen.supportedServices?.a3 !== false);
      setAddons(Array.isArray(chosen.addonsConfig) ? chosen.addonsConfig : []);
    };

    const cachedShops = getCached<Shop[]>('/shops/my');
    if (cachedShops && cachedShops.length > 0) {
      applyShops(cachedShops);
    }

    apiFetch<Shop[]>('/shops/my', { freshWithinMs: 10_000 }).then(applyShops);
  }, [router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    setSaving(true);
    setSavedMsg(false);
    try {
      const updated = await apiFetch<Shop>(`/shops/${shop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          pricingConfig: pricing,
          supportedServices: {
            bw: true,
            colour: colourEnabled,
            singleSided: true,
            doubleSided: true,
            a4: true,
            a3: a3Enabled,
          },
          addonsConfig: addons.filter((a) => a.label.trim()),
        }),
      });
      updateShopInCache(updated);
      setShop(updated);
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  if (!shop) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[#786B5D]">
        Loading pricing settings...
      </div>
    );
  }

  const exampleCalc = calculateDocumentPricePaise(
    {
      colourMode: 'BW',
      duplexMode: 'DOUBLE_SIDED',
      paperSize: 'A4',
      orientation: 'PORTRAIT',
      copies: 1,
    },
    exPages,
    pricing,
  );

  return (
    <div className="min-h-screen bg-[#F3ECE0] px-4 py-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4D443B] hover:text-[#171412]"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Dashboard
            </Link>
            <h1 className="mt-2 text-2xl font-bold text-[#171412]">
              {shop.name} — Print Pricing &amp; Services
            </h1>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleSave} className="space-y-6 lg:col-span-2">
            {/* Double-sided Policy Radio Cards */}
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-[#171412]">
                Double-sided Pricing Policy
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    [
                      'PER_PAGE_SIDE',
                      'Per Page Side (Recommended)',
                      'Pairs 2 pages per sheet at the double-sided rate, and bills any trailing odd page at the single-sided rate.',
                    ],
                    [
                      'PER_PHYSICAL_SHEET',
                      'Per Physical Sheet',
                      'Bills every physical sheet (including a 1-sided odd last page) at the double-sided sheet rate.',
                    ],
                  ] as const
                ).map(([val, title, desc]) => (
                  <label
                    key={val}
                    className={`cursor-pointer rounded-xl border-2 p-3.5 text-xs transition ${
                      pricing.policy === val
                        ? 'border-[#F26A1B] bg-[#FCE8DA]/70/50'
                        : 'border-[#D9C3A5] hover:border-[#D9C3A5]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="policy"
                      value={val}
                      checked={pricing.policy === val}
                      onChange={() =>
                        setPricing((p) => ({ ...p, policy: val as PricingPolicy }))
                      }
                      className="sr-only"
                    />
                    <p className="font-bold text-[#171412]">{title}</p>
                    <p className="mt-1 text-[#4D443B]">{desc}</p>
                  </label>
                ))}
              </div>

              {/* Live Example Calculator */}
              <div className="rounded-xl bg-[#F3ECE0] p-3 text-xs text-[#4D443B] flex flex-wrap items-center justify-between gap-2">
                <span>
                  Live example: A4 B&amp;W Double-sided for{' '}
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={exPages}
                    onChange={(e) =>
                      setExPages(Math.max(1, parseInt(e.target.value || '1', 10)))
                    }
                    className="w-14 rounded border border-[#D9C3A5] bg-[#FAF6EE] px-1.5 py-0.5 text-center font-semibold"
                  />{' '}
                  pages
                </span>
                <strong className="text-sm text-[#D8580E]">
                  = ₹{paiseToRupees(exampleCalc.totalPricePaise).toFixed(2)}
                </strong>
              </div>
            </div>

            {/* Rates */}
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#171412]">Print Rates (₹)</h2>
                <div className="flex gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5 font-medium text-[#4D443B]">
                    <input
                      type="checkbox"
                      checked={colourEnabled}
                      onChange={(e) => setColourEnabled(e.target.checked)}
                    />
                    Enable Colour
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-medium text-[#4D443B]">
                    <input
                      type="checkbox"
                      checked={a3Enabled}
                      onChange={(e) => setA3Enabled(e.target.checked)}
                    />
                    Enable A3
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                {(
                  [
                    ['A4_BW_SINGLE', 'A4 B&W Single-sided'],
                    ['A4_BW_DOUBLE', 'A4 B&W Double-sided'],
                    ['A4_COLOUR_SINGLE', 'A4 Colour Single-sided'],
                    ['A4_COLOUR_DOUBLE', 'A4 Colour Double-sided'],
                    ['A3_BW_SINGLE', 'A3 B&W Single-sided'],
                    ['A3_BW_DOUBLE', 'A3 B&W Double-sided'],
                    ['A3_COLOUR_SINGLE', 'A3 Colour Single-sided'],
                    ['A3_COLOUR_DOUBLE', 'A3 Colour Double-sided'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-[#4D443B]">
                      {label} (₹)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      required
                      value={pricing.rates[key]}
                      onChange={(e) =>
                        setPricing((prev) => ({
                          ...prev,
                          rates: {
                            ...prev.rates,
                            [key]: Math.max(0, parseFloat(e.target.value || '0')),
                          },
                        }))
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Min Order & Volume Tiers */}
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold text-[#171412]">
                Minimum Order &amp; Volume Discounts
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#4D443B]">
                    Minimum Order Charge (₹, 0 = none)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={paiseToRupees(pricing.minOrderPaise || 0)}
                    onChange={(e) =>
                      setPricing((p) => ({
                        ...p,
                        minOrderPaise: rupeesToPaise(
                          Math.max(0, parseFloat(e.target.value || '0')),
                        ),
                      }))
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4D443B]">
                    100+ Pages Discount (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="80"
                    value={pricing.volumeTiers?.[0]?.discountPercent || 0}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(80, parseInt(e.target.value || '0', 10)));
                      setPricing((p) => ({
                        ...p,
                        volumeTiers: pct > 0 ? [{ minPages: 100, discountPercent: pct }] : [],
                      }));
                    }}
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Optional Add-ons (D4) */}
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#171412]">
                  Optional Flat-Fee Add-ons (Binding, Lamination)
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setAddons((prev) => [
                      ...prev,
                      {
                        id: `addon-${Date.now()}`,
                        label: '',
                        pricePaise: 2000,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] px-2.5 py-1 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              {addons.map((a, idx) => (
                <div key={a.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Spiral binding"
                    value={a.label}
                    onChange={(e) =>
                      setAddons((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, label: e.target.value } : x,
                        ),
                      )
                    }
                    className="min-h-[40px] flex-1 rounded-xl border border-[#D9C3A5] px-3 text-sm"
                  />
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={paiseToRupees(a.pricePaise)}
                    onChange={(e) =>
                      setAddons((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? { ...x, pricePaise: rupeesToPaise(parseFloat(e.target.value || '0')) }
                            : x,
                        ),
                      )
                    }
                    className="min-h-[40px] w-24 rounded-xl border border-[#D9C3A5] px-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setAddons((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-[#786B5D] hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#F26A1B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#D8580E] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Pricing & Services'}
              </button>
              {savedMsg && (
                <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> Saved!
                </span>
              )}
            </div>
          </form>

          {/* Live Storefront Preview Card */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#786B5D]">
                Customer Storefront Preview
              </p>
              <h3 className="mt-2 text-base font-bold text-[#171412]">{shop.name}</h3>
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[#F3ECE0] p-3 text-xs">
                <div>A4 B&amp;W 1-side: <strong>₹{pricing.rates.A4_BW_SINGLE}</strong></div>
                <div>A4 B&amp;W 2-side: <strong>₹{pricing.rates.A4_BW_DOUBLE}</strong></div>
                {colourEnabled && (
                  <>
                    <div>A4 Colour 1-side: <strong>₹{pricing.rates.A4_COLOUR_SINGLE}</strong></div>
                    <div>A4 Colour 2-side: <strong>₹{pricing.rates.A4_COLOUR_DOUBLE}</strong></div>
                  </>
                )}
              </div>
              {!a3Enabled && (
                <p className="mt-2 text-xs text-[#786B5D]">A3 paper option is hidden.</p>
              )}
              {(pricing.minOrderPaise || 0) > 0 && (
                <p className="mt-2 text-xs text-[#4D443B]">
                  Minimum order: ₹{paiseToRupees(pricing.minOrderPaise || 0).toFixed(0)}
                </p>
              )}
              {pricing.volumeTiers?.[0]?.discountPercent ? (
                <p className="mt-1 text-xs text-emerald-700 font-medium">
                  {pricing.volumeTiers[0].discountPercent}% off orders of 100+ pages
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
