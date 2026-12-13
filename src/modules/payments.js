const roundMoney = value => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Separates money applied to the invoice from physical cash tendered.
 * A blank cash-tender field means the customer paid the exact amount due.
 */
export function calculatePaymentSettlement({
  total,
  paymentStatus = 'paid',
  paymentMethod = 'Cash',
  amountPaidInput,
  cashTenderedInput
} = {}) {
  const invoiceTotal = Number(total);
  if (!Number.isFinite(invoiceTotal) || invoiceTotal < 0) {
    throw new Error('A valid non-negative invoice total is required.');
  }

  let amountPaid;
  if (paymentStatus === 'paid') {
    amountPaid = roundMoney(invoiceTotal);
  } else if (paymentStatus === 'credit') {
    amountPaid = 0;
  } else if (paymentStatus === 'partial') {
    amountPaid = roundMoney(Number(amountPaidInput));
    if (!Number.isFinite(amountPaid) || amountPaid <= 0 || amountPaid >= invoiceTotal) {
      throw new Error('Enter an amount received greater than zero and below the invoice total.');
    }
  } else {
    throw new Error('Select a valid payment status.');
  }

  let amountTendered = amountPaid;
  if (paymentMethod === 'Cash' && paymentStatus !== 'credit') {
    const enteredTender = cashTenderedInput == null || String(cashTenderedInput).trim() === ''
      ? amountPaid
      : Number(cashTenderedInput);
    if (!Number.isFinite(enteredTender) || enteredTender < amountPaid) {
      throw new Error('Cash tendered must be equal to or greater than the amount applied to the invoice.');
    }
    amountTendered = roundMoney(enteredTender);
  }

  const changeDue = roundMoney(Math.max(0, amountTendered - amountPaid));
  const balanceDue = roundMoney(Math.max(0, invoiceTotal - amountPaid));

  return { amountPaid, amountTendered, changeDue, balanceDue };
}
