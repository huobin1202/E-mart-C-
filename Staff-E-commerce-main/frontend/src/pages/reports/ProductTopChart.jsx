import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { axisMoney, niceTicks } from '../../utils/chartFormat';

// Mỗi sản phẩm một màu, giữ nguyên qua cả 4 quý để mắt dò theo một sản phẩm.
const PRODUCT_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#f43f5e', '#2856a6', '#14b8a6', '#d97706', '#6366f1', '#84cc16'];
const OTHER_COLOR = '#94a3b8';
const colorOf = (p, k) => p.isOther ? OTHER_COLOR : PRODUCT_COLORS[k % PRODUCT_COLORS.length];

/**
 * Cột đứng nhóm theo quý cho các sản phẩm của bảng Top: cùng một nhóm sản phẩm ở mọi quý.
 * products: [{ label, quarters: [q1..q4] }] (theo thứ hạng); quarters: [{ label, future, dim }].
 * Không dùng khung rê chuột (che biểu đồ); số tiền chính xác nằm ở bảng bên trái.
 */
export default function ProductTopChart({ products, quarters, height = 300 }) {
  if (products.length === 0) return <p className="report-chart-state" style={{ minHeight: 200 }}>Chưa có doanh thu trong khoảng thời gian và bộ lọc đã chọn.</p>;
  const data = quarters.map((quarter, i) => ({ ...quarter, ...Object.fromEntries(products.map((p, k) => [`p${k}`, quarter.future ? 0 : p.quarters[i]])) }));
  const ticks = niceTicks(Math.max(0, ...products.flatMap(p => p.quarters)));

  return <figure className="product-top-figure">
    <div style={{ width: '100%', minWidth: 0, height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%" barGap={4}>
          <CartesianGrid vertical={false} stroke="#eef1f5" />
          <XAxis dataKey="label" interval={0} tick={{ fontSize: 12, fill: '#475569' }} tickLine={false} axisLine={false} />
          <YAxis width={52} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={axisMoney} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
          {products.map((p, k) => <Bar key={p.label} dataKey={`p${k}`} name={p.label} fill={colorOf(p, k)} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false}>
            {data.map(point => <Cell key={point.label} fillOpacity={point.dim ? 0.3 : 1} />)}
          </Bar>)}
        </BarChart>
      </ResponsiveContainer>
    </div>
    <ul className="product-top-legend">
      {products.map((p, k) => <li key={p.label}><i style={{ background: colorOf(p, k) }} />{p.label}</li>)}
    </ul>
  </figure>;
}
