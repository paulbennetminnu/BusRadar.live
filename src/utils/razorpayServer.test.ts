import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRazorpaySignature,
  getRazorpayCredentials,
  inrToPaise,
  isValidRazorpayOrderId,
  isValidRazorpayPaymentId,
  verifyRazorpaySignature,
} from './razorpayServer';

test('getRazorpayCredentials returns null unless both env vars are non-empty', () => {
  assert.equal(getRazorpayCredentials({}), null);
  assert.equal(getRazorpayCredentials({ RAZORPAY_KEY_ID: 'rzp_test_123' }), null);
  assert.equal(getRazorpayCredentials({ RAZORPAY_KEY_SECRET: 'secret' }), null);
  assert.deepEqual(
    getRazorpayCredentials({
      RAZORPAY_KEY_ID: '  rzp_test_123  ',
      RAZORPAY_KEY_SECRET: '  my_secret  ',
    }),
    { keyId: 'rzp_test_123', keySecret: 'my_secret' }
  );
});

test('inrToPaise converts INR accurately and rejects non-positive amounts', () => {
  assert.equal(inrToPaise(100), 10_000);
  assert.equal(inrToPaise(500), 50_000);
  assert.equal(inrToPaise(1000), 100_000);
  assert.throws(() => inrToPaise(0));
  assert.throws(() => inrToPaise(-50));
  assert.throws(() => inrToPaise(Number.NaN));
});

test('verifyRazorpaySignature validates authentic HMAC-SHA256 signatures and rejects tampering', () => {
  const orderId = 'order_TestOrder12345';
  const paymentId = 'pay_TestPay67890';
  const secret = 'dummy_test_secret_value';
  const validSig = computeRazorpaySignature(orderId, paymentId, secret);

  assert.equal(isValidRazorpayOrderId(orderId), true);
  assert.equal(isValidRazorpayPaymentId(paymentId), true);
  assert.equal(isValidRazorpayOrderId('bad_id'), false);
  assert.equal(isValidRazorpayPaymentId('order_123456'), false);

  assert.equal(verifyRazorpaySignature(orderId, paymentId, validSig, secret), true);
  assert.equal(verifyRazorpaySignature(orderId, paymentId, validSig.toUpperCase(), secret), true);
  assert.equal(verifyRazorpaySignature('order_OtherOrder99', paymentId, validSig, secret), false);
  assert.equal(verifyRazorpaySignature(orderId, 'pay_OtherPay99999', validSig, secret), false);
  assert.equal(verifyRazorpaySignature(orderId, paymentId, validSig, 'wrong_secret'), false);
  assert.equal(verifyRazorpaySignature(orderId, paymentId, 'not-a-hex-signature', secret), false);
});
