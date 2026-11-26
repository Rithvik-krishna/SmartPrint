'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { io } from 'socket.io-client';
import { CheckCircle2, Clock, Printer, PackageCheck, AlertCircle } from 'lucide-react';
import { API_URL, apiFetch } from '@/lib/api';

interface TrackedOrder {
  id: string;
  publicToken: string;
  orderCode: string;
  ticketNumber: number;
  orderStatus: string;
  paymentStatus: string;
  holdReason?: string | null;
  totalAmountPaise: number;
  paidAmountPaise: number;
  remainingBalancePaise: number;
  queuePosition: number;
  createdAt: string;
  shop: {
    name: string;
    slug: string;
    address?: string;
    contact?: string;
  };
  documents: {
    id: string;
    originalFilename: string;
    pageCount: number;
    colourMode: string;
    duplexMode: string;
    paperSize: string;
    copies: number;
    totalPricePaise: number;
  }[];
  priceAdjustments?: {
    id: string;
    amountPaise: number;
    reason: string;
    createdAt: string;
  }[];
}

const STATUS_BADGE: Record<string, { label: string; color: string }> = {
  SUBMITTED: { label: 'Submitted', color: 'bg-slate-100 text-slate-700' },
  WAITING_IN_QUEUE: { label: 'Waiting in Queue', color: 'bg-amber-50 text-amber-700' },
  PROCESSING: { label: 'Processing', color: 'bg-blue-50 text-blue-700' },
  PRINTING: { label: 'Printing Now', color: 'bg-indigo-100 text-indigo-700' },
  READY_FOR_COLLECTION: {
    label: 'Ready for Collection',
    color: 'bg-emerald-100 text-emerald-800',
  },
  COLLECTED: { label: 'Collected', color: 'bg-teal-100 text-teal-800' },
  COMPLETED: { label: 'Completed', color: 'bg-emerald-100 text-emerald-800' },
  ON_HOLD: { label: 'On Hold', color: 'bg-orange-100 text-orange-800' },
  FAILED: { label: 'Failed', color: 'bg-red-100 text-red-700' },
  CANCELLED: { label: 'Cancelled', color: 'bg-slate-200 text-slate-600' },
};

const TERMINAL_OR_COMPLETED = new Set([
  'COLLECTED',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
]);

export default function TrackOrderPage() {
  const params = useParams<{ publicToken: string }>();
  const publicToken = params.publicToken;

  const [justSubmitted, setJustSubmitted] = useState(false);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const flagKey = `smartprint_just_submitted_${publicToken}`;
    if (typeof window !== 'undefined' && sessionStorage.getItem(flagKey) === '1') {
      sessionStorage.removeItem(flagKey);
      setJustSubmitted(true);
    }

    apiFetch<TrackedOrder>(`/orders/track/${publicToken}`)
      .then(setOrder)
      .catch((err) => setError(err.message));

    const socket = io(API_URL, { transports: ['websocket', 'polling'] });
    socket.emit('join-order', { publicToken });
    socket.on('order:updated', () => {
      apiFetch<TrackedOrder>(`/orders/track/${publicToken}`)
        .then(setOrder)
        .catch(() => {});
    });

    return () => {
      socket.disconnect();
    };
  }, [publicToken]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
          <h1 className="mt-2 text-lg font-semibold text-red-900">Order Not Found</h1>
          <p className="mt-1 text-sm text-red-700">{error}</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-slate-500">
        Loading order status...
      </div>
    );
  }

  const badge = STATUS_BADGE[order.orderStatus] || {
    label: order.orderStatus,
    color: 'bg-slate-100 text-slate-700',
  };

  const showSubmittedBanner =
    justSubmitted && !TERMINAL_OR_COMPLETED.has(order.orderStatus);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6">
      <div className="mx-auto max-w-lg space-y-4">
        {showSubmittedBanner && (
          <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold text-emerald-900">
                Your printing order has been submitted!
              </p>
              <p className="text-xs text-emerald-700">
                Show your ticket number at the counter when collecting your documents.
              </p>
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                {order.shop.name}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold text-slate-900">
                Ticket #{order.ticketNumber}
              </h1>
              <p className="text-xs text-slate-500">Order ID: {order.orderCode}</p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.color}`}
            >
              {badge.label}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
            <div>
              <p className="text-xs text-slate-500">Total Amount</p>
              <p className="text-lg font-bold text-slate-900">
                ₹{(order.totalAmountPaise / 100).toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Payment</p>
              <p className="font-semibold text-slate-800">
                {order.paymentStatus === 'PAID'
                  ? 'Paid'
                  : `Pay at counter (₹${(order.remainingBalancePaise / 100).toFixed(2)} due)`}
              </p>
            </div>
          </div>

          {order.orderStatus === 'ON_HOLD' && (
            <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-3.5 text-sm text-orange-900">
              <p className="font-semibold">Your order is on hold</p>
              <p className="mt-0.5 text-xs text-orange-800">
                {order.holdReason || 'Please check with the shopkeeper at the counter.'}
              </p>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-4 w-4 text-amber-500" /> Queued
            </span>
            <span className="inline-flex items-center gap-1">
              <Printer className="h-4 w-4 text-indigo-500" /> Printing
            </span>
            <span className="inline-flex items-center gap-1">
              <PackageCheck className="h-4 w-4 text-emerald-600" /> Ready
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Documents</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {order.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-800">{d.originalFilename}</p>
                  <p className="text-xs text-slate-500">
                    {d.pageCount}p • {d.copies}x • {d.colourMode} •{' '}
                    {d.duplexMode === 'DOUBLE_SIDED' ? '2-sided' : '1-sided'} • {d.paperSize}
                  </p>
                </div>
                <span className="font-medium text-slate-900">
                  ₹{(d.totalPricePaise / 100).toFixed(2)}
                </span>
              </li>
            ))}
          </ul>

          {order.priceAdjustments && order.priceAdjustments.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Price Adjustments
              </h3>
              <ul className="mt-2 space-y-1 text-xs">
                {order.priceAdjustments.map((adj) => (
                  <li key={adj.id} className="flex justify-between text-slate-700">
                    <span>{adj.reason}</span>
                    <span className="font-semibold">
                      {adj.amountPaise >= 0 ? '+' : '-'}₹
                      {(Math.abs(adj.amountPaise) / 100).toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
