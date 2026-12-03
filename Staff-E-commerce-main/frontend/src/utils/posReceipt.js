export const POINT_VALUE = 1000;

/**
 * Tách giảm giá của đơn POS thành phần khuyến mãi và phần đổi điểm (1 điểm = 1.000 ₫),
 * vì backend lưu chung một cột discount.
 */
export function splitDiscount(order) {
  const points = Number(order?.pointsUsed || 0) * POINT_VALUE;
  const total = Number(order?.discount || 0);
  return { promotion: Math.max(0, total - points), points: Math.min(points, total) };
}
