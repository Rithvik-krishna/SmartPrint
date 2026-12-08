import { apiFetch, updateShopInCache } from './api';

interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: string, cb: (err: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

let razorpayScriptPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay requires a browser environment'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Failed to load Razorpay Checkout. Check your connection.'));
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

export async function startShopSubscriptionCheckout<T extends { id: string }>(
  shopId: string,
): Promise<T> {
  const [subData] = await Promise.all([
    apiFetch<{
      subscriptionId: string;
      keyId: string;
      shopName: string;
      ownerName?: string;
      ownerEmail?: string;
      ownerPhone?: string;
    }>(`/billing/shop/${shopId}/subscribe`, { method: 'POST' }),
    loadRazorpayScript(),
  ]);

  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout failed to initialize');
  }

  return new Promise<T>((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: subData.keyId,
      subscription_id: subData.subscriptionId,
      name: 'SmartPrint',
      description: `${subData.shopName} — ₹99/month Plan`,
      image: `${window.location.origin}/smartprint-icon.jpg`,
      prefill: {
        name: subData.ownerName || '',
        email: subData.ownerEmail || '',
        contact: subData.ownerPhone || '',
      },
      theme: { color: '#4f46e5' },
      modal: {
        ondismiss: () => reject(new Error('Payment cancelled')),
      },
      handler: async (response: RazorpaySuccessPayload) => {
        try {
          const updated = await apiFetch<T>(`/billing/shop/${shopId}/verify`, {
            method: 'POST',
            body: JSON.stringify(response),
          });
          updateShopInCache(updated);
          resolve(updated);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Payment verification failed'));
        }
      },
    });

    rzp.on('payment.failed', (resp) => {
      reject(new Error(resp?.error?.description || 'Payment failed'));
    });

    rzp.open();
  });
}
