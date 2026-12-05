import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import OrdersForm from "../../components/orders/OrderForm";
import OrderTable from "../../components/orders/OrderTable";
import { useOrders } from "../../hook/useOrders";
import { useDebouncedSearch } from "../../hook/useDebouncedSearch";
import { orderStatusLabels } from "../../utils/orderStatus";
import { useRealtimeNotifications } from "../../hooks/useRealtimeNotifications";
import TableDisplayControls from "../../components/ui/TableDisplayControls";
import { getInvoice } from "../../api/invoiceApi";
import InvoicePrintDocument from "../../components/orders/InvoicePrintDocument";
import { useAuth } from "../../hook/useAuth";

export default function OrdersPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { permissions } = useAuth();
  const openedOrderRef = useRef(null);
  const [searchInput, setSearchInput] = useState("");
  const [compact, setCompact] = useState(true);
  const [invoiceToPrint, setInvoiceToPrint] = useState(null);
  const [printingOrderId, setPrintingOrderId] = useState(null);
  const [printError, setPrintError] = useState("");
  const {
    currentOrder, closeOrderModal, listOrders, currentPage, totalPages, setCurrentPage, pageSize, setPageSize,
    selectedStatus, setSelectedStatus, selectedStartDate, setSelectedStartDate,
    selectedOrderType, setSelectedOrderType,
    selectedEndDate, setSelectedEndDate, searchKeyword, setSearchKeyword,
    loading, opening, error, loadOrdersAdvanced, showOrderById,
  } = useOrders();
  useRealtimeNotifications({
    NewOrderPlaced: () => loadOrdersAdvanced({ silent: true }),
    OrderStatusChanged: () => loadOrdersAdvanced({ silent: true }),
  });
  useEffect(() => {
    const refreshVisibleOrders = () => {
      if (document.visibilityState === "visible") loadOrdersAdvanced({ silent: true });
    };
    const timer = window.setInterval(refreshVisibleOrders, 3000);
    window.addEventListener("focus", refreshVisibleOrders);
    document.addEventListener("visibilitychange", refreshVisibleOrders);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisibleOrders);
      document.removeEventListener("visibilitychange", refreshVisibleOrders);
    };
  }, [loadOrdersAdvanced]);
  useDebouncedSearch(searchInput, searchKeyword, (keyword) => { setSearchKeyword(keyword); setCurrentPage(1); });
  useEffect(() => {
    const orderId = location.state?.orderId;
    if (!orderId || openedOrderRef.current === orderId) return;
    openedOrderRef.current = orderId;
    showOrderById(orderId);
    navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate, showOrderById]);
  const toggleOrderDetail = (orderId) => {
    if (currentOrder?.id === orderId) closeOrderModal();
    else showOrderById(orderId);
  };
  const handlePrintInvoice = useCallback(async (orderId) => {
    setPrintingOrderId(orderId);
    setPrintError("");
    try {
      setInvoiceToPrint(await getInvoice(orderId));
    } catch (error) {
      setPrintError(error.message || "Không tải được hóa đơn.");
    } finally {
      setPrintingOrderId(null);
    }
  }, []);
  const clearPrintedInvoice = useCallback(() => setInvoiceToPrint(null), []);
  const showDetail = Boolean(currentOrder || opening);
  return <section className="space-y-4">
    <h1 className="text-2xl font-bold text-gray-900">Lịch sử đơn hàng</h1>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <label className="min-w-48 flex-1 text-sm">Tìm đơn hàng<input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Mã đơn, khách hàng hoặc nhân viên" className="mt-1 block w-full rounded-lg border px-3 py-2" /></label>
      <label className="text-sm">Trạng thái đơn<select value={selectedStatus} onChange={(e) => { setSelectedStatus(e.target.value); setCurrentPage(1); }} className="mt-1 block rounded-lg border px-3 py-2"><option value="">Tất cả</option>{Object.entries(orderStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="text-sm">Kênh bán<select value={selectedOrderType} onChange={(e) => { setSelectedOrderType(e.target.value); setCurrentPage(1); }} className="mt-1 block rounded-lg border px-3 py-2"><option value="">Tất cả</option><option value="mobile">Online</option><option value="pos">Tại quầy</option></select></label>
      <label className="text-sm">Từ ngày<input type="date" value={selectedStartDate} onChange={(e) => { setSelectedStartDate(e.target.value); setCurrentPage(1); }} className="mt-1 block rounded-lg border px-3 py-2" /></label>
      <label className="text-sm">Đến ngày<input type="date" value={selectedEndDate} onChange={(e) => { setSelectedEndDate(e.target.value); setCurrentPage(1); }} className="mt-1 block rounded-lg border px-3 py-2" /></label>
      <button disabled={loading} onClick={loadOrdersAdvanced} className="rounded-lg border px-4 py-2 disabled:opacity-50">Làm mới</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
    {printError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{printError}</p>}
    <TableDisplayControls pageSize={pageSize} compact={compact} onCompactChange={setCompact} disabled={loading}
      onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }} />
    <div className={`grid items-start gap-3 ${showDetail ? "xl:grid-cols-[minmax(0,1.5fr)_minmax(360px,1fr)]" : "grid-cols-1"}`}>
      <div className="min-w-0">
        <OrderTable compact={compact} pageSize={pageSize} selectedOrderId={currentOrder?.id} listOrders={listOrders} showOrder={toggleOrderDetail} printInvoice={handlePrintInvoice} printingOrderId={printingOrderId} canPrintInvoice={permissions.includes("invoices.read")} loading={loading} currentPage={currentPage} totalPages={totalPages} onPrev={() => setCurrentPage((p) => Math.max(1, p - 1))} onNext={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} />
      </div>
      {showDetail && <OrdersForm currentOrder={currentOrder} loading={opening} onClose={closeOrderModal} />}
    </div>
    <InvoicePrintDocument invoice={invoiceToPrint} onPrinted={clearPrintedInvoice} />
  </section>;
}
