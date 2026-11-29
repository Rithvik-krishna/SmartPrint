'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { jsPDF } from 'jspdf';
import { ArrowLeft, Copy, Check, Download, FileText, Share2 } from 'lucide-react';
import { apiFetch, getAuthToken, getCached } from '@/lib/api';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface Shop {
  id: string;
  name: string;
  slug: string;
}

export default function ShopQrPage() {
  const router = useRouter();
  const [shop, setShop] = useState<Shop | null>(null);
  const [qrData, setQrData] = useState<{ storefrontUrl: string; qrDataUrl: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  useIsomorphicLayoutEffect(() => {
    if (!getAuthToken()) {
      router.push('/login');
      return;
    }

    const activeId = localStorage.getItem('smartprint_active_shop_id');
    const cachedShops = getCached<Shop[]>('/shops/my');
    const cachedChosen =
      cachedShops && cachedShops.length > 0
        ? cachedShops.find((s) => s.id === activeId) || cachedShops[0]
        : null;
    const cachedQr = cachedChosen
      ? getCached<{ storefrontUrl: string; qrDataUrl: string }>(
          `/shops/${cachedChosen.id}/qrcode`,
        )
      : null;

    if (cachedChosen && cachedQr) {
      setShop(cachedChosen);
      setQrData(cachedQr);
    }

    const qrPrefetch = activeId
      ? apiFetch<{ storefrontUrl: string; qrDataUrl: string }>(
          `/shops/${activeId}/qrcode`,
        ).catch(() => null)
      : Promise.resolve(null);

    Promise.all([apiFetch<Shop[]>('/shops/my'), qrPrefetch])
      .then(async ([shops, prefetchedQr]) => {
        if (shops.length === 0) {
          router.push('/dashboard');
          return;
        }
        const chosen = shops.find((s) => s.id === activeId) || shops[0];
        setShop(chosen);
        if (chosen.id === activeId && prefetchedQr) {
          setQrData(prefetchedQr);
        } else {
          const qr = await apiFetch<{ storefrontUrl: string; qrDataUrl: string }>(
            `/shops/${chosen.id}/qrcode`,
          );
          setQrData(qr);
        }
      })
      .catch(() => router.push('/dashboard'));
  }, [router]);

  const downloadPdfPoster = (format: 'a4' | 'a5') => {
    if (!shop || !qrData) return;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format,
    });
    const w = doc.internal.pageSize.getWidth();
    const isA4 = format === 'a4';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA4 ? 26 : 18);
    doc.text(shop.name, w / 2, isA4 ? 28 : 20, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA4 ? 14 : 10);
    doc.text('Scan to print. No app. Pay at counter.', w / 2, isA4 ? 40 : 29, {
      align: 'center',
    });

    const qrSize = isA4 ? 110 : 75;
    doc.addImage(qrData.qrDataUrl, 'PNG', (w - qrSize) / 2, isA4 ? 52 : 36, qrSize, qrSize);

    doc.setFontSize(isA4 ? 11 : 8);
    doc.text(qrData.storefrontUrl, w / 2, isA4 ? 172 : 118, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA4 ? 13 : 10);
    const stepsY = isA4 ? 195 : 134;
    doc.text('How it works:', w / 2, stepsY, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA4 ? 12 : 9);
    doc.text('1. Scan QR & upload PDF or photos', w / 2, stepsY + (isA4 ? 10 : 7), {
      align: 'center',
    });
    doc.text(
      '2. Choose B&W/Colour, sides & copies',
      w / 2,
      stepsY + (isA4 ? 18 : 13),
      { align: 'center' },
    );
    doc.text(
      '3. Get your ticket & pay at counter (Cash / UPI)',
      w / 2,
      stepsY + (isA4 ? 26 : 19),
      { align: 'center' },
    );

    doc.save(`${shop.slug}-${format}-poster.pdf`);
  };

  if (!shop || !qrData) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Loading QR code...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Dashboard
        </Link>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-center">
          <h1 className="text-xl font-bold text-slate-900">{shop.name} — Shop QR</h1>
          <p className="mt-1 text-xs text-slate-500">
            Scan to print. No app. Pay at counter.
          </p>

          <img
            src={qrData.qrDataUrl}
            alt="Shop QR Code"
            className="mx-auto my-6 h-64 w-64 rounded-xl border border-slate-200 p-2"
          />

          <div className="mx-auto flex max-w-md items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="flex-1 truncate text-left font-mono text-slate-700">
              {qrData.storefrontUrl}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(qrData.storefrontUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 font-semibold text-slate-700 shadow-sm hover:bg-slate-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href={qrData.qrDataUrl}
              download={`${shop.slug}-qr.png`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Download className="h-4 w-4" /> High-res PNG
            </a>
            <button
              type="button"
              onClick={() => downloadPdfPoster('a4')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" /> A4 Poster PDF
            </button>
            <button
              type="button"
              onClick={() => downloadPdfPoster('a5')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" /> A5 Table-Tent PDF
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Print documents at ${shop.name} without waiting in line: ${qrData.storefrontUrl}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Share2 className="h-4 w-4" /> Share on WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
