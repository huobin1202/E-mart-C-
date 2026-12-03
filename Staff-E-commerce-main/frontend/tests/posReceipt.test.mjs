import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDiscount } from '../src/utils/posReceipt.js';

test('tách giảm giá thành khuyến mãi và điểm', () => {
  assert.deepEqual(splitDiscount({ discount: 25000, pointsUsed: 5 }), { promotion: 20000, points: 5000 });
  assert.deepEqual(splitDiscount({ discount: 5000, pointsUsed: 5 }), { promotion: 0, points: 5000 });
  assert.deepEqual(splitDiscount({ discount: 30000, pointsUsed: 0 }), { promotion: 30000, points: 0 });
  assert.deepEqual(splitDiscount({}), { promotion: 0, points: 0 });
});
