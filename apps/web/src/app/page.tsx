'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  QrCode,
  Smartphone,
  IndianRupee,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { getAuthToken } from '@/lib/api';

interface StoredOrderRef {
  publicToken: string;
  ticketNumber: number;
  shopName: string;
  createdAt: string;
}

export default function HomePage() {
  const router = useRouter();
  const [shopSlug, setShopSlug] = useState('');
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [myOrders, setMyOrders] = useState<StoredOrderRef[]>([]);

  useEffect(() => {
    setIsSignedIn(Boolean(getAuthToken()));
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

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-slate-50 to-slate-100">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/smartprint-icon.jpg"
              alt="SmartPrint"
              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
            />
            <span className="text-xl font-bold tracking-tight text-slate-900">
              SmartPrint
            </span>
          </div>
          <nav className="flex items-center gap-2 sm:gap-3">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-[44px] items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
                >
                  Login
                </Link>
                <Link
                  href="/login?mode=register"
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
                >
                  Start your shop
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            Zero Payment Gateway Fees • Pay at Counter (Cash / UPI)
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            One QR Code. One Print Queue.
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Customers scan your shop QR code, upload documents, configure print settings,
            and get a ticket number in under 60 seconds. Shopkeepers manage everything
            from a live FIFO queue.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Open Shop Dashboard <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login?mode=register"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  Start your shop <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Shopkeeper Login
                </Link>
              </>
            )}
          </div>
        </div>

        {/* My orders on this device (C10) */}
        {myOrders.length > 0 && (
          <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-indigo-600" /> My orders on this device
            </h2>
            <ul className="mt-3 divide-y divide-slate-100">
              {myOrders.map((ord) => (
                <li key={ord.publicToken}>
                  <Link
                    href={`/track/${ord.publicToken}`}
                    className="flex min-h-[44px] items-center justify-between py-2 text-sm hover:text-indigo-600"
                  >
                    <span>
                      <strong>Ticket #{ord.ticketNumber}</strong> — {ord.shopName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600">
                      Track <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Secondary shop-slug box */}
        <div className="mx-auto mt-8 max-w-xl">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Have a shop link?
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (shopSlug.trim()) router.push(`/shop/${shopSlug.trim().toLowerCase()}`);
              }}
              className="mt-3 flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={shopSlug}
                onChange={(e) => setShopSlug(e.target.value)}
                placeholder="Enter shop slug (e.g. campus-prints)"
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Open <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <QrCode className="h-6 w-6 text-indigo-600" />
            <h3 className="mt-3 font-semibold text-slate-900">QR Storefront</h3>
            <p className="mt-1 text-sm text-slate-600">
              No app install or customer registration required. Works in any mobile browser.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <Smartphone className="h-6 w-6 text-indigo-600" />
            <h3 className="mt-3 font-semibold text-slate-900">Live FIFO Queue</h3>
            <p className="mt-1 text-sm text-slate-600">
              Orders arrive in real time with page counts, print preferences, and price estimates.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <IndianRupee className="h-6 w-6 text-indigo-600" />
            <h3 className="mt-3 font-semibold text-slate-900">Pay at Counter</h3>
            <p className="mt-1 text-sm text-slate-600">
              Record Cash or UPI counter payments independently from printing &amp; collection.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
