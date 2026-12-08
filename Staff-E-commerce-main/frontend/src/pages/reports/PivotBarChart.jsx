import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import QuarterTopChart from './QuarterTopChart';
import ChartTooltipCard from './ChartTooltipCard';
import { axisMoney, niceTicks } from '../../utils/chartFormat';
import { periodLabel } from '../../utils/reportPeriods';

const colors = ['#2856a6', '#16806e', '#7c5cb8', '#b0661a', '#b04a6e', '#0e7490'];
const CUSTOMER_TOP = 10;
const WALK_IN = 'Khách lẻ';
const UNASSIGNED = 'Chưa gán nhân viên';
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const share = (part, whole) => (whole > 0 ? percent.format(part / whole) : '—');

/** Hàng ô tổng hợp phía trên biểu đồ (cùng kiểu với ô "Tổng tiền Top 10" của phần Top sản phẩm). */
function SummaryTiles({ tiles }) {
  return <div className="top-products-kpis pivot-chart-kpis">
    {tiles.map(tile => <div key={tile.label} className={tile.tone}>{tile.label}<strong>{tile.value}</strong>{tile.sub && <small>{tile.sub}</small>}</div>)}
  </div>;
}

export default function PivotBarChart({ table }) {
  const customers = table.title.startsWith('Khách hàng');
  const ranked = [...table.rows].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  const rows = ranked.slice(0, 10);

  if (customers) {
    // Giống biểu đồ "Top 10 sản phẩm theo quý": mỗi năm tự xếp Top 10 khách theo tiền mua trong năm đó.
    // "Khách lẻ" là gộp mọi hóa đơn không gắn khách, không phải một khách hàng, nên không xếp hạng mà ghi riêng.
    const named = table.rows.filter(row => row.label !== WALK_IN);
    const walkIn = table.rows.find(row => row.label === WALK_IN);
    const groups = table.columns.map((column, index) => ({
      key: column,
      label: `Năm ${periodLabel(column)}`,
      items: named.map(row => ({ label: row.label, value: Number(row.values?.[index] ?? 0), total: Number(row.total ?? 0) }))
        .filter(item => item.value > 0)
        .sort((a, b) => b.value - a.value || b.total - a.total || a.label.localeCompare(b.label, 'vi'))
        .slice(0, CUSTOMER_TOP),
    }));
    // Ô tổng hợp tính trên toàn kỳ đang xem (tổng các năm), chỉ khách có tên.
    const topCustomers = [...named].sort((a, b) => Number(b.total ?? 0) - Number(a.total ?? 0)).slice(0, CUSTOMER_TOP);
    const topTotal = topCustomers.reduce((sum, row) => sum + Number(row.total ?? 0), 0);
    const grand = Number(table.grandTotal ?? 0);
    const best = topCustomers[0];
    const walkInTotal = Number(walkIn?.total ?? 0);
    return <section className="pivot-bar-chart" aria-label={`Biểu đồ ${table.title}`}>
      <SummaryTiles tiles={[
        { label: `Tổng tiền Top ${topCustomers.length} khách · toàn kỳ`, value: vnd.format(topTotal), tone: 'is-blue' },
        { label: 'Tỷ trọng trong doanh thu', value: share(topTotal, grand), tone: 'is-green' },
        { label: 'Khách mua nhiều nhất', value: best?.label ?? '—', sub: best ? vnd.format(best.total) : undefined, tone: 'is-amber' },
        ...(walkInTotal > 0 ? [{ label: 'Khách lẻ (không xếp hạng)', value: vnd.format(walkInTotal), sub: `${share(walkInTotal, grand)} doanh thu`, tone: 'is-slate' }] : []),
      ]} />
      <h3>Top {CUSTOMER_TOP} khách hàng theo năm</h3>
      <p className="report-note">Xếp theo tiền mua trong từng năm ({named.length} khách có mua). Khách lẻ là gộp hóa đơn không gắn khách nên không xếp hạng. Đơn vị: đồng.</p>
      <QuarterTopChart groups={groups} height={300} />
    </section>;
  }

  // Nhân viên: mỗi nhân viên một nhóm cột, mỗi màu một năm.
  const series = table.columns.map((column, index) => ({ key: `period${index}`, label: periodLabel(column) }));
  const points = rows.map(row => Object.fromEntries([
    ['label', row.label], ...table.columns.map((_, index) => [`period${index}`, Number(row.values?.[index] ?? 0)]),
  ]));
  const hasRevenue = points.some(point => series.some(item => point[item.key] !== 0));
  const ticks = niceTicks(Math.max(0, ...points.flatMap(point => series.map(item => point[item.key]))));
  const chartHeight = Math.min(300, Math.max(220, table.rows.length * 34 + 40));

  const staff = ranked.filter(row => row.label !== UNASSIGNED && Number(row.total ?? 0) > 0);
  const staffTotal = Number(table.grandTotal ?? 0);
  const leader = staff[0];
  return <section className="pivot-bar-chart" aria-label={`Biểu đồ ${table.title}`}>
    <SummaryTiles tiles={[
      { label: 'Tổng doanh thu nhân viên · toàn kỳ', value: vnd.format(staffTotal), tone: 'is-blue' },
      { label: 'Nhân viên bán nhiều nhất', value: leader?.label ?? '—', sub: leader ? vnd.format(leader.total) : undefined, tone: 'is-amber' },
      { label: 'Tỷ trọng của người dẫn đầu', value: leader ? share(Number(leader.total), staffTotal) : '—', sub: `${staff.length} nhân viên có doanh số`, tone: 'is-green' },
    ]} />
    <h3>Biểu đồ doanh thu · {table.title}</h3>
    <p className="report-note">{ranked.length > rows.length ? `${rows.length} đối tượng có doanh thu cao nhất trong ${ranked.length} đối tượng của toàn kỳ. ` : ''}Mỗi màu tương ứng một năm. Đơn vị: đồng.</p>
    {hasRevenue ? <div style={{ width: '100%', minWidth: 0, height: chartHeight }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 16, bottom: 4, left: 4 }} barCategoryGap="10%" barGap={4} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="#e5e9f0" strokeDasharray="4 4" />
          <XAxis dataKey="label" interval={0} height={40} tick={{ fontSize: 12, fill: '#334155' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} tickFormatter={label => label.length > 20 ? `${label.slice(0, 19)}…` : label} />
          <YAxis width={56} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={axisMoney} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
          <Tooltip content={<ChartTooltipCard />} cursor={{ fill: 'rgb(40 86 166 / .08)' }} offset={18} wrapperStyle={{ outline: 'none', zIndex: 20 }} />
          <Legend iconType="circle" iconSize={10} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          {series.map((item, index) => <Bar key={item.key} dataKey={item.key} name={item.label}
            fill={colors[index % colors.length]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div> : <p className="report-chart-state" style={{ minHeight: 120 }}>Chưa có doanh thu trong khoảng thời gian và bộ lọc đã chọn.</p>}
  </section>;
}
