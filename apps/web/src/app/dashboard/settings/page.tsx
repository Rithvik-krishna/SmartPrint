'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ReferralSummary, validateShopSlug } from '@smartprint/shared';
import { ArrowLeft, Check, CheckCircle2, Copy, Gift, UserPlus } from 'lucide-react';
import { apiFetch, getAuthToken, getCached, updateShopInCache } from '@/lib/api';
import { startShopSubscriptionCheckout } from '@/lib/razorpay';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface Shop {
  id: string;
  name: string;
  slug: string;
  address?: string;
  contact?: string;
  upiId?: string | null;
  customerUpiEnabled?: boolean;
  isOpen?: boolean;
  isPaused?: boolean;
  pauseMessage?: string | null;
  secondsPerPage?: number;
  subscriptionStatus?: 'INACTIVE' | 'PENDING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED';
  subscriptionPeriodEnd?: string | null;
}

interface StaffMember {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
}

export default function ShopSettingsPage() {
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [contact, setContact] = useState('');
  const [upiId, setUpiId] = useState('');
  const [customerUpiEnabled, setCustomerUpiEnabled] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [pauseMessage, setPauseMessage] = useState('');
  const [secondsPerPage, setSecondsPerPage] = useState(6);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<'OPERATOR' | 'OWNER'>('OPERATOR');
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (!getAuthToken()) {
      router.push('/login');
      return;
    }

    const applyShop = (s: Shop) => {
      setShop(s);
      setName(s.name);
      setSlug(s.slug);
      setAddress(s.address || '');
      setContact(s.contact || '');
      setUpiId(s.upiId || '');
      setCustomerUpiEnabled(Boolean(s.customerUpiEnabled));
      setIsOpen(s.isOpen !== false);
      setIsPaused(Boolean(s.isPaused));
      setPauseMessage(s.pauseMessage || '');
      setSecondsPerPage(s.secondsPerPage || 6);
    };

    const activeId = localStorage.getItem('smartprint_active_shop_id');
    const cachedShops = getCached<Shop[]>('/shops/my');
    const cachedShop =
      cachedShops && cachedShops.length > 0
        ? cachedShops.find((x) => x.id === activeId) || cachedShops[0]
        : null;
    if (cachedShop) {
      applyShop(cachedShop);
      const cachedStaff = getCached<StaffMember[]>(`/shops/${cachedShop.id}/staff`);
      if (cachedStaff) setStaff(cachedStaff);
    }
    const cachedReferral = getCached<ReferralSummary>('/referrals/me');
    if (cachedReferral) {
      setReferral(cachedReferral);
    }

    const staffPrefetch = activeId
      ? apiFetch<StaffMember[]>(`/shops/${activeId}/staff`, { freshWithinMs: 10_000 }).catch(() => null)
      : Promise.resolve(null);

    Promise.all([
      apiFetch<Shop[]>('/shops/my', { freshWithinMs: 10_000 }),
      staffPrefetch,
      apiFetch<ReferralSummary>('/referrals/me', { freshWithinMs: 15_000 }).catch(() => null),
    ]).then(async ([shops, prefetchedStaff, referralSummary]) => {
      if (referralSummary) {
        setReferral(referralSummary);
      }
      if (shops.length === 0) {
          router.push('/dashboard');
          return;
        }
        const s = shops.find((x) => x.id === activeId) || shops[0];
        applyShop(s);
        if (s.id === activeId && prefetchedStaff) {
          setStaff(prefetchedStaff);
        } else {
          const staffList = await apiFetch<StaffMember[]>(`/shops/${s.id}/staff`).catch(
            () => [],
          );
          setStaff(staffList);
        }
      },
    );
  }, [router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    setError(null);
    setSaved(false);
    const check = validateShopSlug(slug);
    if (!check.valid) {
      setError(check.error || 'Invalid slug');
      return;
    }
    try {
      const updated = await apiFetch<Shop>(`/shops/${shop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          slug: check.normalized,
          address: address.trim() || undefined,
          contact: contact.trim() || undefined,
          upiId: upiId.trim() || undefined,
          customerUpiEnabled,
          isOpen,
          isPaused,
          pauseMessage: pauseMessage.trim() || undefined,
          secondsPerPage: Math.max(1, secondsPerPage),
        }),
      });
      updateShopInCache(updated);
      setShop(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !staffEmail.trim()) return;
    await apiFetch(`/shops/${shop.id}/staff`, {
      method: 'POST',
      body: JSON.stringify({ email: staffEmail.trim(), role: staffRole }),
    });
    setStaffEmail('');
    const staffList = await apiFetch<StaffMember[]>(`/shops/${shop.id}/staff`);
    setStaff(staffList);
  };

  if (!shop) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[#786B5D]">
        Loading settings...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3ECE0] px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4D443B] hover:text-[#171412]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Dashboard
        </Link>
        <h1 className="text-2xl font-bold text-[#171412]">{shop.name} — Settings</h1>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-6 shadow-sm space-y-4"
        >
          <h2 className="text-base font-bold text-[#171412]">Shop Profile &amp; UPI</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">Shop Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">Storefront Slug</label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">Contact Phone</label>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Shop UPI ID (for counter QR)
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. myshop@okaxis"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Wait Estimator (seconds/page)
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={secondsPerPage}
                onChange={(e) =>
                  setSecondsPerPage(Math.max(1, parseInt(e.target.value || '6', 10)))
                }
                className="mt-1 min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-[#E9DEC9] pt-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={customerUpiEnabled}
                onChange={(e) => setCustomerUpiEnabled(e.target.checked)}
              />
              <span>Show optional &ldquo;Pay via UPI&rdquo; button on customer Ready screen</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isOpen}
                onChange={(e) => setIsOpen(e.target.checked)}
              />
              <span>Shop is Open (accepting orders)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isPaused}
                onChange={(e) => setIsPaused(e.target.checked)}
              />
              <span>Temporarily pause new orders</span>
            </label>
            {isPaused && (
              <input
                type="text"
                value={pauseMessage}
                onChange={(e) => setPauseMessage(e.target.value)}
                placeholder="Pause message shown to customers (e.g. Lunch break, back in 15 min)"
                className="min-h-[40px] w-full rounded-xl border border-[#D9C3A5] px-3 text-sm"
              />
            )}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#F26A1B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#D8580E]"
            >
              Save Settings
            </button>
            {saved && (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> Saved!
              </span>
            )}
          </div>
        </form>

        {/* Subscription & Billing */}
        <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-6 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#171412]">
                Shop Subscription (₹99/month)
              </h2>
              <p className="text-xs text-[#786B5D]">
                Per-shop plan via Razorpay. Required to accept customer QR orders and manage the queue.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                shop.subscriptionStatus === 'ACTIVE'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {shop.subscriptionStatus || 'INACTIVE'}
            </span>
          </div>

          {shop.subscriptionPeriodEnd && (
            <p className="text-xs text-[#4D443B]">
              Current billing period ends:{' '}
              <strong>{new Date(shop.subscriptionPeriodEnd).toLocaleDateString()}</strong>
            </p>
          )}

          {billingError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {billingError}
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            {shop.subscriptionStatus !== 'ACTIVE' ? (
              <button
                type="button"
                disabled={billingLoading}
                onClick={async () => {
                  setBillingError(null);
                  setBillingLoading(true);
                  try {
                    const updated = await startShopSubscriptionCheckout<Shop>(shop.id);
                    setShop(updated);
                  } catch (err) {
                    setBillingError(
                      err instanceof Error ? err.message : 'Subscription checkout failed',
                    );
                  } finally {
                    setBillingLoading(false);
                  }
                }}
                className="min-h-[44px] rounded-xl bg-[#F26A1B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#D8580E] disabled:opacity-50"
              >
                {billingLoading ? 'Opening Razorpay...' : 'Pay ₹99/month & Activate'}
              </button>
            ) : (
              <button
                type="button"
                disabled={billingLoading}
                onClick={async () => {
                  if (!window.confirm('Cancel auto-renewal at the end of this billing cycle?')) {
                    return;
                  }
                  setBillingError(null);
                  setBillingLoading(true);
                  try {
                    const updated = await apiFetch<Shop>(`/billing/shop/${shop.id}/cancel`, {
                      method: 'POST',
                    });
                    updateShopInCache(updated);
                    setShop(updated);
                  } catch (err) {
                    setBillingError(
                      err instanceof Error ? err.message : 'Failed to cancel subscription',
                    );
                  } finally {
                    setBillingLoading(false);
                  }
                }}
                className="min-h-[40px] rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-4 py-2 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9] disabled:opacity-50"
              >
                {billingLoading ? 'Cancelling...' : 'Cancel Auto-Renewal'}
              </button>
            )}
          </div>
        </div>

        {/* Refer & Earn Free Subscription */}
        <div
          id="referrals"
          className="rounded-2xl border border-[#F26A1B]/35 bg-[#FAF6EE] p-6 shadow-sm space-y-4"
        >
          {!referral ? (
            <div className="space-y-3 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#FCE8DA]/70" />
                <div className="space-y-1.5">
                  <div className="h-4 w-56 rounded bg-[#D9C3A5]" />
                  <div className="h-3 w-72 rounded bg-[#E9DEC9]" />
                </div>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#E9DEC9]" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="h-16 rounded-xl bg-[#E9DEC9]" />
                <div className="h-16 rounded-xl bg-[#E9DEC9]" />
              </div>
            </div>
          ) : (
            <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FCE8DA]/70 text-[#F26A1B]">
                  <Gift className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#171412]">
                    Refer {referral.threshold} Paid Shopkeepers, Get 1 Month Free
                  </h2>
                  <p className="text-xs text-[#786B5D]">
                    Share your referral code or link. Every {referral.threshold} shopkeepers who
                    sign up and pay for a subscription unlock {referral.freeDaysPerReward} days of
                    free subscription!
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-[#FCE8DA]/70 px-3 py-1 text-xs font-semibold text-[#D8580E]">
                  {referral.qualifiedCount} paid
                </span>
                {referral.pendingCount > 0 && (
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                    {referral.pendingCount} pending payment
                  </span>
                )}
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-[#4D443B]">
                <span>
                  Progress to next free month:{' '}
                  <strong>
                    {referral.progressInCurrentCycle} / {referral.threshold}
                  </strong>
                </span>
                <span>
                  {referral.referralsUntilNextReward} more to go
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E9DEC9]">
                <div
                  className="h-full rounded-full bg-[#F26A1B] transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((referral.progressInCurrentCycle / referral.threshold) * 100),
                    )}%`,
                  }}
                />
              </div>
            </div>

            {/* Code & Link */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-[#786B5D]">
                  Your Referral Code
                </p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <code className="text-sm font-bold tracking-wider text-[#171412]">
                    {referral.referralCode}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(referral.referralCode);
                      setCopiedField('code');
                      setTimeout(() => setCopiedField(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
                  >
                    {copiedField === 'code' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-[#786B5D]">
                  Shareable Referral Link
                </p>
                {(() => {
                  const shareUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/login?mode=register&ref=${referral.referralCode}`
                      : referral.referralLink;
                  return (
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-[#4D443B]">
                        {shareUrl}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(shareUrl);
                          setCopiedField('link');
                          setTimeout(() => setCopiedField(null), 2000);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
                      >
                        {copiedField === 'link' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Reward summary & manual claim if available */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E9DEC9] bg-[#F3ECE0]/70 px-4 py-3 text-xs text-[#4D443B]">
              <div className="flex flex-wrap gap-4">
                <span>
                  Free months earned: <strong>{referral.freeMonthsEarned}</strong>
                </span>
                <span>
                  Applied: <strong>{referral.freeMonthsClaimed}</strong>
                </span>
                {referral.freeMonthsAvailable > 0 && (
                  <span className="font-semibold text-emerald-700">
                    Available to claim: {referral.freeMonthsAvailable}
                  </span>
                )}
              </div>
              {referral.freeMonthsAvailable > 0 && (
                <button
                  type="button"
                  disabled={claimLoading}
                  onClick={async () => {
                    setClaimLoading(true);
                    setClaimMessage(null);
                    try {
                      const res = await apiFetch<{
                        shop: Shop;
                        freeMonthsAvailable: number;
                      }>('/referrals/claim', {
                        method: 'POST',
                        body: JSON.stringify({ shopId: shop.id }),
                      });
                      updateShopInCache(res.shop);
                      setShop(res.shop);
                      setReferral((prev) =>
                        prev
                          ? {
                              ...prev,
                              freeMonthsClaimed: prev.freeMonthsClaimed + 1,
                              freeMonthsAvailable: res.freeMonthsAvailable,
                            }
                          : prev,
                      );
                      setClaimMessage('1 free month applied to this shop!');
                    } catch (err) {
                      setClaimMessage(
                        err instanceof Error ? err.message : 'Failed to claim reward',
                      );
                    } finally {
                      setClaimLoading(false);
                    }
                  }}
                  className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {claimLoading ? 'Applying...' : 'Apply 1 Free Month to This Shop'}
                </button>
              )}
            </div>

            {claimMessage && (
              <p className="text-xs font-medium text-emerald-700">{claimMessage}</p>
            )}

            {referral.referrals.length > 0 && (
              <div className="border-t border-[#E9DEC9] pt-3">
                <p className="mb-2 text-xs font-semibold text-[#4D443B]">
                  Recent Referrals
                </p>
                <ul className="divide-y divide-[#E9DEC9] text-xs">
                  {referral.referrals.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center justify-between py-2"
                    >
                      <span className="font-medium text-[#171412]">
                        {r.referredName}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[#786B5D]">
                          {new Date(r.createdAt).toLocaleDateString()}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            r.status === 'QUALIFIED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {r.status === 'QUALIFIED' ? 'PAID' : 'PENDING PAYMENT'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </>
          )}
        </div>

        {/* Staff Management */}
        <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-[#171412]">Staff Accounts</h2>
          <ul className="divide-y divide-[#E9DEC9] text-sm">
            {staff.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2">
                <span>
                  <strong>{m.user.name}</strong> ({m.user.email})
                </span>
                <span className="rounded-full bg-[#E9DEC9] px-2.5 py-0.5 text-xs font-semibold text-[#4D443B]">
                  {m.role}
                </span>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddStaff} className="flex flex-wrap gap-2 pt-2">
            <input
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Staff member's registered email"
              className="min-h-[40px] flex-1 rounded-xl border border-[#D9C3A5] px-3 text-sm"
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as 'OPERATOR' | 'OWNER')}
              className="min-h-[40px] rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 text-sm"
            >
              <option value="OPERATOR">Operator</option>
              <option value="OWNER">Owner</option>
            </select>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#171412] px-4 text-xs font-semibold text-white hover:bg-[#2E2823]"
            >
              <UserPlus className="h-3.5 w-3.5" /> Add Staff
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
