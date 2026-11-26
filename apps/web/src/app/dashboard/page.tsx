'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { io } from 'socket.io-client';
import {
  Printer,
  QrCode,
  LogOut,
  Eye,
  PlayCircle,
  CheckCircle2,
  IndianRupee,
  ExternalLink,
  Plus,
  Settings,
  MoreVertical,
  Clock,
  Undo2,
  StickyNote,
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
  WAIT_TIME_THRESHOLDS,
} from '@smartprint/shared';
import { API_URL, apiFetch, getAuthToken, setAuthToken } from '@/lib/api';

type QueueView = 'active' | 'ready' | 'unpaid' | 'completed' | 'all';

interface Shop {
  id: string;
  ownerId: string;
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
  totalPricePaise: number;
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
  holdReason?: string | null;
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

interface PaginationInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const EMPTY_STATE_BY_VIEW: Record<QueueView, { title: string; subtitle: string }> = {
  active: {
    title: 'No active orders in the queue',
    subtitle: 'Share your Shop QR code so customers can upload documents and get in line.',
  },
  ready: {
    title: 'No orders waiting for collection',
    subtitle: 'Orders marked Ready will appear here until the customer picks them up.',
  },
  unpaid: {
    title: 'All orders are paid up',
    subtitle: 'Any order with a remaining cash or UPI counter balance will show here.',
  },
  completed: {
    title: 'No completed orders today',
    subtitle: 'Collected and settled orders from today will appear here.',
  },
  all: {
    title: 'No orders yet',
    subtitle: 'Print your shop QR poster and place it at the counter to start receiving orders.',
  },
};

export default function DashboardPage() {
  const router = useRouter();
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [activeShop, setActiveShop] = useState<Shop | null>(null);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [queueView, setQueueView] = useState<QueueView>('active');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });
  const [counts, setCounts] = useState<Record<QueueView, number>>({
    active: 0,
    ready: 0,
    unpaid: 0,
    completed: 0,
    all: 0,
  });
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Secondary menu state
  const [openMenuOrderId, setOpenMenuOrderId] = useState<string | null>(null);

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

  // Hold modal state
  const [holdOrder, setHoldOrder] = useState<OrderItem | null>(null);
  const [holdReason, setHoldReason] = useState('');

  // Adjust price modal state (OWNER only)
  const [adjustOrder, setAdjustOrder] = useState<OrderItem | null>(null);
  const [adjustRupees, setAdjustRupees] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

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

  // 10-second Undo toast for non-financial status changes
  const [undoToast, setUndoToast] = useState<{
    orderId: string;
    ticketNumber: number;
    newStatus: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const loadQueue = useCallback(
    async (shopId: string, view: QueueView = queueView, targetPage = page) => {
      const data = await apiFetch<{
        orders: OrderItem[];
        counts: Record<QueueView, number>;
        stats: DashboardStats;
        pagination?: PaginationInfo;
      }>(`/orders/shop/${shopId}?view=${view}&page=${targetPage}&pageSize=20`);
      setOrders(data.orders);
      if (data.counts) setCounts(data.counts);
      setStats(data.stats);
      if (data.pagination) setPagination(data.pagination);
    },
    [queueView, page],
  );

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      router.push('/login');
      return;
    }

    Promise.all([
      apiFetch<{ id: string }>('/auth/me'),
      apiFetch<Shop[]>('/shops/my'),
    ])
      .then(([me, myShops]) => {
        setCurrentUserId(me.id);
        setShops(myShops);
        if (myShops.length > 0) {
          setActiveShop(myShops[0]);
          return loadQueue(myShops[0].id, 'active', 1);
        } else {
          setShowCreateShop(true);
        }
      })
      .catch(() => {
        setAuthToken(null);
        router.push('/login');
      })
      .finally(() => setLoading(false));
  }, [router]);

  useEffect(() => {
    if (!activeShop) return;
    const socket = io(API_URL, {
      transports: ['websocket', 'polling'],
      auth: { token: getAuthToken() },
    });
    socket.emit('join-shop', { shopId: activeShop.id });
    socket.on('order:created', () => loadQueue(activeShop.id, queueView, page));
    socket.on('order:updated', () => loadQueue(activeShop.id, queueView, page));

    return () => {
      socket.disconnect();
    };
  }, [activeShop, queueView, page, loadQueue]);

  const showUndoToast = (order: OrderItem, newStatus: string) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({
      orderId: order.id,
      ticketNumber: order.ticketNumber,
      newStatus,
    });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 10_000);
  };

  const handleRevertStatus = async () => {
    if (!undoToast || !activeShop) return;
    await apiFetch(`/orders/${undoToast.orderId}/revert-status`, {
      method: 'POST',
    });
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast(null);
    await loadQueue(activeShop.id, queueView, page);
  };

  const switchView = async (nextView: QueueView) => {
    setQueueView(nextView);
    setPage(1);
    setOpenMenuOrderId(null);
    if (activeShop) {
      await loadQueue(activeShop.id, nextView, 1);
    }
  };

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
      await loadQueue(created.id, 'active', 1);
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

  const updateOrderStatus = async (
    order: OrderItem,
    status: string,
    reason?: string,
  ) => {
    if (!activeShop) return;
    setOpenMenuOrderId(null);
    await apiFetch(`/orders/${order.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        ...(reason ? { holdReason: reason } : {}),
      }),
    });
    showUndoToast(order, status);
    await loadQueue(activeShop.id, queueView, page);
  };

  const handleSkipOrder = async (orderId: string) => {
    if (!activeShop) return;
    setOpenMenuOrderId(null);
    await apiFetch(`/orders/${orderId}/skip`, { method: 'POST' });
    await loadQueue(activeShop.id, queueView, page);
  };

  const handleReorderOrder = async (orderId: string, direction: 'UP' | 'DOWN') => {
    if (!activeShop) return;
    setOpenMenuOrderId(null);
    await apiFetch(`/orders/${orderId}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
    });
    await loadQueue(activeShop.id, queueView, page);
  };

  const handleReprintOrder = async (order: OrderItem) => {
    setOpenMenuOrderId(null);
    await apiFetch(`/orders/${order.id}/reprint`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Operator reprint from queue' }),
    });
    if (order.documents.length > 0) {
      await handlePrintDocument(order, order.documents[0]);
    }
  };

  const handleAdjustPriceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustOrder || !activeShop) return;
    setAdjustError(null);
    const amountPaise = rupeesToPaise(parseFloat(adjustRupees));
    if (!amountPaise || Number.isNaN(amountPaise)) {
      setAdjustError('Enter a non-zero rupee amount (e.g. 10 or -5).');
      return;
    }
    try {
      await apiFetch(`/orders/${adjustOrder.id}/adjust-price`, {
        method: 'POST',
        body: JSON.stringify({
          amountPaise,
          reason: adjustReason.trim(),
        }),
      });
      setAdjustOrder(null);
      setAdjustRupees('');
      setAdjustReason('');
      await loadQueue(activeShop.id, queueView, page);
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Failed to adjust price');
    }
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
    await loadQueue(activeShop.id, queueView, page);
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
    const orient = doc.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait';
    const isPdf = doc.mimeType === 'application/pdf';
    const duplexLabel =
      doc.duplexMode === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided';
    const colourLabel = doc.colourMode === 'COLOUR' ? 'Colour' : 'Black & White';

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

  const nextEligibleId =
    queueView === 'active'
      ? orders.find((o) => ['SUBMITTED', 'WAITING_IN_QUEUE'].includes(o.orderStatus))?.id
      : undefined;

  const isShopOwner = Boolean(activeShop && currentUserId === activeShop.ownerId);
  const emptyState = EMPTY_STATE_BY_VIEW[queueView];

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
        {/* Clickable Stats Overview */}
        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {(
              [
                { label: 'Today', value: stats.ordersToday, targetView: 'all' as QueueView },
                { label: 'Pending', value: stats.pendingOrders, targetView: 'active' as QueueView },
                { label: 'Printing', value: stats.printingOrders, targetView: 'active' as QueueView },
                { label: 'Ready', value: stats.readyForCollection, targetView: 'ready' as QueueView },
                { label: 'Completed', value: stats.completedOrders, targetView: 'completed' as QueueView },
                { label: 'Unpaid', value: stats.unpaidOrders, targetView: 'unpaid' as QueueView },
                {
                  label: 'Collected',
                  value: `₹${paiseToRupees(stats.totalCollectedTodayPaise).toFixed(0)}`,
                  targetView: null,
                },
              ] as const
            ).map((s) =>
              s.targetView ? (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => switchView(s.targetView)}
                  className={`rounded-xl border p-3.5 text-left shadow-sm transition hover:border-indigo-300 ${
                    queueView === s.targetView
                      ? 'border-indigo-300 bg-indigo-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-xs text-slate-500">{s.label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
                </button>
              ) : (
                <div
                  key={s.label}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
                >
                  <p className="text-xs text-slate-500">{s.label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
                </div>
              ),
            )}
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
                Active work in FIFO order. Completed, collected &amp; cancelled orders live in history tabs.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist">
              {(
                [
                  ['active', 'Active'],
                  ['ready', 'Ready for collection'],
                  ['unpaid', 'Unpaid'],
                  ['completed', 'Completed today'],
                  ['all', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={queueView === key}
                  onClick={() => switchView(key)}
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
            <div className="p-12 text-center">
              <p className="text-sm font-semibold text-slate-800">{emptyState.title}</p>
              <p className="mt-1 text-xs text-slate-500">{emptyState.subtitle}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {orders.map((order, idx) => {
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

                const waitMinutes = Math.max(
                  0,
                  Math.floor((nowMs - new Date(order.createdAt).getTime()) / 60_000),
                );
                const waitBadgeClass =
                  waitMinutes >= WAIT_TIME_THRESHOLDS.RED_MINUTES
                    ? 'bg-red-100 text-red-800'
                    : waitMinutes >= WAIT_TIME_THRESHOLDS.AMBER_MINUTES
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600';

                // Primary action per state (one primary button)
                let primaryAction: {
                  label: string;
                  onClick: () => void;
                  className: string;
                } | null = null;

                if (
                  ['WAITING_IN_QUEUE', 'SUBMITTED', 'FAILED'].includes(
                    order.orderStatus,
                  ) &&
                  allowedNext.includes('PRINTING')
                ) {
                  primaryAction = {
                    label: 'Start printing',
                    onClick: () => updateOrderStatus(order, 'PRINTING'),
                    className: 'bg-indigo-600 text-white hover:bg-indigo-700',
                  };
                } else if (
                  order.orderStatus === 'ON_HOLD' &&
                  allowedNext.includes('WAITING_IN_QUEUE')
                ) {
                  primaryAction = {
                    label: 'Resume',
                    onClick: () => updateOrderStatus(order, 'WAITING_IN_QUEUE'),
                    className: 'bg-indigo-600 text-white hover:bg-indigo-700',
                  };
                } else if (
                  order.orderStatus === 'PRINTING' &&
                  allowedNext.includes('READY_FOR_COLLECTION')
                ) {
                  primaryAction = {
                    label: 'Mark ready',
                    onClick: () => updateOrderStatus(order, 'READY_FOR_COLLECTION'),
                    className: 'bg-emerald-600 text-white hover:bg-emerald-700',
                  };
                } else if (order.orderStatus === 'READY_FOR_COLLECTION') {
                  primaryAction = {
                    label:
                      balancePaise > 0
                        ? 'Collect & take payment'
                        : 'Confirm collection',
                    onClick: () => {
                      if (balancePaise > 0) {
                        setPaymentOrder(order);
                        setPayAmount(balance.toFixed(2));
                      } else {
                        updateOrderStatus(order, 'COLLECTED');
                      }
                    },
                    className: 'bg-teal-600 text-white hover:bg-teal-700',
                  };
                }

                return (
                  <div
                    key={order.id}
                    data-testid={`order-card-${order.ticketNumber}`}
                    className={`transition ${
                      isNext
                        ? 'bg-indigo-50/50 border-l-4 border-l-indigo-600 p-6'
                        : 'p-5'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`font-extrabold text-slate-900 ${
                              isNext ? 'text-3xl' : 'text-2xl'
                            }`}
                          >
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
                          {!isTerminal && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${waitBadgeClass}`}
                            >
                              <Clock className="h-3 w-3" /> waiting {waitMinutes} min
                            </span>
                          )}
                          {isNext && (
                            <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                              NEXT UP
                            </span>
                          )}
                        </div>

                        <p className="text-sm text-slate-700">
                          <strong className="font-semibold text-slate-900">
                            {order.customerReference}
                          </strong>{' '}
                          • ₹{paiseToRupees(order.totalAmountPaise).toFixed(2)} total
                          {balancePaise > 0 && (
                            <span className="font-medium text-amber-700">
                              {' '}
                              (₹{balance.toFixed(2)} due)
                            </span>
                          )}
                        </p>

                        {order.notes && (
                          <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
                            <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>Customer note: {order.notes}</span>
                          </div>
                        )}
                      </div>

                      {/* Primary Action + Secondary Menu (none on terminal orders) */}
                      {!isTerminal && (
                        <div className="relative flex items-center gap-2">
                          {primaryAction && (
                            <button
                              type="button"
                              onClick={primaryAction.onClick}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold shadow-sm ${primaryAction.className}`}
                            >
                              {order.orderStatus === 'READY_FOR_COLLECTION' ? (
                                <CheckCircle2 className="h-4 w-4" />
                              ) : (
                                <PlayCircle className="h-4 w-4" />
                              )}
                              {primaryAction.label}
                            </button>
                          )}

                          {balancePaise > 0 &&
                            order.orderStatus !== 'READY_FOR_COLLECTION' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPaymentOrder(order);
                                  setPayAmount(balance.toFixed(2));
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <IndianRupee className="h-3.5 w-3.5" /> Pay
                              </button>
                            )}

                          <button
                            type="button"
                            aria-label={`More actions for ticket #${order.ticketNumber}`}
                            onClick={() =>
                              setOpenMenuOrderId((cur) =>
                                cur === order.id ? null : order.id,
                              )
                            }
                            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>

                          {openMenuOrderId === order.id && (
                            <div className="absolute right-0 top-10 z-30 w-48 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg text-xs">
                              {allowedNext.includes('ON_HOLD') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuOrderId(null);
                                    setHoldOrder(order);
                                    setHoldReason(order.holdReason || '');
                                  }}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Hold order...
                                </button>
                              )}
                              {order.orderStatus === 'ON_HOLD' &&
                                allowedNext.includes('WAITING_IN_QUEUE') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateOrderStatus(order, 'WAITING_IN_QUEUE')
                                    }
                                    className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    Resume to queue
                                  </button>
                                )}
                              {queueView === 'active' && idx < orders.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleSkipOrder(order.id)}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Skip behind next
                                </button>
                              )}
                              {queueView === 'active' && idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleReorderOrder(order.id, 'UP')}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Move up in queue
                                </button>
                              )}
                              {queueView === 'active' && idx < orders.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleReorderOrder(order.id, 'DOWN')}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Move down in queue
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleReprintOrder(order)}
                                className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Reprint
                              </button>
                              {isShopOwner && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuOrderId(null);
                                    setAdjustOrder(order);
                                    setAdjustRupees('');
                                    setAdjustReason('');
                                    setAdjustError(null);
                                  }}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Adjust price...
                                </button>
                              )}
                              {allowedNext.includes('CANCELLED') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuOrderId(null);
                                    if (
                                      window.confirm(
                                        `Cancel Ticket #${order.ticketNumber}?`,
                                      )
                                    ) {
                                      updateOrderStatus(order, 'CANCELLED');
                                    }
                                  }}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-red-600 hover:bg-red-50"
                                >
                                  Cancel order
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Documents in Order with Distinct Chips */}
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {order.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs"
                        >
                          <div className="space-y-1">
                            <p className="font-semibold text-slate-900">
                              {doc.originalFilename}{' '}
                              <span className="font-normal text-slate-500">
                                ({doc.pageCount}p)
                              </span>
                            </p>
                            <div className="flex flex-wrap gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.colourMode === 'COLOUR'
                                    ? 'bg-fuchsia-100 text-fuchsia-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {doc.colourMode}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.duplexMode === 'DOUBLE_SIDED'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {doc.duplexMode === 'DOUBLE_SIDED'
                                  ? 'DOUBLE-SIDED'
                                  : '1-SIDED'}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.paperSize === 'A3'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {doc.paperSize}
                              </span>
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">
                                {doc.copies}x
                              </span>
                              {doc.pageRange && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                  Pages: {doc.pageRange}
                                </span>
                              )}
                            </div>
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

          {/* Pagination for Completed Today & All */}
          {(queueView === 'completed' || queueView === 'all') &&
            pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span>
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} orders)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pagination.page <= 1}
                    onClick={() => {
                      const prev = pagination.page - 1;
                      setPage(prev);
                      if (activeShop) loadQueue(activeShop.id, queueView, prev);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => {
                      const next = pagination.page + 1;
                      setPage(next);
                      if (activeShop) loadQueue(activeShop.id, queueView, next);
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
        </section>
      </main>

      {/* 10-second Undo Toast (non-financial status changes only) */}
      {undoToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl"
        >
          <span>
            Ticket #{undoToast.ticketNumber} moved to{' '}
            <strong>{undoToast.newStatus.replace(/_/g, ' ')}</strong>
          </span>
          <button
            type="button"
            onClick={handleRevertStatus}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="text-xs text-slate-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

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

      {/* Hold Reason Modal */}
      {holdOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await updateOrderStatus(holdOrder, 'ON_HOLD', holdReason);
              setHoldOrder(null);
              setHoldReason('');
            }}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              Hold Order #{holdOrder.ticketNumber}
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Reason (shown to customer)
              </label>
              <input
                type="text"
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                placeholder="e.g. Waiting for A3 paper refill"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHoldOrder(null)}
                className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Put On Hold
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Adjust Price Modal (OWNER only) */}
      {adjustOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleAdjustPriceSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              Adjust Price (#{adjustOrder.ticketNumber})
            </h2>
            {adjustError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                {adjustError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Adjustment Amount in ₹ (use negative for discount)
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={adjustRupees}
                onChange={(e) => setAdjustRupees(e.target.value)}
                placeholder="e.g. 15 or -5"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Reason (visible to customer)
              </label>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Spiral binding"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustOrder(null)}
                className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Apply Adjustment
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
                    await updateOrderStatus(activePrintJob.order, 'PRINTING');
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
