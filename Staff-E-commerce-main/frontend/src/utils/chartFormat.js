const whole = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

/** Nhãn trục/tiền gọn cho biểu đồ: 0 đ · 850 k · 12,5 tr · 1,2 tỷ. */
export function axisMoney(v) {
  if (!v) return "0 đ";
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${short.format(v / 1e9)} tỷ`;
  if (abs >= 1e6) return `${short.format(v / 1e6)} tr`;
  if (abs >= 1e3) return `${short.format(v / 1e3)} k`;
  return whole.format(v);
}

/** Mốc trục tròn số (0, 1 tr, 2 tr, …) thay cho mốc lẻ kiểu 850 k / 1,7 tr. Trả về mảng mốc từ 0 tới ≥ max. */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw));
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step));
}
