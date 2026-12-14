'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { buildUpiDeepLink } from '@smartprint/shared';
import {
  CheckCircle2,
  Clock,
  Printer,
  PackageCheck,
  AlertCircle,
  Phone,
  MapPin,
  Share2,
  Bell,
  XCircle,
  IndianRupee,
} from 'lucide-react';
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
  ordersAhead?: number;
  estimatedWaitMinutes?: number;
  createdAt: string;
  shop: {
    name: string;
    slug: string;
    address?: string;
    contact?: string;
    customerUpiEnabled?: boolean;
    upiId?: string | null;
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
  manualItems?: {
    id: string;
    label: string;
    quantity: number;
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
  SUBMITTED: { label: 'Submitted', color: 'bg-[#E9DEC9] text-[#4D443B]' },
  WAITING_IN_QUEUE: { label: 'Waiting in Queue', color: 'bg-amber-50 text-amber-700' },
  PROCESSING: { label: 'Processing', color: 'bg-blue-50 text-blue-700' },
  PRINTING: { label: 'Printing Now', color: 'bg-[#FCE8DA] text-[#D8580E]' },
  READY_FOR_COLLECTION: {
    label: 'Ready for Collection',
    color: 'bg-emerald-100 text-emerald-800',
  },
  COLLECTED: { label: 'Collected', color: 'bg-teal-100 text-teal-800' },
  COMPLETED: { label: 'Completed', color: 'bg-emerald-100 text-emerald-800' },
  ON_HOLD: { label: 'On Hold', color: 'bg-orange-100 text-orange-800' },
  FAILED: { label: 'Failed', color: 'bg-red-100 text-red-700' },
  CANCELLED: { label: 'Cancelled', color: 'bg-[#D9C3A5] text-[#4D443B]' },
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
  const [collectionQr, setCollectionQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const prevStatusRef = useRef<string | null>(null);

  const fetchOrder = useCallback(async () => {
    try {
      const data = await apiFetch<TrackedOrder>(`/orders/track/${publicToken}`);
      setOrder(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order not found');
    }
  }, [publicToken]);

  useEffect(() => {
    const flagKey = `smartprint_just_submitted_${publicToken}`;
    if (typeof window !== 'undefined' && sessionStorage.getItem(flagKey) === '1') {
      sessionStorage.removeItem(flagKey);
      setJustSubmitted(true);
    }

    fetchOrder();

    let cancelled = false;
    let socket: ReturnType<typeof import('socket.io-client').io> | null = null;
    import('socket.io-client').then(({ io }) => {
      if (cancelled) return;
      socket = io(API_URL, { transports: ['websocket', 'polling'] });
      socket.emit('join-order', { publicToken });
      socket.on('order:updated', () => {
        fetchOrder();
      });
    });

    // Polling fallback every 10s
    const poll = setInterval(fetchOrder, 10_000);

    return () => {
      cancelled = true;
      clearInterval(poll);
      socket?.disconnect();
    };
  }, [publicToken, fetchOrder]);

  useEffect(() => {
    if (!order) return;
    let cancelled = false;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(order.orderCode, { width: 220, margin: 1 }),
      )
      .then((url) => {
        if (!cancelled) setCollectionQr(url);
      })
      .catch(() => {});

    // C8: Ready state vibration, tab flash, & optional notification
    if (
      prevStatusRef.current &&
      prevStatusRef.current !== 'READY_FOR_COLLECTION' &&
      order.orderStatus === 'READY_FOR_COLLECTION'
    ) {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([200, 100, 200]);
      }
      if (notifyEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(`SmartPrint: Ticket #${order.ticketNumber} is Ready!`, {
          body: `Collect your documents at ${order.shop.name}.`,
        });
      }
    }
    prevStatusRef.current = order.orderStatus;

    if (order.orderStatus === 'READY_FOR_COLLECTION') {
      document.title = `READY #${order.ticketNumber} • SmartPrint`;
    } else {
      document.title = `Ticket #${order.ticketNumber} • SmartPrint`;
    }

    return () => {
      cancelled = true;
    };
  }, [order, notifyEnabled]);

  const handleEnableNotify = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    if (perm === 'granted') setNotifyEnabled(true);
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    if (!window.confirm(`Cancel Ticket #${order.ticketNumber}?`)) return;
    setCancelling(true);
    try {
      await apiFetch(`/orders/track/${publicToken}/cancel`, { method: 'POST' });
      await fetchOrder();
    } finally {
      setCancelling(false);
    }
  };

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
      <div className="flex min-h-screen items-center justify-center p-4 text-[#786B5D]">
        Loading order status...
      </div>
    );
  }

  const badge = STATUS_BADGE[order.orderStatus] || {
    label: order.orderStatus,
    color: 'bg-[#E9DEC9] text-[#4D443B]',
  };

  const showSubmittedBanner =
    justSubmitted && !TERMINAL_OR_COMPLETED.has(order.orderStatus);

  const stepIndex =
    order.orderStatus === 'PRINTING'
      ? 1
      : order.orderStatus === 'READY_FOR_COLLECTION'
        ? 2
        : ['COLLECTED', 'COMPLETED'].includes(order.orderStatus)
          ? 3
          : 0;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `SmartPrint Ticket #${order.ticketNumber} at ${order.shop.name} — Track: ${typeof window !== 'undefined' ? window.location.href : ''}`,
  )}`;

  const showCustomerUpi =
    order.orderStatus === 'READY_FOR_COLLECTION' &&
    order.shop.customerUpiEnabled &&
    order.shop.upiId &&
    order.remainingBalancePaise > 0;

  return (
    <div className="min-h-screen bg-[#F3ECE0] px-4 py-6" aria-live="polite">
      <div className="mx-auto max-w-lg space-y-4">
        {/* C8: Full-width Green Ready Banner */}
        {order.orderStatus === 'READY_FOR_COLLECTION' && (
          <div className="rounded-2xl bg-emerald-600 p-5 text-white shadow-md">
            <div className="flex items-center gap-3">
              <PackageCheck className="h-8 w-8 shrink-0" />
              <div>
                <h2 className="text-lg font-extrabold">
                  Your documents are ready!
                </h2>
                <p className="text-sm text-emerald-50">
                  Show Ticket #{order.ticketNumber} at the counter to collect.
                </p>
              </div>
            </div>
            {showCustomerUpi && order.shop.upiId && (
              <div className="mt-4 border-t border-emerald-500 pt-3">
                <a
                  href={buildUpiDeepLink({
                    upiId: order.shop.upiId,
                    shopName: order.shop.name,
                    amountPaise: order.remainingBalancePaise,
                    ticketNumber: order.ticketNumber,
                  })}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#FAF6EE] px-4 py-2.5 text-sm font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  <IndianRupee className="h-4 w-4" />
                  Pay ₹{(order.remainingBalancePaise / 100).toFixed(2)} via UPI
                </a>
                <p className="mt-1 text-center text-[11px] text-emerald-100">
                  Optional. The shop confirms receipt at the counter.
                </p>
              </div>
            )}
          </div>
        )}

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

        <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[#786B5D]">
                {order.shop.name}
              </p>
              <h1 className="mt-1 text-3xl font-extrabold text-[#171412]">
                Ticket #{order.ticketNumber}
              </h1>
              <p className="text-xs text-[#786B5D]">Order ID: {order.orderCode}</p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.color}`}
            >
              {badge.label}
            </span>
          </div>

          {/* Queue position & ETA */}
          {['SUBMITTED', 'WAITING_IN_QUEUE', 'PROCESSING'].includes(order.orderStatus) && (
            <div className="mt-3 rounded-xl bg-[#FCE8DA]/70 px-3.5 py-2.5 text-xs font-medium text-[#171412]">
              {(order.ordersAhead ?? 0) === 0
                ? 'You are next in the queue!'
                : `${order.ordersAhead} ${order.ordersAhead === 1 ? 'order' : 'orders'} ahead of you • about ${order.estimatedWaitMinutes || 1} min wait`}
            </div>
          )}

          {/* Status Stepper (C7) */}
          <div className="mt-5 grid grid-cols-4 gap-1 text-center text-[11px]">
            {[
              { label: 'Queued', Icon: Clock },
              { label: 'Printing', Icon: Printer },
              { label: 'Ready', Icon: PackageCheck },
              { label: 'Collected', Icon: CheckCircle2 },
            ].map((s, idx) => {
              const active = idx <= stepIndex && order.orderStatus !== 'CANCELLED';
              return (
                <div
                  key={s.label}
                  className={`rounded-xl py-2 ${
                    active
                      ? 'bg-[#FCE8DA]/70 font-semibold text-[#D8580E]'
                      : 'text-[#786B5D]'
                  }`}
                >
                  <s.Icon className="mx-auto h-4 w-4" />
                  <span className="mt-1 block">{s.label}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-[#F3ECE0] p-3.5 text-sm">
            <div>
              <p className="text-xs text-[#786B5D]">Total Amount</p>
              <p className="text-lg font-bold text-[#171412]">
                ₹{(order.totalAmountPaise / 100).toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#786B5D]">Payment</p>
              <p className="font-semibold text-[#171412]">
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

          {order.orderStatus === 'FAILED' && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
              <p className="font-semibold">There was a printing problem</p>
              <p className="mt-0.5 text-xs text-red-800">
                Please contact the shopkeeper at the counter so they can retry or adjust your order.
              </p>
            </div>
          )}

          {/* Collection QR (C7) */}
          {collectionQr && !['CANCELLED', 'COMPLETED'].includes(order.orderStatus) && (
            <div className="mt-5 border-t border-[#E9DEC9] pt-4 text-center">
              <p className="text-xs font-medium text-[#786B5D]">
                Collection QR — Show at counter
              </p>
              <img
                src={collectionQr}
                alt="Collection QR"
                className="mx-auto mt-2 h-36 w-36 rounded-xl border border-[#D9C3A5]"
              />
            </div>
          )}

          {/* Action Buttons: Notify, Share, Call, Directions, Cancel */}
          <div className="mt-5 flex flex-wrap gap-2">
            {!TERMINAL_OR_COMPLETED.has(order.orderStatus) &&
              order.orderStatus !== 'READY_FOR_COLLECTION' &&
              !notifyEnabled && (
                <button
                  type="button"
                  onClick={handleEnableNotify}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F26A1B]/35 bg-[#FCE8DA]/70 px-3 text-xs font-semibold text-[#D8580E] hover:bg-[#FCE8DA]"
                >
                  <Bell className="h-4 w-4" /> Notify me when ready
                </button>
              )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              <Share2 className="h-4 w-4" /> Share on WhatsApp
            </a>
            {order.shop.contact && (
              <a
                href={`tel:${order.shop.contact}`}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
              >
                <Phone className="h-4 w-4" /> Call
              </a>
            )}
            {order.shop.address && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.shop.address)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
              >
                <MapPin className="h-4 w-4" /> Directions
              </a>
            )}
          </div>

          {['WAITING_IN_QUEUE', 'ON_HOLD'].includes(order.orderStatus) && (
            <button
              type="button"
              disabled={cancelling}
              onClick={handleCancelOrder}
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-[#FAF6EE] px-4 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              {cancelling ? 'Cancelling...' : 'Cancel Order'}
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-[#171412]">Documents</h2>
          <ul className="mt-3 divide-y divide-[#E9DEC9]">
            {order.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <p className="font-medium text-[#171412]">{d.originalFilename}</p>
                  <p className="text-xs text-[#786B5D]">
                    {d.pageCount}p • {d.copies}x • {d.colourMode} •{' '}
                    {d.duplexMode === 'DOUBLE_SIDED' ? '2-sided' : '1-sided'} • {d.paperSize}
                  </p>
                </div>
                <span className="font-medium text-[#171412]">
                  ₹{(d.totalPricePaise / 100).toFixed(2)}
                </span>
              </li>
            ))}
            {order.manualItems?.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <p className="font-medium text-[#171412]">{m.label}</p>
                  <p className="text-xs text-[#786B5D]">Qty: {m.quantity}</p>
                </div>
                <span className="font-medium text-[#171412]">
                  ₹{(m.totalPricePaise / 100).toFixed(2)}
                </span>
              </li>
            ))}
          </ul>

          {order.priceAdjustments && order.priceAdjustments.length > 0 && (
            <div className="mt-4 border-t border-[#E9DEC9] pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#786B5D]">
                Price Adjustments
              </h3>
              <ul className="mt-2 space-y-1 text-xs">
                {order.priceAdjustments.map((adj) => (
                  <li key={adj.id} className="flex justify-between text-[#4D443B]">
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
