'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clock } from 'lucide-react';
import { getAuthToken } from '@/lib/api';

interface StoredOrderRef {
  publicToken: string;
  ticketNumber: number;
  shopName: string;
  createdAt: string;
}

function useIsSignedIn() {
  const [isSignedIn, setIsSignedIn] = useState(false);
  useEffect(() => {
    setIsSignedIn(Boolean(getAuthToken()));
  }, []);
  return isSignedIn;
}

export function HeaderAuthButtons() {
  const isSignedIn = useIsSignedIn();
  if (isSignedIn) {
    return (
      <Link
        href="/dashboard"
        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F26A1B] px-5 py-2 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
      >
        Dashboard <ArrowRight className="h-4 w-4" />
      </Link>
    );
  }
  return (
    <>
      <Link
        href="/login"
        className="inline-flex min-h-[42px] items-center rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-4 py-2 text-sm font-semibold text-[#171412] transition-colors hover:bg-[#E9DEC9]"
      >
        Login
      </Link>
      <Link
        href="/login?mode=register"
        className="inline-flex min-h-[42px] items-center rounded-xl bg-[#F26A1B] px-5 py-2 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
      >
        Start your shop
      </Link>
    </>
  );
}

export function HeroAuthButtons() {
  const isSignedIn = useIsSignedIn();
  if (isSignedIn) {
    return (
      <Link
        href="/dashboard"
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#171412] px-6 py-3 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2E2823]"
      >
        Open Shop Dashboard <ArrowRight className="h-4 w-4 text-[#F26A1B]" />
      </Link>
    );
  }
  return (
    <>
      <Link
        href="/login?mode=register"
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#F26A1B] px-6 py-3 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
      >
        Start your shop <ArrowRight className="h-4 w-4" />
      </Link>
      <Link
        href="/login"
        className="inline-flex min-h-[48px] items-center rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-6 py-3 text-sm font-semibold text-[#171412] transition-colors hover:bg-[#E9DEC9]"
      >
        Shopkeeper Login
      </Link>
    </>
  );
}

export function ShopFinderForm() {
  const router = useRouter();
  const [shopSlug, setShopSlug] = useState('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (shopSlug.trim()) router.push(`/shop/${shopSlug.trim().toLowerCase()}`);
      }}
      className="mt-2.5 flex max-w-md flex-col gap-2 sm:flex-row"
    >
      <input
        type="text"
        value={shopSlug}
        onChange={(e) => setShopSlug(e.target.value)}
        placeholder="Enter shop code (e.g. campus-prints)"
        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3.5 py-2 text-base text-[#171412] placeholder-[#786B5D] focus:border-[#F26A1B] focus:outline-none sm:text-sm"
      />
      <button
        type="submit"
        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#171412] px-5 py-2 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2E2823]"
      >
        Open <ArrowRight className="h-4 w-4 text-[#F26A1B]" />
      </button>
    </form>
  );
}

export function DeviceOrdersCard() {
  const [myOrders, setMyOrders] = useState<StoredOrderRef[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('smartprint_my_orders');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setMyOrders(parsed.slice(0, 5));
      }
    } catch {
      // ignore invalid storage
    }
  }, []);

  if (myOrders.length === 0) return null;

  return (
    <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#171412]">
          <Clock className="h-4 w-4 text-[#F26A1B]" /> My orders on this device
        </h2>
        <span className="font-mono-num text-xs font-medium text-[#786B5D]">
          {myOrders.length} active
        </span>
      </div>
      <ul className="mt-3 divide-y divide-[#E9DEC9]">
        {myOrders.map((ord) => (
          <li key={ord.publicToken}>
            <Link
              href={`/track/${ord.publicToken}`}
              className="flex min-h-[44px] items-center justify-between py-2 text-sm transition-colors hover:text-[#F26A1B]"
            >
              <span>
                <strong className="font-mono-num font-bold">
                  Ticket #{ord.ticketNumber}
                </strong>{' '}
                <span className="text-[#5E5448]">— {ord.shopName}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#F26A1B]">
                Track <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LiveDemoTicketRow() {
  const [demoTicketStatus, setDemoTicketStatus] = useState<'PRINTING' | 'READY'>('PRINTING');

  return (
    <div
      className={`rounded-xl border px-3.5 py-3 transition ${
        demoTicketStatus === 'PRINTING'
          ? 'border-[#F26A1B]/40 bg-[#FCE8DA]/45'
          : 'border-emerald-200 bg-emerald-50/60'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="font-mono-num text-sm font-bold text-[#171412]">
            #14
          </span>
          <div>
            <p className="text-sm font-semibold text-[#171412]">
              Final_Report.pdf
            </p>
            <p className="text-xs text-[#5E5448]">
              Ananya R. · 12p · B&amp;W 2-side · ₹24
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            setDemoTicketStatus((s) => (s === 'PRINTING' ? 'READY' : 'PRINTING'))
          }
          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
            demoTicketStatus === 'PRINTING'
              ? 'bg-[#F26A1B] text-[#FAF6EE] hover:bg-[#D8580E]'
              : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {demoTicketStatus === 'PRINTING' ? 'Mark Ready' : 'Ready ✓'}
        </button>
      </div>
    </div>
  );
}

export function PricingAuthCta() {
  const isSignedIn = useIsSignedIn();
  return (
    <Link
      href={isSignedIn ? '/dashboard' : '/login?mode=register'}
      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#F26A1B] px-5 py-2.5 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
    >
      {isSignedIn ? 'Go to Dashboard' : 'Create your shop'}
      <ArrowRight className="h-4 w-4" />
    </Link>
  );
}
