// src/pages/pos/POS.jsx
import React, { useEffect, useState, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Printer, X } from "lucide-react";
import * as signalR from "@microsoft/signalr";
import {
  getOnlineOrders,
  confirmOnlineOrder,
  rejectOnlineOrder,
  deliverOnlineOrder,
  confirmOnlineTransfer,
  getOrderHistory,
} from "../../api/onlineOrderApi";
import {
  getPaginatedProducts,
  getCurrentUserId,
  request,
  BASE_URL,
  getAuthToken,
} from "../../api/apiClient";
import { getCustomers } from "../../api/customerApi";
import { getAllCategories } from "../../api/categoryApi";
import { formatPrice } from "../../utils/formatPrice";
import { checkoutPos, getCheckoutRequestId, getPosCheckout, findPosCheckoutByRequest } from "../../api/posCheckoutApi";
import PosPaymentPanel from "../../components/orders/PosPaymentPanel";
import PosReceipt from "../../components/orders/PosReceipt";
import InvoicePrintDocument from "../../components/orders/InvoicePrintDocument";
import PosProductLookup from "../../components/orders/PosProductLookup";
import PosProductPrice from "../../components/orders/PosProductPrice";
import OrderHistoryTimeline from "../../components/orders/OrderHistoryTimeline";
import { useAuth } from "../../hook/useAuth";
import { paymentStatusLabels } from "../../utils/orderStatus";
import { mergeLatestCart, hasUnavailableItems, getPosCartQuantity } from "../../utils/posCart";
import { pendingCheckoutKey, readPendingCheckout, savePendingCheckout, isDefiniteCheckoutFailure, posDraftKey, readPosDraft, savePosDraft } from "../../utils/posCheckoutSession";

const STATUS_CONFIG = {
  pending:    { label: "Chờ xác nhận", color: "bg-amber-100 text-amber-800",    dot: "bg-amber-500"  },
  processing: { label: "Đang xử lý",   color: "bg-primary-100 text-primary-800",      dot: "bg-primary-500"   },
  completed:  { label: "Hoàn thành",   color: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500"},
  cancelled:  { label: "Đã hủy",       color: "bg-red-100 text-red-800",         dot: "bg-red-500"    },
};

function CartQuantityInput({ item, onChange }) {
  const [draft, setDraft] = useState(null);
  return <input
    type="number"
    inputMode="numeric"
    min={1}
    max={item.stock}
    step={1}
    aria-label={`Số lượng ${item.name}`}
    disabled={item.isActive === false || item.stock < 1}
    value={draft ?? item.quantity}
    onFocus={(event) => event.target.select()}
    onChange={(event) => {
      const value = event.target.value;
      if (value === "") { setDraft(""); return; }
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return;
      const quantity = Math.min(item.stock, Math.max(1, Math.floor(parsed)));
      setDraft(String(quantity));
      onChange(item.id, quantity);
    }}
    onBlur={() => setDraft(null)}
    onKeyDown={(event) => {
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
    }}
    className="h-7 w-14 rounded border border-gray-300 bg-white px-1 text-center font-bold focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 disabled:bg-gray-100"
  />;
}

function StatusBadge({ status }) {
  const cfg = STATUS_CONFIG[status] ?? { label: status, color: "bg-gray-100 text-gray-700", dot: "bg-gray-400" };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${cfg.color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function formatDate(dt) {
  if (!dt) return "—";
  return new Date(dt).toLocaleString("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// Web Audio API: Âm thanh bíp quét mã vạch
function playBarcodeBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1400, ctx.currentTime);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch (e) {
    console.debug("AudioContext error:", e);
  }
}

// Web Audio API: Âm thanh chuông báo có đơn online mới (ding-dong)
function playNewOrderChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    [
      { freq: 587.33, start: now, dur: 0.18 },
      { freq: 880.00, start: now + 0.15, dur: 0.35 },
    ].forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.25, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    });
  } catch (e) {
    console.debug("AudioContext error:", e);
  }
}

export default function POS() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedOrderId = searchParams.get("orderId");
  const { permissions } = useAuth();
  const canWriteOrders = permissions.includes("orders.write");
  const canWritePayments = permissions.includes("payments.write");
  const [activeTab, setActiveTab] = useState("online");
  const [orders, setOrders] = useState([]);
  const [meta, setMeta] = useState({ totalItems: 0, totalPages: 1, pageNumber: 1, pageSize: 20 });
  const [loading, setLoading] = useState(false);
  const [filterStatus, setFilterStatus] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [orderHistory, setOrderHistory] = useState({ orderId: null, items: [], error: "" });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState(null);
  const [invoiceToPrint, setInvoiceToPrint] = useState(null);
  const [printingInvoiceId, setPrintingInvoiceId] = useState(null);

  // Real-time alert banner
  const [realtimeAlert, setRealtimeAlert] = useState(null);

  // Detail modal
  const [detailOrder, setDetailOrder] = useState(null);

  // Reject modal
  const [rejectModal, setRejectModal] = useState({ open: false, orderId: null });
  const [rejectReason, setRejectReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // Auto-refresh interval ref
  const intervalRef = useRef(null);

  // =========================================================
  // COUNTER POS (BÁN TẠI QUẦY) STATES
  // =========================================================
  const [posProducts, setPosProducts] = useState([]);
  const [posProductSearch, setPosProductSearch] = useState("");
  const [posCategoryId, setPosCategoryId] = useState("");
  const [posCategories, setPosCategories] = useState([]);
  const [posCategoriesLoading, setPosCategoriesLoading] = useState(false);
  const [posCategoriesError, setPosCategoriesError] = useState("");
  const [categoryRefresh, setCategoryRefresh] = useState(0);
  const [posProductLoading, setPosProductLoading] = useState(false);
  const [posProductError, setPosProductError] = useState("");

  const [posCart, setPosCart] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOptions, setCustomerOptions] = useState([]);
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);

  const [pointsToUse, setPointsToUse] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("cash"); // "cash" | "other" (MoMo)
  const [cashGiven, setCashGiven] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [openingOrder, setOpeningOrder] = useState(false);
  const [openOrderError, setOpenOrderError] = useState("");
  const [refreshingCart, setRefreshingCart] = useState(false);
  const [sessionKey] = useState(() => pendingCheckoutKey(getCurrentUserId()));
  const [draftKey] = useState(() => posDraftKey(getCurrentUserId()));
  const draftRestored = useRef(false);
  const [pendingCheckout, setPendingCheckout] = useState(null);
  const [sessionError, setSessionError] = useState("");
  const checkoutKey = useRef(null);
  const checkoutBusy = useRef(false);
  const productRequest = useRef(0);
  const receiptVersion = useRef("");

  useEffect(() => {
    let active = true;
    try {
      if (!getCurrentUserId()) throw new Error("Không xác định được nhân viên. Vui lòng đăng nhập lại trước khi bán hàng.");
      const pending = readPendingCheckout(window.sessionStorage, sessionKey);
      setPendingCheckout(pending);
      if (pending) {
        setActiveTab("pos");
        const payload = pending.payload;
        const restoredLines = payload.items.map((line) => ({ id: line.productId, name: `Sản phẩm #${line.productId}`, quantity: line.quantity, price: 0, stock: 0, isActive: false }));
        setPosCart(restoredLines);
        setOrderNote(payload.note || ""); setPointsToUse(payload.pointsUsed || 0);
        setCashGiven(payload.cashReceived ?? ""); setPaymentMethod(payload.paymentMethod === "e_wallet" ? "other" : payload.paymentMethod);
        setRefreshingCart(true);
        Promise.all([
          Promise.all(payload.items.map((line) => request(`/products/${line.productId}`).catch((error) => { if (error.status === 404) return null; throw error; }))),
          payload.customerId ? request(`/customers/${payload.customerId}`) : Promise.resolve(null),
        ]).then(([products, customer]) => {
          if (!active) return;
          setPosCart(mergeLatestCart(restoredLines, products.filter(Boolean)));
          setSelectedCustomer(customer);
        }).catch(() => { /* Recovery still retries the exact persisted payload, even if catalog refresh fails. */ })
          .finally(() => { if (active) setRefreshingCart(false); });
      } else {
        // No checkout in flight: bring back the cart being built before the page was reloaded.
        const draft = readPosDraft(window.sessionStorage, draftKey);
        if (draft) {
          setActiveTab("pos");
          setPosCart(draft.cart);
          setSelectedCustomer(draft.customer || null);
          setOrderNote(draft.note || ""); setPointsToUse(draft.pointsToUse || 0);
          setCashGiven(draft.cashGiven ?? ""); setPaymentMethod(draft.paymentMethod || "cash");
          // Prices and stock may have changed meanwhile.
          setRefreshingCart(true);
          Promise.all(draft.cart.map((line) => request(`/products/${line.id}`).catch((error) => { if (error.status === 404) return null; throw error; })))
            .then((products) => { if (active) setPosCart((current) => mergeLatestCart(current, products.filter(Boolean))); })
            .catch(() => { /* keep the saved lines; "Cập nhật giỏ" can retry */ })
            .finally(() => { if (active) setRefreshingCart(false); });
        }
      }
    } catch (e) { setSessionError(e.message || "Không thể khôi phục yêu cầu POS."); }
    return () => { active = false; };
  }, [sessionKey, draftKey]);

  useEffect(() => {
    // The first run still sees the empty initial cart (the restored one arrives next render); do not overwrite the draft with it.
    if (!draftRestored.current) { draftRestored.current = true; return; }
    if (pendingCheckout) return;
    savePosDraft(window.sessionStorage, draftKey, { cart: posCart, customer: selectedCustomer, note: orderNote, pointsToUse, cashGiven, paymentMethod });
  }, [draftKey, pendingCheckout, posCart, selectedCustomer, orderNote, pointsToUse, cashGiven, paymentMethod]);

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const handlePrintInvoice = async (orderId) => {
    setPrintingInvoiceId(orderId);
    try {
      const invoice = await request(`/invoice/${orderId}`);
      setInvoiceToPrint(invoice);
    } catch (error) {
      showToast(error.message || "Không tải được hóa đơn.", "error");
    } finally {
      setPrintingInvoiceId(null);
    }
  };
  const clearPrintedInvoice = useCallback(() => setInvoiceToPrint(null), []);

  // Debounce search online orders
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1); }, 450);
    return () => clearTimeout(t);
  }, [search]);

  // silent = background refresh: keep the current list on screen instead of flashing a spinner.
  const fetchOrders = useCallback(async (p = 1, silent = false) => {
    if (!silent) setLoading(true);
    try {
      if (fromDate && toDate && fromDate > toDate) {
        showToast("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.", "error");
        return;
      }
      const data = await getOnlineOrders(p, 20, filterStatus, debouncedSearch, fromDate, toDate);
      setOrders(data.items || []);
      setMeta({
        totalItems: data.totalItems || 0,
        totalPages: data.totalPages || 1,
        pageNumber: data.pageNumber || p,
        pageSize: data.pageSize || 20,
      });
    } catch (err) {
      showToast(err.message || "Không thể tải đơn hàng", "error");
    } finally {
      setLoading(false);
    }
  }, [filterStatus, debouncedSearch, fromDate, toDate]);

  useEffect(() => {
    fetchOrders(page);
  }, [page, fetchOrders]);

  // Auto-refresh every 30s
  useEffect(() => {
    intervalRef.current = setInterval(() => fetchOrders(page, true), 30000);
    return () => clearInterval(intervalRef.current);
  }, [page, fetchOrders]);

  // =========================================================
  // SIGNALR REAL-TIME NOTIFICATIONS
  // =========================================================
  const refreshPosProductsRef = useRef(() => {});
  useEffect(() => {
    let connection = null;
    try {
      const hubUrl = `${BASE_URL.replace(/\/api\/?$/, "")}/hub/notifications`;
      connection = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl, {
          accessTokenFactory: () => getAuthToken() || "",
          skipNegotiation: false,
          transport: signalR.HttpTransportType.WebSockets | signalR.HttpTransportType.LongPolling,
        })
        .withAutomaticReconnect()
        .build();

      connection.on("NewOrderPlaced", (data) => {
        if (data?.orderType === "pos") return;
        playNewOrderChime();
        setRealtimeAlert({
          id: Date.now(),
          orderNumber: data.orderNumber,
          customerName: data.customerName,
          totalAmount: data.totalAmount,
          itemCount: data.itemCount,
        });
        showToast(`🔔 Đơn hàng online mới: #${data.orderNumber} (${formatPrice(data.totalAmount)})`, "success");
        fetchOrders(1);
      });

      connection.on("OrderStatusChanged", () => {
        fetchOrders(page, true);
      });

      connection.on("StockUpdated", () => refreshPosProductsRef.current());
      connection.on("StockReserved", () => refreshPosProductsRef.current());

      connection.start().catch((err) => {
        console.debug("SignalR connection error (may retry):", err);
      });
    } catch (err) {
      console.debug("SignalR setup error:", err);
    }

    return () => {
      if (connection) connection.stop();
    };
  }, [fetchOrders, page]);

  // =========================================================
  // COUNTER POS LOGIC
  // =========================================================
  useEffect(() => {
    if (activeTab !== "pos") return;
    let cancelled = false;
    setPosCategoriesLoading(true);
    setPosCategoriesError("");
    getAllCategories().then((categories) => {
      if (!cancelled) setPosCategories(categories);
    }).catch(() => {
      if (!cancelled) setPosCategoriesError("Không tải được danh mục sản phẩm.");
    }).finally(() => {
      if (!cancelled) setPosCategoriesLoading(false);
    });
    return () => { cancelled = true; };
  }, [activeTab, categoryRefresh]);

  // Tải danh sách sản phẩm mẫu cho POS quầy
  const loadPosProducts = useCallback(async (query = "") => {
    const sequence = ++productRequest.current;
    setPosProductLoading(true);
    setPosProductError("");
    try {
      const res = await getPaginatedProducts(1, 24, query, posCategoryId || null, null, null, null, "", 1);
      if (sequence === productRequest.current) setPosProducts(res.items || []);
    } catch (err) {
      console.debug("Lỗi tải sản phẩm POS:", err);
      if (sequence === productRequest.current) {
        setPosProducts([]);
        setPosProductError("Không tải được sản phẩm. Vui lòng thử lại.");
      }
    } finally {
      if (sequence === productRequest.current) setPosProductLoading(false);
    }
  }, [posCategoryId]);
  refreshPosProductsRef.current = () => loadPosProducts(posProductSearch);

  useEffect(() => {
    const requests = productRequest;
    if (activeTab === "pos") {
      loadPosProducts(posProductSearch);
    }
    return () => { requests.current++; };
  }, [activeTab, loadPosProducts, posProductSearch]);

  // Thêm sản phẩm vào giỏ hàng POS
  const addToPosCart = (product) => {
    if (checkoutBusy.current || pendingCheckout || refreshingCart || sessionError || !canWriteOrders) return false;
    const stock = product.inventory?.quantity ?? 0;
    if (!product.isActive || stock <= getPosCartQuantity(posCart, product.id)) {
      showToast("Sản phẩm ngừng bán hoặc đã đạt số lượng tồn kho.", "error"); return false;
    }
    setPosCart((current) => {
      const existing = current.find((item) => String(item.id) === String(product.id));
      if (existing) {
        return current.map((item) =>
          String(item.id) === String(product.id) ? { ...item, quantity: Math.min(stock, item.quantity + 1), stock } : item
        );
      }
      return [
        ...current,
        {
          id: product.id,
          name: product.productName,
          price: product.discountPrice ?? product.price,
          barcode: product.barcode || product.sku,
          imageUrl: product.imageUrl,
          quantity: 1,
          stock,
          isActive: product.isActive,
        },
      ];
    });
    return true;
  };

  const removeFromPosCart = (id) => {
    if (checkoutBusy.current || pendingCheckout || refreshingCart || sessionError || !canWriteOrders) return;
    setPosCart((current) => current.filter((item) => item.id !== id));
  };

  const updateCartQuantity = (id, delta) => {
    setPosCart((current) =>
      current
        .map((item) => (String(item.id) === String(id) ? { ...item, quantity: delta > 0 ? (item.quantity >= item.stock ? item.quantity : item.quantity + delta) : item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const setCartQuantity = (id, quantity) => {
    setPosCart((current) => current.map((item) => {
      if (String(item.id) !== String(id) || item.isActive === false || item.stock < 1) return item;
      return { ...item, quantity: Math.min(item.stock, Math.max(1, Math.floor(quantity))) };
    }));
  };

  // Tìm kiếm khách hàng để tích điểm
  const handleSearchCustomer = async (keyword) => {
    setCustomerSearch(keyword);
    if (!keyword.trim()) {
      setCustomerOptions([]);
      return;
    }
    try {
      const res = await getCustomers(1, 5, keyword);
      setCustomerOptions(res.items || res.data || []);
      setCustomerSearchOpen(true);
    } catch (err) {
      console.debug("Lỗi tìm khách hàng:", err);
    }
  };

  // Tính toán giỏ hàng POS
  const posSubtotal = posCart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const maxRedeemablePoints = selectedCustomer
    ? Math.min(selectedCustomer.rewardPoints || 0, Math.floor(posSubtotal / 1000))
    : 0;
  const effectivePointsUsed = Math.min(pointsToUse, maxRedeemablePoints);
  const pointsDiscount = effectivePointsUsed * 1000;
  const posTotalPayable = Math.max(0, posSubtotal - pointsDiscount);
  const changeDue = Math.max(0, (Number(cashGiven) || 0) - posTotalPayable);
  const pointsToEarn = Math.floor(posTotalPayable / 10000);

  // Thanh toán đơn POS
  const showCheckoutReceipt = useCallback((order) => setReceiptOrder({
    ...order,
    items: order.items.map((item) => ({ id: item.productId, name: item.productName, sku: item.sku, price: item.unitPrice, quantity: item.quantity, totalPrice: item.totalPrice })),
    cashGiven: order.cashReceived ?? 0,
    customer: order.customerName ? { fullName: order.customerName } : null,
  }), []);

  const handleReceiptChange = useCallback((order) => {
    showCheckoutReceipt(order);
    const version = `${order.id}:${order.status}:${order.paymentStatus}`;
    if (receiptVersion.current !== version) {
      receiptVersion.current = version;
      loadPosProducts(posProductSearch);
    }
  }, [showCheckoutReceipt, loadPosProducts, posProductSearch]);

  const refreshCart = async () => {
    if (checkoutBusy.current || pendingCheckout) return;
    setRefreshingCart(true);
    try {
      const [products, customer] = await Promise.all([
        Promise.all(posCart.map((item) => request(`/products/${item.id}`).catch((error) => { if (error.status === 404) return null; throw error; }))),
        selectedCustomer ? request(`/customers/${selectedCustomer.id}`) : Promise.resolve(null),
      ]);
      const updated = mergeLatestCart(posCart, products.filter(Boolean));
      setPosCart(updated);
      if (customer) setSelectedCustomer(customer);
      await loadPosProducts(posProductSearch);
      showToast(hasUnavailableItems(updated) ? "Có sản phẩm ngừng bán hoặc không đủ tồn. Hãy giảm số lượng hoặc bỏ sản phẩm." : "Đã cập nhật giá, tồn kho và điểm. Hãy kiểm tra lại tổng tiền.", hasUnavailableItems(updated) ? "error" : "success");
    } catch (e) { showToast(e.message || "Không thể cập nhật giỏ hàng.", "error"); }
    finally { setRefreshingCart(false); }
  };

  const submitCheckout = async (payload, recovering = false) => {
    if (checkoutBusy.current) return;
    checkoutBusy.current = true; setCheckoutSubmitting(true);
    try {
      // Never send if the request could not first be persisted for recovery.
      const pending = savePendingCheckout(window.sessionStorage, sessionKey, payload);
      setPendingCheckout(pending);
      const existing = recovering ? await findPosCheckoutByRequest(payload.requestId) : null;
      const order = existing || await checkoutPos(payload);
      window.sessionStorage.removeItem(sessionKey);
      setPendingCheckout(null); checkoutKey.current = null;
      handleReceiptChange(order);
      showToast(order.status === "cancelled" ? "Đã tìm thấy đơn đã hủy. Yêu cầu cũ đã được xử lý." : order.status === "refunded" ? "Đã tìm thấy đơn đã hoàn tiền." : order.paymentStatus === "paid" ? "Đã thanh toán và xuất hóa đơn." : "Đơn đã lưu, đang chờ xác nhận thanh toán.");
      setPosCart([]); setSelectedCustomer(null); setPointsToUse(0); setCashGiven(""); setOrderNote("");
    } catch (e) {
      if (isDefiniteCheckoutFailure(e)) {
        window.sessionStorage.removeItem(sessionKey); setPendingCheckout(null);
      }
      showToast(e.message || "Chưa rõ kết quả. Dùng nút kiểm tra yêu cầu đang lưu để tránh tạo trùng.", "error");
    } finally { checkoutBusy.current = false; setCheckoutSubmitting(false); }
  };

  const handleCheckoutPOS = async () => {
    if (checkoutBusy.current || pendingCheckout || refreshingCart || sessionError) return;
    if (!posCart.length) { showToast("Giỏ hàng đang trống!", "error"); return; }
    if (hasUnavailableItems(posCart)) { showToast("Giỏ hàng có sản phẩm không đủ tồn hoặc đã ngừng bán.", "error"); return; }
    if (paymentMethod === "cash" && (cashGiven === "" || !Number.isFinite(Number(cashGiven)) || Number(cashGiven) < posTotalPayable)) {
      showToast("Nhập đủ số tiền khách đưa trước khi thanh toán.", "error"); return;
    }
    const payload = {
      customerId: selectedCustomer?.id || null,
      note: orderNote.trim(),
      pointsUsed: effectivePointsUsed,
      paymentMethod: paymentMethod === "other" ? "e_wallet" : paymentMethod,
      expectedTotal: posTotalPayable,
      cashReceived: paymentMethod === "cash" ? Number(cashGiven) : null,
      items: posCart.map((item) => ({ productId: item.id, quantity: item.quantity })),
    };
    checkoutKey.current = getCheckoutRequestId(checkoutKey.current, payload);
    await submitCheckout({ ...payload, requestId: checkoutKey.current.id });
  };

  const handleConfirm = async (orderId) => {
    setActionLoading(true);
    try {
      await confirmOnlineOrder(orderId);
      if (detailOrder?.id === orderId) setDetailOrder(await request(`/orders/online/${orderId}`));
      showToast("Đã xác nhận đơn hàng thành công!");
      fetchOrders(page, true);
    } catch (err) {
      showToast(err.message || "Lỗi xác nhận đơn", "error");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeliver = async (orderId) => {
    setActionLoading(true);
    try {
      await deliverOnlineOrder(orderId);
      if (detailOrder?.id === orderId) setDetailOrder(await request(`/orders/online/${orderId}`));
      showToast("Đã hoàn tất đơn và tích điểm cho khách!");
      fetchOrders(page, true);
    } catch (err) {
      showToast(err.message || "Không thể hoàn tất đơn.", "error");
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmTransfer = async (orderId) => {
    const reference = window.prompt("Nhập mã giao dịch ngân hàng (để trống sẽ dùng mã mặc định):", "");
    if (reference === null) return;
    setActionLoading(true);
    try {
      await confirmOnlineTransfer(orderId, reference.trim());
      if (detailOrder?.id === orderId) setDetailOrder(await request(`/orders/online/${orderId}`));
      showToast("Đã ghi nhận chuyển khoản. Đơn có thể hoàn tất.");
      fetchOrders(page, true);
    } catch (err) {
      showToast(err.message || "Không ghi nhận được chuyển khoản", "error");
    } finally {
      setActionLoading(false);
    }
  };

  // Status history of the order shown in the detail panel (who changed it and when).
  useEffect(() => {
    if (!detailOrder?.id) return;
    let active = true;
    getOrderHistory(detailOrder.id)
      .then((items) => { if (active) setOrderHistory({ orderId: detailOrder.id, items: Array.isArray(items) ? items : [], error: "" }); })
      .catch((err) => { if (active) setOrderHistory({ orderId: detailOrder.id, items: [], error: err.message || "Không tải được lịch sử." }); });
    return () => { active = false; };
  }, [detailOrder?.id, detailOrder?.status, detailOrder?.paymentStatus]);

  const openReject = (orderId) => {
    setRejectModal({ open: true, orderId });
    setRejectReason("");
  };

  const handleReject = async () => {
    setActionLoading(true);
    try {
      await rejectOnlineOrder(rejectModal.orderId, rejectReason);
      if (detailOrder?.id === rejectModal.orderId) setDetailOrder(await request(`/orders/online/${rejectModal.orderId}`));
      showToast("Đã từ chối đơn hàng.");
      setRejectModal({ open: false, orderId: null });
      fetchOrders(page, true);
    } catch (err) {
      showToast(err.message || "Lỗi từ chối đơn", "error");
    } finally {
      setActionLoading(false);
    }
  };

  const pendingCount = orders.filter((o) => o.status === "pending").length;
  const processingCount = orders.filter((o) => o.status === "processing").length;

  useEffect(() => {
    if (!selectedOrderId) return;
    let active = true;
    setOpeningOrder(true); setOpenOrderError(""); setReceiptOrder(null); setDetailOrder(null);
    (async () => {
      if (!/^\d+$/.test(selectedOrderId) || Number(selectedOrderId) <= 0) throw new Error("Mã đơn hàng không hợp lệ.");
      const order = await request(`/orders/${selectedOrderId}`);
      if (order.orderType === "mobile") {
        const detail = await request(`/orders/online/${order.id}`);
        if (active) { setActiveTab("online"); setDetailOrder(detail); }
      } else if (order.orderType === "pos") {
        const checkout = await getPosCheckout(order.id);
        if (active) { setActiveTab("pos"); showCheckoutReceipt(checkout); }
      } else {
        throw new Error("Chưa xác định được kênh bán của đơn. Vui lòng tải lại thông tin trước khi xử lý.");
      }
    })().catch((e) => { if (active) setOpenOrderError(e.message || "Không thể mở đơn hàng."); })
      .finally(() => { if (active) setOpeningOrder(false); });
    return () => { active = false; };
  }, [selectedOrderId, showCheckoutReceipt]);

  const closeSavedOrder = () => {
    if (actionLoading) return;
    setReceiptOrder(null); setDetailOrder(null);
    if (selectedOrderId) setSearchParams((previous) => { const next = new URLSearchParams(previous); next.delete("orderId"); return next; }, { replace: true });
  };

  return (
    <div>
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[9999] px-5 py-3 rounded-xl shadow-xl text-white text-sm font-medium transition-all ${
            toast.type === "error" ? "bg-red-500" : "bg-emerald-600"
          }`}
        >
          {toast.type === "error" ? "❌ " : "✅ "}
          {toast.msg}
        </div>
      )}

      {/* Real-time Order Popup Banner */}
      {realtimeAlert && (
        <div className="fixed top-20 right-5 z-[9998] max-w-sm bg-primary-900 text-white rounded-2xl shadow-2xl p-4 border border-primary-700 animate-bounce">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2">
              <span className="text-2xl">🔔</span>
              <div>
                <h4 className="font-bold text-sm text-amber-300">Đơn hàng mới từ App!</h4>
                <p className="text-xs text-primary-200">Mã đơn: #{realtimeAlert.orderNumber}</p>
              </div>
            </div>
            <button
              onClick={() => setRealtimeAlert(null)}
              className="text-primary-300 hover:text-white text-lg font-bold"
            >
              ✕
            </button>
          </div>
          <div className="mt-2 text-xs text-primary-100 flex justify-between">
            <span>Khách: <strong>{realtimeAlert.customerName}</strong></span>
            <span className="text-amber-300 font-bold">{formatPrice(realtimeAlert.totalAmount)}</span>
          </div>
          <button
            onClick={() => {
              setActiveTab("online");
              setRealtimeAlert(null);
            }}
            className="mt-3 w-full py-1.5 bg-amber-400 hover:bg-amber-300 text-primary-950 font-bold text-xs rounded-lg transition"
          >
            Xem ngay trong danh sách →
          </button>
        </div>
      )}

      <div>
        {openingOrder && <p role="status" className="mb-4 rounded-lg bg-white p-3 text-sm">Đang mở đơn #{selectedOrderId}…</p>}
        {openOrderError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-red-700">{openOrderError}</p>}
        {sessionError && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-red-700">{sessionError}</p>}
        {pendingCheckout && <section className="mb-4 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm" aria-label="Khôi phục yêu cầu POS">
          <p className="font-semibold">Có yêu cầu chốt đơn chưa rõ kết quả.</p>
          <p>Kiểm tra hoặc gửi lại đúng yêu cầu đã lưu trước khi tạo đơn khác. Hệ thống sẽ trả lại đơn cũ nếu đã tạo thành công.</p>
          <button onClick={() => submitCheckout(pendingCheckout.payload, true)} disabled={checkoutSubmitting || !canWriteOrders} className="rounded-lg bg-primary-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{checkoutSubmitting ? "Đang kiểm tra…" : "Kiểm tra / thử lại yêu cầu đã lưu"}</button>
        </section>}
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Bán hàng (POS)</h1>
            <p className="text-gray-500 text-sm mt-1">
              Quét mã vạch tại quầy, tích điểm khách hàng & xử lý đơn online theo thời gian thực
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-full font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
            SignalR Real-time: Đang kết nối
          </div>
        </div>

        {/* Tab bar */}
        <div className="flex gap-2 mb-6 bg-white rounded-2xl shadow-sm border p-1.5 w-fit">
          <button
            onClick={() => setActiveTab("online")}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 flex items-center gap-2 ${
              activeTab === "online"
                ? "bg-primary-600 text-white shadow-md shadow-primary-200"
                : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            📱 Đơn hàng Online
            {pendingCount + processingCount > 0 && (
              <span className="bg-red-500 text-white text-xs rounded-full px-2 py-0.5 font-bold">
                {pendingCount + processingCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("pos")}
            className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 flex items-center gap-2 ${
              activeTab === "pos"
                ? "bg-primary-600 text-white shadow-md shadow-primary-200"
                : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            🧾 Bán tại quầy (POS)
            {posCart.length > 0 && (
              <span className="bg-emerald-500 text-white text-xs rounded-full px-2 py-0.5 font-bold">
                {posCart.reduce((s, i) => s + i.quantity, 0)}
              </span>
            )}
          </button>
        </div>

        {/* ========================================================= */}
        {/* TAB 1: ĐƠN HÀNG ONLINE                                     */}
        {/* ========================================================= */}
        {activeTab === "online" && (
          <div>
            {/* Stats row */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              {[
                { label: "Tổng đơn online", status: "", value: meta.totalItems, color: "border-primary-500", text: "text-primary-700", ring: "ring-primary-300 bg-primary-50" },
                { label: "Chờ xác nhận", status: "pending", value: pendingCount, color: "border-amber-500", text: "text-amber-700", ring: "ring-amber-300 bg-amber-50" },
                { label: "Đang xử lý", status: "processing", value: processingCount, color: "border-primary-500", text: "text-primary-700", ring: "ring-primary-300 bg-primary-50" },
                { label: "Cần phục vụ gấp", status: "pending", value: pendingCount, color: "border-red-500", text: "text-red-700", ring: "ring-red-300 bg-red-50" },
              ].map((s) => {
                // Each card filters the order list by its status; the total card clears the filter.
                const selected = filterStatus === s.status;
                return (
                  <button
                    key={s.label}
                    type="button"
                    aria-pressed={selected}
                    title={s.status ? `Bấm để lọc: ${s.label}` : "Bấm để xem tất cả đơn"}
                    onClick={() => { setFilterStatus(selected ? "" : s.status); setPage(1); }}
                    className={`text-left rounded-2xl p-4 shadow-sm border-l-4 transition ${s.color} ${selected ? `ring-2 ${s.ring}` : "bg-white hover:shadow-md"}`}
                  >
                    <div className="text-xs text-gray-500 font-medium">{s.label}</div>
                    <div className={`text-2xl font-black mt-1 ${s.text}`}>{s.value}</div>
                  </button>
                );
              })}
            </div>

            {/* Filter bar */}
            <div className="bg-white rounded-2xl shadow-sm border p-4 mb-5 flex flex-wrap gap-3 items-center">
              <input
                type="text"
                placeholder="🔍 Tìm theo tên, SĐT, mã đơn..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 min-w-[220px] px-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-300"
              />
              <select
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setPage(1);
                }}
                className="px-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-300"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="pending">Chờ xác nhận</option>
                <option value="processing">Đang xử lý</option>
                <option value="completed">Hoàn thành</option>
                <option value="cancelled">Đã hủy</option>
              </select>
              <label className="flex items-center gap-1 text-xs text-gray-500">
                Từ
                <input type="date" value={fromDate} max={toDate || undefined}
                  onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
                  className="px-2 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-300" />
              </label>
              <label className="flex items-center gap-1 text-xs text-gray-500">
                đến
                <input type="date" value={toDate} min={fromDate || undefined}
                  onChange={(e) => { setToDate(e.target.value); setPage(1); }}
                  className="px-2 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-300" />
              </label>
              {(fromDate || toDate) && (
                <button type="button" onClick={() => { setFromDate(""); setToDate(""); setPage(1); }}
                  className="text-xs font-semibold text-gray-500 underline">Bỏ lọc ngày</button>
              )}
              <button
                onClick={() => fetchOrders(page)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-xl text-sm font-semibold transition"
              >
                🔄 Làm mới
              </button>
              <span className="text-xs text-gray-400 ml-auto flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Real-time & Polling 30s
              </span>
            </div>

            {/* Orders list */}
            {loading ? (
              <div className="flex items-center justify-center h-48">
                <div className="w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-2xl p-12 text-center text-gray-400 border shadow-sm">
                <div className="text-5xl mb-3">📭</div>
                <div className="text-base font-bold text-gray-600">Chưa có đơn hàng online nào</div>
                <div className="text-xs text-gray-400 mt-1">Đơn đặt từ mobile app sẽ hiển thị tự động tại đây</div>
              </div>
            ) : (
              <div className="grid gap-4">
                {orders.map((o) => (
                  <div
                    key={o.id}
                    onClick={() => setDetailOrder(o)}
                    title="Bấm để xem chi tiết đơn hàng"
                    className="cursor-pointer bg-white rounded-2xl p-5 border shadow-sm hover:shadow-md transition-all flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-black text-primary-700">#{o.orderNumber}</span>
                        <StatusBadge status={o.status} />
                        <span className="text-xs text-gray-400">{formatDate(o.createdAt)}</span>
                      </div>
                      <div className="text-sm font-bold text-gray-800">
                        👤 {o.customerName || "Khách lẻ"}
                        {o.customerPhone && (
                          <span className="font-normal text-gray-500 ml-2">📞 {o.customerPhone}</span>
                        )}
                      </div>
                      {o.customerAddress && (
                        <div className="text-xs text-gray-500">📍 {o.customerAddress}</div>
                      )}
                      <div className="flex gap-2 text-xs">
                        <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-medium">
                          {o.paymentMethod === "e_wallet" ? "Ví MoMo" : o.paymentMethod === "card" ? "Chuyển khoản QR" : "COD (Tiền mặt)"}
                        </span>
                        <span className={`px-2 py-0.5 rounded font-medium ${
                          o.paymentStatus === "paid" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                        }`}>
                          {o.paymentStatus === "paid" ? "Đã thanh toán" : "Chưa thanh toán"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col md:items-end gap-2 w-full md:w-auto">
                      <div className="text-xl font-black text-gray-900">{formatPrice(o.totalAmount)}</div>
                      <div className="flex gap-2 flex-wrap" onClick={(event) => event.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setDetailOrder(o)}
                          aria-label={`Xem chi tiết đơn ${o.orderNumber}`}
                          title="Xem chi tiết"
                          className="px-3 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-semibold transition"
                        >
                          👁️ Chi tiết
                        </button>
                        {permissions.includes("invoices.read") && ["processing", "completed"].includes(o.status) && (
                          <button
                            type="button"
                            onClick={() => handlePrintInvoice(o.id)}
                            disabled={printingInvoiceId === o.id}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs bg-primary-50 hover:bg-primary-100 text-primary-700 rounded-lg font-semibold transition disabled:opacity-50"
                          >
                            <Printer size={14} aria-hidden="true" /> {printingInvoiceId === o.id ? "Đang tải..." : "In hóa đơn"}
                          </button>
                        )}
                        {o.status === "pending" && (
                          <>
                            <button
                              onClick={() => handleConfirm(o.id)}
                              disabled={actionLoading || !canWriteOrders}
                              className="px-3 py-1.5 text-xs bg-primary-600 hover:bg-primary-700 text-white rounded-lg font-bold shadow-sm transition disabled:opacity-50"
                            >
                              ✓ Xác nhận
                            </button>
                            <button
                              onClick={() => openReject(o.id)}
                              disabled={actionLoading || !canWriteOrders}
                              className="px-3 py-1.5 text-xs bg-red-100 hover:bg-red-200 text-red-700 rounded-lg font-semibold transition disabled:opacity-50"
                            >
                              ✕ Hủy
                            </button>
                          </>
                        )}
                        {o.paymentMethod === "card" && o.paymentStatus === "pending" && ["pending", "processing"].includes(o.status) && (
                          <button
                            onClick={() => handleConfirmTransfer(o.id)}
                            disabled={actionLoading || !canWritePayments}
                            title={canWritePayments ? "Đối chiếu sao kê rồi xác nhận đã nhận tiền" : "Cần quyền payments.write"}
                            className="px-3 py-1.5 text-xs bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-bold shadow-sm transition disabled:opacity-50"
                          >
                            💳 Đã nhận chuyển khoản
                          </button>
                        )}
                        {o.status === "processing" && (
                          <button
                            onClick={() => handleDeliver(o.id)}
                            disabled={actionLoading || !canWriteOrders || (o.paymentMethod !== "cash" && o.paymentStatus !== "paid")}
                            className="px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-sm transition disabled:opacity-50"
                          >
                            ✓ Hoàn tất đơn
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: BÁN TẠI QUẦY (POS CHUYÊN DỤNG VỚI BARCODE SCANNER)  */}
        {/* ========================================================= */}
        {activeTab === "pos" && (
          <fieldset disabled={checkoutSubmitting || refreshingCart || !!pendingCheckout || !!sessionError || !canWriteOrders} className="min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Cột trái: Máy quét mã vạch + Sản phẩm */}
            <div className="lg:col-span-7 space-y-5">
              {/* Ô Quét Mã Vạch Barcode (Autofocus) */}
              <div className="bg-gradient-to-r from-emerald-600 to-teal-700 rounded-2xl p-5 shadow-lg text-white">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">📟</span>
                    <h3 className="font-extrabold text-base">MÁY QUÉT MÃ VẠCH (BARCODE)</h3>
                  </div>
                  <span className="text-xs bg-white/20 px-2.5 py-1 rounded-full font-medium">
                    Nhấn Enter sau khi quét
                  </span>
                </div>
                <p className="text-xs text-emerald-100 mb-3">
                  Quét mã vạch rồi nhấn Enter, hoặc nhập tên / mã sản phẩm để chọn trong 5 gợi ý. Dùng ↑ ↓ và Enter để chọn.
                </p>
                <PosProductLookup cart={posCart}
                  disabled={checkoutSubmitting || refreshingCart || !!pendingCheckout || !!sessionError || !canWriteOrders}
                  onSelect={(product) => {
                    if (!addToPosCart(product)) return false;
                    playBarcodeBeep();
                    showToast(`Đã thêm: ${product.productName}`, "success");
                    return true;
                  }} />
              </div>

              {/* Danh sách sản phẩm nhanh */}
              <div className="bg-white rounded-2xl p-5 shadow-sm border space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-bold text-gray-800 text-sm">Danh mục sản phẩm nhanh</h3>
                  <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  <select
                    aria-label="Danh mục sản phẩm POS"
                    value={posCategoryId}
                    onChange={(event) => setPosCategoryId(event.target.value)}
                    disabled={posCategoriesLoading || !!posCategoriesError}
                    className="min-w-0 max-w-full rounded-lg border bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-primary-300"
                  >
                    <option value="">{posCategoriesLoading ? "Đang tải danh mục…" : "Tất cả danh mục"}</option>
                    {posCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                  <input
                    type="text"
                    aria-label="Tìm sản phẩm POS"
                    placeholder="Tìm tên sản phẩm..."
                    value={posProductSearch}
                    onChange={(e) => setPosProductSearch(e.target.value)}
                    className="px-3 py-1.5 text-xs border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-300 w-48"
                  />
                  </div>
                </div>

                {posCategoriesError && <p role="alert" className="text-xs text-red-600">{posCategoriesError} <button type="button" onClick={() => setCategoryRefresh((value) => value + 1)} className="font-semibold underline">Thử lại</button></p>}

                {posProductLoading ? (
                  <div className="flex items-center justify-center h-36">
                    <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : posProductError ? (
                  <p role="alert" className="py-6 text-center text-xs text-red-600">{posProductError} <button type="button" onClick={() => loadPosProducts(posProductSearch)} className="font-semibold underline">Thử lại</button></p>
                ) : posProducts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-gray-500">Không có sản phẩm phù hợp với danh mục và từ khóa đã chọn.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
                    {posProducts.map((p) => {
                      // Tồn kho thực trừ phần đang nằm trong giỏ: số còn có thể bán thêm.
                      const stock = p.inventory?.quantity ?? 0;
                      const inCart = getPosCartQuantity(posCart, p.id);
                      const available = Math.max(0, stock - inCart);
                      return (
                      <button
                        type="button"
                        key={p.id}
                        disabled={available <= 0 || !p.isActive}
                        onClick={() => {
                          playBarcodeBeep();
                          addToPosCart(p);
                        }}
                        className="p-3 border rounded-xl text-left enabled:hover:border-emerald-500 enabled:hover:bg-emerald-50/50 enabled:cursor-pointer disabled:cursor-not-allowed disabled:bg-gray-100 disabled:grayscale disabled:opacity-50 transition flex flex-col justify-between"
                      >
                        <div>
                          <div className="text-xs font-mono text-gray-400">{p.barcode || p.sku || "—"}</div>
                          <div className="text-xs font-bold text-gray-800 line-clamp-2 mt-0.5">{p.productName}</div>
                        </div>
                        <div className="mt-2 flex flex-wrap justify-between items-center gap-2">
                          <span className="text-xs"><PosProductPrice product={p} /></span>
                          <span className={`text-xs font-medium whitespace-nowrap ${inCart > 0 ? "text-amber-700" : "text-gray-500"}`}
                            title={inCart > 0 ? `Tồn kho ${stock.toLocaleString("vi-VN")}, đang trong giỏ ${inCart.toLocaleString("vi-VN")}` : undefined}>
                            Còn: {available.toLocaleString("vi-VN")}{inCart > 0 && ` (giỏ ${inCart.toLocaleString("vi-VN")})`}
                          </span>
                        </div>
                      </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Cột phải: Giỏ hàng quầy + Khách hàng & Điểm thưởng + Thanh toán */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white rounded-2xl p-5 shadow-sm border space-y-4">
                <div className="flex justify-between items-center border-b pb-3">
                  <h3 className="font-black text-gray-900 text-base">🛒 Giỏ hàng thanh toán</h3>
                  {posCart.length > 0 && (
                    <button
                      onClick={() => setPosCart([])}
                      className="text-xs text-red-500 hover:underline font-semibold"
                    >
                      Xóa giỏ
                    </button>
                  )}
                </div>

                <button type="button" onClick={refreshCart} className="rounded-lg border px-3 py-2 text-xs font-semibold">{refreshingCart ? "Đang cập nhật…" : "Cập nhật giá và tồn kho"}</button>

                {/* Items list */}
                {posCart.length === 0 ? (
                  <div className="py-10 text-center text-gray-400 text-xs">
                    Chưa có sản phẩm. Hãy quét mã vạch hoặc chọn sản phẩm từ danh sách.
                  </div>
                ) : (
                  <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                    {posCart.map((item) => (
                      <div key={item.id} className="relative flex justify-between items-center py-2 pl-7 border-b text-xs">
                        <button
                          type="button"
                          aria-label={`Xóa ${item.name} khỏi giỏ hàng`}
                          title={`Xóa ${item.name} khỏi giỏ hàng`}
                          onClick={() => removeFromPosCart(item.id)}
                          className="absolute left-0 top-2 flex h-5 w-5 items-center justify-center rounded-full border border-red-500 bg-white text-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 disabled:opacity-50"
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="font-bold text-gray-800 line-clamp-1">{item.name}</div>
                          <div className="text-gray-400">{formatPrice(item.price)}</div>
                          <div className={item.isActive === false || item.quantity > item.stock ? "font-semibold text-red-600" : "text-gray-500"}>{item.isActive === false ? "Đã ngừng bán" : `Tồn kho ${item.stock.toLocaleString("vi-VN")} → còn ${Math.max(0, item.stock - item.quantity).toLocaleString("vi-VN")}`}{item.quantity > item.stock ? " · Không đủ tồn" : ""}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => updateCartQuantity(item.id, -1)}
                            className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 font-bold"
                          >
                            -
                          </button>
                          <CartQuantityInput item={item} onChange={setCartQuantity} />
                          <button
                            onClick={() => updateCartQuantity(item.id, 1)}
                            disabled={item.isActive === false || item.quantity >= item.stock}
                            className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 font-bold"
                          >
                            +
                          </button>
                          <span className="font-black text-gray-900 min-w-[70px] text-right">
                            {formatPrice(item.price * item.quantity)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Khách hàng & Tích điểm */}
                <div className="pt-3 border-t space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-gray-700">Khách hàng thành viên:</label>
                    {selectedCustomer && (
                      <button
                        onClick={() => {
                          setSelectedCustomer(null);
                          setPointsToUse(0);
                        }}
                        className="text-xs text-red-500 hover:underline"
                      >
                        Bỏ chọn
                      </button>
                    )}
                  </div>

                  {!selectedCustomer ? (
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Tìm theo SĐT hoặc tên khách..."
                        value={customerSearch}
                        onChange={(e) => handleSearchCustomer(e.target.value)}
                        className="w-full px-3 py-2 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-primary-300"
                      />
                      {customerSearchOpen && customerOptions.length > 0 && (
                        <div className="absolute left-0 right-0 top-full mt-1 bg-white border rounded-xl shadow-xl z-20 max-h-40 overflow-y-auto">
                          {customerOptions.map((c) => (
                            <div
                              key={c.id}
                              onClick={() => {
                                setSelectedCustomer(c);
                                setCustomerSearch("");
                                setCustomerSearchOpen(false);
                              }}
                              className="p-2.5 hover:bg-primary-50 cursor-pointer text-xs flex justify-between items-center"
                            >
                              <div>
                                <div className="font-bold text-gray-800">{c.fullName}</div>
                                <div className="text-gray-400">{c.phone}</div>
                              </div>
                              <span className="text-emerald-600 font-bold">
                                ⭐ {c.rewardPoints || 0} điểm
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-primary-50 border border-primary-200 rounded-xl p-3 text-xs space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-primary-900">👤 {selectedCustomer.fullName}</span>
                        <span className="text-gray-500">{selectedCustomer.phone}</span>
                      </div>
                      <div className="flex justify-between items-center bg-white p-2 rounded-lg border">
                        <span className="text-emerald-700 font-bold">
                          ⭐ Điểm tích lũy: {selectedCustomer.rewardPoints || 0} điểm
                        </span>
                        <span className="text-gray-400">
                          (= {formatPrice((selectedCustomer.rewardPoints || 0) * 1000)})
                        </span>
                      </div>

                      {selectedCustomer.rewardPoints > 0 && (
                        <div className="flex items-center gap-2 pt-1">
                          <label className="text-gray-600 whitespace-nowrap">Dùng điểm:</label>
                          <input
                            type="number"
                            min="0"
                            max={maxRedeemablePoints}
                            value={effectivePointsUsed}
                            // Capped right away, so the box shows the points that will really be used.
                            onChange={(e) => setPointsToUse(Math.min(maxRedeemablePoints, Math.max(0, parseInt(e.target.value) || 0)))}
                            className="w-24 px-2 py-1 border rounded text-xs font-bold text-emerald-800"
                          />
                          <button
                            onClick={() => setPointsToUse(maxRedeemablePoints)}
                            className="px-2 py-1 bg-primary-100 hover:bg-primary-200 text-primary-800 rounded text-xs font-semibold"
                          >
                            Tối đa
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t space-y-2">
                  <label htmlFor="pos-order-note" className="block text-xs font-bold text-gray-700">Ghi chú đơn hàng:</label>
                  <textarea
                    id="pos-order-note"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    maxLength={1000}
                    rows={2}
                    placeholder="Nhập ghi chú (không bắt buộc)..."
                    className="w-full px-3 py-2 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-primary-300"
                  />
                </div>

                {/* Phương thức thanh toán */}
                <div className="pt-3 border-t space-y-2">
                  <label className="text-xs font-bold text-gray-700">Phương thức thanh toán:</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { key: "cash", label: "Tiền mặt", icon: "💵" },
                      { key: "other", label: "MoMo", icon: "🟣" },
                    ].map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setPaymentMethod(m.key)}
                        className={`py-2 px-1 text-xs rounded-xl font-bold border transition flex flex-col items-center gap-1 ${
                          paymentMethod === m.key
                            ? "bg-primary-600 text-white border-primary-600 shadow-sm"
                            : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        <span className="text-base">{m.icon}</span>
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tính tiền */}
                <div className="pt-3 border-t space-y-1.5 text-xs">
                  <div className="flex justify-between text-gray-500">
                    <span>Tổng tiền hàng:</span>
                    <span>{formatPrice(posSubtotal)}</span>
                  </div>
                  {pointsDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600 font-semibold">
                      <span>Giảm từ điểm thưởng:</span>
                      <span>-{formatPrice(pointsDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-black text-base text-primary-700 pt-1 border-t">
                    <span>Khách phải trả:</span>
                    <span>{formatPrice(posTotalPayable)}</span>
                  </div>

                  {paymentMethod === "cash" && (
                    <div className="pt-2 space-y-2">
                      <div className="flex items-center gap-2">
                        <label className="text-gray-600">Tiền khách đưa:</label>
                        <input
                          type="number"
                          value={cashGiven}
                          onChange={(e) => setCashGiven(e.target.value)}
                          placeholder={posTotalPayable.toString()}
                          className="flex-1 px-3 py-1.5 border rounded-lg text-xs font-bold text-right"
                        />
                      </div>
                      {cashGiven !== "" && Number(cashGiven) < posTotalPayable && (
                        <p role="alert" className="rounded-lg bg-red-50 px-2 py-1.5 font-semibold text-red-700">
                          Khách đưa còn thiếu {formatPrice(posTotalPayable - (Number(cashGiven) || 0))}.
                        </p>
                      )}
                      <div className="flex justify-between text-gray-600">
                        <span>Tiền thừa trả khách:</span>
                        <span className="font-bold text-emerald-600">{formatPrice(changeDue)}</span>
                      </div>
                    </div>
                  )}

                  {selectedCustomer && (
                    <div className="text-xs text-primary-600 bg-primary-50 p-2 rounded-lg text-center font-medium">
                      ✨ Khách sẽ được tích lũy thêm: <strong>+{pointsToEarn} điểm</strong> sau đơn này
                    </div>
                  )}
                </div>

                {/* Nút thanh toán */}
                <button
                  onClick={handleCheckoutPOS}
                  disabled={checkoutSubmitting || refreshingCart || !!pendingCheckout || !posCart.length || hasUnavailableItems(posCart)}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm rounded-xl shadow-lg shadow-emerald-200 transition disabled:opacity-50"
                >
                  {checkoutSubmitting ? "Đang xử lý..." : "XÁC NHẬN ĐƠN HÀNG"}
                </button>
              </div>
            </div>
          </fieldset>
        )}
      </div>
      <InvoicePrintDocument invoice={invoiceToPrint} onPrinted={clearPrintedInvoice} />

      {/* ========================================================= */}
      {/* MODAL HOÁ ĐƠN THANH TOÁN TẠI QUẦY                         */}
      {/* ========================================================= */}
      {receiptOrder && (
        <PosReceipt order={receiptOrder} onClose={closeSavedOrder}>
          <PosPaymentPanel key={receiptOrder.id} order={receiptOrder} onChange={handleReceiptChange} />
        </PosReceipt>
      )}

      {/* Detail Modal */}
      {detailOrder && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={closeSavedOrder}>
          <div role="dialog" aria-modal="true" aria-labelledby="order-detail-title" className="flex max-h-[calc(100dvh-2rem)] min-w-0 w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 px-4 sm:px-6 py-4 border-b flex items-center justify-between gap-3">
              <h2 id="order-detail-title" className="min-w-0 break-words font-bold text-lg">Chi tiết đơn #{detailOrder.orderNumber}</h2>
              <button onClick={closeSavedOrder} aria-label="Đóng chi tiết đơn hàng" className="shrink-0 text-gray-400 hover:text-gray-600 text-xl font-bold">✕</button>
            </div>
            <div className="min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <StatusBadge status={detailOrder.status} />
                <span className="text-xs text-gray-400">{formatDate(detailOrder.createdAt)}</span>
              </div>

              <div className="grid min-w-0 items-start gap-5 md:grid-cols-2 md:gap-6">
              <section className="min-w-0 rounded-xl bg-gray-50 p-4">
                <h3 className="mb-3 text-sm font-bold text-gray-800">Thông tin đơn hàng</h3>
                <div className="space-y-2 text-sm [overflow-wrap:anywhere] md:max-h-[28vh] md:overflow-y-auto">
                <div>
                  <span className="text-gray-500">Thanh toán:</span>{" "}
                  <strong>{detailOrder.paymentMethod === "e_wallet" ? "Ví MoMo" : detailOrder.paymentMethod === "card" ? "Chuyển khoản QR" : "COD (Tiền mặt)"}</strong>
                </div>
                <div><span className="text-gray-500">Trạng thái thanh toán: </span><strong>{paymentStatusLabels[detailOrder.paymentStatus] || detailOrder.paymentStatus}</strong></div>
                {detailOrder.note?.trim() && <div className="whitespace-pre-line break-words"><span className="text-gray-500">Ghi chú:</span> {detailOrder.note}</div>}
                </div>
              </section>

              <div className="min-w-0 space-y-3">
              {detailOrder.items && detailOrder.items.length > 0 && (
                <section>
                  <h3 className="font-bold text-sm text-gray-800 mb-2">Sản phẩm đặt hàng ({detailOrder.items.length})</h3>
                  <div role="region" aria-label="Danh sách sản phẩm đặt hàng" tabIndex={0} className="max-h-[24vh] space-y-2 overflow-y-auto pr-2 focus-visible:outline-primary-500">
                    {detailOrder.items.map((item) => (
                      <div key={item.id} className="flex justify-between items-center gap-3 py-2 border-b border-gray-100 text-sm">
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <div className="font-medium">{item.productName}</div>
                          <div className="text-xs text-gray-400">{item.sku || "—"} · x{item.quantity}</div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-semibold">{formatPrice(item.totalPrice)}</div>
                          <div className="text-xs text-gray-400">{formatPrice(item.unitPrice)}/sp</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <div className="pt-3 border-t space-y-1 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Tạm tính:</span><span>{formatPrice(detailOrder.subtotal)}</span></div>
                {detailOrder.discount > 0 && (
                  <div className="flex justify-between text-emerald-600"><span>Giảm giá:</span><span>-{formatPrice(detailOrder.discount)}</span></div>
                )}
                <div className="flex justify-between font-bold text-base pt-1 border-t">
                  <span>Tổng cộng:</span>
                  <span className="text-primary-600">{formatPrice(detailOrder.totalAmount)}</span>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
                {permissions.includes("invoices.read") && ["processing", "completed"].includes(detailOrder.status) && <button type="button" disabled={printingInvoiceId === detailOrder.id} onClick={() => handlePrintInvoice(detailOrder.id)} className="inline-flex items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-4 py-2 text-sm font-semibold text-primary-700 disabled:opacity-50"><Printer size={15} aria-hidden="true" />{printingInvoiceId === detailOrder.id ? "Đang tải..." : "In hóa đơn"}</button>}
                {detailOrder.paymentMethod === "card" && detailOrder.paymentStatus === "pending" && ["pending", "processing"].includes(detailOrder.status) && <button disabled={actionLoading || !canWritePayments} onClick={() => handleConfirmTransfer(detailOrder.id)} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Đã nhận chuyển khoản</button>}
                {detailOrder.status === "pending" && <button disabled={actionLoading || !canWriteOrders} onClick={() => handleConfirm(detailOrder.id)} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Xác nhận nhận đơn</button>}
                {detailOrder.status === "processing" && <button disabled={actionLoading || !canWriteOrders || (detailOrder.paymentMethod !== "cash" && detailOrder.paymentStatus !== "paid")} onClick={() => {
                  if (window.confirm(detailOrder.paymentMethod === "cash" ? `Xác nhận hoàn tất đơn và thu đủ ${formatPrice(detailOrder.totalAmount)} tiền COD?` : "Xác nhận hoàn tất đơn?")) handleDeliver(detailOrder.id);
                }} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{detailOrder.paymentMethod === "cash" ? "Hoàn tất đơn và thu tiền COD" : "Hoàn tất đơn"}</button>}
                {["pending", "processing"].includes(detailOrder.status) && <button disabled={actionLoading || !canWriteOrders} onClick={() => openReject(detailOrder.id)} className="rounded-lg border border-red-300 px-4 py-2 text-sm text-red-700 disabled:opacity-50">Hủy đơn</button>}
              </div>
              {detailOrder.status === "processing" && detailOrder.paymentMethod !== "cash" && detailOrder.paymentStatus !== "paid" && <p className="text-sm text-amber-700">Chờ xác nhận thanh toán trước khi hoàn tất đơn.</p>}
              </div>
              </div>
              <div role="region" aria-label="Lịch sử xử lý đơn hàng" tabIndex={0} className="min-w-0 md:max-h-[32vh] md:overflow-y-auto md:pr-2 focus-visible:outline-primary-500">
              <OrderHistoryTimeline
                key={detailOrder.id}
                order={detailOrder}
                items={orderHistory.orderId === detailOrder.id ? orderHistory.items : []}
                loading={orderHistory.orderId !== detailOrder.id}
                error={orderHistory.orderId === detailOrder.id ? orderHistory.error : ""}
                canReadAudit={permissions.includes("audit.read")}
              />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModal.open && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
            <h2 className="font-bold text-lg mb-4">Từ chối / Hủy đơn hàng</h2>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Lý do từ chối (tùy chọn)..."
              rows={3}
              className="w-full px-3 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-300 mb-4"
            />
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setRejectModal({ open: false, orderId: null })}
                className="px-4 py-2 border rounded-xl text-sm hover:bg-gray-50"
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleReject}
                disabled={actionLoading || !canWriteOrders}
                className="px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
              >
                {actionLoading ? "Đang xử lý..." : "Xác nhận từ chối"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
