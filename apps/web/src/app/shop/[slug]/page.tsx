'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  calculateDocumentPrice,
  ColourMode,
  DEFAULT_SHOP_PRICING,
  DuplexMode,
  Orientation,
  PaperSize,
  ShopPricingConfig,
} from '@smartprint/shared';
import {
  FileText,
  Upload,
  Trash2,
  Printer,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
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
}

interface UploadedDocItem {
  documentId: string;
  originalFilename: string;
  mimeType: string;
  pageCount: number;
  fileSize: number;
  colourMode: ColourMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  orientation: Orientation;
  copies: number;
  pageRange: string;
}

export default function CustomerShopPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [shop, setShop] = useState<PublicShop | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [docs, setDocs] = useState<UploadedDocItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [customerReference, setCustomerReference] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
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

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !shop) return;
    setError(null);
    setUploading(true);

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch(`${API_URL}/documents/upload/${shop.id}`, {
          method: 'POST',
          body: formData,
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.message || `Failed to upload ${file.name}`);
        }

        const uploaded = await res.json();
        setDocs((prev) => [
          ...prev,
          {
            documentId: uploaded.id,
            originalFilename: uploaded.originalFilename,
            mimeType: uploaded.mimeType,
            pageCount: uploaded.pageCount,
            fileSize: uploaded.fileSize,
            colourMode: 'BW',
            duplexMode: 'SINGLE_SIDED',
            paperSize: 'A4',
            orientation: 'PORTRAIT',
            copies: 1,
            pageRange: '',
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const updateDoc = (index: number, patch: Partial<UploadedDocItem>) => {
    setDocs((prev) =>
      prev.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );
  };

  const removeDoc = (index: number) => {
    setDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const estimatedTotal = docs.reduce((sum, doc) => {
    const calc = calculateDocumentPrice(doc, doc.pageCount, pricing);
    return sum + calc.totalPrice;
  }, 0);

  const handleSubmitOrder = async () => {
    if (!shop || docs.length === 0) return;
    setSubmitting(true);
    setError(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const order = await apiFetch<{ publicToken: string }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shopId: shop.id,
          customerReference: customerReference.trim() || undefined,
          notes: notes.trim() || undefined,
          idempotencyKey,
          items: docs.map((d) => ({
            documentId: d.documentId,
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
      }
      router.push(`/track/${order.publicToken}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order submission failed');
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 text-slate-500">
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

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      {/* Shop Header */}
      <header className="border-b border-slate-200 bg-white px-4 py-4">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Printer className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-bold text-slate-900">{shop.name}</h1>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              Open
            </span>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            {shop.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" /> {shop.address}
              </span>
            )}
            {shop.operatingHours?.monFri && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> {shop.operatingHours.monFri}
              </span>
            )}
          </div>

          {/* Transparent Rate Card */}
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs sm:grid-cols-4">
            <div>
              <span className="text-slate-500">A4 B&amp;W 1-side:</span>{' '}
              <strong className="text-slate-800">₹{pricing.rates.A4_BW_SINGLE}</strong>
            </div>
            <div>
              <span className="text-slate-500">A4 B&amp;W 2-side:</span>{' '}
              <strong className="text-slate-800">₹{pricing.rates.A4_BW_DOUBLE}</strong>
            </div>
            <div>
              <span className="text-slate-500">A4 Colour 1-side:</span>{' '}
              <strong className="text-slate-800">₹{pricing.rates.A4_COLOUR_SINGLE}</strong>
            </div>
            <div>
              <span className="text-slate-500">A4 Colour 2-side:</span>{' '}
              <strong className="text-slate-800">₹{pricing.rates.A4_COLOUR_DOUBLE}</strong>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-5">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Upload Dropzone */}
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-white p-6 text-center transition hover:border-indigo-500 hover:bg-indigo-50/30">
          <Upload className="h-8 w-8 text-indigo-600" />
          <span className="mt-2 text-sm font-semibold text-slate-900">
            {uploading ? 'Uploading & reading pages...' : 'Tap to upload documents'}
          </span>
          <span className="mt-1 text-xs text-slate-500">
            PDF, JPG, JPEG, PNG (up to 25 MB each)
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            className="hidden"
            disabled={uploading}
            onChange={(e) => handleFileUpload(e.target.files)}
          />
        </label>

        {/* Uploaded Documents & Per-Doc Print Preferences */}
        {docs.map((doc, idx) => {
          const calc = calculateDocumentPrice(doc, doc.pageCount, pricing);
          return (
            <div
              key={doc.documentId}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 break-all">
                      {doc.originalFilename}
                    </p>
                    <p className="text-xs text-slate-500">
                      {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'} •{' '}
                      {calc.selectedPages} selected
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeDoc(idx)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  aria-label="Remove document"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Colour
                  </label>
                  <select
                    value={doc.colourMode}
                    onChange={(e) =>
                      updateDoc(idx, { colourMode: e.target.value as ColourMode })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="BW">Black &amp; White</option>
                    <option value="COLOUR">Colour</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Sides
                  </label>
                  <select
                    value={doc.duplexMode}
                    onChange={(e) =>
                      updateDoc(idx, { duplexMode: e.target.value as DuplexMode })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="SINGLE_SIDED">Single-sided</option>
                    <option value="DOUBLE_SIDED">Double-sided</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Paper Size
                  </label>
                  <select
                    value={doc.paperSize}
                    onChange={(e) =>
                      updateDoc(idx, { paperSize: e.target.value as PaperSize })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="A4">A4</option>
                    <option value="A3">A3</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Orientation
                  </label>
                  <select
                    value={doc.orientation}
                    onChange={(e) =>
                      updateDoc(idx, { orientation: e.target.value as Orientation })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  >
                    <option value="PORTRAIT">Portrait</option>
                    <option value="LANDSCAPE">Landscape</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Copies
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={doc.copies}
                    onChange={(e) =>
                      updateDoc(idx, {
                        copies: Math.max(1, parseInt(e.target.value || '1', 10)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500">
                    Page Range
                  </label>
                  <input
                    type="text"
                    placeholder="All (e.g. 1-5)"
                    value={doc.pageRange}
                    onChange={(e) => updateDoc(idx, { pageRange: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-sm">
                <span className="text-slate-500">Document estimate</span>
                <span className="font-semibold text-slate-900">
                  ₹{calc.totalPrice.toFixed(2)}
                </span>
              </div>
            </div>
          );
        })}

        {/* Customer Reference & Retention Notice */}
        {docs.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Your Name or Reference (Optional)
              </label>
              <input
                type="text"
                value={customerReference}
                onChange={(e) => setCustomerReference(e.target.value)}
                placeholder="e.g. Rithvik"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Special Instructions (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Spiral binding or staple top-left"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <p className="text-xs text-slate-500">
              Privacy notice: Uploaded documents are kept private and automatically deleted
              24 hours after confirmed collection.
            </p>
          </div>
        )}
      </main>

      {/* Sticky Bottom Checkout Bar */}
      {docs.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white px-4 py-3 shadow-lg">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">
                Estimated Total • Pay at counter (Cash / UPI)
              </p>
              <p className="text-xl font-bold text-slate-900">
                ₹{estimatedTotal.toFixed(2)}
              </p>
            </div>
            <button
              type="button"
              disabled={submitting || uploading}
              onClick={handleSubmitOrder}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Submitting...' : 'Submit Print Order'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
