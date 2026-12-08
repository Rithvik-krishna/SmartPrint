'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Clock,
  CheckCircle2,
  Printer,
  ShieldCheck,
  XCircle,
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
  const [demoTicketStatus, setDemoTicketStatus] = useState<'PRINTING' | 'READY'>('PRINTING');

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
    <div className="min-h-screen overflow-x-hidden bg-[#F3ECE0] text-[#171412]">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-[#D9C3A5] bg-[#F3ECE0]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/smartprint-icon.jpg"
              alt="SmartPrint"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] object-contain p-0.5"
            />
            <span className="text-xl font-extrabold tracking-tight text-[#171412]">
              Smart<span className="text-[#F26A1B]">Print</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-[#4D443B] md:flex">
            <a href="#how-it-works" className="transition-colors hover:text-[#171412]">
              How it works
            </a>
            <a href="#why-smartprint" className="transition-colors hover:text-[#171412]">
              Why SmartPrint
            </a>
            <a href="#pricing" className="transition-colors hover:text-[#171412]">
              Pricing
            </a>
            <a href="#faq" className="transition-colors hover:text-[#171412]">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#F26A1B] px-5 py-2 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
              >
                Dashboard <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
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
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Editorial 2-Column Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-14 sm:px-6 sm:pt-16 sm:pb-20">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left: Copy + Actions + Shop Lookup */}
            <div className="lg:col-span-7">
              <h1 className="text-4xl font-extrabold tracking-tight text-[#171412] sm:text-[56px] sm:leading-[1.06]">
                No chat clutter.{' '}
                <span className="text-[#F26A1B]">Just scan and print.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#4D443B] sm:text-lg">
                Put one QR poster on your counter. Customers upload PDFs or photos in
                their browser, see the exact rupee total, and wait for their ticket
                number—zero app installs, zero pen drives.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                {isSignedIn ? (
                  <Link
                    href="/dashboard"
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#171412] px-6 py-3 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#2E2823]"
                  >
                    Open Shop Dashboard <ArrowRight className="h-4 w-4 text-[#F26A1B]" />
                  </Link>
                ) : (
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
                )}
              </div>

              {/* Inline Shop Finder */}
              <div className="mt-8 border-t border-[#D9C3A5] pt-6">
                <p className="text-xs font-semibold tracking-wider text-[#5E5448] uppercase">
                  Customer at a print shop?
                </p>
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
              </div>
            </div>

            {/* Right: Interactive Counter Queue Preview + Device Orders */}
            <div className="space-y-4 lg:col-span-5">
              {myOrders.length > 0 && (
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
              )}

              {/* Interactive Counter Queue Preview */}
              <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-xs sm:p-6">
                <div className="flex items-center justify-between border-b border-[#E9DEC9] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#171412] text-[#FAF6EE]">
                      <Printer className="h-4 w-4 text-[#F26A1B]" />
                    </div>
                    <div>
                      <p className="text-xs font-bold tracking-wide text-[#171412] uppercase">
                        Live Counter Desk
                      </p>
                      <p className="text-[11px] text-[#786B5D]">
                        Interactive preview — try clicking
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                    Live
                  </span>
                </div>

                <div className="mt-4 space-y-3">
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
                          setDemoTicketStatus((s) =>
                            s === 'PRINTING' ? 'READY' : 'PRINTING',
                          )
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

                  <div className="flex items-center justify-between rounded-xl border border-[#D9C3A5] bg-[#F3ECE0]/60 px-3.5 py-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num text-sm font-bold text-[#171412]">
                        #13
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#171412]">
                          ID_Card_Scan.jpg
                        </p>
                        <p className="text-xs text-[#5E5448]">
                          Rohan M. · 2 copies · Colour · ₹20
                        </p>
                      </div>
                    </div>
                    <span className="rounded-lg bg-[#171412] px-2.5 py-1 text-[11px] font-bold text-[#FAF6EE]">
                      Collect
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E9DEC9] pt-3.5 text-xs text-[#5E5448]">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#F26A1B]" />
                    Files auto-deleted after pickup
                  </span>
                  <span className="font-mono-num font-semibold text-[#171412]">
                    500 MB max
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works — Numbered Editorial Strip */}
        <section
          id="how-it-works"
          className="border-t border-[#D9C3A5] bg-[#FAF6EE] py-14 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-xl">
              <p className="text-xs font-bold tracking-widest text-[#F26A1B] uppercase">
                How it works
              </p>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#171412] sm:text-3xl">
                Three steps from phone to printed pages.
              </h2>
            </div>

            <div className="mt-10 grid gap-8 sm:grid-cols-3">
              <div className="border-t-2 border-[#171412] pt-5">
                <span className="font-mono-num text-xs font-bold text-[#F26A1B]">
                  01
                </span>
                <h3 className="mt-2 text-lg font-bold text-[#171412]">
                  Scan the shop QR
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4D443B]">
                  Customers open your storefront in any iOS or Android browser and upload
                  PDFs or photos—no app download or sign-up.
                </p>
              </div>

              <div className="border-t-2 border-[#D9C3A5] pt-5">
                <span className="font-mono-num text-xs font-bold text-[#F26A1B]">
                  02
                </span>
                <h3 className="mt-2 text-lg font-bold text-[#171412]">
                  1-tap print settings
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4D443B]">
                  They pick B&amp;W or colour, 1-side or 2-side, copies, and see the
                  exact rupee price upfront before getting a ticket number.
                </p>
              </div>

              <div className="border-t-2 border-[#D9C3A5] pt-5">
                <span className="font-mono-num text-xs font-bold text-[#F26A1B]">
                  03
                </span>
                <h3 className="mt-2 text-lg font-bold text-[#171412]">
                  Print, pay &amp; auto-delete
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#4D443B]">
                  Print straight from your queue, collect Cash or UPI at pickup, and
                  customer files are deleted automatically on completion.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Before vs With SmartPrint */}
        <section
          id="why-smartprint"
          className="border-t border-[#D9C3A5] bg-[#F3ECE0] py-14 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-xl">
              <p className="text-xs font-bold tracking-widest text-[#F26A1B] uppercase">
                Why switch
              </p>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#171412] sm:text-3xl">
                Built for real print counters, not office software.
              </h2>
            </div>

            <div className="mt-8 grid gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE]/70 p-6">
                <p className="text-xs font-bold tracking-wider text-[#786B5D] uppercase">
                  Without SmartPrint
                </p>
                <ul className="mt-4 space-y-3 text-sm text-[#4D443B]">
                  <li className="flex items-start gap-2.5">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#786B5D]" />
                    <span>Personal phone flooded with random PDFs from strangers</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#786B5D]" />
                    <span>Customers crowding the counter asking &ldquo;how much?&rdquo;</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#786B5D]" />
                    <span>Mixing up double-sided, colour, or copy counts during rush</span>
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-[#F26A1B]/40 bg-[#FAF6EE] p-6 shadow-xs">
                <p className="text-xs font-bold tracking-wider text-[#F26A1B] uppercase">
                  With SmartPrint
                </p>
                <ul className="mt-4 space-y-3 text-sm font-medium text-[#171412]">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F26A1B]" />
                    <span>Every job lands in one numbered queue with exact page counts</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F26A1B]" />
                    <span>Price is calculated automatically using your shop&apos;s rate card</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#F26A1B]" />
                    <span>Customer tracks live status on their phone until pickup</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* High-Contrast Dark Charcoal Pricing Band */}
        <section id="pricing" className="bg-[#171412] py-14 text-[#FAF6EE] sm:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="text-xs font-bold tracking-widest text-[#F26A1B] uppercase">
                Simple Pricing
              </p>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#FAF6EE] sm:text-4xl">
                One flat plan. Zero per-order cut.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#D9C3A5] sm:text-base">
                Keep 100% of every Cash and UPI payment you collect at your counter.
                Start in two minutes and print your branded QR poster right away.
              </p>

              <ul className="mt-6 grid gap-3 text-sm text-[#F3ECE0] sm:grid-cols-2">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F26A1B]" />
                  Unlimited print orders
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F26A1B]" />
                  Up to 500 MB per file
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F26A1B]" />
                  Branded PNG &amp; PDF QR posters
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F26A1B]" />
                  Daily Cash/UPI CSV export
                </li>
              </ul>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[#D9C3A5]/25 bg-[#221E1B] p-6 sm:p-8">
                <p className="text-xs font-bold tracking-widest text-[#D9C3A5] uppercase">
                  Shop Plan
                </p>
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="font-mono-num text-4xl font-extrabold text-[#FAF6EE]">
                    ₹99
                  </span>
                  <span className="text-sm font-medium text-[#D9C3A5]">/ month</span>
                </div>
                <p className="mt-2 text-sm text-[#D9C3A5]">
                  Cancel anytime. Refer another shopkeeper to earn 1 month free.
                </p>

                <div className="mt-6">
                  <Link
                    href={isSignedIn ? '/dashboard' : '/login?mode=register'}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#F26A1B] px-5 py-2.5 text-sm font-semibold text-[#FAF6EE] transition-colors hover:bg-[#D8580E]"
                  >
                    {isSignedIn ? 'Go to Dashboard' : 'Create your shop'}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Concise FAQ */}
        <section id="faq" className="border-t border-[#D9C3A5] bg-[#FAF6EE] py-14 sm:py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="text-xl font-extrabold tracking-tight text-[#171412] sm:text-2xl">
              Frequently asked questions
            </h2>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="text-sm font-bold text-[#171412]">
                  Do customers need to install an app?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4D443B]">
                  No. Scanning the QR opens your shop directly in Chrome or Safari on any
                  Android or iPhone.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#171412]">
                  What happens to uploaded files?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4D443B]">
                  Files are stored privately for your shop and permanently deleted as soon
                  as the order is collected, completed, or cancelled.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#171412]">
                  How do customers pay for prints?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4D443B]">
                  Directly at your counter via Cash or your own UPI QR—SmartPrint never
                  holds or takes a cut of your print revenue.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#171412]">
                  Can staff members operate the queue?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4D443B]">
                  Yes. You can invite operators from Shop Settings so your counter staff
                  can print and mark orders ready.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#D9C3A5] bg-[#F3ECE0] py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-sm text-[#5E5448] sm:px-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/smartprint-icon.jpg"
              alt="SmartPrint"
              className="h-7 w-7 rounded-lg border border-[#D9C3A5] object-contain"
            />
            <span className="font-bold text-[#171412]">
              Smart<span className="text-[#F26A1B]">Print</span>
            </span>
            <span className="hidden text-[#786B5D] sm:inline">
              · QR Printing &amp; Counter Queue
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium">
            <Link href="/privacy" className="hover:text-[#171412]">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[#171412]">
              Terms &amp; Conditions
            </Link>
            <Link href="/login" className="hover:text-[#171412]">
              Shopkeeper Login
            </Link>
            <Link href="/login?mode=register" className="text-[#F26A1B] hover:underline">
              Start your shop
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
