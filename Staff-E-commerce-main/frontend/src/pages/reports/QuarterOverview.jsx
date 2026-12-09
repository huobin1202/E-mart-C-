import { useEffect, useId, useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import ProductTopChart from './ProductTopChart';
import ProductQuarterChart from './ProductQuarterChart';
import { useLatestRequest } from '../../hook/useLatestRequest';
import { invoiceStatistics } from '../../api/invoiceStatisticsApi';
import { MAX_YEAR_SPAN, yearRange } from '../../utils/reportPeriods';
import { downloadTableXlsx } from '../../utils/xlsxExport';

const periodNames = { month: 'tháng', quarter: 'quý', year: 'năm' };
const CHART_LIMIT = 10;
const slug = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const analyticPeriodLabel = key => {
  const [yearPart, periodPart] = String(key).split('/');
  if (!periodPart) return yearPart;
  return periodPart.startsWith('Q') ? periodPart : `T${periodPart}`;
};

/** Independent period/year report for one of the three analytic tables. */
export default function QuarterOverview({ entity, initialYear, renderTable }) {
  const titleId = useId();
  const [period, setPeriod] = useState('quarter');
  const [year, setYear] = useState(initialYear);
  const [table, setTable] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [selectedLabel, setSelectedLabel] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [display, setDisplay] = useState('5');
  const topN = display === 'all' ? Infinity : Number(display);
  const run = useLatestRequest();
  const years = useMemo(() => Array.from({ length: MAX_YEAR_SPAN + 1 }, (_, i) => initialYear - i), [initialYear]);

  useEffect(() => { setYear(initialYear); }, [initialYear]);
  useEffect(() => {
    let active = true;
    setStatus('loading'); setError('');
    // Xem theo năm: lấy cả khoảng tối đa backend cho phép, rồi chỉ giữ các năm có dữ liệu (lọc ở visibleTable).
    const range = period === 'year' ? { from: `${initialYear - MAX_YEAR_SPAN}-01-01`, to: `${initialYear}-12-31` } : yearRange(year);
    run(signal => invoiceStatistics({ ...range, period }, 'json', { signal })).then(outcome => {
      if (!active || outcome.stale) return;
      if (outcome.error) { setStatus('error'); setError(outcome.error.message); return; }
      const found = outcome.result.tables?.find(item => item.title.startsWith(entity.tablePrefix));
      setTable(found ?? { title: entity.heading, columns: [], rows: [], totals: [], grandTotal: 0 });
      setStatus('success');
    });
    return () => { active = false; };
  }, [entity, initialYear, period, reloadKey, run, year]);

  const visibleTable = useMemo(() => {
    if (!table) return null;
    if (period !== 'year') return table;
    // Bỏ các năm không có hóa đơn nào (tổng cột = 0).
    const keep = table.columns.map((_, i) => i).filter(i => table.rows.some(row => Number(row.values?.[i] ?? 0) !== 0));
    const pick = values => keep.map(i => values?.[i] ?? 0);
    return { ...table, columns: keep.map(i => table.columns[i]), rows: table.rows.map(row => ({ ...row, values: pick(row.values) })), totals: pick(table.totals) };
  }, [period, table]);
  const yearLabel = period === 'year'
    ? (visibleTable?.columns.length > 1 ? `các năm ${visibleTable.columns[0]}–${visibleTable.columns[visibleTable.columns.length - 1]}`
      : visibleTable?.columns.length === 1 ? `năm ${visibleTable.columns[0]}` : 'các năm có dữ liệu')
    : `năm ${year}`;
  const selectedRow = visibleTable?.rows.find(row => row.label === selectedLabel) ?? null;
  const toggle = label => setSelectedLabel(current => current === label ? null : label);
  const heading = `${entity.heading} theo ${periodNames[period]}`;
  const displayedRows = useMemo(() => (visibleTable?.rows ?? [])
    .filter(row => display === 'all' || (Number(row.total) > 0 && !entity.exclude?.(row.label)))
    .sort((a, b) => display === 'all' ? a.label.localeCompare(b.label, 'vi') : Number(b.total) - Number(a.total) || a.label.localeCompare(b.label, 'vi'))
    .slice(0, topN)
    .map((row, index) => ({ ...row, rank: index + 1, key: Number(row.total), quarters: row.values.map(Number) })), [display, entity, topN, visibleTable]);
  const topRows = displayedRows.filter(row => Number(row.total) > 0);
  const topTotals = visibleTable?.columns.map((_, index) => displayedRows.reduce((sum, row) => sum + Number(row.values[index] ?? 0), 0)) ?? [];
  const topTotal = displayedRows.reduce((sum, row) => sum + Number(row.total ?? 0), 0);
  const bestPeriod = topTotals.length && Math.max(...topTotals) > 0 ? topTotals.indexOf(Math.max(...topTotals)) : -1;
  const rankedTable = visibleTable ? { ...visibleTable, rows: topRows, totals: topTotals, grandTotal: topTotal } : null;
  // Biểu đồ chỉ vẽ tối đa CHART_LIMIT dòng doanh thu cao nhất; phần còn lại gộp thành "Khác" để tổng vẫn khớp bảng.
  const chartRows = useMemo(() => {
    if (topRows.length <= CHART_LIMIT) return topRows;
    const sorted = [...topRows].sort((a, b) => Number(b.total) - Number(a.total));
    const rest = sorted.slice(CHART_LIMIT);
    const others = { label: `Khác (${rest.length} ${entity.noun})`, isOther: true, total: rest.reduce((sum, row) => sum + Number(row.total), 0),
      quarters: topRows[0].quarters.map((_, i) => rest.reduce((sum, row) => sum + row.quarters[i], 0)) };
    return [...sorted.slice(0, CHART_LIMIT), others];
  }, [entity, topRows]);

  function exportExcel() {
    if (!visibleTable) return;
    const extra = entity.extraColumns ?? [];
    downloadTableXlsx({
      fileName: `thong-ke-${entity.fileKey}-${period}${period === 'year' ? '' : `-${year}`}`,
      sheetName: period === 'year' ? `${entity.firstHeader} theo năm` : `${entity.firstHeader} ${year}`,
      title: heading,
      notes: ['Tính theo hóa đơn đã thanh toán. Đơn vị: đồng.'],
      header: [entity.firstHeader, ...extra.map(c => c.header), ...rankedTable.columns.map(analyticPeriodLabel), `Tổng ${periodNames[period]}`],
      rows: rankedTable.rows.map(row => [row.label, ...extra.map(c => c.value(row)), ...row.values, row.total]),
      footer: ['Tổng Top', ...extra.map(() => null), ...rankedTable.totals, rankedTable.grandTotal],
    });
  }

  return <div className="product-report-cards" data-period={period}>
    <section className="product-card" aria-labelledby={titleId}>
      <header className="product-card-head product-card-head-row">
        <div><h3 id={titleId}>{heading}</h3><p>{display === 'all' ? `Tất cả ${entity.noun}` : `Top ${topN} ${entity.noun}`} · {yearLabel} · Tính theo hóa đơn đã thanh toán</p></div>
        <button type="button" className="product-card-export" onClick={exportExcel} disabled={status !== 'success' || !visibleTable?.rows.length}>
          <FileSpreadsheet size={15} aria-hidden="true" />Xuất Excel
        </button>
      </header>
      <div className="product-card-toolbar">
        <div role="radiogroup" aria-label={`Kỳ thống kê ${entity.noun}`} className="product-card-tabs">
          {Object.entries(periodNames).map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={period === key}
            className={period === key ? 'is-active' : ''} onClick={() => setPeriod(key)}>{label[0].toUpperCase() + label.slice(1)}</button>)}
        </div>
        {period !== 'year' && <label>Năm<select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>}
        <label>Hiển thị<select value={display} onChange={e => setDisplay(e.target.value)}><option value="all">Tất cả</option><option value="5">Top 5</option><option value="10">Top 10</option></select></label>
      </div>
      {status === 'loading' && <p role="status" className="report-note">Đang cập nhật thống kê theo {periodNames[period]}{period === 'year' ? '' : ` ${year}`}…</p>}
      {status === 'error' && <p role="alert" className="report-error">{error} <button type="button" onClick={() => setReloadKey(key => key + 1)}>Thử lại</button></p>}
      {visibleTable && <div aria-busy={status === 'loading' || undefined} style={{ opacity: status === 'loading' ? 0.65 : 1 }}>
        {rankedTable.rows.length
          ? renderTable({ table: rankedTable, selected: selectedLabel, onSelect: toggle, periodFormatter: analyticPeriodLabel })
          : <p className="report-note">{period === 'year' ? 'Chưa có hóa đơn nào.' : 'Không có dữ liệu trong năm đã chọn.'}</p>}
      </div>}
    </section>
    <section className="product-card product-card-chart" aria-label={`Biểu đồ ${entity.noun}`}>
      {selectedRow ? <ProductQuarterChart row={selectedRow} columns={visibleTable.columns.map(analyticPeriodLabel)} period={periodNames[period]} entity={entity.noun} onClose={() => setSelectedLabel(null)} /> : <>
        <header className="product-card-head"><h3>{entity.chartTitle.replace(/theo quý/i, `theo ${periodNames[period]}`)}</h3><p className="product-card-accent">{entity.allLabel} · {yearLabel}</p></header>
        {visibleTable && topRows.length ? <div aria-busy={status === 'loading' || undefined} style={{ opacity: status === 'loading' ? 0.65 : 1 }}>
          <div className="top-products-kpis">
            <div className="is-blue">{display === 'all' ? 'Tổng tiền tất cả' : `Tổng tiền Top ${topRows.length}`}<strong>{vnd.format(topTotal)}</strong></div>
            <div className="is-amber">Kỳ cao nhất<strong>{bestPeriod >= 0 ? analyticPeriodLabel(visibleTable.columns[bestPeriod]) : '—'}</strong>{bestPeriod >= 0 && <small>{vnd.format(topTotals[bestPeriod])}</small>}</div>
          </div>
          <ProductTopChart products={chartRows} quarters={visibleTable.columns.map(column => ({ label: analyticPeriodLabel(column), future: false, dim: false }))} />
        </div> : <p className="report-note">{status === 'loading' ? 'Đang tải biểu đồ…' : `Chưa có ${entity.noun} có doanh thu trong kỳ.`}</p>}
      </>}
    </section>
  </div>;
}
