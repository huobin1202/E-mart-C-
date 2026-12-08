const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
/**
 * Khung chú thích dùng chung cho các biểu đồ báo cáo (thay khung mặc định của Recharts).
 * Liệt kê các cột tại vị trí đang trỏ, sắp theo số tiền giảm dần (keepOrder: giữ thứ tự như Q1→Q4).
 * Dòng tiền 0 bị ẩn, trừ khi showZero (vd. Top 5 sản phẩm: vẫn liệt kê đủ 5, sản phẩm chưa bán ghi "Chưa bán").
 */
export default function ChartTooltipCard({ active, payload, label, title, keepOrder = false, showZero = false }) {
  if (!active || !payload?.length) return null;
  const items = showZero ? [...payload] : payload.filter(item => Number(item.value) !== 0);
  if (!keepOrder) items.sort((a, b) => Number(b.value) - Number(a.value));
  const total = items.reduce((sum, item) => sum + Number(item.value), 0);
  const sold = items.filter(item => Number(item.value) !== 0).length;
  return <div className="chart-tip" role="presentation">
    <strong className="chart-tip-title">{title ?? label}</strong>
    {sold === 0 && !showZero ? <span className="chart-tip-empty">Chưa có doanh thu</span> : <ul>
      {items.map(item => <li key={item.dataKey} className={Number(item.value) === 0 ? 'is-zero' : undefined}>
        <i style={{ background: item.color ?? item.payload?.fill }} aria-hidden="true" />
        <span className="chart-tip-name">{item.name}</span>
        <span className="chart-tip-value">{Number(item.value) === 0 ? 'Chưa bán' : `${money.format(item.value)} ₫`}</span>
      </li>)}
    </ul>}
    {sold > 1 && <div className="chart-tip-total"><span>Cộng</span><span>{money.format(total)} ₫</span></div>}
  </div>;
}
