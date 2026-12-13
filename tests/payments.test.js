import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePaymentSettlement } from '../src/modules/payments.js';

test('paid cash sales separate invoice payment from cash tendered and change', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90,paymentStatus:'paid',paymentMethod:'Cash',cashTenderedInput:'100'}),
    {amountPaid:90,amountTendered:100,changeDue:10,balanceDue:0}
  );
});

test('blank cash tender means the exact amount due was handed over', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90,paymentStatus:'paid',paymentMethod:'Cash',cashTenderedInput:''}),
    {amountPaid:90,amountTendered:90,changeDue:0,balanceDue:0}
  );
});

test('partial cash payment records the amount applied, cash tendered and change separately', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90,paymentStatus:'partial',paymentMethod:'Cash',amountPaidInput:'40',cashTenderedInput:'50'}),
    {amountPaid:40,amountTendered:50,changeDue:10,balanceDue:50}
  );
});

test('partial card or bank payment does not create cash change', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90,paymentStatus:'partial',paymentMethod:'Card',amountPaidInput:'40',cashTenderedInput:'100'}),
    {amountPaid:40,amountTendered:40,changeDue:0,balanceDue:50}
  );
});

test('credit sales have no tender or change and retain the full balance', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90,paymentStatus:'credit',paymentMethod:'Cash',cashTenderedInput:'100'}),
    {amountPaid:0,amountTendered:0,changeDue:0,balanceDue:90}
  );
});

test('cash tender below the amount applied to the invoice is rejected', () => {
  assert.throws(
    () => calculatePaymentSettlement({total:90,paymentStatus:'paid',paymentMethod:'Cash',cashTenderedInput:'89.99'}),
    /Cash tendered must be equal to or greater/
  );
});

test('partial payments reject zero, negative, full-total and invalid amounts', () => {
  for (const value of ['0','-1','90','not-a-number','']) {
    assert.throws(
      () => calculatePaymentSettlement({total:90,paymentStatus:'partial',paymentMethod:'Cash',amountPaidInput:value}),
      /Enter an amount received/
    );
  }
});

test('cash settlement rounds both tender and change to currency minor units', () => {
  assert.deepEqual(
    calculatePaymentSettlement({total:90.005,paymentStatus:'paid',paymentMethod:'Cash',cashTenderedInput:'100.105'}),
    {amountPaid:90.01,amountTendered:100.11,changeDue:10.1,balanceDue:0}
  );
});
