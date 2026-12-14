'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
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
  Search,
  Volume2,
  VolumeX,
  Bell,
  BarChart3,
  X,
  ScanLine,
  AlertTriangle,
} from 'lucide-react';
import {
  buildUpiDeepLink,
  getAllowedNextStatuses,
  isTerminalOrderStatus,
  OrderStatus,
  paiseToRupees,
  rupeesToPaise,
  ShopPricingConfig,
  suggestShopSlug,
  validateShopSlug,
  WAIT_TIME_THRESHOLDS,
} from '@smartprint/shared';
import { API_URL, apiFetch, getAuthToken, getCached, prefetchApi, setAuthToken, updateShopInCache } from '@/lib/api';
import { startShopSubscriptionCheckout } from '@/lib/razorpay';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

type QueueView = 'active' | 'ready' | 'unpaid' | 'completed' | 'all';

interface Shop {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  address?: string;
  contact?: string;
  upiId?: string | null;
  isOpen?: boolean;
  isPaused?: boolean;
  pauseMessage?: string | null;
  pricingConfig?: ShopPricingConfig;
  subscriptionStatus?: 'INACTIVE' | 'PENDING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED';
  subscriptionPeriodEnd?: string | null;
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

interface PaymentRow {
  id: string;
  amountPaise: number;
  entryType?: string;
  paymentMethod: string;
  notes?: string;
  recordedAt: string;
}

interface OrderItem {
  id: string;
  orderCode: string;
  ticketNumber: number;
  customerReference?: string;
  customerPhone?: string | null;
  totalAmountPaise: number;
  orderStatus: string;
  paymentStatus: string;
  queuePosition: number;
  notes?: string;
  holdReason?: string | null;
  createdAt: string;
  documents: OrderDoc[];
  manualItems?: {
    id: string;
    label: string;
    quantity: number;
    totalPricePaise: number;
  }[];
  payments: PaymentRow[];
  printJobs?: { id: string; documentId: string; printStatus: string }[];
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
    subtitle: 'Print your QR poster and put it on the counter so customers can send files.',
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

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // ignore audio restrictions
  }
}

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

  // B8: Live status, sound, notifications, 5s new card highlight
  const [socketConnected, setSocketConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());

  // B7: Global quick find & QR scan
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<OrderItem[] | null>(null);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [scanTicketInput, setScanTicketInput] = useState('');

  // Secondary menu state
  const [openMenuOrderId, setOpenMenuOrderId] = useState<string | null>(null);

  // Create shop state
  const [showCreateShop, setShowCreateShop] = useState(false);
  const [shopName, setShopName] = useState('');
  const [shopSlug, setShopSlug] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);

  // B5 + B6: Collect & Pay Modal
  const [collectOrder, setCollectOrder] = useState<OrderItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'UPI' | 'OTHER'>('CASH');
  const [cashTendered, setCashTendered] = useState('');
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);
  const [upiVerified, setUpiVerified] = useState(false);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [corrType, setCorrType] = useState<'VOID' | 'REFUND'>('VOID');
  const [corrAmount, setCorrAmount] = useState('');
  const [corrReason, setCorrReason] = useState('');

  // Hold modal state
  const [holdOrder, setHoldOrder] = useState<OrderItem | null>(null);
  const [holdReason, setHoldReason] = useState('');

  // Adjust price modal state (OWNER only)
  const [adjustOrder, setAdjustOrder] = useState<OrderItem | null>(null);
  const [adjustRupees, setAdjustRupees] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

  // B4: Print Assistant side panel
  const [printAssistantOrder, setPrintAssistantOrder] = useState<OrderItem | null>(null);
  const [loadingPrintDocId, setLoadingPrintDocId] = useState<string | null>(null);

  // B9: Walk-in Order Modal
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInLabel, setWalkInLabel] = useState('Lamination');
  const [walkInQty, setWalkInQty] = useState('1');
  const [walkInPrice, setWalkInPrice] = useState('30');
  const [walkInReason, setWalkInReason] = useState('Counter walk-in service');
  const [walkInFileDocIds, setWalkInFileDocIds] = useState<
    { documentId: string; filename: string }[]
  >([]);

  // D1: Onboarding checklist dismiss
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  // Razorpay ₹99/month subscription state
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);

  // 10-second Undo toast
  const [undoToast, setUndoToast] = useState<{
    orderId: string;
    ticketNumber: number;
    newStatus: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      setSoundEnabled(localStorage.getItem('smartprint_sound') !== 'off');
      setOnboardingDismissed(
        localStorage.getItem('smartprint_onboarding_dismissed') === '1',
      );
    } catch {
      // ignore
    }

    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const queueViewRef = useRef(queueView);
  const pageRef = useRef(page);
  const soundEnabledRef = useRef(soundEnabled);
  queueViewRef.current = queueView;
  pageRef.current = page;
  soundEnabledRef.current = soundEnabled;

  const loadQueue = useCallback(
    async (shopId: string, view: QueueView = queueView, targetPage = page) => {
      const queueKey = `/orders/shop/${shopId}?view=${view}&page=${targetPage}&pageSize=20`;
      const cached = getCached<{
        orders: OrderItem[];
        counts: Record<QueueView, number>;
        stats: DashboardStats;
        pagination?: PaginationInfo;
      }>(queueKey);
      if (cached) {
        setOrders(cached.orders);
        if (cached.counts) setCounts(cached.counts);
        setStats(cached.stats);
        if (cached.pagination) setPagination(cached.pagination);
      }
      const data = await apiFetch<{
        orders: OrderItem[];
        counts: Record<QueueView, number>;
        stats: DashboardStats;
        pagination?: PaginationInfo;
      }>(queueKey);
      setOrders(data.orders);
      if (data.counts) setCounts(data.counts);
      setStats(data.stats);
      if (data.pagination) setPagination(data.pagination);
    },
    [queueView, page],
  );
  const loadQueueRef = useRef(loadQueue);
  loadQueueRef.current = loadQueue;

  // B8: Tab title badge
  useEffect(() => {
    const activeCount = counts.active || 0;
    document.title =
      activeCount > 0 ? `(${activeCount}) SmartPrint` : 'SmartPrint Dashboard';
  }, [counts.active]);

  useIsomorphicLayoutEffect(() => {
    const token = getAuthToken();
    if (!token) {
      router.push('/login');
      return;
    }

    const savedId = localStorage.getItem('smartprint_active_shop_id');
    const cachedMe = getCached<{ id: string }>('/auth/me');
    const cachedShops = getCached<Shop[]>('/shops/my');
    const cachedChosen =
      cachedShops && cachedShops.length > 0
        ? cachedShops.find((s) => s.id === savedId) || cachedShops[0]
        : null;
    const cachedQueue = cachedChosen
      ? getCached<{
          orders: OrderItem[];
          counts: Record<QueueView, number>;
          stats: DashboardStats;
          pagination?: PaginationInfo;
        }>(`/orders/shop/${cachedChosen.id}?view=active&page=1&pageSize=20`)
      : null;

    if (cachedMe) setCurrentUserId(cachedMe.id);
    if (cachedShops && cachedChosen) {
      setShops(cachedShops);
      setActiveShop(cachedChosen);
      if (cachedQueue) {
        setOrders(cachedQueue.orders);
        if (cachedQueue.counts) setCounts(cachedQueue.counts);
        setStats(cachedQueue.stats);
        if (cachedQueue.pagination) setPagination(cachedQueue.pagination);
      }
      setLoading(false);
    }

    const queuePrefetch = savedId
      ? loadQueueRef.current(savedId, 'active', 1).catch(() => null)
      : Promise.resolve(null);

    Promise.all([
      apiFetch<{ id: string }>('/auth/me', { freshWithinMs: 15_000 }),
      apiFetch<Shop[]>('/shops/my', { freshWithinMs: 10_000 }),
      queuePrefetch,
    ])
      .then(([me, myShops]) => {
        setCurrentUserId(me.id);
        setShops(myShops);
        if (myShops.length > 0) {
          const chosen = myShops.find((s) => s.id === savedId) || myShops[0];
          setActiveShop(chosen);
          localStorage.setItem('smartprint_active_shop_id', chosen.id);
          if (chosen.id !== savedId) {
            return loadQueueRef.current(chosen.id, 'active', 1);
          }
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

  const activeShopId = activeShop?.id;
  // Background prefetch sub-pages and common tabs so navigation feels instant
  useEffect(() => {
    if (!activeShopId) return;
    router.prefetch('/dashboard/summary');
    router.prefetch('/dashboard/pricing');
    router.prefetch('/dashboard/qr');
    router.prefetch('/dashboard/settings');
    const timer = setTimeout(() => {
      prefetchApi(`/orders/shop/${activeShopId}/summary`);
      prefetchApi(`/orders/shop/${activeShopId}?view=ready&page=1&pageSize=20`);
      prefetchApi(`/shops/${activeShopId}/staff`);
      prefetchApi('/referrals/me');
    }, 150);
    return () => clearTimeout(timer);
  }, [activeShopId, router]);

  useEffect(() => {
    if (!activeShopId) return;
    let cancelled = false;
    let socket: ReturnType<typeof import('socket.io-client').io> | null = null;

    import('socket.io-client').then(({ io }) => {
      if (cancelled) return;
      socket = io(API_URL, {
        transports: ['websocket', 'polling'],
        auth: { token: getAuthToken() },
      });

      socket.on('connect', () => {
        setSocketConnected(true);
        socket?.emit('join-shop', { shopId: activeShopId });
      });
      socket.on('disconnect', () => setSocketConnected(false));

      socket.on('order:created', (newOrder: OrderItem) => {
        if (soundEnabledRef.current) playBeep();
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(`New Print Order #${newOrder?.ticketNumber || ''}`, {
            body: newOrder?.customerReference || 'Customer submitted documents',
          });
        }
        if (newOrder?.id) {
          setHighlightedIds((prev) => new Set(prev).add(newOrder.id));
          setTimeout(() => {
            setHighlightedIds((prev) => {
              const next = new Set(prev);
              next.delete(newOrder.id);
              return next;
            });
          }, 5000);
        }
        loadQueueRef.current(activeShopId, queueViewRef.current, pageRef.current);
      });

      socket.on('order:updated', () =>
        loadQueueRef.current(activeShopId, queueViewRef.current, pageRef.current),
      );
    });

    // Polling fallback if socket drops
    const poll = setInterval(() => {
      if (!socket?.connected) {
        loadQueueRef.current(activeShopId, queueViewRef.current, pageRef.current);
      }
    }, 10_000);

    return () => {
      cancelled = true;
      clearInterval(poll);
      socket?.disconnect();
    };
  }, [activeShopId]);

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
    if (printAssistantOrder?.id === undoToast.orderId) {
      setPrintAssistantOrder(null);
    }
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
      const cachedQueue = getCached<{
        orders: OrderItem[];
        pagination: PaginationInfo;
      }>(`/orders/shop/${activeShop.id}?view=${nextView}&page=1&pageSize=20`);
      if (cachedQueue) {
        setOrders(cachedQueue.orders);
        setPagination(cachedQueue.pagination);
      }
      await loadQueue(activeShop.id, nextView, 1);
    }
  };

  const handleSwitchShop = async (shopId: string) => {
    const found = shops.find((s) => s.id === shopId);
    if (!found) return;
    setActiveShop(found);
    localStorage.setItem('smartprint_active_shop_id', found.id);
    setSearchResults(null);
    await loadQueue(found.id, queueView, 1);
  };

  const handleToggleShopOpen = async () => {
    if (!activeShop) return;
    const prevShop = activeShop;
    const optimistic = { ...activeShop, isOpen: !(activeShop.isOpen !== false) };
    setActiveShop(optimistic);
    setShops((prev) => prev.map((s) => (s.id === optimistic.id ? optimistic : s)));
    try {
      const updated = await apiFetch<Shop>(`/shops/${activeShop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isOpen: optimistic.isOpen }),
      });
      updateShopInCache(updated);
      setActiveShop(updated);
      setShops((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch {
      setActiveShop(prevShop);
      setShops((prev) => prev.map((s) => (s.id === prevShop.id ? prevShop : s)));
    }
  };

  const handleToggleShopPause = async () => {
    if (!activeShop) return;
    const nextPaused = !activeShop.isPaused;
    let msg = activeShop.pauseMessage || '';
    if (nextPaused) {
      const entered = window.prompt(
        'Optional pause message for customers:',
        msg || 'Temporarily paused. Back in 10 minutes.',
      );
      if (entered === null) return;
      msg = entered;
    }
    const prevShop = activeShop;
    const optimistic = { ...activeShop, isPaused: nextPaused, pauseMessage: msg };
    setActiveShop(optimistic);
    setShops((prev) => prev.map((s) => (s.id === optimistic.id ? optimistic : s)));
    try {
      const updated = await apiFetch<Shop>(`/shops/${activeShop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPaused: nextPaused, pauseMessage: msg }),
      });
      updateShopInCache(updated);
      setActiveShop(updated);
      setShops((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch {
      setActiveShop(prevShop);
      setShops((prev) => prev.map((s) => (s.id === prevShop.id ? prevShop : s)));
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
      updateShopInCache(created);
      setShops((prev) => [created, ...prev]);
      setActiveShop(created);
      localStorage.setItem('smartprint_active_shop_id', created.id);
      setShowCreateShop(false);
      await loadQueue(created.id, 'active', 1);
    } catch (err) {
      setSlugError(err instanceof Error ? err.message : 'Failed to create shop');
    }
  };

  const updateOrderStatus = async (
    order: OrderItem,
    status: string,
    reason?: string,
  ) => {
    if (!activeShop) return;
    setOpenMenuOrderId(null);
    const prevOrders = orders;
    setOrders((curr) =>
      curr.map((o) =>
        o.id === order.id
          ? { ...o, orderStatus: status, ...(reason ? { holdReason: reason } : {}) }
          : o,
      ),
    );
    showUndoToast(order, status);
    try {
      await apiFetch(`/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          ...(reason ? { holdReason: reason } : {}),
        }),
      });
      await loadQueue(activeShop.id, queueView, page);
    } catch {
      setOrders(prevOrders);
    }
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
    setPrintAssistantOrder(order);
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

    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const safeTitle = escapeHtml(doc.originalFilename);
    const safePageRange = escapeHtml(
      doc.pageRange || `All (${doc.pageCount})`,
    );

    const html = `<!doctype html>
<html>
<head>
  <title>Print: ${safeTitle}</title>
  <style>
    @page { size: ${paper} ${orient}; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; }
    .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; background: #0f172a; color: #fff; font-size: 13px; }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; }
    .badge { background: #1e293b; border: 1px solid #334155; padding: 4px 10px; border-radius: 9999px; font-weight: 600; }
    .btn { background: #4f46e5; color: #fff; border: none; padding: 8px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .content { width: 100%; height: calc(100vh - 54px); display: flex; justify-content: center; align-items: center; }
    iframe { width: 100%; height: 100%; border: none; background: #fff; }
    img { max-width: 100%; max-height: 100%; object-fit: contain; }
    @media print { .no-print { display: none !important; } body { background: #fff; } .content { height: 100vh; } }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div class="badges">
      <span class="badge">Copies: ${doc.copies}</span>
      <span class="badge">${colourLabel}</span>
      <span class="badge">${duplexLabel}</span>
      <span class="badge">${paper} • ${orient}</span>
      <span class="badge">Pages: ${safePageRange}</span>
    </div>
    <button class="btn" onclick="triggerPrint()">Open Print Dialog</button>
  </div>
  <div class="content">
    ${isPdf ? `<iframe id="pdfFrame" src="${blobUrl}"></iframe>` : `<img id="imgDoc" src="${blobUrl}" />`}
  </div>
  <script>
    function triggerPrint() {
      var frame = document.getElementById('pdfFrame');
      if (frame && frame.contentWindow) {
        try { frame.contentWindow.focus(); frame.contentWindow.print(); return; } catch (e) {}
      }
      window.focus(); window.print();
    }
    window.addEventListener('load', function() { setTimeout(triggerPrint, 450); });
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  const handleOpenFileToPrint = async (doc: OrderDoc) => {
    setLoadingPrintDocId(doc.id);
    try {
      const signed = await apiFetch<{ url: string }>(`/documents/${doc.id}/signed-url`);
      const res = await fetch(`${API_URL}${signed.url}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      launchPrintWindow(doc, blobUrl);
    } finally {
      setLoadingPrintDocId(null);
    }
  };

  const handleRecordPrintJob = async (
    order: OrderItem,
    docId: string,
    printStatus: 'COMPLETED' | 'FAILED',
  ) => {
    if (!activeShop) return;
    const updated = await apiFetch<OrderItem>(`/orders/${order.id}/print-jobs`, {
      method: 'POST',
      body: JSON.stringify({ documentId: docId, printStatus }),
    });
    if (updated?.id) {
      setPrintAssistantOrder(updated);
    }
    await loadQueue(activeShop.id, queueView, page);
  };

  const openCollectModal = (order: OrderItem) => {
    const paidPaise = order.payments.reduce((s, p) => s + p.amountPaise, 0);
    const balancePaise = Math.max(0, order.totalAmountPaise - paidPaise);
    setCollectOrder(order);
    setPayAmount(paiseToRupees(balancePaise).toFixed(2));
    setPayMethod('CASH');
    setCashTendered('');
    setUpiQrDataUrl(null);
    setUpiVerified(false);
    setShowCorrectionForm(false);
  };

  const handleShowUpiQr = async () => {
    if (!collectOrder || !activeShop?.upiId) return;
    const amountPaise = rupeesToPaise(parseFloat(payAmount || '0'));
    if (amountPaise <= 0) return;
    const link = buildUpiDeepLink({
      upiId: activeShop.upiId,
      shopName: activeShop.name,
      amountPaise,
      ticketNumber: collectOrder.ticketNumber,
    });
    const QRCode = (await import('qrcode')).default;
    const qr = await QRCode.toDataURL(link, { width: 220, margin: 1 });
    setUpiQrDataUrl(qr);
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectOrder || !activeShop) return;
    if (payMethod === 'UPI' && !upiVerified) return;
    const updated = await apiFetch<OrderItem>(`/orders/${collectOrder.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountPaise: rupeesToPaise(parseFloat(payAmount)),
        paymentMethod: payMethod,
      }),
    });
    setCollectOrder(updated);
    const paidPaise = updated.payments.reduce((s, p) => s + p.amountPaise, 0);
    const balancePaise = Math.max(0, updated.totalAmountPaise - paidPaise);
    setPayAmount(paiseToRupees(balancePaise).toFixed(2));
    setUpiQrDataUrl(null);
    setUpiVerified(false);
    await loadQueue(activeShop.id, queueView, page);
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectOrder || !activeShop) return;
    const updated = await apiFetch<OrderItem>(
      `/orders/${collectOrder.id}/payments/correction`,
      {
        method: 'POST',
        body: JSON.stringify({
          entryType: corrType,
          amountPaise: rupeesToPaise(parseFloat(corrAmount)),
          paymentMethod: payMethod,
          reason: corrReason.trim(),
        }),
      },
    );
    setCollectOrder(updated);
    setShowCorrectionForm(false);
    setCorrAmount('');
    setCorrReason('');
    await loadQueue(activeShop.id, queueView, page);
  };

  const handleQuickSearch = async (q: string) => {
    if (!activeShop) return;
    if (!q.trim()) {
      setSearchResults(null);
      return;
    }
    const matches = await apiFetch<OrderItem[]>(
      `/orders/shop/${activeShop.id}/lookup?q=${encodeURIComponent(q.trim())}`,
    );
    setSearchResults(matches);
    return matches;
  };

  const handleWalkInUpload = async (files: FileList | null) => {
    if (!files || !activeShop) return;
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append('file', f);
      const res = await fetch(`${API_URL}/documents/upload/${activeShop.id}`, {
        method: 'POST',
        body: fd,
      });
      if (res.ok) {
        const doc = await res.json();
        setWalkInFileDocIds((prev) => [
          ...prev,
          { documentId: doc.id, filename: doc.originalFilename },
        ]);
      }
    }
  };

  const submitWalkInOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShop) return;
    await apiFetch('/orders/walk-in', {
      method: 'POST',
      body: JSON.stringify({
        shopId: activeShop.id,
        customerReference: walkInName.trim() || undefined,
        customerPhone: walkInPhone.trim() || undefined,
        items: walkInFileDocIds.map((d) => ({
          documentId: d.documentId,
          colourMode: 'BW',
          duplexMode: 'SINGLE_SIDED',
          paperSize: 'A4',
          orientation: 'PORTRAIT',
          copies: 1,
        })),
        manualItems: walkInLabel.trim()
          ? [
              {
                label: walkInLabel.trim(),
                quantity: Math.max(1, parseInt(walkInQty || '1', 10)),
                unitPricePaise: rupeesToPaise(parseFloat(walkInPrice || '0')),
                reason: walkInReason.trim() || 'Walk-in service',
              },
            ]
          : undefined,
      }),
    });
    setShowWalkIn(false);
    setWalkInName('');
    setWalkInPhone('');
    setWalkInFileDocIds([]);
    await loadQueue(activeShop.id, queueView, 1);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[#786B5D]">
        Loading dashboard...
      </div>
    );
  }

  const nextEligibleId =
    queueView === 'active'
      ? orders.find((o) => ['SUBMITTED', 'WAITING_IN_QUEUE'].includes(o.orderStatus))?.id
      : undefined;

  const isShopOwner = Boolean(activeShop && currentUserId === activeShop.ownerId);
  const isSubscriptionActive =
    !activeShop ||
    (activeShop.subscriptionStatus === 'ACTIVE' &&
      (!activeShop.subscriptionPeriodEnd ||
        new Date(activeShop.subscriptionPeriodEnd).getTime() > Date.now()));
  const handleActivateSubscription = async () => {
    if (!activeShop) return;
    setBillingError(null);
    setBillingLoading(true);
    try {
      const updated = await startShopSubscriptionCheckout<Shop>(activeShop.id);
      setActiveShop(updated);
      setShops((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setBillingError(
        err instanceof Error ? err.message : 'Subscription checkout failed',
      );
    } finally {
      setBillingLoading(false);
    }
  };
  const emptyState = EMPTY_STATE_BY_VIEW[queueView];

  // D1: Onboarding checklist progress
  const onboardingSteps = activeShop
    ? [
        { label: 'Shop details & address', done: Boolean(activeShop.address), href: '/dashboard/settings' },
        { label: 'Review print pricing', done: Boolean(activeShop.pricingConfig), href: '/dashboard/pricing' },
        { label: 'Add UPI ID (optional)', done: Boolean(activeShop.upiId), href: '/dashboard/settings' },
        { label: 'Print QR poster', done: counts.all > 0, href: '/dashboard/qr' },
        { label: 'Receive first / test order', done: counts.all > 0, href: `/shop/${activeShop.slug}` },
      ]
    : [];
  const onboardingDoneCount = onboardingSteps.filter((s) => s.done).length;

  return (
    <div className="min-h-screen bg-[#F3ECE0]">
      {/* Top Bar (B8, B10, B11) */}
      <header className="border-b border-[#D9C3A5] bg-[#FAF6EE]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <img
              src="/smartprint-icon.jpg"
              alt="SmartPrint"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] object-contain p-0.5"
            />
            <div>
              {shops.length > 1 && activeShop ? (
                <select
                  aria-label="Switch shop"
                  value={activeShop.id}
                  onChange={(e) => handleSwitchShop(e.target.value)}
                  className="rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1 text-sm font-bold text-[#171412]"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <h1 className="text-base font-bold text-[#171412]">
                  {activeShop ? activeShop.name : 'SmartPrint Dashboard'}
                </h1>
              )}
              <div className="mt-0.5 flex items-center gap-2 text-xs">
                {activeShop && (
                  <Link
                    href={`/shop/${activeShop.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 text-[#F26A1B] hover:underline"
                  >
                    /shop/{activeShop.slug} <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    socketConnected ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      socketConnected ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  {socketConnected ? 'Live' : 'Reconnecting'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeShop && (
              <>
                <button
                  type="button"
                  disabled={!isSubscriptionActive}
                  onClick={handleToggleShopOpen}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                    activeShop.isOpen !== false
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {activeShop.isOpen !== false ? 'Shop Open' : 'Shop Closed'}
                </button>
                <button
                  type="button"
                  disabled={!isSubscriptionActive}
                  onClick={handleToggleShopPause}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold border disabled:opacity-50 ${
                    activeShop.isPaused
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-[#FAF6EE] text-[#4D443B] border-[#D9C3A5]'
                  }`}
                >
                  {activeShop.isPaused ? 'Paused (Resume)' : 'Pause Orders'}
                </button>
                <button
                  type="button"
                  disabled={!isSubscriptionActive}
                  onClick={() => setShowWalkIn(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F26A1B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#D8580E] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> New walk-in order
                </button>
                <Link
                  href="/dashboard/summary"
                  onMouseEnter={() => prefetchApi(`/orders/shop/${activeShop.id}/summary`)}
                  onFocus={() => prefetchApi(`/orders/shop/${activeShop.id}/summary`)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  <BarChart3 className="h-3.5 w-3.5" /> Summary
                </Link>
                <Link
                  href="/dashboard/pricing"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  Pricing
                </Link>
                <Link
                  href="/dashboard/qr"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  <QrCode className="h-3.5 w-3.5" /> QR
                </Link>
                <Link
                  href="/dashboard/settings"
                  onMouseEnter={() => {
                    prefetchApi(`/shops/${activeShop.id}/staff`);
                    prefetchApi('/referrals/me');
                  }}
                  onFocus={() => {
                    prefetchApi(`/shops/${activeShop.id}/staff`);
                    prefetchApi('/referrals/me');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  <Settings className="h-3.5 w-3.5" /> Settings
                </Link>
              </>
            )}

            <button
              type="button"
              aria-label="Toggle sound alerts"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                try {
                  localStorage.setItem('smartprint_sound', next ? 'on' : 'off');
                } catch {
                  // ignore
                }
              }}
              className="rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] p-1.5 text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              aria-label="Enable browser notifications"
              onClick={() => {
                if (typeof Notification !== 'undefined') Notification.requestPermission();
              }}
              className="rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] p-1.5 text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setAuthToken(null);
                router.push('/login');
              }}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 space-y-5">
        {/* Razorpay ₹99/month Subscription Paywall */}
        {activeShop && !isSubscriptionActive && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-base font-bold text-amber-950">
                  Activate {activeShop.name} — ₹99/month
                </p>
                <p className="mt-1 text-sm text-amber-900">
                  Your shop subscription is{' '}
                  <strong>{activeShop.subscriptionStatus || 'INACTIVE'}</strong>.
                  Customer QR orders and dashboard actions are locked until you
                  activate the ₹99/month plan via Razorpay.{' '}
                  <Link
                    href="/dashboard/settings#referrals"
                    className="font-semibold underline hover:text-amber-950"
                  >
                    Or refer shopkeepers to earn 1 month free →
                  </Link>
                </p>
                {billingError && (
                  <p className="mt-2 text-xs font-medium text-red-700">
                    {billingError}
                  </p>
                )}
              </div>
              {isShopOwner ? (
                <button
                  type="button"
                  disabled={billingLoading}
                  onClick={handleActivateSubscription}
                  className="min-h-[44px] rounded-xl bg-[#F26A1B] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#D8580E] disabled:opacity-50"
                >
                  {billingLoading ? 'Opening Razorpay...' : 'Pay ₹99/month & Activate'}
                </button>
              ) : (
                <span className="rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900">
                  Ask the shop owner to activate billing
                </span>
              )}
            </div>
          </div>
        )}

        {/* D1: First-login Onboarding Checklist */}
        {activeShop && !onboardingDismissed && onboardingDoneCount < onboardingSteps.length && (
          <div className="rounded-2xl border border-[#F26A1B]/35 bg-[#FCE8DA]/55 p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-[#171412]">
                Shop Setup Checklist ({onboardingDoneCount}/{onboardingSteps.length})
              </p>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  localStorage.setItem('smartprint_onboarding_dismissed', '1');
                }}
                className="text-xs font-medium text-[#D8580E] hover:underline"
              >
                Dismiss
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {onboardingSteps.map((st) => (
                <Link
                  key={st.label}
                  href={st.href}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                    st.done
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-[#F26A1B]/35 bg-[#FAF6EE] text-[#B84707] hover:bg-[#FCE8DA]/70'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {st.label}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* B7: Global Quick Find & QR Scan */}
        {activeShop && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const matches = await handleQuickSearch(searchQuery);
              if (matches && matches.length === 1) {
                openCollectModal(matches[0]);
              }
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#786B5D]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setSearchResults(null);
                }}
                placeholder='Quick find by ticket #, name, or phone (press "/")'
                className="w-full rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] py-2 pl-9 pr-3 text-sm focus:border-[#F26A1B] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#171412] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2E2823]"
            >
              Find
            </button>
            <button
              type="button"
              onClick={() => setShowQrScanner(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3.5 py-2 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              <ScanLine className="h-4 w-4" /> Scan QR / Ticket
            </button>
            {searchResults && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults(null);
                }}
                className="text-xs font-medium text-[#F26A1B] hover:underline"
              >
                Clear ({searchResults.length} found)
              </button>
            )}
          </form>
        )}

        {/* Search Results Dropdown */}
        {searchResults && (
          <div className="rounded-xl border border-[#F26A1B]/35 bg-[#FAF6EE] p-4 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#786B5D]">
              Quick Find Results ({searchResults.length})
            </h3>
            {searchResults.length === 0 ? (
              <p className="mt-2 text-sm text-[#786B5D]">No matching orders found.</p>
            ) : (
              <div className="mt-2 divide-y divide-[#E9DEC9]">
                {searchResults.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between py-2 text-sm"
                  >
                    <div>
                      <strong>#{m.ticketNumber}</strong> • {m.customerReference} •{' '}
                      <span className="text-xs text-[#786B5D]">{m.orderStatus}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openCollectModal(m)}
                      className="rounded-xl bg-[#F26A1B] px-3 py-1 text-xs font-semibold text-white hover:bg-[#D8580E]"
                    >
                      Open Collect &amp; Pay
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Compact 4-Metric Overview Strip */}
        {stats && (
          <div className="grid grid-cols-2 divide-y divide-[#E9DEC9] overflow-hidden rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] shadow-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <button
              type="button"
              onClick={() => switchView('active')}
              className={`p-4 text-left transition hover:bg-[#F3ECE0]/70 ${
                queueView === 'active' ? 'bg-[#FCE8DA]/45' : ''
              }`}
            >
              <p className="text-xs font-medium text-[#786B5D]">Active Queue</p>
              <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#171412]">
                {stats.pendingOrders + stats.printingOrders}
                {stats.printingOrders > 0 && (
                  <span className="ml-2 text-xs font-semibold text-[#F26A1B]">
                    ({stats.printingOrders} printing)
                  </span>
                )}
              </p>
            </button>
            <button
              type="button"
              onClick={() => switchView('ready')}
              className={`p-4 text-left transition hover:bg-[#F3ECE0]/70 ${
                queueView === 'ready' ? 'bg-[#FCE8DA]/45' : ''
              }`}
            >
              <p className="text-xs font-medium text-[#786B5D]">Ready for Pickup</p>
              <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#171412]">
                {stats.readyForCollection}
              </p>
            </button>
            <button
              type="button"
              onClick={() => switchView('unpaid')}
              className={`p-4 text-left transition hover:bg-[#F3ECE0]/70 ${
                queueView === 'unpaid' ? 'bg-[#FCE8DA]/45' : ''
              }`}
            >
              <p className="text-xs font-medium text-[#786B5D]">Unpaid Counter</p>
              <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#171412]">
                {stats.unpaidOrders}
              </p>
            </button>
            <Link
              href="/dashboard/summary"
              className="block p-4 text-left transition hover:bg-[#F3ECE0]/70"
            >
              <p className="text-xs font-medium text-[#786B5D]">Collected Today</p>
              <p className="font-mono-num mt-1 text-2xl font-extrabold text-[#171412]">
                ₹{paiseToRupees(stats.totalCollectedTodayPaise).toFixed(0)}
                <span className="ml-2 text-xs font-medium text-[#786B5D]">
                  · {stats.ordersToday} orders
                </span>
              </p>
            </Link>
          </div>
        )}

        {/* Print Queue */}
        <section className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] shadow-xs">
          <div className="border-b border-[#D9C3A5] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#171412]">
                Print Queue
              </h2>
              <p className="text-xs text-[#786B5D]">
                Orders in arrival order. Completed and collected jobs move to history tabs.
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
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                    queueView === key
                      ? 'bg-[#F26A1B] text-white'
                      : 'bg-[#E9DEC9] text-[#4D443B] hover:bg-[#D9C3A5]'
                  }`}
                >
                  {label} ({counts[key] ?? 0})
                </button>
              ))}
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-semibold text-[#171412]">{emptyState.title}</p>
              <p className="mt-1 text-xs text-[#786B5D]">{emptyState.subtitle}</p>
            </div>
          ) : (
            <div className="divide-y divide-[#D9C3A5]">
              {orders.map((order, idx) => {
                const paidPaise = order.payments.reduce((s, p) => s + p.amountPaise, 0);
                const balancePaise = Math.max(0, order.totalAmountPaise - paidPaise);
                const isNext = order.id === nextEligibleId;
                const isHighlighted = highlightedIds.has(order.id);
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
                const waitLabel =
                  waitMinutes >= 1440
                    ? `${Math.floor(waitMinutes / 1440)}d ago`
                    : waitMinutes >= 60
                      ? `${Math.floor(waitMinutes / 60)}h ${waitMinutes % 60}m`
                      : `${waitMinutes}m`;
                const waitBadgeClass =
                  waitMinutes >= WAIT_TIME_THRESHOLDS.RED_MINUTES
                    ? 'bg-red-100 text-red-800'
                    : waitMinutes >= WAIT_TIME_THRESHOLDS.AMBER_MINUTES
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-[#E9DEC9] text-[#4D443B]';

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
                    onClick: async () => {
                      setPrintAssistantOrder({ ...order, orderStatus: 'PRINTING' });
                      await updateOrderStatus(order, 'PRINTING');
                    },
                    className: 'bg-[#F26A1B] text-white hover:bg-[#D8580E]',
                  };
                } else if (
                  order.orderStatus === 'ON_HOLD' &&
                  allowedNext.includes('WAITING_IN_QUEUE')
                ) {
                  primaryAction = {
                    label: 'Resume',
                    onClick: () => updateOrderStatus(order, 'WAITING_IN_QUEUE'),
                    className: 'bg-[#F26A1B] text-white hover:bg-[#D8580E]',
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
                    onClick: () => openCollectModal(order),
                    className: 'bg-[#171412] text-[#FAF6EE] hover:bg-[#2E2823]',
                  };
                }

                return (
                  <div
                    key={order.id}
                    data-testid={`order-card-${order.ticketNumber}`}
                    className={`transition ${
                      isHighlighted
                        ? 'bg-emerald-50/70 border-l-4 border-l-emerald-500 p-5'
                        : isNext
                          ? 'bg-[#FCE8DA]/45 border-l-4 border-l-[#F26A1B] p-6'
                          : 'p-5'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`font-extrabold text-[#171412] ${
                              isNext ? 'text-3xl' : 'text-2xl'
                            }`}
                          >
                            #{order.ticketNumber}
                          </span>
                          <span className="rounded bg-[#E9DEC9] px-2 py-0.5 text-xs font-mono text-[#4D443B]">
                            {order.orderCode}
                          </span>
                          <span className="rounded-full bg-[#FCE8DA] px-2.5 py-0.5 text-xs font-semibold text-[#B84707]">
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
                          {!isTerminal && order.orderStatus !== 'READY_FOR_COLLECTION' && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${waitBadgeClass}`}
                            >
                              <Clock className="h-3 w-3" /> {waitLabel}
                            </span>
                          )}
                          {isNext && (
                            <span className="rounded-full bg-[#F26A1B] px-2.5 py-0.5 text-[11px] font-bold text-white">
                              NEXT UP
                            </span>
                          )}
                        </div>

                        <p className="text-sm text-[#4D443B]">
                          <strong className="font-semibold text-[#171412]">
                            {order.customerReference}
                          </strong>
                          {order.customerPhone && (
                            <span className="text-[#786B5D]"> ({order.customerPhone})</span>
                          )}{' '}
                          • ₹{paiseToRupees(order.totalAmountPaise).toFixed(2)} total
                          {balancePaise > 0 && (
                            <span className="font-medium text-amber-700">
                              {' '}
                              (₹{paiseToRupees(balancePaise).toFixed(2)} due)
                            </span>
                          )}
                        </p>

                        {order.notes && (
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
                            <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>Customer note: {order.notes}</span>
                          </div>
                        )}
                      </div>

                      {!isTerminal && (
                        <div className="relative flex items-center gap-2">
                          {primaryAction && (
                            <button
                              type="button"
                              onClick={primaryAction.onClick}
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm ${primaryAction.className}`}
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
                                onClick={() => openCollectModal(order)}
                                className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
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
                            className="rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] p-2 text-[#4D443B] hover:bg-[#E9DEC9]"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>

                          {openMenuOrderId === order.id && (
                            <div className="absolute right-0 top-10 z-30 w-48 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] py-1.5 shadow-lg text-xs">
                              {allowedNext.includes('ON_HOLD') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuOrderId(null);
                                    setHoldOrder(order);
                                    setHoldReason(order.holdReason || '');
                                  }}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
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
                                    className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                                  >
                                    Resume to queue
                                  </button>
                                )}
                              {queueView === 'active' && idx < orders.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleSkipOrder(order.id)}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                                >
                                  Skip behind next
                                </button>
                              )}
                              {queueView === 'active' && idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleReorderOrder(order.id, 'UP')}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                                >
                                  Move up in queue
                                </button>
                              )}
                              {queueView === 'active' && idx < orders.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleReorderOrder(order.id, 'DOWN')}
                                  className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                                >
                                  Move down in queue
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleReprintOrder(order)}
                                className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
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
                                  className="block w-full px-3.5 py-2 text-left font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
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

                    {/* Documents & Manual Items */}
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {order.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 py-2.5 text-xs"
                        >
                          <div className="space-y-1">
                            <p className="font-semibold text-[#171412]">
                              {doc.originalFilename}{' '}
                              <span className="font-normal text-[#786B5D]">
                                ({doc.pageCount}p)
                              </span>
                            </p>
                            <div className="flex flex-wrap gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.colourMode === 'COLOUR'
                                    ? 'bg-fuchsia-100 text-fuchsia-800'
                                    : 'bg-[#E9DEC9] text-[#4D443B]'
                                }`}
                              >
                                {doc.colourMode}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  doc.duplexMode === 'DOUBLE_SIDED'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-[#E9DEC9] text-[#4D443B]'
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
                                    : 'bg-[#E9DEC9] text-[#4D443B]'
                                }`}
                              >
                                {doc.paperSize}
                              </span>
                              <span className="rounded bg-[#FCE8DA]/70 px-1.5 py-0.5 font-semibold text-[#D8580E]">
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
                              className="inline-flex items-center gap-1 rounded border border-[#D9C3A5] px-2 py-1 font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                            >
                              <Eye className="h-3.5 w-3.5" /> Preview
                            </button>
                            {!isTerminal && (
                              <button
                                type="button"
                                disabled={loadingPrintDocId === doc.id}
                                onClick={() => setPrintAssistantOrder(order)}
                                className="inline-flex items-center gap-1 rounded bg-[#F26A1B] px-2.5 py-1 font-semibold text-white hover:bg-[#D8580E] disabled:opacity-50"
                              >
                                <Printer className="h-3.5 w-3.5" /> Print
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      {order.manualItems?.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-[#171412]">
                            {m.label} × {m.quantity}
                          </span>
                          <span className="font-semibold text-[#171412]">
                            ₹{paiseToRupees(m.totalPricePaise).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(queueView === 'completed' || queueView === 'all') &&
            pagination.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#D9C3A5] px-5 py-3 text-xs text-[#4D443B]">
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
                    className="rounded border border-[#D9C3A5] px-2.5 py-1 disabled:opacity-40"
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
                    className="rounded border border-[#D9C3A5] px-2.5 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
        </section>
      </main>

      {/* B4: Print Assistant Side Panel (manual printing only) */}
      {printAssistantOrder && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-[#D9C3A5] bg-[#FAF6EE] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#D9C3A5] px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-[#171412]">
                Print Assistant — Ticket #{printAssistantOrder.ticketNumber}
              </h2>
              <p className="text-xs text-[#786B5D]">
                {printAssistantOrder.customerReference} • Verify settings before printing
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPrintAssistantOrder(null)}
              className="rounded-xl p-1.5 text-[#786B5D] hover:bg-[#E9DEC9]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {printAssistantOrder.documents.map((doc) => (
              <div
                key={doc.id}
                className="rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#171412] break-all">
                    {doc.originalFilename}
                  </p>
                  {printAssistantOrder.printJobs?.some(
                    (pj) => pj.documentId === doc.id && pj.printStatus === 'COMPLETED',
                  ) && (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Printed ✓
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded bg-[#FAF6EE] p-2 border border-[#D9C3A5]">
                    <span className="text-[#786B5D] block">Copies</span>
                    <strong className="text-base text-[#171412]">{doc.copies}</strong>
                  </div>
                  <div className="rounded bg-[#FAF6EE] p-2 border border-[#D9C3A5]">
                    <span className="text-[#786B5D] block">Colour</span>
                    <strong className="text-base text-[#171412]">{doc.colourMode}</strong>
                  </div>
                  <div className="rounded bg-[#FAF6EE] p-2 border border-[#D9C3A5]">
                    <span className="text-[#786B5D] block">Sides</span>
                    <strong className="text-[#171412]">
                      {doc.duplexMode === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided'}
                    </strong>
                  </div>
                  <div className="rounded bg-[#FAF6EE] p-2 border border-[#D9C3A5]">
                    <span className="text-[#786B5D] block">Paper &amp; Pages</span>
                    <strong className="text-[#171412]">
                      {doc.paperSize} • {doc.pageRange || `All (${doc.pageCount}p)`}
                    </strong>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loadingPrintDocId === doc.id}
                    onClick={() => handleOpenFileToPrint(doc)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F26A1B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#D8580E]"
                  >
                    <Printer className="h-4 w-4" /> Open file to print
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRecordPrintJob(printAssistantOrder, doc.id, 'COMPLETED')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Printed OK
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRecordPrintJob(printAssistantOrder, doc.id, 'FAILED')}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-[#FAF6EE] px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" /> Problem
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-[#D9C3A5] p-4 flex justify-between gap-2">
            {printAssistantOrder.orderStatus === 'PRINTING' && (
              <button
                type="button"
                onClick={async () => {
                  await updateOrderStatus(printAssistantOrder, 'READY_FOR_COLLECTION');
                  setPrintAssistantOrder(null);
                }}
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Mark Order Ready for Collection
              </button>
            )}
            <button
              type="button"
              onClick={() => setPrintAssistantOrder(null)}
              className="rounded-xl border border-[#D9C3A5] px-4 py-2.5 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* B5 + B6: Collect & Pay Modal (with UPI QR + Cash Change + Append-Only Void/Refund) */}
      {collectOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#171412]">
                  Collect &amp; Pay — Ticket #{collectOrder.ticketNumber}
                </h2>
                <p className="text-xs text-[#786B5D]">
                  {collectOrder.customerReference} • {collectOrder.orderCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectOrder(null)}
                className="rounded-xl p-1 text-[#786B5D] hover:bg-[#E9DEC9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Balance Summary */}
            {(() => {
              const paidPaise = collectOrder.payments.reduce((s, p) => s + p.amountPaise, 0);
              const balPaise = Math.max(0, collectOrder.totalAmountPaise - paidPaise);
              const balRupees = paiseToRupees(balPaise);
              const tenderedNum = parseFloat(cashTendered || '0');
              const change = tenderedNum > 0 ? Math.max(0, tenderedNum - parseFloat(payAmount || '0')) : 0;

              return (
                <>
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#F3ECE0] p-3 text-center text-xs">
                    <div>
                      <span className="text-[#786B5D] block">Total</span>
                      <strong className="text-sm text-[#171412]">
                        ₹{paiseToRupees(collectOrder.totalAmountPaise).toFixed(2)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#786B5D] block">Paid</span>
                      <strong className="text-sm text-emerald-700">
                        ₹{paiseToRupees(paidPaise).toFixed(2)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#786B5D] block">Balance</span>
                      <strong className="text-sm text-amber-700">
                        ₹{balRupees.toFixed(2)}
                      </strong>
                    </div>
                  </div>

                  {balPaise > 0 && (
                    <form onSubmit={submitPayment} className="space-y-3 border-t border-[#E9DEC9] pt-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPayAmount(balRupees.toFixed(2))}
                          className="rounded-full border border-[#D9C3A5] bg-[#F3ECE0] px-2.5 py-1 text-xs font-medium hover:bg-[#E9DEC9]"
                        >
                          Exact ₹{balRupees.toFixed(2)}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPayAmount((Math.ceil(balRupees / 10) * 10).toFixed(2))
                          }
                          className="rounded-full border border-[#D9C3A5] bg-[#F3ECE0] px-2.5 py-1 text-xs font-medium hover:bg-[#E9DEC9]"
                        >
                          Round ₹{Math.ceil(balRupees / 10) * 10}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#4D443B]">
                            Amount (₹)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#4D443B]">
                            Method
                          </label>
                          <select
                            value={payMethod}
                            onChange={(e) => {
                              setPayMethod(e.target.value as 'CASH' | 'UPI' | 'OTHER');
                              setUpiQrDataUrl(null);
                              setUpiVerified(false);
                            }}
                            className="mt-1 w-full rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-3 py-2 text-sm"
                          >
                            <option value="CASH">Cash</option>
                            <option value="UPI">UPI</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>

                      {payMethod === 'CASH' && (
                        <div className="flex items-center justify-between rounded-xl bg-[#F3ECE0] px-3 py-2 text-xs">
                          <label className="flex items-center gap-2 text-[#4D443B]">
                            Cash tendered ₹
                            <input
                              type="number"
                              value={cashTendered}
                              onChange={(e) => setCashTendered(e.target.value)}
                              className="w-20 rounded border border-[#D9C3A5] bg-[#FAF6EE] px-2 py-1 text-xs"
                            />
                          </label>
                          <span className="font-bold text-[#171412]">
                            Change: ₹{change.toFixed(2)}
                          </span>
                        </div>
                      )}

                      {payMethod === 'UPI' && (
                        <div className="rounded-xl border border-[#F26A1B]/35 bg-[#FCE8DA]/70/50 p-3 space-y-2 text-xs">
                          {activeShop?.upiId ? (
                            <>
                              <button
                                type="button"
                                onClick={handleShowUpiQr}
                                className="rounded-xl bg-[#F26A1B] px-3 py-1.5 font-semibold text-white hover:bg-[#D8580E]"
                              >
                                Show UPI QR for ₹{payAmount}
                              </button>
                              {upiQrDataUrl && (
                                <img
                                  src={upiQrDataUrl}
                                  alt="Counter UPI QR"
                                  className="mx-auto h-40 w-40 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] p-1"
                                />
                              )}
                            </>
                          ) : (
                            <p className="text-amber-700">
                              Add your UPI ID in Settings to generate counter UPI QRs.
                            </p>
                          )}
                          <label className="flex items-center gap-2 font-semibold text-[#171412]">
                            <input
                              type="checkbox"
                              checked={upiVerified}
                              onChange={(e) => setUpiVerified(e.target.checked)}
                            />
                            I verified this in my UPI app
                          </label>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={payMethod === 'UPI' && !upiVerified}
                        className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Confirm Payment
                      </button>
                    </form>
                  )}

                  {/* Append-only Void / Refund Correction */}
                  {paidPaise > 0 && (
                    <div className="border-t border-[#E9DEC9] pt-3">
                      <button
                        type="button"
                        onClick={() => setShowCorrectionForm((v) => !v)}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        {showCorrectionForm ? 'Hide correction' : 'Void / Refund a payment...'}
                      </button>
                      {showCorrectionForm && (
                        <form onSubmit={submitCorrection} className="mt-2 space-y-2 rounded-xl bg-red-50 p-3 text-xs">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={corrType}
                              onChange={(e) => setCorrType(e.target.value as 'VOID' | 'REFUND')}
                              className="rounded border border-red-200 bg-[#FAF6EE] px-2 py-1.5"
                            >
                              <option value="VOID">Void</option>
                              <option value="REFUND">Refund</option>
                            </select>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              placeholder="Amount ₹"
                              value={corrAmount}
                              onChange={(e) => setCorrAmount(e.target.value)}
                              className="rounded border border-red-200 bg-[#FAF6EE] px-2 py-1.5"
                            />
                          </div>
                          <input
                            type="text"
                            required
                            placeholder="Reason for void/refund (required)"
                            value={corrReason}
                            onChange={(e) => setCorrReason(e.target.value)}
                            className="w-full rounded border border-red-200 bg-[#FAF6EE] px-2 py-1.5"
                          />
                          <button
                            type="submit"
                            className="rounded-xl bg-red-600 px-3 py-1.5 font-semibold text-white"
                          >
                            Record {corrType}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* Independent Collection Confirmation */}
                  <div className="flex justify-end gap-2 border-t border-[#E9DEC9] pt-3">
                    {collectOrder.orderStatus === 'READY_FOR_COLLECTION' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateOrderStatus(collectOrder, 'COLLECTED');
                          setCollectOrder(null);
                        }}
                        className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        Confirm Collection
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCollectOrder(null)}
                      className="rounded-xl border border-[#D9C3A5] px-4 py-2 text-xs font-medium text-[#4D443B]"
                    >
                      Close
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* B9: Walk-in Order Modal */}
      {showWalkIn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={submitWalkInOrder}
            className="w-full max-w-md rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-[#171412]">New Walk-in Order</h2>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Customer name"
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                className="rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={walkInPhone}
                onChange={(e) => setWalkInPhone(e.target.value)}
                className="rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Upload USB / Counter Files (Optional)
              </label>
              <input
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => handleWalkInUpload(e.target.files)}
                className="mt-1 w-full text-xs"
              />
              {walkInFileDocIds.length > 0 && (
                <p className="mt-1 text-xs text-emerald-700">
                  {walkInFileDocIds.length} file(s) attached
                </p>
              )}
            </div>

            <div className="rounded-xl bg-[#F3ECE0] p-3 space-y-2">
              <p className="text-xs font-semibold text-[#4D443B]">
                Manual Line Item (e.g. Lamination / Binding)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Item label"
                  value={walkInLabel}
                  onChange={(e) => setWalkInLabel(e.target.value)}
                  className="col-span-2 rounded border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Qty"
                  value={walkInQty}
                  onChange={(e) => setWalkInQty(e.target.value)}
                  className="rounded border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  placeholder="Unit price (₹)"
                  value={walkInPrice}
                  onChange={(e) => setWalkInPrice(e.target.value)}
                  className="rounded border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  placeholder="Reason / note"
                  value={walkInReason}
                  onChange={(e) => setWalkInReason(e.target.value)}
                  className="rounded border border-[#D9C3A5] bg-[#FAF6EE] px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWalkIn(false)}
                className="rounded-xl px-4 py-2 text-sm text-[#4D443B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#F26A1B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#D8580E]"
              >
                Add to Queue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* B7: Ticket / QR Scan Lookup Modal */}
      {showQrScanner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const matches = await handleQuickSearch(scanTicketInput);
              setShowQrScanner(false);
              setScanTicketInput('');
              if (matches && matches.length >= 1) {
                openCollectModal(matches[0]);
              }
            }}
            className="w-full max-w-sm rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-[#171412]">
              Scan Collection QR / Enter Ticket
            </h2>
            <p className="text-xs text-[#786B5D]">
              Scan with a handheld/camera scanner or type the ticket number or Order ID.
            </p>
            <input
              type="text"
              autoFocus
              required
              value={scanTicketInput}
              onChange={(e) => setScanTicketInput(e.target.value)}
              placeholder="e.g. 12 or SP-JKSP-0012"
              className="w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowQrScanner(false)}
                className="rounded-xl px-4 py-2 text-sm text-[#4D443B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#F26A1B] px-4 py-2 text-sm font-semibold text-white"
              >
                Open Order
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 10-second Undo Toast (non-financial status changes only) */}
      {undoToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl bg-[#171412] px-4 py-3 text-sm text-white shadow-xl"
        >
          <span>
            Ticket #{undoToast.ticketNumber} moved to{' '}
            <strong>{undoToast.newStatus.replace(/_/g, ' ')}</strong>
          </span>
          <button
            type="button"
            onClick={handleRevertStatus}
            className="inline-flex items-center gap-1 rounded-xl bg-[#F26A1B] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#F26A1B]"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="text-xs text-[#786B5D] hover:text-white"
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
            className="w-full max-w-md rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-[#171412]">Register Your Print Shop</h2>
            {slugError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                {slugError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">Shop Name</label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => {
                  setShopName(e.target.value);
                  if (!shopSlug) setShopSlug(suggestShopSlug(e.target.value));
                }}
                placeholder="e.g. Campus Print Hub"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Unique URL Slug
              </label>
              <input
                type="text"
                required
                value={shopSlug}
                onChange={(e) => setShopSlug(e.target.value)}
                placeholder="e.g. campus-prints"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Address (Optional)
              </label>
              <input
                type="text"
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                placeholder="Near Main Gate"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              {shops.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateShop(false)}
                  className="rounded-xl px-4 py-2 text-sm text-[#4D443B] hover:bg-[#E9DEC9]"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="rounded-xl bg-[#F26A1B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#D8580E]"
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
            className="w-full max-w-sm rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-[#171412]">
              Hold Order #{holdOrder.ticketNumber}
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Reason (shown to customer)
              </label>
              <input
                type="text"
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                placeholder="e.g. Waiting for A3 paper refill"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHoldOrder(null)}
                className="rounded-xl px-4 py-2 text-sm text-[#4D443B] hover:bg-[#E9DEC9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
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
            className="w-full max-w-sm rounded-2xl bg-[#FAF6EE] p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-[#171412]">
              Adjust Price (#{adjustOrder.ticketNumber})
            </h2>
            {adjustError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                {adjustError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Adjustment Amount in ₹ (use negative for discount)
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={adjustRupees}
                onChange={(e) => setAdjustRupees(e.target.value)}
                placeholder="e.g. 15 or -5"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4D443B]">
                Reason (visible to customer)
              </label>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Spiral binding"
                className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustOrder(null)}
                className="rounded-xl px-4 py-2 text-sm text-[#4D443B] hover:bg-[#E9DEC9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#F26A1B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#D8580E]"
              >
                Apply Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
