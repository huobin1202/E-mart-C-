import { useEffect, useMemo, useState } from 'react';
import QuarterTopChart from './QuarterTopChart';
import { quarterRange } from '../../utils/reportPeriods';
import { NO_DETAIL, QUARTERS, rankTopProducts } from '../../utils/topProducts';

const TOP_OPTIONS = [5, 10];
const quarterName = i => `Quý ${i + 1}`;
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Bảng "Sản phẩm × quý và năm" (cột dạng "2026/Q1") → bảng 4 quý của một năm, đúng dạng rankTopProducts cần.
 * Quý nằm ngoài kỳ đang xem có index -1 (giá trị 0).
 */
function yearSlice(table, year) {
  const index = QUARTERS.map((_, i) => table.columns.indexOf(`${year}/Q${i + 1}`));
  const pick = values => index.map(ci => (ci < 0 ? 0 : Number(values?.[ci] ?? 0)));
  return {
    index,
    rows: table.rows.map(row => {
      const values = pick(row.values);
      return { ...row, values, total: values.reduce((a, b) => a + b, 0) };
    }),
  };
}

/**
 * Phần tổng hợp của bảng sản phẩm (thay cho mục "Tiền bán sản phẩm theo quý" cũ):
 * bộ lọc của bảng + chọn năm / xếp hạng / Top N, 3 ô tổng hợp và biểu đồ Top N từng quý.
 * Mọi số liệu tính từ chính bảng đang hiển thị, nên đi theo bộ lọc tên/SKU, danh mục và kỳ báo cáo.
 */
export default function ProductQuarterOverview({ table, todayIso, filters, afterFilters }) {
  const years = useMemo(() => [...new Set(table.columns.map(column => column.split('/')[0]))], [table.columns]);
  const [chosenYear, setChosenYear] = useState('');
  const year = years.includes(chosenYear) ? chosenYear : years[years.length - 1];
  const [rankBy, setRankBy] = useState('year');
  const [topN, setTopN] = useState(10);

  const slice = useMemo(() => yearSlice(table, year), [table, year]);
  const isFuture = i => quarterRange(Number(year), i + 1).from > todayIso;
  const available = i => slice.index[i] >= 0 && !isFuture(i);
  // Đổi năm/kỳ mà quý đang xếp hạng không còn số liệu thì quay về cả năm.
  useEffect(() => {
    if (rankBy !== 'year' && (slice.index[rankBy] < 0 || quarterRange(Number(year), rankBy + 1).from > todayIso)) setRankBy('year');
  }, [rankBy, slice, year, todayIso]);

  const products = slice.rows.filter(row => row.label !== NO_DETAIL);
  const top = rankTopProducts(slice, rankBy, topN);
  const scopeValue = row => (rankBy === 'year' ? row.total : row.values[rankBy]);
  const topTotal = top.reduce((sum, row) => sum + (rankBy === 'year' ? row.total : row.quarters[rankBy]), 0);
  const scopeRevenue = products.reduce((sum, row) => sum + scopeValue(row), 0);
  const quarterTotals = QUARTERS.map((_, i) => top.reduce((sum, row) => sum + row.quarters[i], 0));
  const bestQuarter = quarterTotals.some(v => v > 0) ? quarterTotals.indexOf(Math.max(...quarterTotals)) : -1;
  const scopeLabel = rankBy === 'year' ? `cả năm ${year}` : `${quarterName(rankBy)}/${year}`;
  const groups = QUARTERS.map((_, i) => ({
    key: i,
    label: quarterName(i),
    future: isFuture(i),
    items: available(i) ? rankTopProducts(slice, i, topN).map(item => ({ label: item.label, value: item.key })) : [],
    dim: rankBy !== 'year' && rankBy !== i,
  }));

  return <>
    <div className="product-filter-panel">
      {filters}
      <div className="product-overview-controls" role="group" aria-label="Tổng hợp và biểu đồ">
        <span className="product-overview-controls-title">Tổng hợp & biểu đồ <small>(đổi ngay, không cần Áp dụng)</small></span>
        {years.length > 1 && <label>Năm<select value={year} onChange={e => setChosenYear(e.target.value)}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>}
        <label>Xếp hạng theo<select value={String(rankBy)} onChange={e => setRankBy(e.target.value === 'year' ? 'year' : Number(e.target.value))}>
          <option value="year">Cả năm</option>
          {QUARTERS.map((_, i) => <option key={i} value={i} disabled={!available(i)}>{quarterName(i)}{isFuture(i) ? ' (chưa đến)' : slice.index[i] < 0 ? ' (ngoài kỳ)' : ''}</option>)}
        </select></label>
        <label>Hiển thị<select value={topN} onChange={e => setTopN(Number(e.target.value))}>{TOP_OPTIONS.map(n => <option key={n} value={n}>Top {n}</option>)}</select></label>
      </div>
    </div>
    {afterFilters}

    <div className="product-overview">
      <div className="top-products-kpis">
        <div className="is-blue">Tổng tiền Top {top.length} · {scopeLabel}<strong>{vnd.format(topTotal)}</strong></div>
        <div className="is-green">Tỷ trọng trong doanh thu sản phẩm<strong>{scopeRevenue > 0 ? percent.format(topTotal / scopeRevenue) : '—'}</strong></div>
        <div className="is-amber">Quý bán cao nhất<strong>{bestQuarter >= 0 ? quarterName(bestQuarter) : '—'}</strong>{bestQuarter >= 0 && <small>{vnd.format(quarterTotals[bestQuarter])}</small>}</div>
      </div>
      <h3>Top {topN} sản phẩm theo quý · năm {year}</h3>
      <p className="report-note">Mỗi quý xếp theo tiền bán trong chính quý đó, theo bộ lọc sản phẩm đang áp dụng. Tiền đã gồm giảm giá, phân bổ theo hóa đơn đã thanh toán. Đơn vị: đồng.</p>
      <QuarterTopChart groups={groups} height={320} />
    </div>
  </>;
}
