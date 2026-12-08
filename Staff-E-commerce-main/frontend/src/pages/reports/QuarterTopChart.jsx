import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { axisMoney, niceTicks } from '../../utils/chartFormat';

// Màu theo thứ hạng trong quý (cột 1 = hạng 1). Dùng chung cho mọi biểu đồ "Top N theo quý".
const RANK_COLORS = ['#2856a6', '#16806e', '#7c5cb8', '#b0661a', '#b04a6e', '#0e7490', '#5b7a1e', '#8a5a44', '#4f46e5', '#a16207'];


/**
 * Cột đứng nhóm theo quý: mỗi quý vẽ Top N sản phẩm của chính quý đó (cao → thấp), màu theo thứ hạng,
 * chú thích bên dưới ghi tên và số tiền của từng hạng (không dùng khung rê chuột vì che biểu đồ).
 * groups: [{ key, label, items: [{ label, value }] (đã sắp giảm dần), future?, dim? }]
 */
export default function QuarterTopChart({ groups, height = 340 }) {
  const slots = Math.max(0, ...groups.map(group => group.items.length));
  const data = groups.map(group => ({ ...group, ...Object.fromEntries(group.items.map((item, k) => [`r${k}`, item.value])) }));
  const ticks = niceTicks(Math.max(0, ...groups.flatMap(group => group.items.map(item => item.value))));
  if (slots === 0) return <p className="report-chart-state" style={{ minHeight: 160 }}>Chưa có doanh thu trong khoảng thời gian và bộ lọc đã chọn.</p>;

  return <>
    {/* Không bọc khung cuộn: biểu đồ co vừa khung, tránh thanh cuộn ngang thừa do Recharts tràn vài pixel. */}
    <div className="quarter-top-chart-body">
      <div style={{ width: '100%', minWidth: 0, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }} barCategoryGap="14%" barGap={3}>
            <CartesianGrid vertical={false} stroke="#e5e9f0" strokeDasharray="4 4" />
            <XAxis dataKey="label" interval={0} tick={{ fontSize: 12, fill: '#0f172a', fontWeight: 600 }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
            <YAxis width={56} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={axisMoney} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            {Array.from({ length: slots }, (_, k) => <Bar key={k} dataKey={`r${k}`} name={`Hạng ${k + 1}`} fill={RANK_COLORS[k % RANK_COLORS.length]} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive={false}>
              {data.map(point => <Cell key={point.key} fillOpacity={point.dim ? 0.3 : 1} />)}
            </Bar>)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
    <div className="quarter-top-legend" style={{ gridTemplateColumns: `repeat(${Math.min(groups.length, 4)}, minmax(0, 1fr))` }}>
      {groups.map(group => <div key={group.key} className={group.dim ? 'is-dim' : undefined}>
        <strong>{group.label}</strong>
        {group.items.length === 0 ? <span className="top-products-muted">{group.future ? 'Chưa đến' : 'Chưa có doanh thu'}</span>
          : <ol>{group.items.map((item, k) => <li key={item.label}><i style={{ background: RANK_COLORS[k % RANK_COLORS.length] }} aria-hidden="true" /><span>{item.label}</span><span className="quarter-top-legend-value">{axisMoney(item.value)}</span></li>)}</ol>}
      </div>)}
    </div>
  </>;
}
