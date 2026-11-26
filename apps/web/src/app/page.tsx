'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Printer, QrCode, Smartphone, IndianRupee, ArrowRight } from 'lucide-react';

export default function HomePage() {
  const router = useRouter();
  const [shopSlug, setShopSlug] = useState('');

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-slate-50 to-slate-100">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Printer className="h-5 w-5" />
            </div>
            <span className="text-xl font-bold tracking-tight text-slate-900">
              SmartPrint
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:px-4"
            >
              Shopkeeper Login
            </Link>
            <Link
              href="/dashboard"
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 sm:px-4"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:py-12">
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
        </div>

        <div className="mx-auto mt-10 max-w-xl">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Open a Shop Storefront
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Enter a shop slug (what a customer lands on after scanning the QR code).
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (shopSlug.trim()) router.push(`/shop/${shopSlug.trim().toLowerCase()}`);
              }}
              className="mt-4 flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={shopSlug}
                onChange={(e) => setShopSlug(e.target.value)}
                placeholder="e.g. campus-prints"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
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
