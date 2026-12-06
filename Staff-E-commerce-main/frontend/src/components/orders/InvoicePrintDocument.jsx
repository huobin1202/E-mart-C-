import { useCallback, useEffect } from "react";
import { paymentMethodLabels } from "../../utils/orderStatus";

const money = (value) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(value || 0);
const dateTime = (value) => value ? new Date(value).toLocaleString("vi-VN") : "—";

export default function InvoicePrintDocument({ invoice, onPrinted }) {
  const handleAfterPrint = useCallback(() => onPrinted?.(), [onPrinted]);
  useEffect(() => {
    if (!invoice) return undefined;
    const originalTitle = document.title;
    const documentCode = invoice.invoiceNumber || invoice.orderNumber || "HoaDon";
    document.title = `HoaDon-${documentCode}`;
    const handleAfterPrintAndRestoreTitle = () => {
      document.title = originalTitle;
      handleAfterPrint();
    };
    window.addEventListener("afterprint", handleAfterPrintAndRestoreTitle);
    const timer = window.setTimeout(() => window.print(), 150);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", handleAfterPrintAndRestoreTitle);
      document.title = originalTitle;
    };
  }, [invoice, handleAfterPrint]);

  if (!invoice) return null;
  const customerDetails = [["Khách hàng", invoice.customerName], ["Điện thoại", invoice.customerPhone || invoice.recipientPhone],
    ["Email", invoice.customerEmail], ["Địa chỉ", invoice.customerAddress || invoice.shippingAddress]].filter(([, value]) => value?.trim());
  return <>
    <style>{`@media print { body * { visibility: hidden !important; } .invoice-print-document, .invoice-print-document * { visibility: visible !important; } .invoice-print-document { display: block !important; position: absolute !important; top: 0 !important; right: auto !important; bottom: auto !important; left: 0 !important; width: 100% !important; height: auto !important; max-width: none !important; max-height: none !important; overflow: visible !important; box-shadow: none !important; } }`}</style>
    <article className="invoice-print-document fixed -left-[10000px] top-0 w-[760px] rounded-xl border border-gray-200 bg-white p-4 text-gray-900 shadow-sm" aria-label="Chi tiết hóa đơn">
      <div className="space-y-3">
        <header className="flex items-start justify-between gap-4 border-b border-gray-200 pb-3">
          <div><h3 className="text-xl font-bold text-primary-700">HÓA ĐƠN BÁN HÀNG</h3><p className="mt-1 font-semibold">{invoice.invoiceNumber}</p></div>
          <div className="text-right text-sm leading-5 text-gray-600"><p>Ngày lập</p><p className="font-semibold text-gray-900">{dateTime(invoice.issuedAt)}</p><p>Đơn hàng: {invoice.orderNumber}</p></div>
        </header>

        <section className="space-y-1.5 text-sm">
          <h4 className="font-bold">1. THÔNG TIN KHÁCH HÀNG</h4>
          <ul className="list-disc space-y-0.5 pl-5">{customerDetails.map(([label, value]) => <li key={label}>{label}: {value}</li>)}</ul>
        </section>

        <section className="space-y-1.5 text-sm">
          <h4 className="font-bold">2. THÔNG TIN THANH TOÁN</h4>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>Phương thức thanh toán: {paymentMethodLabels[invoice.paymentMethod] || invoice.paymentMethod || "Chưa xác định"}</li>
            {invoice.createdByName && <li>Nhân viên: {invoice.createdByName}</li>}
          </ul>
        </section>

        <section>
          <h4 className="mb-1.5 text-sm font-bold">3. CHI TIẾT SẢN PHẨM</h4>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-gray-300 text-gray-600"><tr><th className="py-1.5">Sản phẩm</th><th className="py-1.5 text-center">SL</th><th className="py-1.5 text-right">Đơn giá</th><th className="py-1.5 text-right">Thành tiền</th></tr></thead>
            <tbody>{(invoice.items || []).map((item, index) => <tr key={`${item.sku || item.productName}-${index}`} className="border-b border-gray-200"><td className="py-1.5">{item.productName}</td><td className="text-center">{item.quantity}</td><td className="text-right">{money(item.unitPrice)}</td><td className="text-right">{money(item.totalPrice)}</td></tr>)}</tbody>
          </table></div>
          <div className="ml-auto mt-2 max-w-xs space-y-1 text-sm">
            {[ ["Tạm tính", invoice.subtotal], ["Thuế", invoice.taxAmount], ["Giảm giá", invoice.discount] ].map(([label, value]) => <div key={label} className="flex justify-between gap-3"><span>{label}</span><span>{label === "Giảm giá" ? `−${money(value)}` : money(value)}</span></div>)}
            <div className="flex justify-between gap-3 border-y border-gray-200 py-2 text-base font-bold"><span>TỔNG CỘNG</span><span className="text-primary-700">{money(invoice.totalAmount)}</span></div>
          </div>
        </section>

        <footer className="border-t border-gray-200 pt-2 text-center"><p className="text-sm font-bold">Cảm ơn quý khách!</p><p className="mt-0.5 text-xs text-gray-600">Hẹn gặp lại quý khách.</p></footer>
      </div>
    </article>
  </>;
}
