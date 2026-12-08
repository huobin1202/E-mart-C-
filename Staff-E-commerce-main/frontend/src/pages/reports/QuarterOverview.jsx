import { useEffect, useId, useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import ProductTopChart from './ProductTopChart';
import ProductQuarterChart from './ProductQuarterChart';
import { periodLabel, quarterRange } from '../../utils/reportPeriods';
import { QUARTERS, rankTopProducts } from '../../utils/topProducts';
import { downloadTableXlsx, percentCell } from '../../utils/xlsxExport';

const TOP_OPTIONS = [5, 10];
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const slug = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Bảng "đối tượng × quý" (cột dạng "2026/Q1") → bảng 4 quý của một năm, đúng dạng rankTopProducts cần.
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
 * Hai thẻ cạnh nhau cho một bảng theo quý (sản phẩm, nhân viên hoặc khách hàng):
 * trái là bảng (Tất cả, hoặc Top N cả năm / theo từng quý), phải là biểu đồ Top N theo quý;
 * nhấn một dòng thì bên phải thay bằng biểu đồ riêng của dòng đó. Mỗi thẻ bảng có nút xuất Excel riêng
 * (xuất đúng bảng đang xem). Mọi số liệu tính từ chính bảng được truyền vào.
 *
 * entity: { noun ('sản phẩm'), heading, allLabel, firstHeader, chartTitle, valueLabel ('tiền bán'),
 *           exclude?(label) – dòng không xếp hạng, excludedNote?, fileKey, extraColumns? [{ header, value(row) }] }
 */
export default function QuarterOverview({ entity, table, todayIso, filters, afterFilters, renderTable, yearOptions, onYearChange, status }) {
  const titleId = useId();
  const years = useMemo(() => [...new Set(table.columns.map(column => column.split('/')[0]))], [table.columns]);
  const [chosenYear, setChosenYear] = useState('');
  const year = years.includes(chosenYear) ? chosenYear : years[years.length - 1] ?? '';
  const [view, setView] = useState('all'); // 'all' = bảng đầy đủ; 'top' = bảng Top N
  const [rankBy, setRankBy] = useState('year');
  const [topN, setTopN] = useState(10);
  const [selectedLabel, setSelectedLabel] = useState(null);

  const slice = useMemo(() => {
    const full = yearSlice(table, year);
    return { ...full, rows: full.rows.filter(row => !entity.exclude?.(row.label)) };
  }, [table, year, entity]);
  // Bảng "Tất cả": chỉ 4 quý của năm đang chọn + tổng năm, để vừa khung, không phải kéo ngang.
  const yearTable = useMemo(() => {
    const full = yearSlice(table, year);
    const kept = QUARTERS.map((_, i) => i).filter(i => full.index[i] >= 0);
    const rows = full.rows.map(row => ({ ...row, values: kept.map(i => row.values[i]) }))
      .filter(row => years.length < 2 || row.total !== 0);
    const totals = kept.map((_, k) => rows.reduce((sum, row) => sum + row.values[k], 0));
    return { ...table, columns: kept.map(i => `${year}/Q${i + 1}`), rows, totals, grandTotal: totals.reduce((a, b) => a + b, 0) };
  }, [table, year, years.length]);
  const isFuture = i => quarterRange(Number(year), i + 1).from > todayIso;
  const available = i => slice.index[i] >= 0 && !isFuture(i);
  // Đổi năm/kỳ mà quý đang xếp hạng không còn số liệu thì quay về cả năm.
  useEffect(() => {
    if (rankBy !== 'year' && (slice.index[rankBy] < 0 || quarterRange(Number(year), rankBy + 1).from > todayIso)) setRankBy('year');
  }, [rankBy, slice, year, todayIso]);

  const ranked = slice.rows;
  const top = rankTopProducts(slice, rankBy, topN);
  const scopeValue = row => (rankBy === 'year' ? row.total : row.values[rankBy]);
  const topTotal = top.reduce((sum, row) => sum + row.key, 0);
  const scopeRevenue = ranked.reduce((sum, row) => sum + scopeValue(row), 0);
  const yearRevenue = ranked.reduce((sum, row) => sum + row.total, 0);
  const quarterTotals = QUARTERS.map((_, i) => top.reduce((sum, row) => sum + row.quarters[i], 0));
  const bestQuarter = quarterTotals.some(v => v > 0) ? quarterTotals.indexOf(Math.max(...quarterTotals)) : -1;
  const scopeLabel = rankBy === 'year' ? `cả năm ${year}` : `Quý ${rankBy + 1}/${year}`;
  const selectedRow = table.rows.find(row => row.label === selectedLabel) ?? null;
  const toggle = label => setSelectedLabel(current => (current === label ? null : label));
  const share = value => (yearRevenue > 0 ? value / yearRevenue : null);

  const showAll = () => { setView('all'); setRankBy('year'); };
  const showTop = key => { setView('top'); setRankBy(key); };
  const tabs = [
    { key: 'all', label: entity.allLabel, active: view === 'all', onClick: showAll },
    { key: 'year', label: 'Top cả năm', active: view === 'top' && rankBy === 'year', onClick: () => showTop('year') },
    ...QUARTERS.map((_, i) => ({ key: i, label: `Quý ${i + 1}`, active: view === 'top' && rankBy === i, onClick: () => showTop(i), disabled: !available(i),
      title: isFuture(i) ? 'Quý chưa đến' : slice.index[i] < 0 ? 'Quý nằm ngoài kỳ báo cáo' : `Top ${topN} ${entity.noun} có ${entity.valueLabel} cao nhất trong quý ${i + 1}` })),
  ];

  function exportExcel() {
    const extra = entity.extraColumns ?? [];
    const subtitle = 'Tính theo hóa đơn đã thanh toán, tiền đã gồm giảm giá. Đơn vị: đồng.';
    if (view === 'all') {
      downloadTableXlsx({
        fileName: `thong-ke-${entity.fileKey}-${slug(year)}`,
        sheetName: `${entity.allLabel} ${year}`,
        title: `${entity.heading} · năm ${year}`,
        notes: [subtitle],
        header: [entity.firstHeader, ...extra.map(c => c.header), ...yearTable.columns.map(periodLabel), 'Tổng năm'],
        rows: yearTable.rows.map(row => [row.label, ...extra.map(c => c.value(row)), ...row.values, row.total]),
        footer: ['Tổng cộng', ...extra.map(() => null), ...yearTable.totals, yearTable.grandTotal],
      });
      return;
    }
    downloadTableXlsx({
      fileName: `top-${topN}-${entity.fileKey}-${rankBy === 'year' ? 'ca-nam' : `quy-${rankBy + 1}`}-${year}`,
      sheetName: `Top ${topN} ${rankBy === 'year' ? 'ca nam' : `Q${rankBy + 1}`} ${year}`,
      title: `Top ${topN} ${entity.noun} · xếp theo ${scopeLabel}`,
      notes: [subtitle, entity.excludedNote],
      header: ['Hạng', entity.firstHeader, ...QUARTERS.map((_, i) => periodLabel(`${year}/Q${i + 1}`)), 'Tổng năm', 'Tỷ trọng'],
      rows: top.map(row => [row.rank, row.label, ...row.quarters.map((v, i) => (isFuture(i) ? null : v)), row.total, percentCell(share(row.total))]),
      footer: [null, 'Tổng cộng', ...quarterTotals.map((v, i) => (isFuture(i) ? null : v)), quarterTotals.reduce((a, b) => a + b, 0), percentCell(share(quarterTotals.reduce((a, b) => a + b, 0)))],
    });
  }

  const noData = table.rows.length === 0;
  return <div className="product-report-cards">
    <section className="product-card" aria-labelledby={titleId}>
      <header className="product-card-head product-card-head-row">
        <div>
          <h3 id={titleId}>{entity.heading}</h3>
          <p>{view === 'all' ? `${entity.allLabel} · năm ${year}` : `Top ${topN} theo ${entity.valueLabel} · ${scopeLabel}`} · Tính theo hóa đơn đã thanh toán</p>
        </div>
        <button type="button" className="product-card-export" onClick={exportExcel} disabled={noData || (view === 'top' && top.length === 0)}
          title={view === 'all' ? `Xuất bảng ${entity.allLabel.toLowerCase()} năm ${year}` : `Xuất bảng Top ${topN} đang xem`}>
          <FileSpreadsheet size={15} aria-hidden="true" />Xuất Excel
        </button>
      </header>
      <div className="product-card-toolbar">
        <div role="radiogroup" aria-label="Bảng hiển thị" className="product-card-tabs">
          {tabs.map(tab => <button key={tab.key} type="button" role="radio" aria-checked={tab.active} className={tab.active ? 'is-active' : ''}
            disabled={tab.disabled} title={tab.title} onClick={tab.onClick}>{tab.label}</button>)}
        </div>
        {/* Có onYearChange: đổi năm ở đây là đổi năm cho cả mục (tải lại). Không có: chọn trong các năm của bảng. */}
        {onYearChange
          ? <label>Năm<select value={year} onChange={e => onYearChange(Number(e.target.value))}>{yearOptions.map(y => <option key={y} value={String(y)}>{y}</option>)}</select></label>
          : <label>Năm<select value={year} onChange={e => setChosenYear(e.target.value)} disabled={years.length < 2}
            title={years.length < 2 ? 'Khoảng ngày đang xem chỉ nằm trong một năm.' : undefined}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>}
        <label>Hiển thị<select value={topN} onChange={e => setTopN(Number(e.target.value))}>{TOP_OPTIONS.map(n => <option key={n} value={n}>Top {n}</option>)}</select></label>
      </div>
      {filters}
      {afterFilters}
      {status}

      {view === 'all' ? renderTable({ table: yearTable, selected: selectedLabel, onSelect: toggle }) : top.length === 0
        ? <p className="report-note">Chưa có {entity.noun} nào có {entity.valueLabel} trong {scopeLabel}.</p>
        : <div className="report-scroll product-card-scroll"><table className="pivot-table product-top-table">
          <thead><tr>
            <th>{entity.firstHeader}</th>
            {QUARTERS.map((_, i) => <th key={i}>{periodLabel(`${year}/Q${i + 1}`)}</th>)}
            <th className="pivot-total-col">Tổng năm</th>
          </tr></thead>
          <tbody>{top.map(row => <tr key={row.label} onClick={() => toggle(row.label)}
            className={`product-report-row${selectedLabel === row.label ? ' is-selected' : ''}`}>
            <th scope="row">
              <button type="button" className="product-report-select" aria-expanded={selectedLabel === row.label}
                onClick={event => { event.stopPropagation(); toggle(row.label); }}>{row.rank}. {row.label}</button>
              <small className="pivot-row-meta">{[row.category, 'Xem biểu đồ'].filter(Boolean).join(' · ')}</small>
            </th>
            {row.quarters.map((v, i) => <td key={i} className={!isFuture(i) && v === 0 ? 'is-zero' : undefined}>
              {isFuture(i) ? <span className="top-products-muted" title="Quý chưa đến">—</span> : amount.format(v)}</td>)}
            <td className="pivot-total-col"><strong>{amount.format(row.total)}</strong></td>
          </tr>)}</tbody>
          <tfoot><tr>
            <th>Tổng cộng</th>
            {quarterTotals.map((v, i) => <td key={i}>{isFuture(i) ? '—' : amount.format(v)}</td>)}
            <td className="pivot-total-col">{amount.format(quarterTotals.reduce((a, b) => a + b, 0))}</td>
          </tr></tfoot>
        </table></div>}
    </section>

    <section className="product-card product-card-chart" aria-label={`Biểu đồ ${entity.noun}`}>
      {selectedRow ? <ProductQuarterChart row={selectedRow} columns={table.columns.map(periodLabel)} period="quý" entity={entity.noun} onClose={() => setSelectedLabel(null)} /> : <>
        <header className="product-card-head">
          <h3>{entity.chartTitle}</h3>
          <p className="product-card-accent">Top {topN} {entity.noun} · xếp theo {scopeLabel}</p>
        </header>
        <div className="top-products-kpis">
          <div className="is-blue">Tổng tiền Top {top.length}<strong>{vnd.format(topTotal)}</strong></div>
          <div className="is-green">Tỷ trọng<strong>{scopeRevenue > 0 ? percent.format(topTotal / scopeRevenue) : '—'}</strong></div>
          <div className="is-amber">Quý cao nhất<strong>{bestQuarter >= 0 ? `Quý ${bestQuarter + 1}` : '—'}</strong>{bestQuarter >= 0 && <small>{vnd.format(quarterTotals[bestQuarter])}</small>}</div>
        </div>
        <ProductTopChart products={top} quarters={QUARTERS.map((_, i) => ({ label: `Quý ${i + 1}`, future: isFuture(i), dim: rankBy !== 'year' && rankBy !== i }))} />
        <p className="report-note product-card-foot">{entity.valueLabel[0].toUpperCase() + entity.valueLabel.slice(1)} (đồng) của Top {top.length} {entity.noun} · năm {year}. Nhấn tên {entity.noun} trong bảng để xem biểu đồ riêng.{entity.excludedNote ? ` ${entity.excludedNote}` : ''}</p>
      </>}
    </section>
  </div>;
}
