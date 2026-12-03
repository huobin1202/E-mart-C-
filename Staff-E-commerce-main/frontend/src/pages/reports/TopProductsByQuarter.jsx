import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLatestRequest } from '../../hook/useLatestRequest';
import { invoiceStatistics } from '../../api/invoiceStatisticsApi';
import { quarterRange, yearRange } from '../../utils/reportPeriods';
import { NO_DETAIL, QUARTERS, rankTopProducts } from '../../utils/topProducts';

const TOP = 10;
// Quý có thứ tự nên dùng một gam màu, đậm dần Q1 → Q4 (đã kiểm tra: đơn sắc, độ sáng giảm đều, Q1 >= 2:1 trên nền trắng).
const QUARTER_COLORS = ['#818cf8', '#6366f1', '#4f46e5', '#3730a3'];

const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });

function ChartTooltip({ active, payload, rankBy }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return <div className="top-products-tooltip">
    <strong>#{row.rank} · {row.label}</strong>
    {row.category && <span className="top-products-muted">{row.category}</span>}
    <dl>
      {QUARTERS.map((quarter, i) => <div key={quarter} className={rankBy === i ? 'is-ranked' : undefined}>
        <dt><i style={{ background: QUARTER_COLORS[i] }} aria-hidden="true" />{quarter}</dt><dd>{vnd.format(row.quarters[i])}</dd>
      </div>)}
      <div className="is-total"><dt>Cả năm</dt><dd>{vnd.format(row.total)}</dd></div>
    </dl>
  </div>;
}

function useNarrowScreen() {
  const query = '(max-width: 640px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export default function TopProductsByQuarter({ years, defaultYear, todayIso }) {
  const [year, setYear] = useState(defaultYear);
  const [rankBy, setRankBy] = useState('year');
  const [table, setTable] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const run = useLatestRequest();
  const narrow = useNarrowScreen();

  // Đổi năm ở bộ lọc chính thì bảng Top 10 đi theo; vẫn chọn năm riêng được tại đây.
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

  const top = useMemo(() => rankTopProducts(table, rankBy, TOP), [table, rankBy]);
  const productRevenue = Number(table?.grandTotal ?? 0) - Number(table?.rows.find(r => r.label === NO_DETAIL)?.total ?? 0);
  const topTotal = top.reduce((sum, row) => sum + (rankBy === 'year' ? row.total : row.quarters[rankBy]), 0);
  const scopeRevenue = rankBy === 'year' ? productRevenue : Number(table?.totals?.[rankBy] ?? 0);
  const quarterTotals = QUARTERS.map((_, i) => top.reduce((sum, row) => sum + row.quarters[i], 0));
  const bestQuarter = quarterTotals.some(v => v > 0) ? quarterTotals.indexOf(Math.max(...quarterTotals)) : -1;
  const isFuture = i => quarterRange(year, i + 1).from > todayIso;
  const scopeLabel = rankBy === 'year' ? `cả năm ${year}` : `${QUARTERS[rankBy]}/${year}`;
  const chartData = top.map(row => ({ ...row, name: `${row.rank}. ${row.label}`, q0: row.quarters[0], q1: row.quarters[1], q2: row.quarters[2], q3: row.quarters[3] }));
  // Cả năm: thanh chồng 4 quý. Một quý: chỉ vẽ quý đó để độ dài thanh khớp thứ hạng.
  const shownQuarters = rankBy === 'year' ? [0, 1, 2, 3] : [rankBy];
  const labelWidth = narrow ? 118 : 210;
  const maxLabel = narrow ? 16 : 30;

  return <section className="top-products report-table-section" aria-labelledby="top-products-title">
    <div className="top-products-head">
      <div>
        <h2 id="top-products-title">Top {TOP} sản phẩm theo tổng tiền bán · năm {year}</h2>
        <p className="report-note">Doanh thu từng quý của 10 sản phẩm bán được nhiều tiền nhất ({scopeLabel}). Tiền đã gồm giảm giá, phân bổ theo hóa đơn đã thanh toán.</p>
      </div>
      <div className="top-products-filters">
        <label>Năm<select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
        <div className="top-products-rank">
          <span id="top-products-rank-label">Xếp hạng theo</span>
          <div role="radiogroup" aria-labelledby="top-products-rank-label" className="report-quarters">
            {['year', 0, 1, 2, 3].map(key => <button key={key} type="button" role="radio" aria-checked={rankBy === key}
              className={rankBy === key ? 'is-active' : ''} disabled={key !== 'year' && isFuture(key)}
              title={key !== 'year' && isFuture(key) ? 'Quý chưa đến' : undefined}
              onClick={() => setRankBy(key)}>{key === 'year' ? 'Cả năm' : QUARTERS[key]}</button>)}
          </div>
        </div>
      </div>
    </div>

    {status === 'error' && <p role="alert" className="report-error">{error} <button type="button" onClick={() => load(year)}>Thử lại</button></p>}
    {status === 'loading' && !table && <div className="report-chart-skeleton top-products-skeleton" role="status" aria-label="Đang tải Top 10 sản phẩm" />}
    {table && <div aria-busy={status === 'loading' || undefined} style={{ opacity: status === 'loading' ? 0.6 : 1 }}>
      {top.length === 0 ? <p className="report-note top-products-empty">Chưa có sản phẩm nào bán được trong {scopeLabel}.</p> : <>
        <div className="report-kpis top-products-kpis">
          <div>Tổng tiền Top {top.length} · {scopeLabel}<strong>{vnd.format(topTotal)}</strong></div>
          <div>Tỷ trọng trong doanh thu sản phẩm<strong>{scopeRevenue > 0 ? percent.format(topTotal / scopeRevenue) : '—'}</strong></div>
          <div>Quý bán cao nhất của Top {top.length}<strong>{bestQuarter >= 0 ? `${QUARTERS[bestQuarter]} · ${vnd.format(quarterTotals[bestQuarter])}` : '—'}</strong></div>
        </div>

        <figure className="top-products-chart" aria-label={rankBy === 'year' ? `Biểu đồ thanh ngang Top ${top.length} sản phẩm năm ${year}, chia theo quý` : `Biểu đồ thanh ngang Top ${top.length} sản phẩm ${scopeLabel}`}>
          <ResponsiveContainer width="100%" height={chartData.length * 38 + 64}>
            <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: narrow ? 52 : 96, bottom: 4, left: 4 }} barCategoryGap={8} accessibilityLayer>
              <CartesianGrid horizontal={false} stroke="#e5e7eb" />
              <XAxis type="number" tickFormatter={v => compact.format(v)} tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={labelWidth} tick={{ fontSize: narrow ? 11 : 12, fill: '#374151' }} axisLine={false} tickLine={false}
                tickFormatter={name => (name.length > maxLabel ? `${name.slice(0, maxLabel - 1)}…` : name)} />
              <Tooltip content={<ChartTooltip rankBy={rankBy} />} cursor={{ fill: '#eef2ff' }} />
              {rankBy === 'year' && <Legend verticalAlign="top" align="left" height={28} iconType="square" wrapperStyle={{ fontSize: 12, color: '#374151' }} />}
              {shownQuarters.map((i, n) => {
                const last = n === shownQuarters.length - 1;
                return <Bar key={QUARTERS[i]} dataKey={`q${i}`} name={QUARTERS[i]} stackId="year" fill={QUARTER_COLORS[i]} stroke="#ffffff" strokeWidth={2}
                  radius={last ? [0, 4, 4, 0] : 0} maxBarSize={26} isAnimationActive={false}>
                  {last && <LabelList dataKey={rankBy === 'year' ? 'total' : `q${i}`} position="right" formatter={v => compact.format(v)} style={{ fontSize: 12, fill: '#111827', fontWeight: 600 }} />}
                </Bar>;
              })}
            </BarChart>
          </ResponsiveContainer>
          <figcaption className="report-note">{rankBy === 'year'
            ? 'Mỗi thanh là tổng tiền cả năm của một sản phẩm, chia 4 đoạn theo quý (đậm dần từ Q1 đến Q4). Số cuối thanh là tổng cả năm.'
            : `Mỗi thanh là tổng tiền ${scopeLabel} của một sản phẩm; số cuối thanh là tiền bán trong quý. Chọn "Cả năm" để xem đủ 4 quý.`} Di chuột vào thanh để xem chi tiết từng quý.</figcaption>
        </figure>

        <div className="report-scroll top-products-table">
          <table>
            <caption className="sr-only">Top {top.length} sản phẩm năm {year}, tiền bán theo quý</caption>
            <thead><tr>
              <th scope="col" className="top-rank">Hạng</th><th scope="col">Sản phẩm</th>
              {QUARTERS.map((quarter, i) => <th scope="col" key={quarter} className={rankBy === i ? 'is-ranked' : undefined}>{quarter}/{year}</th>)}
              <th scope="col" className={rankBy === 'year' ? 'is-ranked' : undefined}>Tổng năm</th><th scope="col">Tỷ trọng</th>
            </tr></thead>
            <tbody>{top.map(row => <tr key={row.label}>
              <td className="top-rank"><span className={`top-rank-badge${row.rank <= 3 ? ' is-podium' : ''}`}>{row.rank}</span></td>
              <th scope="row"><span className="top-products-name">{row.label}</span>{row.category && <span className="top-products-muted">{row.category}</span>}</th>
              {row.quarters.map((v, i) => <td key={i} className={rankBy === i ? 'is-ranked' : undefined}>
                {isFuture(i) ? <span className="top-products-muted" title="Quý chưa đến">—</span> : amount.format(v)}</td>)}
              <td className={rankBy === 'year' ? 'is-ranked' : undefined}><strong>{amount.format(row.total)}</strong></td>
              <td>{productRevenue > 0 ? percent.format(row.total / productRevenue) : '—'}</td>
            </tr>)}</tbody>
            <tfoot><tr>
              <td /><th scope="row">Cộng Top {top.length}</th>
              {quarterTotals.map((v, i) => <td key={i} className={rankBy === i ? 'is-ranked' : undefined}>{isFuture(i) ? '—' : amount.format(v)}</td>)}
              <td className={rankBy === 'year' ? 'is-ranked' : undefined}>{amount.format(quarterTotals.reduce((a, b) => a + b, 0))}</td>
              <td>{productRevenue > 0 ? percent.format(quarterTotals.reduce((a, b) => a + b, 0) / productRevenue) : '—'}</td>
            </tr></tfoot>
          </table>
        </div>
        <p className="report-note top-products-unit">Đơn vị: đồng. Tỷ trọng = tổng năm của sản phẩm / tổng doanh thu sản phẩm cả năm {year} ({vnd.format(productRevenue)}).</p>
      </>}
    </div>}
  </section>;
}
