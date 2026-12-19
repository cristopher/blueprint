const test = require('node:test');
const assert = require('node:assert/strict');
const { budgetBalanceClp, clpToUf, ufToClp } = require('@destraba/shared');

test('account balance deducts open commitments and accrued expenses once, preserving unknowns', () => {
  const account = { budgetClp: '20000000', committedClp: '18000000', spentClp: '0' };
  assert.equal(budgetBalanceClp(account), '2000000');
  assert.equal(budgetBalanceClp({ ...account, committedClp: '17600000', spentClp: '400000' }), '2000000');
  assert.equal(budgetBalanceClp({ ...account, spentClp: '3000000' }), '-1000000');
  for (const field of Object.keys(account)) {
    assert.equal(budgetBalanceClp({ ...account, [field]: null }), null);
  }
});

test('UF presentation rounds to hundredths exactly, with halves away from zero', () => {
  assert.equal(clpToUf('1', '200'), '0.01');
  assert.equal(clpToUf('-1', '200'), '-0.01');
  assert.equal(clpToUf('-1', '200.01'), '0.00');
  assert.equal(clpToUf('9007199254740993', '0.1'), '90071992547409930.00');
  assert.equal(clpToUf('123456', '40003.82'), '3.09');
});

test('UF postings round once to whole CLP and retain all input decimals', () => {
  assert.equal(ufToClp('1.5', '40001'), '60002');
  assert.equal(ufToClp('-1.5', '40001'), '-60002');
  assert.equal(ufToClp('0.4999999999999999999', '1'), '0');
  assert.equal(ufToClp('0.05', '39999.99'), '2000');
  assert.equal(ufToClp('9007199254740993.25', '2'), '18014398509481987');
});

test('money rejects lossy numbers, exponents, separators, fractional CLP and invalid rates', () => {
  for (const value of [100, '1e2', '1,00', ' 1', '1.0', '', '1\n', null]) {
    assert.throws(() => clpToUf(value, '40000'), { name: 'ZodError' });
  }
  for (const rate of ['-1', '0', '0.00', 'NaN', '1e2', 40000, null]) {
    assert.throws(() => clpToUf('10', rate), { name: 'ZodError' });
    assert.throws(() => ufToClp('10', rate), { name: 'ZodError' });
  }
});
