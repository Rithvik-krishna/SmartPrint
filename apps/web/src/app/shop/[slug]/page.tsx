'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  calculateDocumentPricePaise,
  calculateOrderTotalsPaise,
  ColourMode,
  countSelectedPages,
  DEFAULT_SHOP_PRICING,
  DuplexMode,
  Orientation,
  paiseToRupees,
  PaperSize,
  ShopAddon,
  ShopPricingConfig,
  STOREFRONT_I18N,
  SupportedLocale,
} from '@smartprint/shared';
import {
  FileText,
  Upload,
  Trash2,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  Phone,
  Camera,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  CopyCheck,
  RefreshCw,
  X,
} from 'lucide-react';
import { API_URL, apiFetch } from '@/lib/api';

interface PublicShop {
  id: string;
  name: string;
  slug: string;
  address?: string;
  contact?: string;
  operatingHours?: Record<string, string>;
  pricingConfig: ShopPricingConfig;
  supportedServices?: Record<string, boolean>;
  addonsConfig?: ShopAddon[];
  isOpen: boolean;
  isPaused: boolean;
  pauseMessage?: string | null;
  subscriptionActive?: boolean;
  pagesAhead: number;
  estimatedWaitMinutes: number;
}

interface UploadedDocItem {
  localId: string;
  documentId?: string;
  originalFilename: string;
  mimeType: string;
  pageCount: number;
  fileSize: number;
  thumbnailUrl?: string;
  localFile?: File;
  uploadStatus: 'uploading' | 'done' | 'error';
  uploadError?: string;
  colourMode: ColourMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  pageRange: string;
  showBreakdown?: boolean;
}

function validatePageRangeInput(range: string, totalPages: number): string | null {
  if (!range.trim() || range.trim().toLowerCase() === 'all') return null;
  const parts = range.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map((s) => parseInt(s.trim(), 10));
      if (Number.isNaN(a) || Number.isNaN(b) || a < 1 || b < a || a > totalPages) {
        return `Invalid range "${part}" (pages 1–${totalPages})`;
      }
    } else {
      const p = parseInt(part, 10);
      if (Number.isNaN(p) || p < 1 || p > totalPages) {
        return `Page "${part}" is outside 1–${totalPages}`;
      }
    }
  }
  return null;
}

async function compressImageIfOversized(file: File): Promise<{
  file: File;
  orientation: Orientation;
  previewUrl: string;
}> {
  const previewUrl = URL.createObjectURL(file);
  if (!file.type.startsWith('image/')) {
    return { file, orientation: 'PORTRAIT', previewUrl };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const orientation: Orientation =
        img.naturalWidth > img.naturalHeight ? 'LANDSCAPE' : 'PORTRAIT';
      const maxDim = 2480;
      if (img.naturalWidth <= maxDim && img.naturalHeight <= maxDim && file.size <= 3_000_000) {
        resolve({ file, orientation, previewUrl });
        return;
      }

      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ file, orientation, previewUrl });
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ file, orientation, previewUrl });
            return;
          }
          const compressed = new File(
            [blob],
            file.name.replace(/\.[^.]+$/, '.jpg'),
            { type: 'image/jpeg' },
          );
          resolve({ file: compressed, orientation, previewUrl });
        },
        'image/jpeg',
        0.88,
      );
    };
    img.onerror = () => resolve({ file, orientation: 'PORTRAIT', previewUrl });
    img.src = previewUrl;
  });
}

async function renderPdfThumbnails(
  file: File,
  maxPages = 1,
): Promise<{ thumbnails: string[]; firstOrientation: Orientation }> {
  try {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    const count = Math.min(pdf.numPages, maxPages);
    const thumbnails: string[] = [];
    let firstOrientation: Orientation = 'PORTRAIT';

    for (let i = 1; i <= count; i++) {
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 0.35 });
      if (i === 1 && vp.width > vp.height) {
        firstOrientation = 'LANDSCAPE';
      }
      const canvas = document.createElement('canvas');
      canvas.width = vp.width;
      canvas.height = vp.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        thumbnails.push(canvas.toDataURL('image/png'));
      }
    }
    return { thumbnails, firstOrientation };
  } catch {
    return { thumbnails: [], firstOrientation: 'PORTRAIT' };
  }
}

export default function CustomerShopPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [shop, setShop] = useState<PublicShop | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocale] = useState<SupportedLocale>('en');

  const [docs, setDocs] = useState<UploadedDocItem[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState(false);

  // Step: configure -> review
  const [step, setStep] = useState<'configure' | 'review'>('configure');
  const [submitting, setSubmitting] = useState(false);
  const [customerReference, setCustomerReference] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  // Full Preview & Page Range Picker Modal (C3)
  const [previewDocIndex, setPreviewDocIndex] = useState<number | null>(null);
  const [modalThumbs, setModalThumbs] = useState<string[]>([]);
  const [selectedPagesSet, setSelectedPagesSet] = useState<Set<number>>(new Set());

  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem('smartprint_locale') as SupportedLocale | null;
      if (savedLocale && STOREFRONT_I18N[savedLocale]) setLocale(savedLocale);
    } catch {
      // ignore
    }

    apiFetch<PublicShop>(`/shops/public/${slug}`)
      .then((data) => {
        setShop(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [slug]);

  const pricing = shop?.pricingConfig || DEFAULT_SHOP_PRICING;
  const services = shop?.supportedServices || {
    bw: true,
    colour: true,
    singleSided: true,
    doubleSided: true,
    a4: true,
    a3: true,
  };
  const t = STOREFRONT_I18N[locale];
  const shopBlocked = shop
    ? !shop.isOpen || shop.isPaused || shop.subscriptionActive === false
    : false;

  const getSavedDefaults = (): Pick<
    UploadedDocItem,
    'colourMode' | 'duplexMode' | 'paperSize'
  > => {
    try {
      const raw = localStorage.getItem('smartprint_last_settings');
      if (raw) {
        const p = JSON.parse(raw);
        return {
          colourMode:
            p.colourMode === 'COLOUR' && services.colour !== false ? 'COLOUR' : 'BW',
          duplexMode: p.duplexMode === 'DOUBLE_SIDED' ? 'DOUBLE_SIDED' : 'SINGLE_SIDED',
          paperSize: p.paperSize === 'A3' && services.a3 !== false ? 'A3' : 'A4',
        };
      }
    } catch {
      // ignore
    }
    return { colourMode: 'BW', duplexMode: 'SINGLE_SIDED', paperSize: 'A4' };
  };

  const persistSettings = (d: Partial<UploadedDocItem>) => {
    try {
      const cur = getSavedDefaults();
      localStorage.setItem(
        'smartprint_last_settings',
        JSON.stringify({
          colourMode: d.colourMode ?? cur.colourMode,
          duplexMode: d.duplexMode ?? cur.duplexMode,
          paperSize: d.paperSize ?? cur.paperSize,
        }),
      );
    } catch {
      // ignore
    }
  };

  const uploadSingleFile = async (localId: string, fileToUpload: File) => {
    if (!shop) return;
    try {
      const formData = new FormData();
      formData.append('file', fileToUpload);
      const res = await fetch(`${API_URL}/documents/upload/${shop.id}`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Failed to upload ${fileToUpload.name}`);
      }
      const uploaded = await res.json();
      setDocs((prev) =>
        prev.map((d) =>
          d.localId === localId
            ? {
                ...d,
                documentId: uploaded.id,
                pageCount: uploaded.pageCount,
                fileSize: uploaded.fileSize,
                uploadStatus: 'done',
                uploadError: undefined,
              }
            : d,
        ),
      );
    } catch (err) {
      setDocs((prev) =>
        prev.map((d) =>
          d.localId === localId
            ? {
                ...d,
                uploadStatus: 'error',
                uploadError: err instanceof Error ? err.message : 'Upload failed',
              }
            : d,
        ),
      );
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || !shop || shopBlocked) return;
    setError(null);
    const defaults = getSavedDefaults();

    for (const rawFile of Array.from(files)) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const { file: processedFile, orientation, previewUrl } =
        await compressImageIfOversized(rawFile);

      let thumb: string | undefined = rawFile.type.startsWith('image/')
        ? previewUrl
        : undefined;
      let detectedOrientation: Orientation = orientation;

      if (rawFile.type === 'application/pdf') {
        const pdfMeta = await renderPdfThumbnails(rawFile, 1);
        if (pdfMeta.thumbnails[0]) thumb = pdfMeta.thumbnails[0];
        detectedOrientation = pdfMeta.firstOrientation;
      }

      setDocs((prev) => [
        ...prev,
        {
          localId,
          originalFilename: processedFile.name,
          mimeType: processedFile.type,
          pageCount: 1,
          fileSize: processedFile.size,
          thumbnailUrl: thumb,
          localFile: processedFile,
          uploadStatus: 'uploading',
          colourMode: defaults.colourMode,
          duplexMode: defaults.duplexMode,
          paperSize: defaults.paperSize,
          orientation: detectedOrientation,
          copies: 1,
          pageRange: '',
        },
      ]);

      await uploadSingleFile(localId, processedFile);
    }
  };

  const updateDoc = (index: number, patch: Partial<UploadedDocItem>) => {
    persistSettings(patch);
    setDocs((prev) =>
      prev.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );
  };

  const applyPreset = (
    index: number,
    preset: 'BW_NOTES' | 'BW_DUPLEX' | 'COLOUR',
  ) => {
    if (preset === 'BW_NOTES') {
      updateDoc(index, { colourMode: 'BW', duplexMode: 'SINGLE_SIDED', paperSize: 'A4' });
    } else if (preset === 'BW_DUPLEX') {
      updateDoc(index, { colourMode: 'BW', duplexMode: 'DOUBLE_SIDED', paperSize: 'A4' });
    } else if (preset === 'COLOUR' && services.colour !== false) {
      updateDoc(index, { colourMode: 'COLOUR', duplexMode: 'SINGLE_SIDED', paperSize: 'A4' });
    }
  };

  const applyToAllDocuments = (sourceIndex: number) => {
    const src = docs[sourceIndex];
    if (!src) return;
    setDocs((prev) =>
      prev.map((d) => ({
        ...d,
        colourMode: src.colourMode,
        duplexMode: src.duplexMode,
        paperSize: src.paperSize,
        orientation: src.orientation,
        copies: src.copies,
      })),
    );
  };

  const moveDoc = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= docs.length) return;
    setDocs((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeDoc = (index: number) => {
    setDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const openFullPreview = async (index: number) => {
    const doc = docs[index];
    if (!doc) return;
    setPreviewDocIndex(index);
    setModalThumbs([]);
    const initialSet = new Set<number>();
    const total = doc.pageCount;
    for (let p = 1; p <= total; p++) initialSet.add(p);
    setSelectedPagesSet(initialSet);

    if (doc.mimeType === 'application/pdf' && doc.localFile) {
      const { thumbnails } = await renderPdfThumbnails(doc.localFile, Math.min(total, 20));
      setModalThumbs(thumbnails);
    } else if (doc.thumbnailUrl) {
      setModalThumbs([doc.thumbnailUrl]);
    }
  };

  const applyPickedPages = () => {
    if (previewDocIndex === null) return;
    const doc = docs[previewDocIndex];
    if (!doc) return;
    const sorted = Array.from(selectedPagesSet).sort((a, b) => a - b);
    if (sorted.length === 0 || sorted.length === doc.pageCount) {
      updateDoc(previewDocIndex, { pageRange: '' });
    } else {
      // Compress consecutive numbers into ranges like 1-3, 5
      const ranges: string[] = [];
      let start = sorted[0];
      let end = sorted[0];
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === end + 1) {
          end = sorted[i];
        } else {
          ranges.push(start === end ? `${start}` : `${start}-${end}`);
          start = sorted[i];
          end = sorted[i];
        }
      }
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      updateDoc(previewDocIndex, { pageRange: ranges.join(', ') });
    }
    setPreviewDocIndex(null);
  };

  // Price calculations (integer paise)
  const docCalcs = docs.map((doc) =>
    calculateDocumentPricePaise(doc, doc.pageCount, pricing),
  );
  const docsSubtotalPaise = docCalcs.reduce((s, c) => s + c.totalPricePaise, 0);
  const totalBilledPages = docCalcs.reduce(
    (s, c, idx) => s + c.selectedPages * Math.max(1, docs[idx].copies),
    0,
  );
  const addons = Array.isArray(shop?.addonsConfig) ? shop!.addonsConfig : [];
  const addonsPaise = selectedAddons.reduce((s, id) => {
    const found = addons.find((a) => a.id === id);
    return s + (found ? found.pricePaise : 0);
  }, 0);

  const orderTotals = calculateOrderTotalsPaise(
    docsSubtotalPaise,
    totalBilledPages,
    pricing,
    addonsPaise,
  );

  const readyDocs = docs.filter((d) => d.uploadStatus === 'done' && d.documentId);
  const hasUploading = docs.some((d) => d.uploadStatus === 'uploading');
  const hasRangeError = docs.some(
    (d) => validatePageRangeInput(d.pageRange, d.pageCount) !== null,
  );

  const handleSubmitOrder = async () => {
    if (!shop || readyDocs.length === 0 || !customerReference.trim()) return;
    setSubmitting(true);
    setError(null);

    try {
      const order = await apiFetch<{
        publicToken: string;
        ticketNumber: number;
      }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shopId: shop.id,
          customerReference: customerReference.trim(),
          customerPhone: customerPhone.trim() || undefined,
          notes: notes.trim().slice(0, 200) || undefined,
          idempotencyKey: idempotencyKeyRef.current,
          addonIds: selectedAddons,
          items: readyDocs.map((d) => ({
            documentId: d.documentId!,
            colourMode: d.colourMode,
            duplexMode: d.duplexMode,
            paperSize: d.paperSize,
            orientation: d.orientation,
            copies: d.copies,
            pageRange: d.pageRange.trim() || undefined,
          })),
        }),
      });

      if (typeof window !== 'undefined') {
        sessionStorage.setItem(`smartprint_just_submitted_${order.publicToken}`, '1');
        try {
          const existing = JSON.parse(
            localStorage.getItem('smartprint_my_orders') || '[]',
          );
          const next = [
            {
              publicToken: order.publicToken,
              ticketNumber: order.ticketNumber,
              shopName: shop.name,
              createdAt: new Date().toISOString(),
            },
            ...(Array.isArray(existing) ? existing : []).filter(
              (x: { publicToken: string }) => x.publicToken !== order.publicToken,
            ),
          ].slice(0, 10);
          localStorage.setItem('smartprint_my_orders', JSON.stringify(next));
        } catch {
          // ignore
        }
      }

      router.push(`/track/${order.publicToken}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order submission failed');
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-[#786B5D]">
        Loading shop storefront...
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
          <h1 className="mt-2 text-lg font-semibold text-red-900">Shop Not Found</h1>
          <p className="mt-1 text-sm text-red-700">{error || 'Invalid QR link.'}</p>
        </div>
      </div>
    );
  }

  const statusLabel = !shop.isOpen
    ? 'Closed'
    : shop.subscriptionActive === false
      ? 'Paused'
      : shop.isPaused
        ? 'Paused'
        : shop.estimatedWaitMinutes >= 10
          ? `Busy • ~${shop.estimatedWaitMinutes} min wait`
          : shop.estimatedWaitMinutes > 0
            ? `Open • ~${shop.estimatedWaitMinutes} min wait`
            : 'Open • Ready now';

  const statusColor = !shop.isOpen
    ? 'bg-red-100 text-red-800'
    : shop.isPaused || shop.subscriptionActive === false
      ? 'bg-amber-100 text-amber-800'
      : shop.estimatedWaitMinutes >= 10
        ? 'bg-amber-50 text-amber-800'
        : 'bg-emerald-50 text-emerald-700';

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F3ECE0] pb-36">
      {/* Storefront Header (C1) */}
      <header className="border-b border-[#D9C3A5] bg-[#FAF6EE] px-4 py-4">
        <div className="mx-auto max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <img
                src="/smartprint-icon.jpg"
                alt="SmartPrint"
                className="h-9 w-9 shrink-0 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] object-contain p-0.5"
              />
              <h1 className="text-lg font-bold text-[#171412]">{shop.name}</h1>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusColor}`}
              >
                {statusLabel}
              </span>
              <select
                aria-label="Language"
                value={locale}
                onChange={(e) => {
                  const next = e.target.value as SupportedLocale;
                  setLocale(next);
                  try {
                    localStorage.setItem('smartprint_locale', next);
                  } catch {
                    // ignore
                  }
                }}
                className="min-h-[36px] rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-2 text-xs font-medium text-[#4D443B]"
              >
                <option value="en">EN</option>
                <option value="hi">हिं</option>
                <option value="kn">ಕ</option>
              </select>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#4D443B]">
            {shop.address && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[32px] items-center gap-1 text-[#F26A1B] hover:underline"
              >
                <MapPin className="h-3.5 w-3.5" /> {shop.address}
              </a>
            )}
            {shop.contact && (
              <a
                href={`tel:${shop.contact}`}
                className="inline-flex min-h-[32px] items-center gap-1 text-[#F26A1B] hover:underline"
              >
                <Phone className="h-3.5 w-3.5" /> {shop.contact}
              </a>
            )}
            {shop.operatingHours?.monFri && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> {shop.operatingHours.monFri}
              </span>
            )}
          </div>

          {/* Mobile compact rates summary (keeps upload above the fold) */}
          <details className="mt-2.5 rounded-xl bg-[#F3ECE0] px-3 py-2 text-xs sm:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-[#171412] [&::-webkit-details-marker]:hidden">
              <span>
                B&amp;W ₹{pricing.rates.A4_BW_SINGLE}
                {services.colour !== false ? ` · Colour ₹${pricing.rates.A4_COLOUR_SINGLE}` : ''}
                <span className="ml-1.5 font-normal text-[#786B5D]">/ page</span>
              </span>
              <span className="text-[11px] font-semibold text-[#F26A1B]">
                Rates &amp; steps ▾
              </span>
            </summary>
            <div className="mt-2.5 space-y-2 border-t border-[#D9C3A5] pt-2">
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#FCE8DA]/60 px-2 py-1.5 text-center text-[11px] font-medium text-[#171412]">
                <span>1. Upload</span>
                <span>2. Settings</span>
                <span>3. Pay</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                <div>
                  <span className="text-[#786B5D]">A4 B&amp;W 1-side:</span>{' '}
                  <strong className="text-[#171412]">₹{pricing.rates.A4_BW_SINGLE}</strong>
                </div>
                <div>
                  <span className="text-[#786B5D]">A4 B&amp;W 2-side:</span>{' '}
                  <strong className="text-[#171412]">₹{pricing.rates.A4_BW_DOUBLE}</strong>
                </div>
                {services.colour !== false && (
                  <>
                    <div>
                      <span className="text-[#786B5D]">A4 Colour 1-side:</span>{' '}
                      <strong className="text-[#171412]">₹{pricing.rates.A4_COLOUR_SINGLE}</strong>
                    </div>
                    <div>
                      <span className="text-[#786B5D]">A4 Colour 2-side:</span>{' '}
                      <strong className="text-[#171412]">₹{pricing.rates.A4_COLOUR_DOUBLE}</strong>
                    </div>
                  </>
                )}
              </div>
            </div>
          </details>

          {/* Desktop 3-step How it works strip & Rate Card */}
          <div className="hidden sm:block">
            <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#FCE8DA]/60 px-3 py-2 text-center text-[11px] font-medium text-[#171412]">
              <span>1. Upload files</span>
              <span>2. Pick settings</span>
              <span>3. Pay at counter</span>
            </div>

            <div className="mt-2.5 grid grid-cols-4 gap-2 rounded-xl bg-[#F3ECE0] p-2.5 text-xs">
              <div>
                <span className="text-[#786B5D]">A4 B&amp;W 1-side:</span>{' '}
                <strong className="text-[#171412]">₹{pricing.rates.A4_BW_SINGLE}</strong>
              </div>
              <div>
                <span className="text-[#786B5D]">A4 B&amp;W 2-side:</span>{' '}
                <strong className="text-[#171412]">₹{pricing.rates.A4_BW_DOUBLE}</strong>
              </div>
              {services.colour !== false && (
                <>
                  <div>
                    <span className="text-[#786B5D]">A4 Colour 1-side:</span>{' '}
                    <strong className="text-[#171412]">₹{pricing.rates.A4_COLOUR_SINGLE}</strong>
                  </div>
                  <div>
                    <span className="text-[#786B5D]">A4 Colour 2-side:</span>{' '}
                    <strong className="text-[#171412]">₹{pricing.rates.A4_COLOUR_DOUBLE}</strong>
                  </div>
                </>
              )}
            </div>
          </div>

          <p className="mt-2 text-[11px] text-[#786B5D]">
            {t.privacyLine} Files are deleted immediately after your order is collected, completed, or cancelled.{' '}
            <a href="/privacy" target="_blank" rel="noreferrer" className="font-semibold text-[#4D443B] underline hover:text-[#171412]">
              Privacy Policy
            </a>{' '}
            ·{' '}
            <a href="/terms" target="_blank" rel="noreferrer" className="font-semibold text-[#4D443B] underline hover:text-[#171412]">
              Terms
            </a>
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-5">
        {shopBlocked && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">
              {!shop.isOpen
                ? t.closedBanner
                : shop.subscriptionActive === false
                  ? 'This shop is temporarily unavailable (subscription inactive).'
                  : shop.pauseMessage || t.pausedBanner}
            </p>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {step === 'configure' ? (
          <>
            {/* Drag-and-drop & Camera Upload (C2) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!shopBlocked) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (!shopBlocked) handleFilesSelected(e.dataTransfer.files);
              }}
              className={`rounded-2xl border-2 border-dashed transition ${
                docs.length > 0 ? 'p-3.5 sm:px-5' : 'p-6 text-center'
              } ${
                shopBlocked
                  ? 'border-[#D9C3A5] bg-[#E9DEC9] opacity-60'
                  : dragActive
                    ? 'border-[#F26A1B] bg-[#FCE8DA]/70'
                    : 'border-[#D9C3A5] bg-[#FAF6EE] hover:border-[#F26A1B]'
              }`}
            >
              {docs.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Upload className="h-4 w-4 shrink-0 text-[#F26A1B]" />
                    <div>
                      <p className="text-sm font-semibold text-[#171412]">
                        Add more files
                      </p>
                      <p className="text-[11px] text-[#786B5D]">
                        PDF, JPG, PNG • up to 500 MB
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#F26A1B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#D8580E]">
                      <Upload className="h-3.5 w-3.5" /> Choose Files
                      <input
                        type="file"
                        multiple
                        disabled={shopBlocked}
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => handleFilesSelected(e.target.files)}
                      />
                    </label>
                    <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] px-3 py-1.5 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]">
                      <Camera className="h-3.5 w-3.5" /> Photo
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={shopBlocked}
                        className="hidden"
                        onChange={(e) => handleFilesSelected(e.target.files)}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <>
                  <Upload className="mx-auto h-7 w-7 text-[#F26A1B]" />
                  <p className="mt-2 text-sm font-semibold text-[#171412]">
                    {t.uploadTap}
                  </p>
                  <p className="mt-0.5 text-xs text-[#786B5D]">
                    PDF, JPG, JPEG, PNG (up to 500 MB • phone photos auto-optimized)
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#F26A1B] px-5 py-2 text-xs font-semibold text-white hover:bg-[#D8580E]">
                      <Upload className="h-4 w-4" /> Choose Files
                      <input
                        type="file"
                        multiple
                        disabled={shopBlocked}
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => handleFilesSelected(e.target.files)}
                      />
                    </label>
                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#D9C3A5] bg-[#FAF6EE] px-4 py-2 text-xs font-semibold text-[#4D443B] hover:bg-[#E9DEC9]">
                      <Camera className="h-4 w-4" /> Take Photo
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={shopBlocked}
                        className="hidden"
                        onChange={(e) => handleFilesSelected(e.target.files)}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>

            {/* Uploaded Documents */}
            {docs.map((doc, idx) => {
              const calc = docCalcs[idx];
              const rangeError = validatePageRangeInput(doc.pageRange, doc.pageCount);
              const selectedPages = countSelectedPages(doc.pageRange, doc.pageCount);

              return (
                <div
                  key={doc.localId}
                  className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openFullPreview(idx)}
                      className="flex items-center gap-3 text-left"
                    >
                      {doc.thumbnailUrl ? (
                        <img
                          src={doc.thumbnailUrl}
                          alt={doc.originalFilename}
                          className="h-14 w-11 shrink-0 rounded border border-[#D9C3A5] object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-11 shrink-0 items-center justify-center rounded border border-[#D9C3A5] bg-[#FCE8DA]/70 text-[#F26A1B]">
                          <FileText className="h-5 w-5" />
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-semibold text-[#171412] break-all">
                          {doc.originalFilename}
                        </p>
                        <p className="text-xs text-[#786B5D]">
                          {doc.uploadStatus === 'uploading'
                            ? 'Uploading & counting pages...'
                            : doc.uploadStatus === 'error'
                              ? doc.uploadError
                              : `${doc.pageCount}p • ${selectedPages} selected • Tap thumbnail to pick pages`}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1">
                      {docs.length > 1 && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveDoc(idx, -1)}
                            className="min-h-[36px] min-w-[36px] rounded-xl p-1.5 text-[#786B5D] hover:bg-[#E9DEC9] disabled:opacity-30"
                            aria-label="Move up"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === docs.length - 1}
                            onClick={() => moveDoc(idx, 1)}
                            className="min-h-[36px] min-w-[36px] rounded-xl p-1.5 text-[#786B5D] hover:bg-[#E9DEC9] disabled:opacity-30"
                            aria-label="Move down"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeDoc(idx)}
                        className="min-h-[36px] min-w-[36px] rounded-xl p-1.5 text-[#786B5D] hover:bg-red-50 hover:text-red-600"
                        aria-label="Remove document"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {doc.uploadStatus === 'error' && doc.localFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setDocs((p) =>
                          p.map((d) =>
                            d.localId === doc.localId
                              ? { ...d, uploadStatus: 'uploading', uploadError: undefined }
                              : d,
                          ),
                        );
                        uploadSingleFile(doc.localId, doc.localFile!);
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-xl bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Retry Upload
                    </button>
                  )}

                  {/* Quick Presets */}
                  {docs.length > 1 && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyPreset(idx, 'BW_NOTES')}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D9C3A5] bg-[#F3ECE0] px-2.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                        >
                          B&amp;W notes
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPreset(idx, 'BW_DUPLEX')}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D9C3A5] bg-[#F3ECE0] px-2.5 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
                        >
                          B&amp;W 2-sided
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => applyToAllDocuments(idx)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#F26A1B]/35 bg-[#FCE8DA]/70 px-3 text-xs font-semibold text-[#D8580E] hover:bg-[#FCE8DA]"
                      >
                        <CopyCheck className="h-3.5 w-3.5" /> Apply to all
                      </button>
                    </div>
                  )}

                  {/* 1-Tap Settings Grid */}
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <span className="block text-xs font-medium text-[#786B5D]">
                        Colour
                      </span>
                      <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-1">
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { colourMode: 'BW' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.colourMode === 'BW'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          B&amp;W
                        </button>
                        {services.colour !== false ? (
                          <button
                            type="button"
                            onClick={() => updateDoc(idx, { colourMode: 'COLOUR' })}
                            className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                              doc.colourMode === 'COLOUR'
                                ? 'bg-[#F26A1B] text-[#FAF6EE] shadow-2xs'
                                : 'text-[#4D443B] hover:text-[#171412]'
                            }`}
                          >
                            Colour
                          </button>
                        ) : (
                          <span className="flex min-h-[36px] items-center justify-center text-[11px] text-[#786B5D]">
                            N/A
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-[#786B5D]">
                        Sides
                      </span>
                      <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-1">
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { duplexMode: 'SINGLE_SIDED' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.duplexMode === 'SINGLE_SIDED'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          1-Side
                        </button>
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { duplexMode: 'DOUBLE_SIDED' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.duplexMode === 'DOUBLE_SIDED'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          2-Side
                        </button>
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-[#786B5D]">
                        Paper Size
                      </span>
                      <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-1">
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { paperSize: 'A4' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.paperSize === 'A4'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          A4
                        </button>
                        {services.a3 !== false ? (
                          <button
                            type="button"
                            onClick={() => updateDoc(idx, { paperSize: 'A3' })}
                            className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                              doc.paperSize === 'A3'
                                ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                                : 'text-[#4D443B] hover:text-[#171412]'
                            }`}
                          >
                            A3
                          </button>
                        ) : (
                          <span className="flex min-h-[36px] items-center justify-center text-[11px] text-[#786B5D]">
                            —
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-[#786B5D]">
                        Orientation
                      </span>
                      <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-[#D9C3A5] bg-[#F3ECE0] p-1">
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { orientation: 'PORTRAIT' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.orientation === 'PORTRAIT'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          Portrait
                        </button>
                        <button
                          type="button"
                          onClick={() => updateDoc(idx, { orientation: 'LANDSCAPE' })}
                          className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
                            doc.orientation === 'LANDSCAPE'
                              ? 'bg-[#171412] text-[#FAF6EE] shadow-2xs'
                              : 'text-[#4D443B] hover:text-[#171412]'
                          }`}
                        >
                          Landscape
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#786B5D]">
                        Copies
                      </label>
                      <div className="mt-1 flex min-h-[44px] items-center rounded-xl border border-[#D9C3A5] bg-[#FAF6EE]">
                        <button
                          type="button"
                          onClick={() =>
                            updateDoc(idx, { copies: Math.max(1, doc.copies - 1) })
                          }
                          className="min-h-[44px] min-w-[40px] text-base font-bold text-[#4D443B] hover:bg-[#E9DEC9]"
                          aria-label="Decrease copies"
                        >
                          −
                        </button>
                        <span className="flex-1 text-center text-sm font-semibold">
                          {doc.copies}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateDoc(idx, { copies: Math.min(500, doc.copies + 1) })
                          }
                          className="min-h-[44px] min-w-[40px] text-base font-bold text-[#4D443B] hover:bg-[#E9DEC9]"
                          aria-label="Increase copies"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#786B5D]">
                        Page Range ({selectedPages}p)
                      </label>
                      <input
                        type="text"
                        placeholder="All (e.g. 1-5, 8)"
                        value={doc.pageRange}
                        onChange={(e) => updateDoc(idx, { pageRange: e.target.value })}
                        className={`mt-1 min-h-[44px] w-full rounded-xl border px-2.5 text-base sm:text-sm ${
                          rangeError ? 'border-red-400 bg-red-50' : 'border-[#D9C3A5]'
                        }`}
                      />
                      {rangeError && (
                        <p className="mt-1 text-[11px] text-red-600">{rangeError}</p>
                      )}
                    </div>
                  </div>

                  {/* Expandable Price Breakdown (C5) */}
                  <div className="mt-3 border-t border-[#E9DEC9] pt-2.5 text-sm">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          updateDoc(idx, { showBreakdown: !doc.showBreakdown })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#F26A1B] hover:underline"
                      >
                        Price breakdown
                        {doc.showBreakdown ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <span className="font-bold text-[#171412]">
                        ₹{paiseToRupees(calc.totalPricePaise).toFixed(2)}
                      </span>
                    </div>
                    {doc.showBreakdown && (
                      <div className="mt-2 rounded-xl bg-[#F3ECE0] p-2.5 text-xs text-[#4D443B] space-y-1">
                        <p>
                          {calc.selectedPages} pages × {doc.copies}{' '}
                          {doc.copies === 1 ? 'copy' : 'copies'} = ₹
                          {paiseToRupees(calc.totalPricePaise).toFixed(2)}
                        </p>
                        {doc.duplexMode === 'DOUBLE_SIDED' && (
                          <p className="text-[11px] text-[#786B5D]">
                            {pricing.policy === 'PER_PHYSICAL_SHEET'
                              ? 'Policy: Double-sided is billed per physical sheet (odd last page counts as 1 sheet).'
                              : 'Policy: Double-sided pairs 2 pages per sheet; any trailing odd page is billed at the single-sided rate.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Optional Shop Add-ons (D4) */}
            {addons.length > 0 && docs.length > 0 && (
              <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-4 shadow-sm">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#786B5D]">
                  Optional Add-ons
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {addons.map((addon) => {
                    const checked = selectedAddons.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() =>
                          setSelectedAddons((prev) =>
                            checked
                              ? prev.filter((x) => x !== addon.id)
                              : [...prev, addon.id],
                          )
                        }
                        className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-medium ${
                          checked
                            ? 'border-[#F26A1B] bg-[#FCE8DA]/70 text-[#B84707]'
                            : 'border-[#D9C3A5] bg-[#FAF6EE] text-[#4D443B]'
                        }`}
                      >
                        {addon.label} (+₹{paiseToRupees(addon.pricePaise).toFixed(0)})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          /* Review Step (C6) */
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#171412]">
                  Review Your Print Order
                </h2>
                <button
                  type="button"
                  onClick={() => setStep('configure')}
                  className="text-xs font-semibold text-[#F26A1B] hover:underline"
                >
                  Edit files
                </button>
              </div>
              <ul className="divide-y divide-[#E9DEC9] text-sm">
                {readyDocs.map((d, i) => (
                  <li key={d.localId} className="flex justify-between py-2">
                    <div>
                      <p className="font-medium text-[#171412]">{d.originalFilename}</p>
                      <p className="text-xs text-[#786B5D]">
                        {d.copies}x • {d.colourMode} •{' '}
                        {d.duplexMode === 'DOUBLE_SIDED' ? 'Double-sided' : 'Single-sided'} •{' '}
                        {d.paperSize}
                      </p>
                    </div>
                    <span className="font-semibold">
                      ₹{paiseToRupees(docCalcs[i].totalPricePaise).toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>
              {orderTotals.discountPaise > 0 && (
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Volume discount</span>
                  <span>-₹{paiseToRupees(orderTotals.discountPaise).toFixed(2)}</span>
                </div>
              )}
              {orderTotals.minOrderSurchargePaise > 0 && (
                <div className="flex justify-between text-xs text-[#4D443B]">
                  <span>Minimum order adjustment</span>
                  <span>
                    +₹{paiseToRupees(orderTotals.minOrderSurchargePaise).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#D9C3A5] bg-[#FAF6EE] p-5 shadow-sm space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#4D443B]">
                  Your Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={customerReference}
                  onChange={(e) => setCustomerReference(e.target.value)}
                  placeholder="Required so the shopkeeper can call your name"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-base sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4D443B]">
                  Phone Number (Optional)
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Used only for ready notifications if enabled"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-base sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4D443B]">
                  Notes to Shopkeeper ({notes.length}/200)
                </label>
                <textarea
                  maxLength={200}
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Staple top-left, spiral bind"
                  className="mt-1 w-full rounded-xl border border-[#D9C3A5] px-3 py-2 text-base sm:text-sm"
                />
              </div>
              <p className="text-xs text-[#786B5D]">{t.privacyLine}</p>
            </div>
          </div>
        )}
      </main>

      {/* Sticky Bottom Bar */}
      {readyDocs.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#D9C3A5] bg-[#FAF6EE]/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-lg backdrop-blur-md">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#786B5D]">{t.payAtCounter}</p>
              <p className="text-xl font-bold text-[#171412]">
                ₹{paiseToRupees(orderTotals.totalAmountPaise).toFixed(2)}
              </p>
            </div>

            {step === 'configure' ? (
              <button
                type="button"
                disabled={hasUploading || hasRangeError || shopBlocked}
                onClick={() => setStep('review')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F26A1B] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#D8580E] disabled:opacity-50"
              >
                Review Order
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || !customerReference.trim() || shopBlocked}
                onClick={handleSubmitOrder}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F26A1B] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#D8580E] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Submitting...' : t.submitOrder}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full Preview & Interactive Page Picker Modal (C3) */}
      {previewDocIndex !== null && docs[previewDocIndex] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-2xl bg-[#FAF6EE] shadow-xl">
            <div className="flex items-center justify-between border-b border-[#D9C3A5] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-[#171412]">
                  {docs[previewDocIndex].originalFilename}
                </h2>
                <p className="text-xs text-[#786B5D]">
                  Tap pages to include/exclude ({selectedPagesSet.size} of{' '}
                  {docs[previewDocIndex].pageCount} selected)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDocIndex(null)}
                className="rounded-xl p-1.5 text-[#786B5D] hover:bg-[#E9DEC9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {modalThumbs.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#786B5D]">
                  Rendering page thumbnails...
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {modalThumbs.map((thumb, idx) => {
                    const pageNum = idx + 1;
                    const active = selectedPagesSet.has(pageNum);
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => {
                          setSelectedPagesSet((prev) => {
                            const next = new Set(prev);
                            if (next.has(pageNum)) next.delete(pageNum);
                            else next.add(pageNum);
                            return next;
                          });
                        }}
                        className={`rounded-xl border-2 p-1 text-center transition ${
                          active
                            ? 'border-[#F26A1B] bg-[#FCE8DA]/70'
                            : 'border-[#D9C3A5] opacity-50'
                        }`}
                      >
                        <img
                          src={thumb}
                          alt={`Page ${pageNum}`}
                          className="mx-auto h-28 w-full object-contain"
                        />
                        <span className="mt-1 block text-[11px] font-semibold text-[#4D443B]">
                          Page {pageNum}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#D9C3A5] px-5 py-3">
              <button
                type="button"
                onClick={() => setPreviewDocIndex(null)}
                className="min-h-[40px] rounded-xl px-4 text-xs font-medium text-[#4D443B] hover:bg-[#E9DEC9]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyPickedPages}
                className="min-h-[40px] rounded-xl bg-[#F26A1B] px-4 text-xs font-semibold text-white hover:bg-[#D8580E]"
              >
                Apply Page Range
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
