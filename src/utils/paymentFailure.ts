export interface ClassifiedPaymentFailure {
  isInsufficientBalance: boolean;
  title: string;
  message: string;
}

export interface PaymentFailureNotice {
  planId?: string;
  movieId?: string;
  movieTitle?: string;
  phone?: string;
  status: string;
  reason?: string | null;
  title: string;
  message: string;
  isInsufficientBalance: boolean;
}

export const INSUFFICIENT_BALANCE_TITLE = 'Insufficient balance';
export const INSUFFICIENT_BALANCE_MESSAGE =
  'Your mobile money balance is too low for this payment. Please top up and try again.';

const INSUFFICIENT_BALANCE_PATTERNS: RegExp[] = [
  /INSUFFICIENT[\s_-]*(?:MOBILE[\s_-]*MONEY[\s_-]*)?(?:FUNDS?|BAL(?:ANCE)?|CREDIT|WALLET|AMOUNT)/i,
  /\bLOW[\s_-]*(?:MOBILE[\s_-]*MONEY[\s_-]*)?(?:FUNDS?|BAL(?:ANCE)?|WALLET)\b/i,
  /\bNOT[\s_-]*ENOUGH[\s_-]*(?:FUNDS?|BAL(?:ANCE)?|MONEY|CREDIT|AIRTIME)\b/i,
  /\bNOT[\s_-]*SUFFICIENT[\s_-]*(?:FUNDS?|BAL(?:ANCE)?)\b/i,
  /\bBAL(?:ANCE)?[\s_-]*(?:IS[\s_-]*)?(?:TOO[\s_-]*)?LOW\b/i,
  /\b(?:FUNDS?|BAL(?:ANCE)?)[\s_-]*(?:ARE[\s_-]*|IS[\s_-]*)?(?:NOT[\s_-]*AVAILABLE|UNAVAILABLE|INSUFFICIENT|SHORT)\b/i,
  /\bSHORT[\s_-]*(?:OF|ON)[\s_-]*(?:FUNDS?|BAL(?:ANCE)?|MONEY)\b/i,
  /\bEXCEEDS?[\s_-]*(?:AVAILABLE[\s_-]*|ACCOUNT[\s_-]*|WALLET[\s_-]*)?BAL(?:ANCE)?\b/i,
  /\bNO[\s_-]*ENOUGH[\s_-]*(?:FUNDS?|BAL(?:ANCE)?|MONEY)\b/i,
  /\bCANNOT[\s_-]*DEBIT[\s_-]*(?:LOW|INSUFFICIENT)\b/i,
];

const BARE_INSUFFICIENT_PATTERN = /\bINSUFFICIENT\b/i;
const PERMISSION_ERROR_PATTERN = /INSUFFICIENT[\s_-]*PERMISSIONS?|MISSING[\s_-]*OR[\s_-]*INSUFFICIENT/i;

export function isInsufficientBalanceFailure(
  status?: string | null,
  reason?: string | null
): boolean {
  const combined = `${typeof status === 'string' ? status : ''} ${
    typeof reason === 'string' ? reason : ''
  }`
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!combined) return false;
  if (PERMISSION_ERROR_PATTERN.test(combined)) return false;
  if (INSUFFICIENT_BALANCE_PATTERNS.some((pattern) => pattern.test(combined))) {
    return true;
  }
  return BARE_INSUFFICIENT_PATTERN.test(combined);
}

export function classifyPaymentFailure(
  status: string,
  reason?: string | null
): ClassifiedPaymentFailure {
  const cleanStatus = typeof status === 'string' ? status.trim() : '';
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  const combined = `${cleanStatus} ${cleanReason}`.toUpperCase();

  if (isInsufficientBalanceFailure(cleanStatus, cleanReason)) {
    return {
      isInsufficientBalance: true,
      title: INSUFFICIENT_BALANCE_TITLE,
      message: INSUFFICIENT_BALANCE_MESSAGE,
    };
  }
  if (/INVALID_PIN|WRONG_PIN|INCORRECT_PIN/.test(combined)) {
    return {
      isInsufficientBalance: false,
      title: 'Incorrect PIN',
      message: 'Payment failed because an incorrect PIN was entered. Please try again.',
    };
  }
  if (/CANCEL|REJECT|DECLIN/.test(combined)) {
    return {
      isInsufficientBalance: false,
      title: 'Payment cancelled',
      message:
        'The payment prompt was cancelled or declined on your phone. Please try again to complete checkout.',
    };
  }
  if (/TIMEOUT|TIMED OUT|EXPIR/.test(combined)) {
    return {
      isInsufficientBalance: false,
      title: 'Payment expired',
      message:
        'The payment request expired before it was approved. Please try again and confirm the prompt on your phone.',
    };
  }
  if (/PAYER_NOT_FOUND|NOT_REGISTERED|INVALID_NUMBER|INVALID_PHONE/.test(combined)) {
    return {
      isInsufficientBalance: false,
      title: 'Invalid phone number',
      message:
        'This phone number is not registered for mobile money or could not be reached. Check the number and try again.',
    };
  }
  if (/LIMIT/.test(combined)) {
    return {
      isInsufficientBalance: false,
      title: 'Transaction limit reached',
      message:
        'This payment exceeded your mobile money transaction limit. Try a smaller amount or contact your network provider.',
    };
  }
  if (/VALIDATION_ERROR/.test(combined)) {
    const detail = cleanReason
      .replace(/^VALIDATION_ERROR\s*[-:]\s*/i, '')
      .replace(/^VALIDATION_ERROR$/i, '')
      .trim();
    if (detail) {
      const withPeriod = /[.!?]$/.test(detail) ? detail : `${detail}.`;
      return {
        isInsufficientBalance: false,
        title: 'Payment details rejected',
        message: `The payment details were rejected: ${withPeriod} Check your phone number and try again.`,
      };
    }
    return {
      isInsufficientBalance: false,
      title: 'Payment details rejected',
      message:
        'The payment details were rejected by the mobile money network. Verify your MTN or Airtel number (e.g. +256 771234567) and try again.',
    };
  }
  if (cleanReason && cleanReason.toUpperCase() !== cleanStatus.toUpperCase()) {
    const withPeriod = /[.!?]$/.test(cleanReason) ? cleanReason : `${cleanReason}.`;
    return {
      isInsufficientBalance: false,
      title: 'Payment not completed',
      message: `The payment was not completed: ${withPeriod} You can try again or contact support if you were charged.`,
    };
  }
  return {
    isInsufficientBalance: false,
    title: 'Payment not completed',
    message: 'The payment was not completed. You can try again or contact support if you were charged.',
  };
}

export function formatPaymentFailureMessage(status: string, reason?: string | null): string {
  return classifyPaymentFailure(status, reason).message;
}
