import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { X } from "lucide-react";
import ChartTooltipCard from "./ChartTooltipCard";
import { axisMoney } from "../../utils/chartFormat";

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });

export default function ProductQuarterChart({ row, columns, onClose, period = "quý", entity = "sản phẩm" }) {
  const points = columns.map((label, index) => ({ label, value: Number(row.values?.[index] ?? 0) }));
  const best = points.reduce((max, p) => (p.value > max ? p.value : max), 0);
  const activePeriods = points.filter(p => p.value > 0).length;

  return <section aria-label={`Biểu đồ doanh thu theo ${period}: ${row.label}`} className="product-chart-card">
    <header className="product-chart-head">
      <div className="min-w-0">
        <p className="product-chart-kicker">Biểu đồ riêng của {entity}</p>
        <h3>{row.label}</h3>
        {(row.category || row.price != null) && <p className="report-note">{[row.category, row.price != null && `Giá bán: ${money.format(row.price)}`].filter(Boolean).join(" · ")}</p>}
      </div>
      <button type="button" onClick={event => { event.stopPropagation(); onClose(); }} aria-label={`Đóng biểu đồ ${entity}`} className="product-chart-close"><X size={16} /></button>
    </header>
    <div className="product-chart-stats">
      <div>Tổng toàn kỳ<strong>{money.format(row.total ?? 0)}</strong></div>
      <div>Số {period} có doanh thu<strong>{activePeriods}/{points.length}</strong></div>
    </div>
    {points.length ? <div className="product-chart-scroll">
      <div style={{ width: Math.max(320, points.length * 72), height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 22, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#e5e9f0" strokeDasharray="4 4" />
            <XAxis dataKey="label" interval={0} tick={{ fontSize: 12, fill: "#334155" }} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} />
            <YAxis width={52} tickFormatter={axisMoney} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
            <Tooltip content={<ChartTooltipCard />} cursor={{ fill: "rgb(40 86 166 / .08)" }} wrapperStyle={{ outline: "none", zIndex: 20 }} />
            <Bar dataKey="value" name="Doanh thu" radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false}>
              {points.map(p => <Cell key={p.label} fill={p.value === best && best > 0 ? "#1d3f7e" : "#5b85cf"} />)}
              <LabelList dataKey="value" position="top" formatter={v => (v ? axisMoney(v) : "")} style={{ fontSize: 11, fill: "#334155", fontWeight: 600 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div> : <p className="report-chart-state" style={{ minHeight: 160 }}>Chưa có dữ liệu theo {period}.</p>}
    <p className="report-note product-chart-foot">Cột đậm là {period} bán cao nhất. Đơn vị: đồng. Di chuột vào cột để xem số tiền chính xác.</p>
  </section>;
}
