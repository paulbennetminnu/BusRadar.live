export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface OpenRazorpayOptions {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  brandName: string;
  description: string;
  themeColor?: string;
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: 'payment.failed', cb: (resp: { error?: { description?: string } }) => void) => void;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): RazorpayCheckoutInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

const CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment.'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (scriptPromise) {
    return scriptPromise;
  }
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT_URL}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          scriptPromise = null;
          reject(new Error('Could not load Razorpay Checkout. Check your internet connection.'));
        },
        { once: true }
      );
      return;
    }
    const script = document.createElement('script');
    script.src = CHECKOUT_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Razorpay Checkout. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export async function openRazorpayCheckout(
  opts: OpenRazorpayOptions
): Promise<RazorpaySuccessResponse> {
  await loadRazorpayScript();
  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    throw new Error('Razorpay Checkout failed to initialize.');
  }

  return new Promise<RazorpaySuccessResponse>((resolve, reject) => {
    let settled = false;
    const finishResolve = (res: RazorpaySuccessResponse) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const rzp = new RazorpayCtor({
      key: opts.keyId,
      amount: opts.amountPaise,
      currency: opts.currency,
      name: 'BusRadar India',
      description: opts.description,
      order_id: opts.orderId,
      notes: {
        brand: opts.brandName.slice(0, 40),
      },
      theme: {
        color: opts.themeColor || '#f59e0b',
      },
      handler: (response: RazorpaySuccessResponse) => {
        if (
          response?.razorpay_order_id &&
          response?.razorpay_payment_id &&
          response?.razorpay_signature
        ) {
          finishResolve(response);
        } else {
          finishReject(new Error('Incomplete payment confirmation received from Razorpay.'));
        }
      },
      modal: {
        ondismiss: () => {
          const err = new Error('Payment cancelled — no charge was made.');
          err.name = 'RazorpayDismissed';
          finishReject(err);
        },
      },
    });

    rzp.on('payment.failed', (resp) => {
      const msg = resp?.error?.description || 'Payment failed. Please try another payment method.';
      finishReject(new Error(msg));
    });

    rzp.open();
  });
}
