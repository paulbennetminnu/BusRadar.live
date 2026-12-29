import crypto from 'crypto';

export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

const ORDER_ID_RE = /^order_[A-Za-z0-9]{6,48}$/;
const PAYMENT_ID_RE = /^pay_[A-Za-z0-9]{6,48}$/;
const HEX_SHA256_RE = /^[0-9a-f]{64}$/i;

export function getRazorpayCredentials(
  env: Record<string, string | undefined> = process.env
): RazorpayCredentials | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim() ?? '';
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim() ?? '';
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

export function isValidRazorpayOrderId(id: unknown): id is string {
  return typeof id === 'string' && ORDER_ID_RE.test(id);
}

export function isValidRazorpayPaymentId(id: unknown): id is string {
  return typeof id === 'string' && PAYMENT_ID_RE.test(id);
}

export function inrToPaise(amountInr: number): number {
  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    throw new Error('Amount must be a positive INR value.');
  }
  return Math.round(amountInr * 100);
}

export function computeRazorpaySignature(
  orderId: string,
  paymentId: string,
  keySecret: string
): string {
  return crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: unknown,
  keySecret: string
): boolean {
  if (
    !isValidRazorpayOrderId(orderId) ||
    !isValidRazorpayPaymentId(paymentId) ||
    typeof signature !== 'string' ||
    !HEX_SHA256_RE.test(signature) ||
    !keySecret
  ) {
    return false;
  }
  const expectedHex = computeRazorpaySignature(orderId, paymentId, keySecret);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(signature, 'hex');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}
