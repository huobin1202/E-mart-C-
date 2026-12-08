import { useCallback, useEffect, useMemo, useState } from 'react';
import QuarterTopChart from './QuarterTopChart';
import { useLatestRequest } from '../../hook/useLatestRequest';
import { invoiceStatistics } from '../../api/invoiceStatisticsApi';
import { quarterRange, yearRange } from '../../utils/reportPeriods';
import { NO_DETAIL, QUARTERS, rankTopProducts } from '../../utils/topProducts';

const TOP_OPTIONS = [5, 10];
// Biểu đồ: mỗi quý vẽ Top K sản phẩm của chính quý đó, K = bộ lọc "Hiển thị".
const quarterName = i => `Quý ${i + 1}`;

const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

export default function TopProductsByQuarter({ years, defaultYear, todayIso }) {
  const [year, setYear] = useState(defaultYear);
  const [rankBy, setRankBy] = useState('year');
  const [topN, setTopN] = useState(10);
  const [table, setTable] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const run = useLatestRequest();

  // Đổi năm ở bộ lọc chính thì bảng Top đi theo; vẫn chọn năm riêng được tại đây.
  useEffect(() => { setYear(defaultYear); }, [defaultYear]);

  const load = useCallback(async target => {
    setStatus('loading'); setError('');
    const outcome = await run(signal => invoiceStatistics({ ...yearRange(target), period: 'quarter', productSort: 'total_desc' }, 'json', { signal }));
    if (outcome.stale) return;
    if (outcome.error) { setStatus('error'); setError(outcome.error.message); return; }
    setTable(outcome.result.tables.find(t => t.title.startsWith('Sản phẩm')) ?? null);
    setStatus('success');
  }, [run]);
  useEffect(() => { load(year); }, [load, year]);
  // Năm mới chưa tới quý đang chọn thì quay về xếp hạng cả năm.
  useEffect(() => {
    if (rankBy !== 'year' && quarterRange(year, rankBy + 1).from > todayIso) setRankBy('year');
  }, [year, rankBy, todayIso]);

  const isFuture = useCallback(i => quarterRange(year, i + 1).from > todayIso, [year, todayIso]);
  const top = useMemo(() => rankTopProducts(table, rankBy, topN), [table, rankBy, topN]);
  const productRevenue = Number(table?.grandTotal ?? 0) - Number(table?.rows.find(r => r.label === NO_DETAIL)?.total ?? 0);
  const topTotal = top.reduce((sum, row) => sum + (rankBy === 'year' ? row.total : row.quarters[rankBy]), 0);
  const scopeRevenue = rankBy === 'year' ? productRevenue : Number(table?.totals?.[rankBy] ?? 0);
  const quarterTotals = QUARTERS.map((_, i) => top.reduce((sum, row) => sum + row.quarters[i], 0));
  const topYearTotal = quarterTotals.reduce((a, b) => a + b, 0);
  const bestQuarter = quarterTotals.some(v => v > 0) ? quarterTotals.indexOf(Math.max(...quarterTotals)) : -1;
  const scopeLabel = rankBy === 'year' ? `cả năm ${year}` : `${quarterName(rankBy)}/${year}`;

  // Biểu đồ: mỗi quý tự xếp hạng Top 5/10 theo tiền bán trong chính quý đó.
  const chartGroups = useMemo(() => QUARTERS.map((_, i) => {
    const future = isFuture(i);
    const items = future ? [] : rankTopProducts(table, i, topN).map(item => ({ label: item.label, value: item.key }));
    return { key: i, label: quarterName(i), future, items, dim: rankBy !== 'year' && rankBy !== i };
  }), [table, isFuture, topN, rankBy]);
  const nextTop = TOP_OPTIONS.find(n => n > topN);

  return <section className="top-products report-table-section" aria-labelledby="top-products-title">
    <div className="top-products-head">
      <h2 id="top-products-title">Tiền bán sản phẩm theo quý · năm {year}</h2>
      <p className="report-note">Tiền đã gồm giảm giá, phân bổ theo hóa đơn đã thanh toán. Đang xếp hạng theo {scopeLabel}.</p>
    </div>

    <div className="top-products-filters">
      <label>Năm<select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <label>Xếp hạng theo<select value={String(rankBy)} onChange={e => setRankBy(e.target.value === 'year' ? 'year' : Number(e.target.value))}>
        <option value="year">Cả năm</option>
        {QUARTERS.map((_, i) => <option key={i} value={i} disabled={isFuture(i)}>{quarterName(i)}{isFuture(i) ? ' (chưa đến)' : ''}</option>)}
      </select></label>
      <label>Hiển thị<select value={topN} onChange={e => setTopN(Number(e.target.value))}>{TOP_OPTIONS.map(n => <option key={n} value={n}>Top {n}</option>)}</select></label>    </div>

    {status === 'error' && <p role="alert" className="report-error">{error} <button type="button" onClick={() => load(year)}>Thử lại</button></p>}
    {status === 'loading' && !table && <div className="report-chart-skeleton top-products-skeleton" role="status" aria-label="Đang tải Top sản phẩm" />}
    {table && <div aria-busy={status === 'loading' || undefined} style={{ opacity: status === 'loading' ? 0.6 : 1 }}>
      {top.length === 0 ? <p className="report-note top-products-empty">Chưa có sản phẩm nào bán được trong {scopeLabel}.</p> : <div className="top-products-grid">
        <div className="top-products-left">
          <div className="report-scroll top-products-table">
            <table>
              <caption className="sr-only">Top {top.length} sản phẩm năm {year}, tiền bán theo quý</caption>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className="top-products-corner">Top {top.length} sản phẩm</th>
                  <th scope="colgroup" colSpan={QUARTERS.length + 2} className="top-products-group">Năm {year}</th>
                </tr>
                <tr>
                  {QUARTERS.map((q, i) => <th scope="col" key={q} className={rankBy === i ? 'is-ranked' : undefined}>{quarterName(i)}</th>)}
                  <th scope="col" className={rankBy === 'year' ? 'is-ranked' : undefined}>Tổng cộng</th>
                  <th scope="col">Tỷ trọng</th>
                </tr>
              </thead>
              <tbody>{top.map(row => <tr key={row.label}>
                <th scope="row">
                  <span className="top-products-name"><span className={`top-rank-badge${row.rank <= 3 ? ' is-podium' : ''}`}>{row.rank}</span>{row.label}</span>
                  {row.category && <span className="top-products-muted">{row.category}</span>}
                </th>
                {row.quarters.map((v, i) => <td key={i} className={rankBy === i ? 'is-ranked' : undefined}>
                  {isFuture(i) ? <span className="top-products-muted" title="Quý chưa đến">—</span> : amount.format(v)}</td>)}
                <td className={`top-products-total${rankBy === 'year' ? ' is-ranked' : ''}`}>{amount.format(row.total)} ₫</td>
                <td className="top-products-share">{productRevenue > 0 ? percent.format(row.total / productRevenue) : '—'}</td>
              </tr>)}</tbody>
              <tfoot><tr>
                <th scope="row">Tổng tiền Top {top.length}</th>
                {quarterTotals.map((v, i) => <td key={i}>{isFuture(i) ? '—' : amount.format(v)}</td>)}
                <td>{amount.format(topYearTotal)} ₫</td>
                <td>{productRevenue > 0 ? percent.format(topYearTotal / productRevenue) : '—'}</td>
              </tr></tfoot>
            </table>
          </div>
          <p className="report-note top-products-unit">Đang hiển thị {top.length} sản phẩm dẫn đầu theo bộ lọc Top {topN}. Đơn vị: đồng. Tỷ trọng = tổng năm / doanh thu sản phẩm cả năm {year} ({vnd.format(productRevenue)}).</p>
          {nextTop && top.length >= topN && <button type="button" className="top-products-more" onClick={() => setTopN(nextTop)}>Xem thêm · Top {nextTop}</button>}
        </div>

        <figure className="top-products-chart" aria-label={`Biểu đồ cột Top sản phẩm theo từng quý năm ${year}`}>
          <div className="top-products-kpis">
            <div className="is-blue">Tổng tiền Top {top.length} · {scopeLabel}<strong>{vnd.format(topTotal)}</strong></div>
            <div className="is-green">Tỷ trọng trong doanh thu<strong>{scopeRevenue > 0 ? percent.format(topTotal / scopeRevenue) : '—'}</strong></div>
            <div className="is-amber">Quý bán cao nhất<strong>{bestQuarter >= 0 ? quarterName(bestQuarter) : '—'}</strong>{bestQuarter >= 0 && <small>{vnd.format(quarterTotals[bestQuarter])}</small>}</div>
          </div>
          <h3>Top {topN} sản phẩm theo quý</h3>
          <p className="report-note">Xếp theo tiền bán trong từng quý · Đơn vị VND</p>
          <QuarterTopChart groups={chartGroups} />
          <figcaption className="report-note">Màu cột theo thứ hạng trong quý (cột đầu là hạng 1). Đổi “Hiển thị” thì số cột mỗi quý đổi theo. Di chuột vào một quý để xem tên và số tiền.</figcaption>
        </figure>
      </div>}
    </div>}
  </section>;
}
