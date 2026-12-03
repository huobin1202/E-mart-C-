import { Printer } from "lucide-react";
import { splitDiscount } from "../../utils/posReceipt";

const money = (value) => `${Number(value || 0).toLocaleString("vi-VN")} ₫`;
const dateTime = (value) => (value ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false }) : "");
const METHOD = { cash: "Tiền mặt", e_wallet: "Ví MoMo", other: "Ví MoMo", card: "Thẻ / chuyển khoản" };
/** Hóa đơn bán lẻ hiển thị sau khi chốt đơn POS; in được khổ 80mm hoặc lưu PDF. */
export default function PosReceipt({ order, children, onClose }) {
  const paid = order.paymentStatus === "paid";
  const hasInvoice = Boolean(order.invoiceNumber) && paid && order.status !== "cancelled";
  const { promotion, points } = splitDiscount(order);
  const isCash = order.paymentMethod === "cash";
  const quantity = order.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 print:static print:bg-transparent print:p-0">
      <div role="dialog" aria-modal="true" aria-labelledby="pos-receipt-title"
        className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-6 text-xs text-gray-800 shadow-2xl print:max-h-none print:overflow-visible print:shadow-none">
        <div className="pos-receipt-paper font-mono">
          <header className="mb-3 border-b border-dashed pb-3 text-center">
            <p className="text-lg font-black tracking-wider text-gray-900">E-MART CONVENIENCE</p>
            <p className="text-gray-500">Cửa hàng tiện lợi tươi ngon</p>
            <h2 id="pos-receipt-title" className="mt-2 text-sm font-bold uppercase">
              {hasInvoice ? "Hóa đơn bán hàng" : order.status === "cancelled" ? "Đơn đã hủy" : "Phiếu tạm tính · chưa thanh toán"}
            </h2>
          </header>

          <dl className="mb-3 space-y-0.5 border-b border-dashed pb-3">
            {hasInvoice && <div className="flex justify-between gap-2"><dt>Số hóa đơn</dt><dd className="font-bold">{order.invoiceNumber}</dd></div>}
            <div className="flex justify-between gap-2"><dt>Mã đơn</dt><dd>{order.orderNumber}</dd></div>
            <div className="flex justify-between gap-2"><dt>Ngày</dt><dd>{dateTime(hasInvoice ? order.invoiceIssuedAt ?? order.updatedAt : order.createdAt)}</dd></div>
            {order.userName && <div className="flex justify-between gap-2"><dt>Thu ngân</dt><dd className="text-right">{order.userName}</dd></div>}
            <div className="flex justify-between gap-2"><dt>Khách hàng</dt><dd className="text-right">{order.customerName || "Khách lẻ"}</dd></div>
            {order.customerPhone && <div className="flex justify-between gap-2"><dt>Điện thoại</dt><dd>{order.customerPhone}</dd></div>}
          </dl>

          <table className="mb-3 w-full border-b border-dashed pb-3">
            <thead>
              <tr className="border-b text-left text-gray-500">
                <th className="py-1 font-normal">Mặt hàng</th>
                <th className="py-1 text-right font-normal">SL</th>
                <th className="py-1 text-right font-normal">Đơn giá</th>
                <th className="py-1 text-right font-normal">T.tiền</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="py-1 pr-1 break-words">{item.name}</td>
                  <td className="py-1 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-1 text-right tabular-nums">{Number(item.price).toLocaleString("vi-VN")}</td>
                  <td className="py-1 text-right font-bold tabular-nums">{Number(item.totalPrice ?? item.price * item.quantity).toLocaleString("vi-VN")}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="mb-3 space-y-1 border-b border-dashed pb-3 tabular-nums">
            <div className="flex justify-between text-gray-600"><dt>Tạm tính ({quantity} sản phẩm)</dt><dd>{money(order.subtotal)}</dd></div>
            {promotion > 0 && <div className="flex justify-between text-emerald-700"><dt>Khuyến mãi</dt><dd>−{money(promotion)}</dd></div>}
            {points > 0 && <div className="flex justify-between text-emerald-700"><dt>Dùng {order.pointsUsed} điểm</dt><dd>−{money(points)}</dd></div>}
            <div className="flex justify-between pt-1 text-sm font-black text-gray-900"><dt>TỔNG THANH TOÁN</dt><dd>{money(order.totalAmount)}</dd></div>
            <div className="flex justify-between text-gray-600"><dt>Phương thức</dt><dd>{METHOD[order.paymentMethod] || order.paymentMethod || "—"}</dd></div>
            {isCash && order.cashGiven > 0 && <>
              <div className="flex justify-between text-gray-600"><dt>Khách đưa</dt><dd>{money(order.cashGiven)}</dd></div>
              <div className="flex justify-between font-bold"><dt>Tiền thừa trả khách</dt><dd>{money(order.changeDue)}</dd></div>
            </>}
          </dl>

          {order.customerName && paid && (
            <p className="mb-3 rounded-lg bg-gray-50 p-2 text-center font-bold text-emerald-700 print:bg-transparent">
              Điểm thưởng tích thêm: +{order.pointsEarned} điểm
            </p>
          )}
          {order.shippingAddress && <div className="mb-3 space-y-1 border-b border-dashed pb-3"><p>Người nhận: {order.recipientName || "—"}</p><p>Điện thoại: {order.recipientPhone || "—"}</p><p className="whitespace-pre-line break-words">Địa chỉ giao hàng: {order.shippingAddress}</p></div>}
          {order.note?.trim() && <p className="mb-3 whitespace-pre-line break-words"><strong>Ghi chú: </strong>{order.note}</p>}
          <p className="mb-3 text-center text-gray-500">Cảm ơn quý khách và hẹn gặp lại!</p>
        </div>

        <div className="print:hidden">
          {children}
          <div className="mt-3 flex gap-2">
            {hasInvoice && (
              <button type="button" onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary-600 py-2.5 font-bold text-white transition hover:bg-primary-700">
                <Printer size={16} aria-hidden="true" /> In hóa đơn
              </button>
            )}
            <button type="button" onClick={onClose}
              className="flex-1 rounded-xl bg-gray-900 py-2.5 font-bold text-white transition hover:bg-black">
              Đóng đơn hàng
            </button>
          </div>
        </div>
      </div>
      <style>{`@media print {
        body * { visibility: hidden !important; transition: none !important; animation: none !important; }
        .pos-receipt-paper, .pos-receipt-paper * { visibility: visible !important; color: #000 !important; }
        .pos-receipt-paper { position: absolute; left: 0; top: 0; width: 72mm; margin: 0 4mm; font-size: 11px; color: #000; }
        @page { margin: 4mm; }
      }`}</style>
    </div>
  );
}
