import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCustomerName, findCustomerByName, findUnlinkedNamedSales, shouldAutoSaveCustomer } from '../src/modules/customer-autosave.js';

test('customer names normalize spaces and case for repeat purchase recognition', () => {
  assert.equal(normalizeCustomerName('  AHMAD   KHAN '), 'ahmad khan');
  assert.equal(findCustomerByName('ahmad khan', [{id:'C1',name:'Ahmad Khan'}]).id, 'C1');
});

test('walk-in name is auto-saved on the fifth purchase, not before', () => {
  const sales = Array.from({length:3}, (_,index)=>({id:`S${index}`,customerName:'Ahmad Khan'}));
  assert.equal(shouldAutoSaveCustomer('ahmad khan', sales, 'paid', 5), false);
  assert.equal(shouldAutoSaveCustomer('Ahmad Khan', [...sales,{id:'S4',customerName:'Ahmad Khan'}], 'paid', 5), true);
});

test('credit customers are saved immediately even before five purchases', () => {
  assert.equal(shouldAutoSaveCustomer('New credit customer', [], 'credit', 5), true);
  assert.equal(shouldAutoSaveCustomer('New partial customer', [], 'partial', 5), true);
});

test('only prior unlinked sales with the same exact normalized name are associated', () => {
  const sales = [
    {id:'S1',customerName:'Ahmad Khan'},
    {id:'S2',customerName:'  AHMAD   KHAN '},
    {id:'S3',customerName:'Ahmad Khan',customerId:'C1'},
    {id:'S4',customerName:'Ali Khan'}
  ];
  assert.deepEqual(findUnlinkedNamedSales('Ahmad Khan', sales).map(row=>row.id), ['S1','S2']);
});


test('generic walk-in checkout is never auto-saved as a named customer', () => {
  const sales = Array.from({length: 8}, (_, index) => ({ id: `W${index}`, customerName: 'Walk-in Customer' }));
  assert.equal(shouldAutoSaveCustomer('Walk-in Customer', sales, 'paid', 5), false);
});
