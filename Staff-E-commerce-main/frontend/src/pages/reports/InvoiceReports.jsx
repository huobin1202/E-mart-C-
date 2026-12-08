import { useCallback, useEffect, useState } from 'react';
import FinancialBarChart from './FinancialBarChart';
import { FileSpreadsheet } from 'lucide-react';
import QuarterOverview from './QuarterOverview';
import { useLatestRequest } from '../../hook/useLatestRequest';
import { MAX_YEAR_SPAN, currentQuarter, financialSeries, formatViDate, periodLabel, quarterRange, validateDateRange, yearRange } from '../../utils/reportPeriods';
import { NO_DETAIL } from '../../utils/topProducts';
import { downloadTableXlsx } from '../../utils/xlsxExport';
import { invoiceStatistics, vietnamToday } from '../../api/invoiceStatisticsApi';
import { getAllCategories } from '../../api/categoryApi';
import './invoiceReports.css';

const money = value => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value);

function PivotTable({ table, start = 0, end = table.columns.length, interactive = false, selected = null, onSelect, totalLabel = 'TC toàn kỳ' }) {
  const isProduct = table.title.startsWith('Sản phẩm');
  // Nhấn một dòng để mở biểu đồ riêng của dòng đó (QuarterOverview giữ dòng đang chọn).
  const canSelect = interactive && Boolean(onSelect);
  const firstHeader = table.title === FINANCIAL_TITLE ? 'Chỉ tiêu' : (table.title.match(/^(Nhân viên|Khách hàng|Sản phẩm)/)?.[1] ?? 'Chỉ tiêu / Đối tượng');
  const columns = table.columns.slice(start, end);
  return <div className={interactive ? `report-scroll${canSelect ? ' product-card-scroll' : ''}` : undefined}><table className="pivot-table">
      <thead><tr><th>{firstHeader}</th>{columns.map(c => <th key={c}>{periodLabel(c)}</th>)}<th className="pivot-total-col">{totalLabel}</th></tr></thead>
      <tbody>{table.rows.map((row, index) => <tr key={index}
        onClick={canSelect ? () => onSelect(row.label) : undefined}
        className={[row.label === 'Lợi nhuận' && 'is-profit', canSelect && 'product-report-row', canSelect && selected === row.label && 'is-selected'].filter(Boolean).join(' ') || undefined}>
        <th scope="row">
          {canSelect ? <button type="button" className="product-report-select" aria-expanded={selected === row.label}
            onClick={event => { event.stopPropagation(); onSelect(row.label); }}>{row.label}</button> : row.label}
          {isProduct && (row.category || row.price != null) && <small className="pivot-row-meta">{[row.category, row.price != null && `Giá bán: ${money(row.price)} ₫`].filter(Boolean).join(' · ')}</small>}
        </th>
        {row.values.slice(start, end).map((v, c) => <td key={c} className={Number(v) === 0 ? 'is-zero' : undefined}>{money(v)}</td>)}<td className="pivot-total-col"><strong>{money(row.total)}</strong></td>
      </tr>)}</tbody>
      {table.totals.length > 0 && <tfoot><tr><th>Tổng cộng</th>{table.totals.slice(start, end).map((v, c) => <td key={c}>{money(v)}</td>)}<td className="pivot-total-col">{money(table.grandTotal)}</td></tr></tfoot>}
    </table></div>;
}

/** Xuất đúng một bảng của báo cáo (như đang hiển thị) ra file Excel. */
function exportPivot(table, label) {
  const isFinancial = table.title === FINANCIAL_TITLE;
  downloadTableXlsx({
    fileName: `${isFinancial ? 'thu-chi-loi-nhuan' : 'bang-thong-ke'}-${label.replace(/[^0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    sheetName: isFinancial ? 'Thu chi loi nhuan' : table.title,
    title: table.title,
    notes: [label, 'Đơn vị: đồng.'],
    header: [isFinancial ? 'Chỉ tiêu' : 'Đối tượng', ...table.columns.map(periodLabel), 'Tổng toàn kỳ'],
    rows: table.rows.map(row => [row.label, ...row.values.map(Number), Number(row.total)]),
    footer: table.totals.length > 0 ? ['Tổng cộng', ...table.totals.map(Number), Number(table.grandTotal)] : undefined,
  });
}

const PRODUCT_ENTITY = {
  noun: 'sản phẩm', heading: 'Thống kê sản phẩm theo quý', allLabel: 'Tất cả sản phẩm', firstHeader: 'Sản phẩm', chartTitle: 'Tiền bán theo quý',
  valueLabel: 'tiền bán', fileKey: 'san-pham', exclude: label => label === NO_DETAIL,
  extraColumns: [{ header: 'Danh mục', value: row => row.category ?? '' }, { header: 'Giá bán bình quân', value: row => (row.price == null ? null : Number(row.price)) }],
};
const PARTY_ENTITIES = {
  'Nhân viên': {
    noun: 'nhân viên', heading: 'Doanh thu nhân viên theo quý', allLabel: 'Tất cả nhân viên', firstHeader: 'Nhân viên', chartTitle: 'Doanh thu theo quý',
    valueLabel: 'doanh thu', fileKey: 'nhan-vien', exclude: label => label === 'Chưa gán nhân viên',
    excludedNote: 'Hóa đơn "Chưa gán nhân viên" không xếp hạng.',
  },
  'Khách hàng': {
    noun: 'khách hàng', heading: 'Khách hàng mua theo quý', allLabel: 'Tất cả khách hàng', firstHeader: 'Khách hàng', chartTitle: 'Tiền mua theo quý',
    valueLabel: 'tiền mua', fileKey: 'khach-hang', exclude: label => label === 'Khách lẻ',
    excludedNote: '"Khách lẻ" (không đăng ký) không xếp hạng.',
  },
};
const partyPrefix = title => Object.keys(PARTY_ENTITIES).find(prefix => title.startsWith(prefix));

/**
 * Backend chỉ trả nhân viên / khách hàng theo NĂM. Gọi báo cáo cho từng quý của một năm (cắt theo khoảng đang xem)
 * rồi ghép lại thành bảng "đối tượng × quý" cùng dạng với bảng sản phẩm.
 */
async function loadPartyQuarters({ year, from, to, today, signal }) {
  const quarters = [1, 2, 3, 4].map(q => {
    const range = quarterRange(year, q);
    return { q, from: range.from < from ? from : range.from, to: range.to > to ? to : range.to };
  }).filter(r => r.from <= r.to);
  const fetched = quarters.filter(r => r.from <= today);
  const results = await Promise.all(fetched.map(r => invoiceStatistics({ from: r.from, to: r.to, period: 'year' }, 'json', { signal })));
  const columns = quarters.map(r => `${year}/Q${r.q}`);
  const build = prefix => {
    const rows = new Map();
    results.forEach((result, k) => {
      const column = quarters.indexOf(fetched[k]);
      result.tables.find(table => table.title.startsWith(prefix))?.rows.forEach(row => {
        const entry = rows.get(row.label) ?? { label: row.label, values: columns.map(() => 0) };
        entry.values[column] += Number(row.total ?? 0);
        rows.set(row.label, entry);
      });
    });
    const list = [...rows.values()].map(row => ({ ...row, total: row.values.reduce((a, b) => a + b, 0) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
    const totals = columns.map((_, i) => list.reduce((sum, row) => sum + row.values[i], 0));
    return { title: `${prefix} × quý`, columns, rows: list, totals, grandTotal: totals.reduce((a, b) => a + b, 0) };
  };
  return Object.fromEntries(Object.keys(PARTY_ENTITIES).map(prefix => [prefix, build(prefix)]));
}
export function DailyInvoiceSummary({ onRefresh } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try {
      const today = vietnamToday();
      setData(await invoiceStatistics({ from: today, to: today, period: 'year' }));
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  return <section className="invoice-report daily-invoices">
    <div className="report-toolbar"><h2>Hóa đơn hôm nay (giờ Việt Nam)</h2><button onClick={() => { load(); onRefresh?.(); }} disabled={loading}>{loading ? 'Đang tải…' : 'Làm mới'}</button></div>
    {error && <p role="alert" className="report-error">{error}</p>}
    {data && <div className="report-kpis"><div className="kpi-blue">Tổng tiền trong ngày<strong>{money(data.revenue)} ₫</strong></div><div className="kpi-teal">Số hóa đơn đã thanh toán<strong>{data.invoiceCount}</strong></div></div>}
    <small className="report-note">Dữ liệu cache 10 phút; cập nhật lại sau thay đổi dữ liệu.</small>
  </section>;
}

const FINANCIAL_TITLE = 'Tổng thu, tổng chi và lợi nhuận';
const findFinancial = report => report?.tables?.find(table => table.title === FINANCIAL_TITLE) ?? report?.tables?.[0];

/** What a request covers. The label shown above the numbers always comes from the data's own request. */
function reportRequest(selection) {
  if (selection.mode === 'range') {
    return { from: selection.from, to: selection.to, period: selection.period, label: `${formatViDate(selection.from)} – ${formatViDate(selection.to)}` };
  }
  const range = yearRange(selection.year);
  // Show all four quarters of the selected year.
  return { ...range, period: 'quarter', label: `Năm ${selection.year} · ${formatViDate(range.from)} – ${formatViDate(range.to)}` };
}

export default function InvoiceReports() {
  const today = vietnamToday();
  const initial = currentQuarter(today);
  const defaultSelection = { mode: 'quarter', year: initial.year, quarter: initial.quarter, from: `${initial.year}-01-01`, to: today, period: 'quarter' };
  const [selection, setSelection] = useState(defaultSelection);
  const [draftRange, setDraftRange] = useState({ from: defaultSelection.from, to: defaultSelection.to, period: 'quarter' });
  const [rangeError, setRangeError] = useState('');
  // Keep every supported year available, including years with no transactions.
  const [years] = useState(() => Array.from({ length: MAX_YEAR_SPAN + 1 }, (_, i) => initial.year - i));
  const [applied, setApplied] = useState(null);
  const [report, setReport] = useState(null);
  const [reportStatus, setReportStatus] = useState('loading');
  const [error, setError] = useState('');
  const [chart, setChart] = useState({ points: [], title: '', caption: '', highlightKey: null });
  const [chartStatus, setChartStatus] = useState('loading');
  const [chartError, setChartError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [categories, setCategories] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [productSort, setProductSort] = useState('name');
  const [productError, setProductError] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [partyYearChoice, setPartyYearChoice] = useState(null);
  const [parties, setParties] = useState({ status: 'idle', key: '', tables: null, error: '' });
  const runReport = useLatestRequest();
  const runParties = useLatestRequest();
  const runChart = useLatestRequest();
  const busy = reportStatus === 'loading' || exporting;

  const loadReport = useCallback(async (next, productOnly = false) => {
    setReportStatus('loading'); setError(''); setProductError('');
    const { from, to, period, productSearch: search, categoryId: category, productSort: sort } = next;
    const outcome = await runReport(signal => invoiceStatistics({ from, to, period, productSearch: search, categoryId: category, productSort: sort }, 'json', { signal }));
    if (outcome.stale) return;
    if (outcome.error) {
      setReportStatus('error');
      if (productOnly) setProductError(outcome.error.message); else setError(outcome.error.message);
      return;
    }
    setReport(outcome.result); setApplied({ ...next }); setReportStatus('success');
    if (next.mode === 'range') {
      setChart({ points: financialSeries(findFinancial(outcome.result)), title: 'Biểu đồ thu – chi – lợi nhuận', caption: `${next.label} · gom theo ${periodNames[next.period]}`, highlightKey: null });
      setChartStatus('success');
    }
  }, [runReport]);

  // Quarter mode: the bar chart compares every quarter of the selected year (up to today), the selected one highlighted.
  const loadQuarterChart = useCallback(async (year) => {
    setChartStatus('loading'); setChartError('');
    const range = yearRange(year);
    const outcome = await runChart(signal => invoiceStatistics({ ...range, period: 'quarter' }, 'json', { signal }));
    if (outcome.stale) return;
    if (outcome.error) { setChartStatus('error'); setChartError(outcome.error.message); return; }
    setChart({ points: financialSeries(findFinancial(outcome.result)), title: `Biểu đồ theo quý · năm ${year}`, caption: `Đầy đủ 4 quý · ${formatViDate(range.from)} – ${formatViDate(range.to)}`, highlightKey: null });
    setChartStatus('success');
  }, [runChart]);

  const productFilters = () => ({ productSearch: productSearch.trim() || undefined, categoryId: categoryId || undefined, productSort });

  const apply = (next, keepProductFilters = true) => {
    const request = { mode: next.mode, year: next.year, quarter: next.quarter, ...reportRequest(next), ...(keepProductFilters ? productFilters() : { productSort: 'name' }) };
    setSelection(next);
    loadReport(request);
    if (next.mode === 'quarter') loadQuarterChart(next.year, next.quarter);
  };

  useEffect(() => {
    apply(defaultSelection, false);
    getAllCategories().then(setCategories).catch(() => setCategoryError('Không tải được danh mục. Vui lòng tải lại trang.'));
    // Runs once on open; later loads are triggered by the filter controls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseYear = year => apply({ ...selection, mode: 'quarter', year });
  const switchMode = mode => {
    if (mode === selection.mode) return;
    setRangeError('');
    if (mode === 'quarter') apply({ ...selection, mode });
    else setSelection({ ...selection, mode }); // a date range is applied with the "Xem báo cáo" button
  };
  const applyRange = event => {
    event.preventDefault();
    const message = validateDateRange(draftRange.from, draftRange.to);
    setRangeError(message);
    if (!message) apply({ ...selection, mode: 'range', ...draftRange });
  };
  const resetToCurrent = () => {
    setProductSearch(''); setCategoryId(''); setProductSort('name'); setRangeError('');
    setDraftRange({ from: defaultSelection.from, to: defaultSelection.to, period: 'quarter' });
    apply(defaultSelection, false);
  };

  function applyProducts(event) {
    event.preventDefault();
    if (!applied) return;
    loadReport({ ...applied, productSearch: productSearch.trim(), categoryId: categoryId || undefined, productSort }, true);
  }
  function clearProducts() {
    setProductSearch(''); setCategoryId(''); setProductSort('name');
    if (applied) loadReport({ ...applied, productSearch: undefined, categoryId: undefined, productSort: 'name' }, true);
  }
  async function exportExcel() {
    setExporting(true); setError('');
    try {
      const { from, to, period, productSearch: search, categoryId: category, productSort: sort } = applied;
      const blob = await invoiceStatistics({ from, to, period, productSearch: search, categoryId: category, productSort: sort, snapshotId: report.snapshotId }, 'xlsx');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'thong-ke-hoa-don.xlsx'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(e.message); }
    finally { setExporting(false); }
  }

  // Năm cho bảng nhân viên / khách hàng theo quý: xem theo năm → năm của báo cáo; khoảng ngày → chọn trong các năm của khoảng.
  const rangeYears = applied ? Array.from({ length: Number(applied.to.slice(0, 4)) - Number(applied.from.slice(0, 4)) + 1 }, (_, i) => Number(applied.from.slice(0, 4)) + i) : [];
  const partyYear = applied?.mode === 'quarter' ? applied.year : (rangeYears.includes(partyYearChoice) ? partyYearChoice : rangeYears[rangeYears.length - 1]);
  const partyKey = applied && partyYear ? `${partyYear}|${applied.from}|${applied.to}` : '';
  const loadParties = useCallback(async () => {
    if (!partyKey) return;
    const [year, from, to] = partyKey.split('|');
    setParties(current => ({ ...current, status: 'loading', error: '' }));
    const outcome = await runParties(signal => loadPartyQuarters({ year: Number(year), from, to, today, signal }));
    if (outcome.stale) return;
    if (outcome.error) { setParties(current => ({ ...current, status: 'error', error: outcome.error.message })); return; }
    setParties({ status: 'success', key: partyKey, tables: outcome.result, error: '' });
  }, [partyKey, runParties, today]);
  useEffect(() => { loadParties(); }, [loadParties]);

  const retryChart = () => (selection.mode === 'quarter' ? loadQuarterChart(selection.year, selection.quarter) : applied && loadReport(applied));
  const isQuarter = selection.mode === 'quarter';

  return <section className="invoice-report">
    <header className="report-page-head">
      <h1>Báo cáo thống kê hóa đơn</h1>
      <p className="report-note">Tổng thu, chi, lợi nhuận và doanh thu theo sản phẩm, nhân viên, khách hàng. Tính theo giờ Việt Nam.</p>
    </header>
    <div className="report-controls report-period-controls">
      <div role="radiogroup" aria-label="Kiểu lọc thời gian" className="report-segmented">
        <button type="button" role="radio" aria-checked={isQuarter} className={isQuarter ? 'is-active' : ''} onClick={() => switchMode('quarter')}>Theo năm (đủ 4 quý)</button>
        <button type="button" role="radio" aria-checked={!isQuarter} className={!isQuarter ? 'is-active' : ''} onClick={() => switchMode('range')}>Theo khoảng ngày</button>
      </div>
      {isQuarter ? <>
        <label>Năm<select aria-label="Năm" value={selection.year} onChange={e => chooseYear(Number(e.target.value))}>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        </> : <form className="report-range" onSubmit={applyRange} noValidate>
        <label>Từ ngày<input type="date" value={draftRange.from} max={draftRange.to || undefined} aria-invalid={Boolean(rangeError) || undefined} onChange={e => { setDraftRange({ ...draftRange, from: e.target.value }); setRangeError(''); }} /></label>
        <label>Đến ngày<input type="date" value={draftRange.to} min={draftRange.from || undefined} aria-invalid={Boolean(rangeError) || undefined} onChange={e => { setDraftRange({ ...draftRange, to: e.target.value }); setRangeError(''); }} /></label>
        <label>Gom theo<select value={draftRange.period} onChange={e => setDraftRange({ ...draftRange, period: e.target.value })}><option value="month">Tháng</option><option value="quarter">Quý</option><option value="year">Năm</option></select></label>
        <button type="submit" className="report-primary" disabled={reportStatus === 'loading'}>Xem báo cáo</button>
      </form>}
      <button type="button" onClick={resetToCurrent} disabled={reportStatus === 'loading'}>Về năm hiện tại</button>
      <span className="report-controls-spacer" />
      <button type="button" className="report-export" disabled={!report || busy} onClick={exportExcel}>{exporting ? 'Đang xuất…' : 'Xuất Excel'}</button>
      <button type="button" disabled={!report || busy} onClick={() => window.print()}>In / Lưu PDF</button>
    </div>
    {rangeError && <p role="alert" className="report-error">{rangeError}</p>}
    {error && <p role="alert" className="report-error">{error} {applied && <button type="button" onClick={() => loadReport(applied)}>Thử lại</button>}</p>}

    <FinancialBarChart title={chart.title || 'Biểu đồ thu – chi – lợi nhuận'} caption={chart.caption} points={chart.points}
      status={isQuarter ? chartStatus : reportStatus} error={isQuarter ? chartError : error} onRetry={retryChart} highlightKey={isQuarter ? chart.highlightKey : null} />

    {!report && reportStatus === 'loading' && <p role="status" className="report-note">Đang tổng hợp báo cáo…</p>}
    {report && applied && <div className="invoice-report-print" aria-busy={reportStatus === 'loading' || undefined} style={{ opacity: reportStatus === 'loading' ? 0.6 : 1 }}>
      <h2>THỐNG KÊ HÓA ĐƠN · {applied.label}</h2>
      <div className="report-kpis">
        <div className="kpi-blue">Tổng thu<strong>{money(report.revenue)} ₫</strong></div>
        <div className="kpi-teal">Số hóa đơn<strong>{report.invoiceCount}</strong></div>
        <div className="kpi-amber">Tổng chi nhập hàng<strong>{money(report.expense)} ₫</strong></div>
        <div className={report.profit < 0 ? 'kpi-rose' : 'kpi-green'}>Lợi nhuận (thu − chi)<strong>{money(report.profit)} ₫</strong></div>
      </div>
      <p className="report-policy">{report.policy}</p>
      {report.invoiceCount === 0 && <p>Không có hóa đơn đủ điều kiện trong khoảng thời gian đã chọn.</p>}
      {report.tables.map(table => <section key={table.title} className="report-table-section">
        <div className="report-screen-only">
          {table.title.startsWith('Sản phẩm') || partyPrefix(table.title) ? <h2 className="report-section-title">{table.title.replace(/× năm$/, '× quý')}</h2>
            : <div className="report-section-head">
              <h2 className="report-section-title">{table.title}</h2>
              <button type="button" className="product-card-export" onClick={() => exportPivot(table, applied.label)} disabled={table.rows.length === 0}>
                <FileSpreadsheet size={15} aria-hidden="true" />Xuất Excel
              </button>
            </div>}
          {table.title.startsWith('Sản phẩm') && <>
                        <QuarterOverview entity={PRODUCT_ENTITY} table={table} todayIso={today} yearOptions={years} onYearChange={isQuarter ? chooseYear : undefined} filters={<form className="product-report-filters" onSubmit={applyProducts}>
              <label>Tìm sản phẩm / SKU<input value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="Tên có dấu, không dấu hoặc SKU" /></label>
              <label>Danh mục<select value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">Tất cả danh mục</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label>Sắp xếp<select aria-label="Sắp xếp sản phẩm" value={productSort} onChange={e => setProductSort(e.target.value)}><option value="name">Tên sản phẩm A–Z</option><option value="total_asc">Tổng toàn kỳ tăng dần</option><option value="total_desc">Tổng toàn kỳ giảm dần</option></select></label>
              <button type="submit" className="report-primary" disabled={busy}>Áp dụng</button>
              <button type="button" disabled={busy} onClick={clearProducts}>Xóa lọc</button>
            </form>} afterFilters={<>
              {(productError || categoryError) && <p role="alert" className="report-error">{productError || categoryError}</p>}
            </>} renderTable={({ table: yearTable, selected, onSelect }) => <>
              {yearTable.rows.length === 0 && <p className="report-note">Không có dữ liệu phù hợp bộ lọc.</p>}
              <PivotTable table={yearTable} interactive selected={selected} onSelect={onSelect} totalLabel="Tổng năm" />
            </>} />
          </>}
          {partyPrefix(table.title) && (() => {
            const prefix = partyPrefix(table.title);
            const quarterTable = parties.tables?.[prefix] ?? { title: `${prefix} × quý`, columns: [], rows: [], totals: [], grandTotal: 0 };
            return <QuarterOverview entity={PARTY_ENTITIES[prefix]} table={quarterTable} todayIso={today}
              yearOptions={isQuarter ? years : rangeYears} onYearChange={isQuarter ? chooseYear : setPartyYearChoice}
              status={<>
                {parties.status === 'loading' && <p role="status" className="report-note">Đang tổng hợp theo quý…</p>}
                {parties.status === 'error' && <p role="alert" className="report-error">{parties.error} <button type="button" onClick={loadParties}>Thử lại</button></p>}
              </>}
              renderTable={({ table: yearTable, selected, onSelect }) => yearTable.rows.length === 0
                ? <p className="report-note">{parties.status === 'loading' ? 'Đang tải…' : 'Không có dữ liệu trong năm đã chọn.'}</p>
                : <div aria-busy={parties.status === 'loading' || undefined} style={{ opacity: parties.status === 'loading' ? 0.6 : 1 }}>
                  <PivotTable table={yearTable} interactive selected={selected} onSelect={onSelect} totalLabel="Tổng năm" />
                </div>} />;
          })()}
          {!table.title.startsWith('Sản phẩm') && !partyPrefix(table.title) && <>
            {table.filterDescription && <p className="report-policy">{table.filterDescription}</p>}
            {table.rows.length === 0 && <p>Không có dữ liệu phù hợp bộ lọc.</p>}
            <PivotTable table={table} interactive/>
          </>}
        </div>
        <div className="report-print-only">{Array.from({ length: Math.ceil(table.columns.length / 8) }, (_, index) => <div className="report-print-part" key={index}>
          <h2>{table.title} · {table.columns[index * 8]} — {table.columns[Math.min(index * 8 + 7, table.columns.length - 1)]}</h2>
          {table.filterDescription && <p>{table.filterDescription}</p>}
          <PivotTable table={table} start={index * 8} end={index * 8 + 8}/>
        </div>)}</div>
      </section>)}
    </div>}
  </section>;
}

const periodNames = { month: 'tháng', quarter: 'quý', year: 'năm' };
