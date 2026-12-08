'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { ArrowLeft, Copy, Check, Download, FileText, Share2 } from 'lucide-react';
import { apiFetch, getAuthToken, getCached, setCached } from '@/lib/api';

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

    const buildLocalQr = async (s: Shop) => {
      const storefrontUrl = `${window.location.origin}/shop/${s.slug}`;
      const qrDataUrl = await QRCode.toDataURL(storefrontUrl, {
        width: 512,
        margin: 2,
      });
      const data = { storefrontUrl, qrDataUrl };
      setCached(`/shops/${s.id}/qrcode`, data);
      setQrData(data);
    };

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

    if (cachedChosen) {
      setShop(cachedChosen);
      if (cachedQr) {
        setQrData(cachedQr);
      } else {
        void buildLocalQr(cachedChosen);
      }
    }

    apiFetch<Shop[]>('/shops/my')
      .then(async (shops) => {
        if (shops.length === 0) {
          router.push('/dashboard');
          return;
        }
        const chosen = shops.find((s) => s.id === activeId) || shops[0];
        setShop(chosen);
        if (!cachedQr || chosen.id !== cachedChosen?.id || chosen.slug !== cachedChosen?.slug) {
          await buildLocalQr(chosen);
        }
      })
      .catch(() => {
        if (!cachedChosen) {
          router.push('/dashboard');
        }
      });
  }, [router]);

  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  const downloadPngPoster = async () => {
    if (!shop || !qrData) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1320;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const [qrImg, logoImg] = await Promise.all([
      loadImage(qrData.qrDataUrl),
      loadImage('/smartprint-logo.jpg').catch(() => null),
    ]);

    let topY = 120;
    if (logoImg) {
      const logoH = 100;
      const logoW = (logoImg.width / logoImg.height) * logoH;
      ctx.drawImage(logoImg, 48, 36, logoW, logoH);
      topY = 175;
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(shop.name, canvas.width / 2, topY);

    ctx.fillStyle = '#475569';
    ctx.font = '26px sans-serif';
    ctx.fillText('Scan to print. No app. Pay at counter.', canvas.width / 2, topY + 46);

    const qrSize = 640;
    const qrY = topY + 85;
    ctx.drawImage(qrImg, (canvas.width - qrSize) / 2, qrY, qrSize, qrSize);

    ctx.fillStyle = '#64748b';
    ctx.font = '20px monospace';
    ctx.fillText(qrData.storefrontUrl, canvas.width / 2, qrY + qrSize + 45);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(120, 1200);
    ctx.lineTo(880, 1200);
    ctx.stroke();

    if (logoImg) {
      const footerLogoH = 54;
      const footerLogoW = (logoImg.width / logoImg.height) * footerLogoH;
      ctx.drawImage(logoImg, 130, 1222, footerLogoW, footerLogoH);
    }
    ctx.fillStyle = '#475569';
    ctx.font = '22px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Powered by SmartPrint • Instant QR Printing', 870, 1256);

    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `${shop.slug}-qr.png`;
    link.click();
  };

  const downloadPdfPoster = async (format: 'a4' | 'a5') => {
    if (!shop || !qrData) return;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format,
    });
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    const isA4 = format === 'a4';

    const logoImg = await loadImage('/smartprint-logo.jpg').catch(() => null);
    if (logoImg) {
      const logoH = isA4 ? 20 : 14;
      const logoW = (logoImg.width / logoImg.height) * logoH;
      doc.addImage(logoImg, 'JPEG', isA4 ? 14 : 10, isA4 ? 10 : 7, logoW, logoH);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA4 ? 26 : 18);
    doc.text(shop.name, w / 2, isA4 ? 44 : 30, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA4 ? 14 : 10);
    doc.text('Scan to print. No app. Pay at counter.', w / 2, isA4 ? 54 : 37, {
      align: 'center',
    });

    const qrSize = isA4 ? 108 : 72;
    doc.addImage(qrData.qrDataUrl, 'PNG', (w - qrSize) / 2, isA4 ? 64 : 43, qrSize, qrSize);

    doc.setFontSize(isA4 ? 11 : 8);
    doc.text(qrData.storefrontUrl, w / 2, isA4 ? 180 : 122, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA4 ? 13 : 10);
    const stepsY = isA4 ? 200 : 136;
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

    const footerY = h - (isA4 ? 22 : 16);
    doc.setDrawColor(226, 232, 240);
    doc.line(isA4 ? 20 : 14, footerY - 5, w - (isA4 ? 20 : 14), footerY - 5);
    if (logoImg) {
      const fLogoH = isA4 ? 10 : 7;
      const fLogoW = (logoImg.width / logoImg.height) * fLogoH;
      doc.addImage(logoImg, 'JPEG', isA4 ? 20 : 14, footerY - 2, fLogoW, fLogoH);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA4 ? 10 : 7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Powered by SmartPrint • Scan to Print • Pay at Counter',
      w - (isA4 ? 20 : 14),
      footerY + (isA4 ? 4.5 : 3),
      { align: 'right' },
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
            <button
              type="button"
              onClick={downloadPngPoster}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Download className="h-4 w-4" /> High-res PNG
            </button>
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

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <img
              src="/smartprint-logo.jpg"
              alt="SmartPrint"
              className="h-8 w-auto object-contain"
            />
            <span>Powered by SmartPrint • Instant QR Printing</span>
          </div>
        </div>
      </div>
    </div>
  );
}
