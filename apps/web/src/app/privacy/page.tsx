import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata = {
  title: 'Privacy Policy — SmartPrint',
  description: 'How SmartPrint handles uploaded documents, shop data, and immediate file deletion.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#F3ECE0] text-[#171412]">
      <header className="border-b border-[#D9C3A5] bg-[#F3ECE0]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/smartprint-icon.jpg"
              alt="SmartPrint"
              className="h-8 w-8 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] object-contain p-0.5"
            />
            <span className="text-lg font-extrabold tracking-tight text-[#171412]">
              Smart<span className="text-[#F26A1B]">Print</span>
            </span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4D443B] hover:text-[#171412]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-6 shadow-xs sm:p-10">
          <p className="text-xs font-bold tracking-widest text-[#F26A1B] uppercase">
            Legal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#171412]">
            Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-[#786B5D]">
            Last updated: December 9, 2026
          </p>

          <div className="mt-8 space-y-7 text-sm leading-relaxed text-[#4D443B]">
            <section>
              <h2 className="text-base font-bold text-[#171412]">
                1. Information We Collect
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-[#171412]">Customer Print Orders:</strong>{' '}
                  Documents you upload (PDF, JPG, JPEG, or PNG), print preferences
                  (colour mode, duplex, paper size, copies, page range), your name or
                  counter reference, and optional phone number.
                </li>
                <li>
                  <strong className="text-[#171412]">Device Storage:</strong>{' '}
                  We store recent order tracking tokens locally in your browser
                  (<code className="font-mono-num text-xs">localStorage</code>) so you
                  can reopen your ticket status without creating an account.
                </li>
                <li>
                  <strong className="text-[#171412]">Shopkeeper Accounts:</strong>{' '}
                  Name, email address, optional phone number, shop name, address,
                  contact details, UPI ID, and subscription status. Shopkeeper
                  subscription payments are processed via Razorpay; SmartPrint does not
                  store credit/debit card or bank account credentials.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                2. How Uploaded Files Are Stored &amp; Protected
              </h2>
              <p className="mt-2">
                Uploaded customer documents are stored on the SmartPrint API server in
                isolated per-shop storage directories using randomized identifiers.
                Files are never publicly indexed or browsable—only the authorized shop
                owner and staff for that specific shop can view or print them using
                short-lived, cryptographically signed access links.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                3. Immediate File Deletion Upon Completion
              </h2>
              <p className="mt-2">
                To protect your privacy, uploaded document files are{' '}
                <strong className="text-[#171412]">
                  permanently deleted from server storage immediately
                </strong>{' '}
                as soon as an order is marked{' '}
                <strong className="text-[#171412]">Completed</strong>,{' '}
                <strong className="text-[#171412]">Collected</strong>, or{' '}
                <strong className="text-[#171412]">Cancelled</strong>. Basic order
                metadata (ticket number, page count, and payment amount) is retained
                for shop accounting and receipts.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                4. How We Use Your Data
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>To transmit your print job to the selected print shop&apos;s queue.</li>
                <li>To calculate pricing estimates and display live order tracking.</li>
                <li>To operate shopkeeper dashboards, billing, and counter reconciliation.</li>
              </ul>
              <p className="mt-2">
                We do not sell, rent, or use your uploaded documents to train AI models
                or for advertising.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                5. Your Rights &amp; Contact
              </h2>
              <p className="mt-2">
                You may cancel a queued order before printing begins from your tracking
                page—which deletes your uploaded files immediately—or ask the print
                shop to mark an order cancelled/completed. For privacy questions or
                data requests, please contact the print shop directly or reach out to
                SmartPrint support.
              </p>
            </section>
          </div>

          <div className="mt-8 border-t border-[#E9DEC9] pt-6 text-sm">
            <Link href="/terms" className="font-semibold text-[#F26A1B] hover:underline">
              Read Terms &amp; Conditions →
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
