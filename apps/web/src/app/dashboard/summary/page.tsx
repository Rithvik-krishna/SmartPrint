'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { paiseToRupees } from '@smartprint/shared';
import { ArrowLeft, Download } from 'lucide-react';
import { API_URL, apiFetch, getAuthToken } from '@/lib/api';

interface SummaryData {
  date: string;
  totalOrders: number;
  expectedPaise: number;
  netCollectedPaise: number;
  outstandingPaise: number;
  cashPaise: number;
  upiPaise: number;
  otherPaise: number;
  correctionsPaise: number;
  unpaidOrders: {
    id: string;
    ticketNumber: number;
    customerReference: string;
    totalAmountPaise: number;
    paymentStatus: string;
  }[];
}

export default function TodaySummaryPage() {
  const router = useRouter();
  const [shopId, setShopId] = useState<string | null>(null);
  const [shopName, setShopName] = useState('');
  const [summary, setSummary] = useState<SummaryData | null>(null);

  useEffect(() => {
    if (!getAuthToken()) {
      router.push('/login');
      return;
    }
    apiFetch<{ id: string; name: string }[]>('/shops/my').then(async (shops) => {
      if (shops.length === 0) {
        router.push('/dashboard');
        return;
      }
      const activeId = localStorage.getItem('smartprint_active_shop_id');
      const chosen = shops.find((s) => s.id === activeId) || shops[0];
      setShopId(chosen.id);
      setShopName(chosen.name);
      const data = await apiFetch<SummaryData>(`/orders/shop/${chosen.id}/summary`);
      setSummary(data);
    });
  }, [router]);

  const handleDownloadCsv = async () => {
    if (!shopId) return;
    const token = getAuthToken();
    const res = await fetch(`${API_URL}/orders/shop/${shopId}/export.csv`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    });
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartprint-${summary?.date || 'today'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!summary) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Loading today&apos;s summary...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Dashboard
            </Link>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              {shopName} — Today Summary ({summary.date})
            </h1>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ['Total Orders', `${summary.totalOrders}`],
            ['Expected Revenue', `₹${paiseToRupees(summary.expectedPaise).toFixed(2)}`],
            ['Net Collected', `₹${paiseToRupees(summary.netCollectedPaise).toFixed(2)}`],
            ['Outstanding Unpaid', `₹${paiseToRupees(summary.outstandingPaise).toFixed(2)}`],
            ['Cash Collected', `₹${paiseToRupees(summary.cashPaise).toFixed(2)}`],
            ['UPI Collected', `₹${paiseToRupees(summary.upiPaise).toFixed(2)}`],
            ['Other Collected', `₹${paiseToRupees(summary.otherPaise).toFixed(2)}`],
            ['Voids / Refunds', `₹${paiseToRupees(summary.correctionsPaise).toFixed(2)}`],
          ].map(([label, val]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{val}</p>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Unpaid Orders Today ({summary.unpaidOrders.length})
          </h2>
          {summary.unpaidOrders.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">All orders from today are paid.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {summary.unpaidOrders.map((o) => (
                <li key={o.id} className="flex items-center justify-between py-2.5">
                  <span>
                    <strong>#{o.ticketNumber}</strong> — {o.customerReference}
                  </span>
                  <span className="font-semibold text-amber-700">
                    ₹{paiseToRupees(o.totalAmountPaise).toFixed(2)} ({o.paymentStatus})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
