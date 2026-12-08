import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export const metadata = {
  title: 'Terms & Conditions — SmartPrint',
  description: 'Terms of service for customers and print shop owners using SmartPrint.',
};

export default function TermsPage() {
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
            Terms &amp; Conditions
          </h1>
          <p className="mt-2 text-sm text-[#786B5D]">
            Last updated: December 9, 2026
          </p>

          <div className="mt-8 space-y-7 text-sm leading-relaxed text-[#4D443B]">
            <section>
              <h2 className="text-base font-bold text-[#171412]">
                1. Acceptance of Terms
              </h2>
              <p className="mt-2">
                By accessing SmartPrint, scanning a shop QR code, uploading documents,
                or registering a print shop account, you agree to these Terms &amp;
                Conditions and our{' '}
                <Link href="/privacy" className="font-semibold text-[#F26A1B] hover:underline">
                  Privacy Policy
                </Link>
                .
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                2. Customer Uploads &amp; Acceptable Use
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>
                  You confirm that you own or have permission to print every file you
                  upload, and that your files do not violate copyright, trademark, or
                  applicable law.
                </li>
                <li>
                  Supported formats are PDF, JPG, JPEG, and PNG (up to 500 MB per file).
                  Do not upload malware, corrupted archives, or unlawful material.
                </li>
                <li>
                  Orders are fulfilled and paid for directly with the independent print
                  shop (via Cash or UPI at the counter). Print quality, paper stock,
                  and final counter pricing adjustments are handled by the shop.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                3. Print Shop Responsibilities
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                <li>
                  Shop owners are responsible for maintaining accurate per-page pricing,
                  shop hours, and UPI details, and for handling customer documents
                  confidentially only for fulfilling print orders.
                </li>
                <li>
                  Shop subscriptions (₹99/month) are billed via Razorpay. Active
                  subscription status is required to accept new QR storefront orders.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                4. File Retention &amp; Availability
              </h2>
              <p className="mt-2">
                SmartPrint is a temporary print-queue transfer service, not a
                long-term cloud storage provider. Uploaded files are deleted
                immediately as soon as an order is marked completed, collected, or
                cancelled. Always keep your own backup of important documents.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#171412]">
                5. Limitation of Liability
              </h2>
              <p className="mt-2">
                SmartPrint provides the QR storefront and queue software &ldquo;as
                is&rdquo;. To the fullest extent permitted by law, SmartPrint is not
                liable for indirect or consequential damages, printing defects by
                third-party shops, or files deleted upon order completion,
                collection, or cancellation.
              </p>
            </section>
          </div>

          <div className="mt-8 border-t border-[#E9DEC9] pt-6 text-sm">
            <Link href="/privacy" className="font-semibold text-[#F26A1B] hover:underline">
              Read Privacy Policy →
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
