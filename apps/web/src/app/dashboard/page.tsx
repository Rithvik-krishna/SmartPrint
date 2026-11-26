'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { io } from 'socket.io-client';
import {
  Printer,
  QrCode,
  LogOut,
  Eye,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  XCircle,
  IndianRupee,
  ExternalLink,
  Plus,
  Settings,
} from 'lucide-react';
import {
  DEFAULT_SHOP_PRICING,
  getAllowedNextStatuses,
  isTerminalOrderStatus,
  OrderStatus,
  paiseToRupees,
  PricingPolicy,
  rupeesToPaise,
  ShopPricingConfig,
  suggestShopSlug,
  validateShopSlug,
} from '@smartprint/shared';
import { API_URL, apiFetch, getAuthToken, setAuthToken } from '@/lib/api';

interface Shop {
  id: string;
  name: string;
  slug: string;
  address?: string;
  pricingConfig?: ShopPricingConfig;
}

interface OrderDoc {
  id: string;
  originalFilename: string;
  mimeType: string;
  pageCount: number;
  colourMode: string;
  duplexMode: string;
  paperSize: string;
  orientation?: string;
  copies: number;
  pageRange?: string;
  estimatedPrice: number;
}

interface OrderItem {
  id: string;
  orderCode: string;
  ticketNumber: number;
  customerReference?: string;
  totalAmountPaise: number;
  orderStatus: string;
  paymentStatus: string;
  queuePosition: number;
  notes?: string;
  createdAt: string;
  documents: OrderDoc[];
  payments: { amountPaise: number; paymentMethod: string }[];
}

interface DashboardStats {
  ordersToday: number;
  pendingOrders: number;
  printingOrders: number;
  readyForCollection: number;
  completedOrders: number;
  unpaidOrders: number;
  totalCollectedTodayPaise: number;
}

export default function DashboardPage() {
  const router = useRouter();
  const [shops, setShops] = useState<Shop[]>([]);
  const [activeShop, setActiveShop] = useState<Shop | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [queueView, setQueueView] = useState<'active' | 'ready' | 'unpaid' | 'completed' | 'all'>('active');
  const [counts, setCounts] = useState<Record<string, number>>({
    active: 0,
    ready: 0,
    unpaid: 0,
    completed: 0,
    all: 0,
  });
  const [loading, setLoading] = useState(true);

  // Create shop state
  const [showCreateShop, setShowCreateShop] = useState(false);
  const [shopName, setShopName] = useState('');
  const [shopSlug, setShopSlug] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);

  // QR modal state
  const [qrModal, setQrModal] = useState<{
    storefrontUrl: string;
    qrDataUrl: string;
  } | null>(null);

  // Payment modal state
  const [paymentOrder, setPaymentOrder] = useState<OrderItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'UPI' | 'OTHER'>('CASH');

  // Pricing modal state
  const [showPricingModal, setShowPricingModal] = useState(false);
  const [pricingForm, setPricingForm] = useState<ShopPricingConfig>(DEFAULT_SHOP_PRICING);
  const [savingPricing, setSavingPricing] = useState(false);

  // Print job modal state
  const [activePrintJob, setActivePrintJob] = useState<{
    order: OrderItem;
    doc: OrderDoc;
    blobUrl: string;
  } | null>(null);
  const [loadingPrintDocId, setLoadingPrintDocId] = useState<string | null>(null);

  const loadQueue = useCallback(
    async (
      shopId: string,
      view: 'active' | 'ready' | 'unpaid' | 'completed' | 'all' = queueView,
    ) => {
      const data = await apiFetch<{
        orders: OrderItem[];
        counts: Record<string, number>;
        stats: DashboardStats;
      }>(`/orders/shop/${shopId}?view=${view}`);
      setOrders(data.orders);
      if (data.counts) setCounts(data.counts);
      setStats(data.stats);
    },
    [queueView],
  );

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      router.push('/login');
      return;
    }

    apiFetch<Shop[]>('/shops/my')
      .then((myShops) => {
        setShops(myShops);
        if (myShops.length > 0) {
          setActiveShop(myShops[0]);
          return loadQueue(myShops[0].id);
        } else {
          setShowCreateShop(true);
        }
      })
      .catch(() => {
        setAuthToken(null);
        router.push('/login');
      })
      .finally(() => setLoading(false));
  }, [router, loadQueue]);

  useEffect(() => {
    if (!activeShop) return;
    const socket = io(API_URL, {
      transports: ['websocket', 'polling'],
      auth: { token: getAuthToken() },
    });
    socket.emit('join-shop', { shopId: activeShop.id });
    socket.on('order:created', () => loadQueue(activeShop.id));
    socket.on('order:updated', () => loadQueue(activeShop.id));

    return () => {
      socket.disconnect();
    };
  }, [activeShop, loadQueue]);

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSlugError(null);
    const check = validateShopSlug(shopSlug);
    if (!check.valid) {
      setSlugError(check.error || 'Invalid slug');
      return;
    }
    try {
      const created = await apiFetch<Shop>('/shops', {
        method: 'POST',
        body: JSON.stringify({
          name: shopName,
          slug: check.normalized,
          address: shopAddress || undefined,
        }),
      });
      setShops((prev) => [created, ...prev]);
      setActiveShop(created);
      setShowCreateShop(false);
      await loadQueue(created.id, 'active');
    } catch (err) {
      setSlugError(err instanceof Error ? err.message : 'Failed to create shop');
    }
  };

  const openQrCode = async () => {
    if (!activeShop) return;
    const data = await apiFetch<{ storefrontUrl: string; qrDataUrl: string }>(
      `/shops/${activeShop.id}/qrcode`,
    );
    setQrModal(data);
  };

  const updateOrderStatus = async (orderId: string, status: string) => {
    if (!activeShop) return;
    await apiFetch(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadQueue(activeShop.id);
  };

  const previewDocument = async (docId: string) => {
    const signed = await apiFetch<{ url: string }>(`/documents/${docId}/signed-url`);
    window.open(`${API_URL}${signed.url}`, '_blank', 'noopener,noreferrer');
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentOrder || !activeShop) return;
    await apiFetch(`/orders/${paymentOrder.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountPaise: rupeesToPaise(parseFloat(payAmount)),
        paymentMethod: payMethod,
      }),
    });
    setPaymentOrder(null);
    setPayAmount('');
    await loadQueue(activeShop.id);
  };

  const openPricingModal = () => {
    if (!activeShop) return;
    const current = activeShop.pricingConfig || DEFAULT_SHOP_PRICING;
    setPricingForm({
      policy: current.policy || 'PER_PAGE_SIDE',
      rates: { ...DEFAULT_SHOP_PRICING.rates, ...(current.rates || {}) },
    });
    setShowPricingModal(true);
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShop) return;
    setSavingPricing(true);
    try {
      const updated = await apiFetch<Shop>(`/shops/${activeShop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pricingConfig: pricingForm }),
      });
      setActiveShop(updated);
      setShops((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setShowPricingModal(false);
    } finally {
      setSavingPricing(false);
    }
  };

  const launchPrintWindow = (doc: OrderDoc, blobUrl: string) => {
    const paper = doc.paperSize === 'A3' ? 'A3' : 'A4';
    const orient =
      doc.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait';
    const isPdf = doc.mimeType === 'application/pdf';
    const duplexLabel =
      doc.duplexMode === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided';
    const colourLabel =
      doc.colourMode === 'COLOUR' ? 'Colour' : 'Black & White';

    const printWin = window.open('', '_blank', 'width=980,height=760');
    if (!printWin) {
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    const html = `<!doctype html>
<html>
<head>
  <title>Print: ${doc.originalFilename}</title>
  <style>
    @page { size: ${paper} ${orient}; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; }
    .toolbar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; padding: 12px 16px; background: #0f172a; color: #fff;
      font-size: 13px;
    }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; }
    .badge {
      background: #1e293b; border: 1px solid #334155; padding: 4px 10px;
      border-radius: 9999px; font-weight: 600;
    }
    .btn {
      background: #4f46e5; color: #fff; border: none; padding: 8px 16px;
      border-radius: 8px; font-weight: 600; cursor: pointer;
    }
    .content { width: 100%; height: calc(100vh - 54px); display: flex; justify-content: center; align-items: center; }
    iframe { width: 100%; height: 100%; border: none; background: #fff; }
    img { max-width: 100%; max-height: 100%; object-fit: contain; }
    @media print {
      .no-print { display: none !important; }
      body { background: #fff; }
      .content { height: 100vh; }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div class="badges">
      <span class="badge">Copies: ${doc.copies}</span>
      <span class="badge">${colourLabel}</span>
      <span class="badge">${duplexLabel}</span>
      <span class="badge">${paper} • ${orient}</span>
      <span class="badge">Pages: ${doc.pageRange || 'All (' + doc.pageCount + ')'}</span>
    </div>
    <button class="btn" onclick="triggerPrint()">Open Print Dialog</button>
  </div>
  <div class="content">
    ${
      isPdf
        ? `<iframe id="pdfFrame" src="${blobUrl}"></iframe>`
        : `<img id="imgDoc" src="${blobUrl}" />`
    }
  </div>
  <script>
    function triggerPrint() {
      var frame = document.getElementById('pdfFrame');
      if (frame && frame.contentWindow) {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
          return;
        } catch (e) {}
      }
      window.focus();
      window.print();
    }
    window.addEventListener('load', function() {
      setTimeout(triggerPrint, 450);
    });
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  const handlePrintDocument = async (order: OrderItem, doc: OrderDoc) => {
    setLoadingPrintDocId(doc.id);
    try {
      const signed = await apiFetch<{ url: string }>(`/documents/${doc.id}/signed-url`);
      const res = await fetch(`${API_URL}${signed.url}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      setActivePrintJob({ order, doc, blobUrl });
      launchPrintWindow(doc, blobUrl);
    } finally {
      setLoadingPrintDocId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500">
        Loading dashboard...
      </div>
    );
  }

  const nextEligibleId = orders.find((o) =>
    ['SUBMITTED', 'WAITING_IN_QUEUE'].includes(o.orderStatus),
  )?.id;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {activeShop ? activeShop.name : 'SmartPrint Dashboard'}
              </h1>
              {activeShop && (
                <Link
                  href={`/shop/${activeShop.slug}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                >
                  /shop/{activeShop.slug} <ExternalLink className="h-3 w-3" />
                </Link>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeShop && (
              <>
                <button
                  type="button"
                  onClick={openPricingModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Settings className="h-4 w-4" /> Pricing
                </button>
                <button
                  type="button"
                  onClick={openQrCode}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <QrCode className="h-4 w-4" /> Shop QR
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowCreateShop(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" /> New Shop
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthToken(null);
                router.push('/login');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 space-y-6">
        {/* Stats Overview */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: 'Today', value: stats.ordersToday },
              { label: 'Pending', value: stats.pendingOrders },
              { label: 'Printing', value: stats.printingOrders },
              { label: 'Ready', value: stats.readyForCollection },
              { label: 'Completed', value: stats.completedOrders },
              { label: 'Unpaid', value: stats.unpaidOrders },
              {
                label: 'Collected',
                value: `₹${paiseToRupees(stats.totalCollectedTodayPaise).toFixed(0)}`,
              },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
              >
                <p className="text-xs text-slate-500">{s.label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* FIFO Print Queue */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Print Queue (FIFO)
              </h2>
              <p className="text-xs text-slate-500">
                Active orders only. Completed, collected &amp; cancelled orders move to history tabs.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['active', 'Active'],
                  ['ready', 'Ready'],
                  ['unpaid', 'Unpaid'],
                  ['completed', 'Completed Today'],
                  ['all', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setQueueView(key);
                    if (activeShop) loadQueue(activeShop.id, key);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    queueView === key
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {label} ({counts[key] ?? 0})
                </button>
              ))}
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No orders in the queue yet. Share your shop QR code to receive orders!
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {orders.map((order) => {
                const paidPaise = order.payments.reduce((s, p) => s + p.amountPaise, 0);
                const balancePaise = Math.max(0, order.totalAmountPaise - paidPaise);
                const balance = paiseToRupees(balancePaise);
                const isNext = order.id === nextEligibleId;
                const allowedNext = getAllowedNextStatuses(
                  order.orderStatus as OrderStatus,
                );
                const isTerminal = isTerminalOrderStatus(
                  order.orderStatus as OrderStatus,
                );

                return (
                  <div
                    key={order.id}
                    className={`p-5 transition ${
                      isNext ? 'bg-indigo-50/50 border-l-4 border-l-indigo-600' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-lg font-extrabold text-slate-900">
                            #{order.ticketNumber}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-mono text-slate-600">
                            {order.orderCode}
                          </span>
                          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                            {order.orderStatus.replace(/_/g, ' ')}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              order.paymentStatus === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {order.paymentStatus}
                          </span>
                          {isNext && (
                            <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                              NEXT
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {order.customerReference} • ₹
                          {paiseToRupees(order.totalAmountPaise).toFixed(2)} total
                          {balancePaise > 0 && ` (₹${balance.toFixed(2)} due)`}
                          {order.notes && ` • Note: "${order.notes}"`}
                        </p>
                      </div>

                      {/* State-aware Queue Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        {allowedNext.includes('PRINTING') && (
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(order.id, 'PRINTING')}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            <PlayCircle className="h-3.5 w-3.5" /> Start Printing
                          </button>
                        )}
                        {allowedNext.includes('READY_FOR_COLLECTION') && (
                          <button
                            type="button"
                            onClick={() =>
                              updateOrderStatus(order.id, 'READY_FOR_COLLECTION')
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Mark Ready
                          </button>
                        )}
                        {allowedNext.includes('COLLECTED') && (
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(order.id, 'COLLECTED')}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Collection
                          </button>
                        )}
                        {allowedNext.includes('ON_HOLD') && (
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(order.id, 'ON_HOLD')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <PauseCircle className="h-3.5 w-3.5" /> Hold
                          </button>
                        )}
                        {order.paymentStatus !== 'PAID' &&
                          order.orderStatus !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentOrder(order);
                                setPayAmount(balance.toFixed(2));
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              <IndianRupee className="h-3.5 w-3.5" /> Record Payment
                            </button>
                          )}
                        {allowedNext.includes('CANCELLED') && (
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(order.id, 'CANCELLED')}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Documents in Order */}
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {order.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-slate-800">
                              {doc.originalFilename}
                            </p>
                            <p className="text-slate-500">
                              {doc.pageCount}p • {doc.copies}x • {doc.colourMode} •{' '}
                              {doc.duplexMode === 'DOUBLE_SIDED'
                                ? 'Double-sided'
                                : 'Single-sided'}{' '}
                              • {doc.paperSize}
                              {doc.pageRange ? ` • Pages: ${doc.pageRange}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => previewDocument(doc.id)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" /> Preview
                            </button>
                            {!isTerminal && (
                              <button
                                type="button"
                                disabled={loadingPrintDocId === doc.id}
                                onClick={() => handlePrintDocument(order, doc)}
                                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {loadingPrintDocId === doc.id ? 'Opening...' : 'Print'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Create Shop Modal */}
      {showCreateShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleCreateShop}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">Register Your Print Shop</h2>
            {slugError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                {slugError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600">Shop Name</label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => {
                  setShopName(e.target.value);
                  if (!shopSlug) {
                    setShopSlug(suggestShopSlug(e.target.value));
                  }
                }}
                placeholder="e.g. Campus Print Hub"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Unique URL Slug
              </label>
              <input
                type="text"
                required
                value={shopSlug}
                onChange={(e) => setShopSlug(e.target.value)}
                placeholder="e.g. campus-prints"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Address (Optional)
              </label>
              <input
                type="text"
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                placeholder="Near Main Gate"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              {shops.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateShop(false)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Create Shop
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Code Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Shop QR Code</h2>
            <p className="mt-1 text-xs text-slate-500 break-all">
              {qrModal.storefrontUrl}
            </p>
            <img
              src={qrModal.qrDataUrl}
              alt="Shop QR Code"
              className="mx-auto my-4 h-56 w-56 rounded-lg border border-slate-200"
            />
            <div className="flex justify-center gap-2">
              <a
                href={qrModal.qrDataUrl}
                download={`${activeShop?.slug || 'smartprint'}-qr.png`}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Download PNG
              </a>
              <button
                type="button"
                onClick={() => setQrModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Counter Payment Modal */}
      {paymentOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={submitPayment}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              Record Counter Payment (#{paymentOrder.ticketNumber})
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Amount Received (₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Payment Method
              </label>
              <select
                value={payMethod}
                onChange={(e) =>
                  setPayMethod(e.target.value as 'CASH' | 'UPI' | 'OTHER')
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI (Verified at counter)</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentOrder(null)}
                className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Confirm Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shop Pricing Configuration Modal */}
      {showPricingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSavePricing}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Shop Print Pricing (₹)
              </h2>
              <p className="text-xs text-slate-500">
                Configure per-page or per-sheet rates shown to customers on your QR storefront.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600">
                Double-sided Pricing Policy
              </label>
              <select
                value={pricingForm.policy}
                onChange={(e) =>
                  setPricingForm((prev) => ({
                    ...prev,
                    policy: e.target.value as PricingPolicy,
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="PER_PAGE_SIDE">
                  Per Page Side (double rate per 2-page sheet + single rate for odd last page)
                </option>
                <option value="PER_PHYSICAL_SHEET">
                  Per Physical Sheet (double rate for each sheet)
                </option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              {(
                [
                  ['A4_BW_SINGLE', 'A4 B&W Single-sided'],
                  ['A4_BW_DOUBLE', 'A4 B&W Double-sided'],
                  ['A4_COLOUR_SINGLE', 'A4 Colour Single-sided'],
                  ['A4_COLOUR_DOUBLE', 'A4 Colour Double-sided'],
                  ['A3_BW_SINGLE', 'A3 B&W Single-sided'],
                  ['A3_BW_DOUBLE', 'A3 B&W Double-sided'],
                  ['A3_COLOUR_SINGLE', 'A3 Colour Single-sided'],
                  ['A3_COLOUR_DOUBLE', 'A3 Colour Double-sided'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-xs font-medium text-slate-600">
                    {label} (₹)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    required
                    value={pricingForm.rates[key]}
                    onChange={(e) =>
                      setPricingForm((prev) => ({
                        ...prev,
                        rates: {
                          ...prev.rates,
                          [key]: Math.max(0, parseFloat(e.target.value || '0')),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPricingModal(false)}
                className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPricing}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingPricing ? 'Saving...' : 'Save Pricing'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Active Print Job Settings Checklist Modal */}
      {activePrintJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Print Job — Ticket #{activePrintJob.order.ticketNumber}
                </h2>
                <p className="text-xs text-slate-500 break-all">
                  {activePrintJob.doc.originalFilename}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-3.5 text-sm space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Customer Selected Options
              </p>
              <div className="grid grid-cols-2 gap-y-1 text-xs">
                <span className="text-slate-500">Copies:</span>
                <strong className="text-slate-900">{activePrintJob.doc.copies}</strong>
                <span className="text-slate-500">Colour Mode:</span>
                <strong className="text-slate-900">
                  {activePrintJob.doc.colourMode === 'COLOUR' ? 'Colour' : 'Black & White'}
                </strong>
                <span className="text-slate-500">Sides:</span>
                <strong className="text-slate-900">
                  {activePrintJob.doc.duplexMode === 'DOUBLE_SIDED'
                    ? 'Double-sided'
                    : 'Single-sided'}
                </strong>
                <span className="text-slate-500">Paper &amp; Orientation:</span>
                <strong className="text-slate-900">
                  {activePrintJob.doc.paperSize} •{' '}
                  {activePrintJob.doc.orientation || 'PORTRAIT'}
                </strong>
                <span className="text-slate-500">Page Range:</span>
                <strong className="text-slate-900">
                  {activePrintJob.doc.pageRange || `All (${activePrintJob.doc.pageCount}p)`}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  launchPrintWindow(activePrintJob.doc, activePrintJob.blobUrl)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Printer className="h-3.5 w-3.5" /> Re-open Print Window
              </button>
              {['WAITING_IN_QUEUE', 'SUBMITTED', 'ON_HOLD'].includes(
                activePrintJob.order.orderStatus,
              ) && (
                <button
                  type="button"
                  onClick={async () => {
                    await updateOrderStatus(activePrintJob.order.id, 'PRINTING');
                    setActivePrintJob(null);
                  }}
                  className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Mark Printing
                </button>
              )}
              <button
                type="button"
                onClick={() => setActivePrintJob(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
