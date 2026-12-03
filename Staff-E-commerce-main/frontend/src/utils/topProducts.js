export const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
export const NO_DETAIL = 'Không có chi tiết';

/**
 * Xếp hạng sản phẩm của một năm từ bảng "Sản phẩm × quý" (cột theo thứ tự Q1..Q4 của năm đó):
 * theo tổng năm (rankBy = 'year') hoặc theo một quý (rankBy = 0..3). Chỉ lấy sản phẩm có doanh thu
 * ở tiêu chí xếp hạng; hòa thì xét tổng năm rồi tên sản phẩm.
 */
export function rankTopProducts(table, rankBy = 'year', limit = 10) {
  if (!table) return [];
  const value = row => (rankBy === 'year' ? Number(row.total ?? 0) : Number(row.values?.[rankBy] ?? 0));
  return table.rows
    .filter(row => row.label !== NO_DETAIL && value(row) > 0)
    .map(row => ({
      label: row.label,
      category: row.category,
      quarters: QUARTERS.map((_, i) => Number(row.values?.[i] ?? 0)),
      total: Number(row.total ?? 0),
      key: value(row),
    }))
    .sort((a, b) => b.key - a.key || b.total - a.total || a.label.localeCompare(b.label, 'vi'))
    .slice(0, limit)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
