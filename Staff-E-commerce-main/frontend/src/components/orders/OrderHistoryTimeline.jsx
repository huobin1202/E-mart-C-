import { Check, CheckCheck, CreditCard, RotateCcw, ShoppingBag, X } from "lucide-react";
import { auditActionLabel } from "../../utils/auditDisplay";

const actions = {
  order_created: { label: "Khách đặt đơn", icon: ShoppingBag, color: "bg-primary-100 text-primary-700" },
  order_confirmed: { label: "Cửa hàng xác nhận đơn", icon: Check, color: "bg-sky-100 text-sky-700" },
  order_rejected: { label: "Cửa hàng hủy đơn", icon: X, color: "bg-red-100 text-red-700" },
  order_cancelled_by_customer: { label: "Khách tự hủy đơn", icon: X, color: "bg-red-100 text-red-700" },
  order_delivered: { label: "Giao hàng thành công", icon: CheckCheck, color: "bg-emerald-100 text-emerald-700" },
  order_refunded: { label: "Hoàn tiền", icon: RotateCcw, color: "bg-amber-100 text-amber-700" },
  online_transfer_confirmed: { label: "Đã nhận chuyển khoản", icon: CreditCard, color: "bg-emerald-100 text-emerald-700" },
  payment_received: { label: "Đã nhận thanh toán MoMo", icon: CreditCard, color: "bg-emerald-100 text-emerald-700" },
};

function isTechnical(entry) {
  if (actions[entry.action]) return false;
  if (/_orders$/i.test(entry.action || "")) return true;
  try {
    const payload = JSON.parse(entry.note);
    return !!(payload && typeof payload === "object" && (payload.method || payload.endpoint || payload.statusCode));
  } catch {
    return false;
  }
}

function formatDate(value) {
  if (!value) return "Chưa rõ thời gian";
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function formatPayload(value) {
  try { return JSON.stringify(JSON.parse(value), null, 2); }
  catch { return value; }
}

export default function OrderHistoryTimeline({ order, items, loading, error, canReadAudit }) {
  // API audit entries remain available separately; they must not duplicate business events.
  const technical = items.filter(isTechnical);
  const events = items.filter((entry) => !isTechnical(entry));
  if (!events.some((entry) => entry.action === "order_created")) {
    events.unshift({ action: "order_created", createdAt: order.createdAt, userName: "Khách hàng" });
  }
  const newestFirst = (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
  // Reverse the API's oldest-first sequence before sorting to preserve ordering within one timestamp.
  events.reverse().sort(newestFirst);
  technical.reverse().sort(newestFirst);

  return (
    <section className="min-w-0 border-t pt-4" aria-label="Lịch sử xử lý">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-gray-800">Lịch sử xử lý</h4>
        {!loading && !error && <span className="text-xs text-gray-500">{events.length} hoạt động · Mới nhất trước</span>}
      </div>
      {loading && <p role="status" className="mb-4 text-sm text-gray-500">Đang tải lịch sử…</p>}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
      <ol className="space-y-0">
        {events.map((entry, index) => {
          const config = actions[entry.action] || { label: auditActionLabel({ ...entry, entityType: "Orders" }), icon: Check, color: "bg-gray-100 text-gray-600" };
          const Icon = config.icon;
          return (
            <li key={index} className="relative flex min-w-0 gap-3 pb-5 last:pb-0">
              {index < events.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-4 top-8 w-px bg-gray-200" />}
              <span aria-hidden="true" className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${config.color}`}><Icon size={16} /></span>
              <div className="min-w-0 flex-1 pt-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="break-words text-sm font-semibold text-gray-800">{config.label}</p>
                  <time dateTime={entry.createdAt || undefined} className="text-xs text-gray-500">{formatDate(entry.createdAt)}</time>
                </div>
                <p className="mt-1 break-words text-xs text-gray-500">{entry.userName || "Hệ thống"}</p>
                {entry.note && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600 [overflow-wrap:anywhere]">{entry.note}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {canReadAudit && technical.length > 0 && (
        <details className="mt-5 min-w-0 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-600 focus-visible:outline-primary-500">Chi tiết kỹ thuật ({technical.length})</summary>
          <ul className="mt-3 space-y-3">
            {technical.map((entry, index) => (
              <li key={index} className="min-w-0 rounded-lg border border-gray-200 bg-white p-3">
                <p className="break-words text-xs font-semibold text-gray-700 [overflow-wrap:anywhere]">{entry.action}</p>
                <p className="mt-1 break-words text-xs text-gray-500">{formatDate(entry.createdAt)} · {entry.userName || "Hệ thống"}</p>
                {entry.note && <pre className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-xs text-gray-600 [overflow-wrap:anywhere]">{formatPayload(entry.note)}</pre>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
