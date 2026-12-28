import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyPaymentFailure,
  formatPaymentFailureMessage,
  INSUFFICIENT_BALANCE_MESSAGE,
  INSUFFICIENT_BALANCE_TITLE,
  isInsufficientBalanceFailure,
} from './paymentFailure.ts';

describe('Payment failure classification', () => {
  it('detects insufficient balance phrases across MTN, Airtel, PesaJet, Pesapal, and custom gateways', () => {
    const cases: Array<[string, string]> = [
      ['FAILED', 'NOT_ENOUGH_FUNDS'],
      ['FAILED', 'LOW_BALANCE'],
      ['FAILED', 'INSUFFICIENT_FUNDS'],
      ['FAILED', 'INSUFFICIENT_BALANCE'],
      ['FAILED', 'Insufficient mobile money balance on subscriber wallet'],
      ['FAILED', 'Payer does not have not enough balance to complete this transaction'],
      ['FAILED', 'Account balance is too low'],
      ['FAILED', 'Your funds are not available right now'],
      ['FAILED', 'Subscriber is short of funds'],
      ['INSUFFICIENT_FUNDS', ''],
      ['FAILED', 'Request exceeds available balance'],
      ['FAILED', 'no enough money on account'],
      ['FAILED', 'INSUFFICIENT'],
      ['FAILED', 'Not sufficient funds'],
      ['FAILED', 'Low wallet balance'],
    ];

    for (const [status, reason] of cases) {
      assert.equal(
        isInsufficientBalanceFailure(status, reason),
        true,
        `Expected insufficient balance match for (${status}, ${reason})`
      );
      const classified = classifyPaymentFailure(status, reason);
      assert.equal(classified.isInsufficientBalance, true);
      assert.equal(classified.title, INSUFFICIENT_BALANCE_TITLE);
      assert.equal(classified.message, INSUFFICIENT_BALANCE_MESSAGE);
      assert.equal(formatPaymentFailureMessage(status, reason), INSUFFICIENT_BALANCE_MESSAGE);
    }
  });

  it('does not false-positive on unrelated payment or Firestore permission errors', () => {
    const nonBalanceCases: Array<[string, string]> = [
      ['FAILED', 'INVALID_PIN'],
      ['FAILED', 'WRONG_PIN'],
      ['CANCELLED', 'User cancelled the prompt'],
      ['TIMEOUT', 'Request timed out'],
      ['EXPIRED', 'Prompt expired'],
      ['FAILED', 'PAYER_NOT_FOUND'],
      ['FAILED', 'Transaction limit exceeded'],
      ['FAILED', 'VALIDATION_ERROR - Invalid phone number'],
      ['FAILED', 'Missing or insufficient permissions'],
      ['ERROR', 'insufficient permissions'],
      ['PENDING', 'Waiting for approval'],
      ['', ''],
    ];

    for (const [status, reason] of nonBalanceCases) {
      assert.equal(
        isInsufficientBalanceFailure(status, reason),
        false,
        `Did not expect insufficient balance match for (${status}, ${reason})`
      );
      assert.equal(classifyPaymentFailure(status, reason).isInsufficientBalance, false);
    }
  });
});
