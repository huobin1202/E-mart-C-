import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QuarterTopChart from './QuarterTopChart';
import ChartTooltipCard from './ChartTooltipCard';
import { axisMoney, niceTicks } from '../../utils/chartFormat';
import { periodLabel } from '../../utils/reportPeriods';
import { NO_DETAIL } from '../../utils/topProducts';

const colors = ['#2856a6', '#16806e', '#7c5cb8', '#b0661a', '#b04a6e', '#0e7490'];
const PRODUCT_TOP = 5;

export default function PivotBarChart({ table }) {
  const product = table.title.startsWith('Sản phẩm');
  const horizontal = table.title.startsWith('Khách hàng');
  const years = [...new Set(table.columns.map(column => column.split('/')[0]))];
  const [chosenYear, setChosenYear] = useState('');
  const year = years.includes(chosenYear) ? chosenYear : years[years.length - 1];
  const ranked = [...table.rows].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  const rows = ranked.slice(0, 10);

  if (product) {
    // Giống phần "Tiền bán sản phẩm theo quý": mỗi quý tự xếp Top 5 theo tiền bán trong chính quý đó.
    // Khác ở chỗ đi theo bộ lọc của bảng này (tìm tên/SKU, danh mục, khoảng ngày). Bỏ dòng "Không có chi tiết".
    const products = table.rows.filter(row => row.label !== NO_DETAIL);
    const groups = table.columns.flatMap((column, index) => column.split('/')[0] !== year ? [] : [{
      key: column,
      label: periodLabel(column),
      // Hòa tiền thì xét tổng toàn kỳ rồi tên, giống rankTopProducts của phần Top.
      items: products.map(row => ({ label: row.label, value: Number(row.values?.[index] ?? 0), total: Number(row.total ?? 0) }))
        .filter(item => item.value > 0)
        .sort((a, b) => b.value - a.value || b.total - a.total || a.label.localeCompare(b.label, 'vi'))
        .slice(0, PRODUCT_TOP),
    }]);
    return <section className="pivot-bar-chart" aria-label={`Biểu đồ ${table.title}`}>
      <h3>Top {PRODUCT_TOP} sản phẩm theo quý</h3>
      <p className="report-note">Xếp theo tiền bán trong từng quý, theo bộ lọc sản phẩm đang áp dụng ({products.length} sản phẩm). Không lọc thì khớp phần “Tiền bán sản phẩm theo quý”. Đơn vị: đồng.</p>
      {years.length > 1 && <label className="pivot-chart-year">Năm <select value={year} onChange={event => setChosenYear(event.target.value)}>{years.map(item => <option key={item}>{item}</option>)}</select></label>}
      <QuarterTopChart groups={groups} height={300} />
    </section>;
  }

  const series = table.columns.map((column, index) => ({ key: `period${index}`, label: periodLabel(column) }));
  const points = rows.map(row => Object.fromEntries([
    ['label', row.label], ...table.columns.map((_, index) => [`period${index}`, Number(row.values?.[index] ?? 0)]),
  ]));
  const hasRevenue = points.some(point => series.some(item => point[item.key] !== 0));
  const ticks = niceTicks(Math.max(0, ...points.flatMap(point => series.map(item => point[item.key]))));
  const chartHeight = horizontal
    ? Math.max(220, rows.length * Math.max(28, series.length * 10 + 8) + 56)
    : Math.min(300, Math.max(220, table.rows.length * 34 + 40));
  const valueAxis = { ticks, domain: [0, ticks[ticks.length - 1]], tickFormatter: axisMoney, tick: { fontSize: 11, fill: '#64748b' }, axisLine: false, tickLine: false };

  return <section className="pivot-bar-chart" aria-label={`Biểu đồ ${table.title}`}>
    <h3>Biểu đồ doanh thu · {table.title}</h3>
    <p className="report-note">{ranked.length > rows.length ? `${rows.length} đối tượng có doanh thu cao nhất trong ${ranked.length} đối tượng của toàn kỳ. ` : ''}Mỗi màu tương ứng một năm. Đơn vị: đồng.</p>
    {hasRevenue ? <div>
      <div style={{ width: '100%', minWidth: 0, height: chartHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 16, bottom: 4, left: 4 }} barCategoryGap="10%" barGap={4} accessibilityLayer>
            <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke="#e5e9f0" strokeDasharray="4 4" />
            {horizontal ? <>
              <XAxis type="number" {...valueAxis} />
              <YAxis type="category" dataKey="label" interval={0} width={150} tick={{ fontSize: 12, fill: '#334155' }}
                tickFormatter={label => label.length > 20 ? `${label.slice(0, 19)}…` : label} tickLine={false} axisLine={false} />
            </> : <>
              <XAxis dataKey="label" interval={0} height={40} tick={{ fontSize: 12, fill: '#334155' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tickFormatter={label => label.length > 20 ? `${label.slice(0, 19)}…` : label} />
              <YAxis width={56} {...valueAxis} />
            </>}
            <Tooltip content={<ChartTooltipCard />} cursor={{ fill: 'rgb(40 86 166 / .08)' }} offset={18} wrapperStyle={{ outline: 'none', zIndex: 20 }} />
            <Legend iconType="circle" iconSize={10} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            {series.map((item, index) => <Bar key={item.key} dataKey={item.key} name={item.label}
              fill={colors[index % colors.length]} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={horizontal ? 18 : 28} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div> : <p className="report-chart-state" style={{ minHeight: 120 }}>Chưa có doanh thu trong khoảng thời gian và bộ lọc đã chọn.</p>}
  </section>;
}
