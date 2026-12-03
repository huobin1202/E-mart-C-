import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankTopProducts } from '../src/utils/topProducts.js';

const row = (label, values, category = 'Đồ uống') => ({ label, values, total: values.reduce((a, b) => a + b, 0), category });
const table = {
  rows: [
    ...Array.from({ length: 12 }, (_, i) => row(`SP ${String(i + 1).padStart(2, '0')}`, [i * 10, 5, 0, i])),
    row('Không có chi tiết', [9999, 9999, 9999, 9999]),
    row('Hết hàng', [0, 0, 0, 0]),
  ],
};

test('top 10 by yearly total, descending, ranks 1..10, excludes rows without detail', () => {
  const top = rankTopProducts(table);
  assert.equal(top.length, 10);
  assert.deepEqual(top.map(r => r.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(top[0].label, 'SP 12');
  assert.ok(top.every((r, i) => i === 0 || top[i - 1].total >= r.total));
  assert.ok(!top.some(r => r.label === 'Không có chi tiết' || r.label === 'Hết hàng'));
  assert.deepEqual(top[0].quarters, [110, 5, 0, 11]);
});

test('ranking by a quarter uses that quarter, skips products with no sales in it, ties fall back to total then name', () => {
  const q2 = rankTopProducts(table, 1);
  assert.equal(q2.length, 10);
  assert.equal(q2[0].label, 'SP 12', 'equal Q2 values are ordered by yearly total');
  assert.equal(rankTopProducts(table, 2).length, 0, 'no product sold in Q3');
  const tie = rankTopProducts({ rows: [row('Bánh', [5, 0, 0, 0]), row('Áo', [5, 0, 0, 0])] });
  assert.deepEqual(tie.map(r => r.label), ['Áo', 'Bánh']);
});

test('fewer than 10 products and missing table', () => {
  assert.equal(rankTopProducts({ rows: [row('A', [1, 0, 0, 0])] }).length, 1);
  assert.deepEqual(rankTopProducts(null), []);
});
