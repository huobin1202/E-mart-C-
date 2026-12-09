import AsyncStorage from "@react-native-async-storage/async-storage";
import ProductDescription from "./components/ProductDescription";
import DeliveryAddressSelect from "./components/DeliveryAddressSelect";
import administrativeUnits from "./data/vietnamAdministrativeUnits.json";
import { formatSelectedDeliveryAddress, parseDeliveryAddress } from "./utils/addressSelection";
import { API_URL, API_ORIGIN } from "./services/apiConfig";
import { createCustomerSession, deliveryRecipient, loadCustomerProfile, normalizeVietnamesePhone } from "./utils/customerSession";
import { repriceVoucher } from "./utils/checkoutPricing";
import ProductFilters from "./components/ProductFilters";
import PasswordInput from "./components/PasswordInput";
import { allCategoriesOff, emptyFilters, enableAllCategories, hiddenCategoryCount, matchesFilters } from "./utils/productFilters";
import {
  checkoutDefinitelyRejected,
  checkoutStorageKey,
  createCheckoutRequestId,
  parsePendingCheckout,
  preparePendingCheckout,
} from "./utils/storefrontCheckoutSession";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SvgUri } from "react-native-svg";
import {
  AppState,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import {
  IconMenu,
  IconSearch,
  IconCart,
  IconLocation,
  IconChevronRight,
  IconClose,
  IconCloseCircle,
  IconHome,
  IconReceipt,
  IconUser,
  IconPlus,
  IconMinus,
  IconCheck,
  IconFlash,
  IconShield,
  IconStar,
  IconSort,
  getCategoryIcon,
} from "./components/Icons";

const CART_KEY = "e-mart-mobile-cart";
// Last catalogue received, shown immediately on the next start while the fresh one downloads.
const CATALOG_CACHE_KEY = "e-mart-catalog-cache-v1";
const CUSTOMER_KEY = "e-mart-mobile-customer";
const CUSTOMER_TOKEN_KEY = "e-mart-mobile-customer-token";
const ADDRESS_KEY = "e-mart-mobile-delivery-address";

function parseRegistrationDate(value) {
  const input = String(value || "").trim();
  if (!input) return { iso: null, error: false };
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
  const match = iso || local;
  if (!match) return { iso: null, error: true };
  const year = Number(iso ? match[1] : match[3]);
  const month = Number(match[2]);
  const day = Number(iso ? match[3] : match[1]);
  const date = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day || date > today)
    return { iso: null, error: true };
  return { iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, error: false };
}

// Bảng màu chuẩn Bách Hóa Xanh
const BHX_GREEN = "#008848";
const BHX_DARK_GREEN = "#006837";
const BHX_YELLOW = "#ffd400";
const BHX_RED = "#d32f2f";
const BHX_ORANGE = "#f57c00";
const TEXT_DARK = "#1a202c";
const TEXT_MUTED = "#64748b";
const BORDER_COLOR = "#e2e8f0";
const BG_PAGE = "#f1f5f9";

const imageUrl = (path) => !path ? null : path.startsWith("http") ? path : `${API_ORIGIN}${path.startsWith("/") ? "" : "/"}${path}`;
const money = (value) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value || 0);
const escapePrintHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
function printCustomerInvoice(invoice, printWindow) {
  const details = [["Khách hàng", invoice.customerName || "Khách lẻ"], ["Điện thoại", invoice.customerPhone || invoice.recipientPhone], ["Địa chỉ", invoice.customerAddress || invoice.shippingAddress]]
    .filter(([, value]) => value?.trim());
  const rows = (invoice.items || []).map((item) => `<tr><td>${escapePrintHtml(item.productName)}</td><td class="center">${item.quantity}</td><td class="right">${money(item.unitPrice)}</td><td class="right">${money(item.totalPrice)}</td></tr>`).join("");
  const detailRows = details.map(([label, value]) => `<li>${escapePrintHtml(label)}: ${escapePrintHtml(value)}</li>`).join("");
  const date = invoice.issuedAt ? new Date(invoice.issuedAt).toLocaleString("vi-VN") : "—";
  const payment = ({ cash: "Tiền mặt", cod: "Tiền mặt", card: "Chuyển khoản QR", e_wallet: "Ví điện tử" })[invoice.paymentMethod] || invoice.paymentMethod || "Chưa xác định";
  printWindow.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>HoaDon-${escapePrintHtml(invoice.invoiceNumber || invoice.orderNumber)}</title><style>body{font:14px Arial,sans-serif;color:#111;margin:32px auto;max-width:760px}header{display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding-bottom:12px;margin-bottom:18px}.blue{color:#2563eb}h1{font-size:21px;margin:0 0 6px}h2{font-size:14px;margin:0 0 8px}section{margin:18px 0}ul{margin:0;padding-left:22px;line-height:1.6}table{width:100%;border-collapse:collapse}th,td{padding:9px 5px;border-bottom:1px solid #ddd;text-align:left}.right{text-align:right}.center{text-align:center}.totals{width:320px;margin:12px 0 0 auto}.line{display:flex;justify-content:space-between;padding:4px 0}.total{border-block:1px solid #ddd;margin-top:6px;padding:9px 0;font-size:16px;font-weight:bold}footer{text-align:center;border-top:1px solid #ddd;margin-top:22px;padding-top:14px;font-weight:bold}@media print{body{margin:0 auto}}</style></head><body><header><div><h1 class="blue">HÓA ĐƠN BÁN HÀNG</h1><strong>${escapePrintHtml(invoice.invoiceNumber || "")}</strong></div><div class="right">Ngày lập<br><strong>${escapePrintHtml(date)}</strong><br>Đơn hàng: ${escapePrintHtml(invoice.orderNumber || "")}</div></header><section><h2>1. THÔNG TIN KHÁCH HÀNG</h2><ul>${detailRows}</ul></section><section><h2>2. THÔNG TIN THANH TOÁN</h2><ul><li>Phương thức thanh toán: ${escapePrintHtml(payment)}</li></ul></section><section><h2>3. CHI TIẾT SẢN PHẨM</h2><table><thead><tr><th>Sản phẩm</th><th class="center">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th></tr></thead><tbody>${rows}</tbody></table><div class="totals"><div class="line"><span>Tạm tính</span><span>${money(invoice.subtotal)}</span></div><div class="line"><span>Thuế</span><span>${money(invoice.taxAmount)}</span></div><div class="line"><span>Giảm giá</span><span>−${money(invoice.discount)}</span></div><div class="line total"><span>TỔNG CỘNG</span><span class="blue">${money(invoice.totalAmount)}</span></div></div></section><footer>Cảm ơn quý khách!<div style="font-size:12px;font-weight:normal;margin-top:5px">Hẹn gặp lại quý khách.</div></footer></body></html>`);
  printWindow.document.close();
  printWindow.setTimeout(() => { printWindow.focus(); printWindow.print(); }, 250);
}
const productPriceLabel = (product, price = product.price) => `${money(price)}${product.unitName ? `/${product.unitName}` : ""}`;
const stockLimit = (product) => Number.isFinite(product?.stockQuantity) ? Math.max(0, Math.floor(product.stockQuantity)) : 0;

const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// Order lists use database names (cash / e_wallet / card); a freshly placed order uses API names (cod / momo / bank).
const normalizePaymentMethod = (method) => {
  const value = String(method || "").toLowerCase();
  return { cod: "cash", momo: "e_wallet", bank: "card" }[value] || value;
};

const PRICE_FILTERS = [
  { id: "all", label: "Mọi giá", min: 0, max: Infinity },
  { id: "lt20", label: "Dưới 20k", min: 0, max: 20000 },
  { id: "20to50", label: "20k–50k", min: 20000, max: 50000 },
  { id: "50to100", label: "50k–100k", min: 50000, max: 100000 },
  { id: "gt100", label: "Trên 100k", min: 100000, max: Infinity },
];

// Keeps the previous object for each unchanged product (so memoised cards skip re-rendering) while taking the
// server's list as the source of truth for which products exist and in what order.
const mergeProducts = (current, incoming) => {
  const previous = new Map(current.map((item) => [item.id, item]));
  let changed = current.length !== incoming.length;
  const merged = incoming.map((item, index) => {
    const old = previous.get(item.id);
    if (old && sameJson(old, item)) {
      if (current[index] !== old) changed = true;
      return old;
    }
    changed = true;
    return item;
  });
  return changed ? merged : current;
};

// Lowercase and strip Vietnamese accents so "sua" finds "Sữa" and "banh" finds "Bánh".
const normalizeSearch = (value) => String(value || "")
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .replace(/đ/g, "d")
  .replace(/Đ/g, "D")
  .toLowerCase()
  .trim();

// Short notices ("hết hàng", "chỉ còn N") shown above every screen, including the product/category modals.
const toastListeners = new Set();
let currentToast = null;
let toastTimer = null;
const showToast = (message) => {
  currentToast = { id: Date.now(), message };
  toastListeners.forEach((listener) => listener(currentToast));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    currentToast = null;
    toastListeners.forEach((listener) => listener(null));
  }, 2600);
};
const OUT_OF_STOCK_MESSAGE = "Sản phẩm này đã hết hàng, bạn vui lòng chọn sản phẩm khác nhé.";
function ToastHost() {
  const [toast, setToast] = useState(currentToast);
  useEffect(() => {
    toastListeners.add(setToast);
    return () => { toastListeners.delete(setToast); };
  }, []);
  if (!toast) return null;
  return <View pointerEvents="none" style={styles.toastWrap}>
    <View key={toast.id} style={styles.toastBox} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Text style={styles.toastText}>{toast.message}</Text>
    </View>
  </View>;
}

function ProductStock({ product, reservedQuantity = 0, style = styles.stockLabel }) {
  if (product.stockQuantity == null) return null;
  if (stockLimit(product) === 0) return <Text style={[style, { color: BHX_RED, fontWeight: "700" }]}>Hết hàng</Text>;
  const available = Math.max(0, stockLimit(product) - reservedQuantity);
  return <Text style={style}>Còn: {available}{product.unitName ? ` ${product.unitName}` : ""}</Text>;
}

const productDiscountAmount = (product) => Math.max(0, product.discountAmount ?? ((product.originalPrice ?? product.price) - product.price));
const eventPromotionIssue = (promotion, orderAmount) => {
  const walletIssues = { reserved: "Đang giữ cho đơn hàng chờ hoàn tất.", disabled: "Voucher đã bị vô hiệu.", scheduled: "Chưa đến ngày sử dụng.", used: "Voucher đã được sử dụng.", expired: "Voucher đã hết hạn." };
  if (walletIssues[promotion.walletStatus]) return walletIssues[promotion.walletStatus];
  if (orderAmount == null) return "";
  if (orderAmount <= 0) return "Thêm sản phẩm vào giỏ để sử dụng ưu đãi.";
  const minimum = Number(promotion.minOrderAmount) || 0;
  return orderAmount < minimum ? `Mua thêm ${money(minimum - orderAmount)} để sử dụng ưu đãi.` : "";
};


const BANNERS = [
  {
    id: 1,
    tag: "GIÁ SỐC HÔM NAY",
    title: "Thực Phẩm Tươi Sống Mỗi Ngày",
    subtitle: "Giảm đến 30% thịt heo, thịt bò & rau củ sạch",
    code: "CHOTUOI30",
    bg: BHX_DARK_GREEN,
  },
  {
    id: 3,
    tag: "ĐẶC QUYỀN THÀNH VIÊN",
    title: "Tích Điểm Đổi Quà Thả Ga",
    subtitle: "Tích lũy 1 điểm = 1.000đ trừ trực tiếp vào đơn hàng",
    code: "EMART20",
    bg: "#b74700",
  },
];

const ProductImage = memo(function ProductImage({ imagePath, productId, categoryName, style }) {
  // Loại bỏ hoàn toàn fallback default.jpg và các ảnh anime placeholder
  const isWaifuOrPlaceholder = (path) => {
    if (!path) return true;
    const lower = String(path).toLowerCase();
    return lower.includes("default.jpg") || lower.includes("temp-") || lower.includes("product-81") || lower.includes("product-82") || lower.includes("product-83");
  };

  const validPath = isWaifuOrPlaceholder(imagePath) ? null : imageUrl(imagePath);
  const candidateProductImg = productId === 1
    ? `${API_ORIGIN}/assets/images/products/drink-lineup.jpg`
    : productId && productId !== 81 && productId !== 82 && productId !== 83
      ? `${API_ORIGIN}/assets/images/products/product-${productId}.svg`
    : null;

  const candidates = [validPath, candidateProductImg].filter((uri, index, all) => uri && all.indexOf(uri) === index);
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => setCandidateIndex(0), [imagePath, productId]);

  const uri = candidates[candidateIndex];
  if (!uri || candidateIndex >= candidates.length) {
    return (
      <View style={[style, { backgroundColor: "#f0fdf4", alignItems: "center", justifyContent: "center" }]}>
        {getCategoryIcon(categoryName, 36)}
      </View>
    );
  }

  if (uri.endsWith(".svg")) {
    return <View style={[style, { alignItems: "center", justifyContent: "center" }]}>
      <SvgUri uri={uri} width="100%" height="100%" onError={() => setCandidateIndex((index) => index + 1)} />
    </View>;
  }

  return (
    <Image
      source={{ uri }}
      style={style}
      resizeMode="contain"
      onError={() => setCandidateIndex((index) => index + 1)}
    />
  );
});

async function readError(response) {
  // The server answers errors as JSON ({ message }, a list, or validation details) or as plain text,
  // e.g. "Mật khẩu hiện tại sai." from change-password; show whichever it sent.
  const text = await response.text().catch(() => "");
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (typeof body === "string" && body.trim()) return body;
  if (Array.isArray(body)) {
    const joined = body.filter((item) => typeof item === "string").join(" ");
    if (joined) return joined;
  }
  if (body && typeof body === "object") {
    if (body.message) return body.message;
    const firstField = body.errors && Object.values(body.errors)[0];
    if (Array.isArray(firstField) && firstField[0]) return firstField[0];
    if (body.title) return body.title;
  }
  if (!body && text.trim() && !text.trim().startsWith("<")) return text.trim();
  return "Không kết nối được cửa hàng. Hãy kiểm tra backend và địa chỉ API.";
}

function AppButton({ title, onPress, secondary = false, disabled = false, style }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.buttonSecondary, disabled && styles.buttonDisabled, style]}>
      <Text style={[styles.buttonText, secondary && styles.buttonSecondaryText]}>{title}</Text>
    </Pressable>
  );
}

function FlyingProduct({ flight, onComplete }) {
  const host = useRef(null);
  const progress = useRef(new Animated.Value(0)).current;
  const [origin, setOrigin] = useState(null);
  useEffect(() => {
    let active = true;
    const frame = requestAnimationFrame(() => {
      host.current?.measureInWindow((x, y) => {
        if (!active) return;
        setOrigin({ x, y });
        Animated.timing(progress, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== "web" })
          .start(({ finished }) => { if (finished && active) onComplete(flight.id); });
      });
    });
    return () => { active = false; cancelAnimationFrame(frame); progress.stopAnimation(); };
  }, [flight, onComplete, progress]);
  return <View ref={host} collapsable={false} pointerEvents="none" style={styles.flyingProductOverlay}>
    {origin && <Animated.View style={[styles.flyingProduct, {
      opacity: progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }),
      transform: [
        { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [flight.x - origin.x - 26, flight.targetX - origin.x - 26] }) },
        { translateY: progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [flight.y - origin.y - 26, flight.y - origin.y - 100, flight.targetY - origin.y - 26] }) },
        { scale: progress.interpolate({ inputRange: [0, 0.2, 1], outputRange: [1, 1.1, 0.25] }) },
      ],
    }]}>
      <ProductImage imagePath={flight.product.imageUrl} productId={flight.product.id} categoryName={flight.product.categoryName} style={styles.flyingProductImage} />
    </Animated.View>}
  </View>;
}

function QuantityInput({ quantity, onCommit, style }) {
  const [text, setText] = useState(String(quantity));
  const inputRef = useRef(null);
  const quantityRef = useRef(quantity);
  quantityRef.current = quantity;
  useEffect(() => setText(String(quantity)), [quantity]);
  // Web: the browser drops the "select all on focus" selection when the mouse button is released, so typed
  // digits were appended to the old number (20 → "2015") instead of replacing it. Keep the selection.
  useEffect(() => {
    const element = inputRef.current;
    if (Platform.OS !== "web" || !element?.addEventListener) return undefined;
    let justFocused = false;
    const onFocus = () => { justFocused = true; element.select(); };
    const onMouseUp = (event) => { if (justFocused) event.preventDefault(); justFocused = false; };
    const onBlur = () => { justFocused = false; };
    element.addEventListener("focus", onFocus);
    element.addEventListener("mouseup", onMouseUp);
    element.addEventListener("blur", onBlur);
    return () => {
      element.removeEventListener("focus", onFocus);
      element.removeEventListener("mouseup", onMouseUp);
      element.removeEventListener("blur", onBlur);
    };
  }, []);
  // Runs once per edit, on blur. Enter only blurs the box: committing on both Enter and the blur that follows
  // made the second call read the old quantity and put it back.
  const commit = () => {
    if (text === String(quantity)) return;
    const value = Number(text);
    if (text && Number.isSafeInteger(value) && value > 0) {
      onCommit(value);
      // Show what the cart really holds (it may cap the value to the stock) once it has updated.
      requestAnimationFrame(() => setText(String(quantityRef.current)));
      return;
    }
    setText(String(quantity));
    showToast("Số lượng tối thiểu là 1. Muốn bỏ sản phẩm, hãy bấm nút xóa.");
  };
  return <TextInput
    ref={inputRef}
    value={text}
    onChangeText={(value) => setText(value.replace(/[^0-9]/g, ""))}
    onBlur={commit}
    onSubmitEditing={() => inputRef.current?.blur()}
    keyboardType="number-pad"
    returnKeyType="done"
    selectTextOnFocus
    maxLength={6}
    accessibilityLabel="Nhập số lượng sản phẩm"
    style={[styles.quantityInput, style]}
  />;
}

// Ticks once per second on its own. The tick used to live in App state, which re-rendered the whole
// app (header, home list header, cart…) every second and made the storefront visibly jitter.
// Rotates on its own timer so the 4.5 s slide change re-renders only the banner, not the whole app.
const HeroBanner = memo(function HeroBanner({ onOpenOffers }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setIndex((prev) => (prev + 1) % BANNERS.length), 4500);
    return () => clearInterval(timer);
  }, []);
  const banner = BANNERS[index];
  return <View style={[styles.heroBanner, { backgroundColor: banner.bg }]}>
    <View style={styles.bannerInfo}>
      <View style={styles.bannerBadgePill}>
        <IconFlash size={11} color={BHX_YELLOW} />
        <Text style={styles.bannerBadgeText}>{banner.tag}</Text>
      </View>
      <Text style={styles.bannerTitle} numberOfLines={1}>{banner.title}</Text>
      <Text style={styles.bannerSubtitle} numberOfLines={2}>{banner.subtitle}</Text>
      <Pressable onPress={onOpenOffers} style={styles.bannerCtaBtn}>
        <Text style={styles.bannerCtaText}>Xem ưu đãi  ›</Text>
      </Pressable>
    </View>
    {/* Carousel Pagination Dots */}
    <View style={styles.bannerDots}>
      {BANNERS.map((item, i) => (
        <Pressable key={item.id} accessibilityLabel={`Banner ${i + 1}`} onPress={() => setIndex(i)} style={[styles.bannerDot, i === index && styles.bannerDotActive]} />
      ))}
    </View>
  </View>;
});

const FlashCountdown = memo(function FlashCountdown({ endTimes, keyPrefix = "" }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const end = endTimes.filter((value) => value > now).sort((left, right) => left - right)[0] || now;
  const remaining = Math.max(0, Math.floor((end - now) / 1000));
  const parts = [
    { label: "ngày", value: Math.floor(remaining / 86400) },
    { label: "giờ", value: Math.floor((remaining % 86400) / 3600) },
    { label: "phút", value: Math.floor((remaining % 3600) / 60) },
    { label: "giây", value: remaining % 60 },
  ];
  return parts.map((part) => <View key={`${keyPrefix}${part.label}`} style={styles.flashTimeGroup}><View style={styles.flashTimeBox}><Text style={styles.flashTimeText}>{String(part.value).padStart(2, "0")}</Text></View><Text style={styles.flashTimeLabel}>{part.label}</Text></View>);
});

const ProductCard = memo(function ProductCard({ product, cartQty = 0, onAdd, onQuantityChange, onQuantitySet, onOpen, cardWidthStyle }) {
  const originalPrice = product.originalPrice ?? product.price;
  const isHot = Boolean(product.isBestSeller); // top sellers of the last 30 days, computed by the server
  const discountPercent = originalPrice > 0 ? Math.max(0, Math.round(((originalPrice - product.price) / originalPrice) * 100)) : 0;
  const [hovered, setHovered] = useState(false);

  return (
    // Picture, name and price open the product. The buy/quantity controls sit outside that area so the
    // quantity box keeps its own keys (Enter) and taps.
    <View style={[styles.productCard, cardWidthStyle, hovered && styles.productCardHover, cartQty > 0 && styles.productCardActive]}>
      <Pressable
        onPress={() => onOpen(product)}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        accessibilityRole="button"
        accessibilityLabel={`Xem chi tiết ${product.productName}`}
        style={[styles.productOpenArea, Platform.OS === "web" && { cursor: "pointer" }]}
      >
      <View style={styles.productImageBox}>
        <ProductImage
          imagePath={product.imageUrl}
          productId={product.id}
          categoryName={product.categoryName}
          style={styles.productImage}
        />
        <View style={styles.badgeRow}>
          {discountPercent > 0 && (
            <View style={styles.discountBadge}>
              <Text style={styles.discountBadgeText}>-{discountPercent}%</Text>
            </View>
          )}
          {isHot && (
            <View style={styles.hotBadge}>
              <Text style={styles.hotBadgeText}>HOT</Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.productBody}>
        <Text style={styles.productCategory} numberOfLines={1}>{product.categoryName || "BÁCH HÓA"}</Text>
        <Text style={styles.productName} numberOfLines={2}>{product.productName}</Text>
        <View style={styles.priceContainer}>
          <Text style={styles.productPrice}>{productPriceLabel(product)}</Text>
          {originalPrice > product.price && (
            <Text style={styles.originalPrice}>{productPriceLabel(product, originalPrice)}</Text>
          )}
        </View>

        <ProductStock product={product} reservedQuantity={cartQty} />
      </View>
      </Pressable>
        {/* Smart Stepper Control */}
        <View style={styles.stepperContainer}>
          {cartQty === 0 ? (
            stockLimit(product) === 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: true }}
                accessibilityLabel={`${product.productName} đã hết hàng`}
                onPress={() => showToast(OUT_OF_STOCK_MESSAGE)}
                style={[styles.addCartBtn, styles.soldOutBtn]}
              >
                <Text style={[styles.addCartBtnText, styles.soldOutBtnText]}>HẾT HÀNG</Text>
              </Pressable>
            ) : (
            <Pressable
              accessibilityLabel={`Thêm ${product.productName} vào giỏ`}
              onPress={(event) => onAdd(product, event)}
              style={styles.addCartBtn}
            >
              <IconCart size={13} color="#ffffff" />
              <Text style={styles.addCartBtnText}>CHỌN MUA</Text>
            </Pressable>
            )
          ) : (
            <View style={styles.stepperBox}>
              <Pressable
                accessibilityLabel={`Bớt ${product.productName}`}
                onPress={() => onQuantityChange(product.id, -1)}
                style={styles.stepperBtn}
              >
                <IconMinus size={12} color={BHX_GREEN} />
              </Pressable>
              <QuantityInput quantity={cartQty} onCommit={(value) => onQuantitySet(product.id, value)} style={styles.stepperQtyText} />
              <Pressable
                accessibilityLabel={`Thêm ${product.productName}`}
                onPress={() => onQuantityChange(product.id, 1)}
                style={[styles.stepperBtn, styles.stepperBtnPlus, cartQty >= stockLimit(product) && styles.buttonDisabled]}
              >
                <IconPlus size={12} color="#ffffff" />
              </Pressable>
            </View>
          )}
        </View>
    </View>
  );
});

function ProductDetails({ product, products = [], quantity, getCartQuantity, onClose, onAdd, onQuantityChange, onQuantitySet, onViewCart, onOpen, flight, onFlightComplete, descriptionStatus }) {
  const relatedProducts = product.categoryId == null ? [] : products.filter((item) => (
    String(item.categoryId) === String(product.categoryId) && String(item.id) !== String(product.id)
  ));
  return (
    <SafeAreaView style={styles.productDetailScreen}>
      <View style={styles.productDetailHeader}>
        <Pressable onPress={onClose} style={styles.productDetailBack} accessibilityRole="button" accessibilityLabel="Quay lại">
          <View style={{ transform: [{ rotate: "180deg" }] }}><IconChevronRight size={24} color={TEXT_DARK} /></View>
        </Pressable>
        <Text style={styles.productDetailHeaderTitle}>Chi tiết sản phẩm</Text>
      </View>
      <ScrollView contentContainerStyle={styles.productDetailContent}>
        <View style={styles.productDetailImageBox}>
          <ProductImage imagePath={product.imageUrl} productId={product.id} categoryName={product.categoryName} style={styles.productDetailImage} />
        </View>
        <View style={styles.productDetailInfo}>
          <Text style={styles.eyebrow}>{product.categoryName || "Sản phẩm"}</Text>
          <Text style={styles.productDetailName}>{product.productName}</Text>
          <View style={styles.productDetailPriceBlock}>
            <View style={styles.productDetailPriceRow}>
              <Text style={styles.productDetailPrice}>{productPriceLabel(product)}</Text>
              {product.originalPrice > product.price && <Text style={styles.productDetailOriginalPrice}>{productPriceLabel(product, product.originalPrice)}</Text>}
            </View>
            {productDiscountAmount(product) > 0 && <Text style={styles.productDetailSaving}>Tiết kiệm {money(productDiscountAmount(product))}</Text>}
          </View>
          <ProductStock product={product} reservedQuantity={quantity} style={styles.productDetailStock} />
        </View>
        <View style={styles.relatedProductsSection}>
          <Text style={styles.relatedProductsTitle}>Sản phẩm liên quan</Text>
          {relatedProducts.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.relatedProductsRow}>
              {relatedProducts.map((item) => (
                <Pressable key={item.id} onPress={() => onOpen(item)} style={styles.relatedProductCard} accessibilityRole="button" accessibilityLabel={`Xem chi tiết ${item.productName}`}>
                  <View style={styles.relatedProductImageBox}>
                    <ProductImage imagePath={item.imageUrl} productId={item.id} categoryName={item.categoryName} style={styles.productImage} />
                  </View>
                  <Text style={styles.relatedProductName} numberOfLines={2}>{item.productName}</Text>
                  <Text style={styles.relatedProductPrice}>{productPriceLabel(item)}</Text>
                  <ProductStock product={item} reservedQuantity={getCartQuantity?.(item.id) || 0} />
                </Pressable>
              ))}
            </ScrollView>
          ) : <Text style={styles.productDetailDescription}>Chưa có sản phẩm cùng loại khác.</Text>}
        </View>
        <View style={styles.relatedProductsSection}>
          <Text style={styles.relatedProductsTitle}>Thông tin sản phẩm</Text>
          <ProductDescription value={product.description} fallback={descriptionStatus?.loading ? "Đang tải thông tin sản phẩm..." : descriptionStatus?.error || "Thông tin sản phẩm đang được cập nhật."} />
        </View>
      </ScrollView>
      <View style={styles.productDetailAction}>
        {quantity > 0 ? (
          <View style={styles.productDetailQuantityControl}>
            <Pressable onPress={() => onQuantityChange(product.id, -1)} style={styles.productDetailQuantityButton} accessibilityRole="button" accessibilityLabel="Giảm số lượng">
              <IconMinus size={20} color={BHX_GREEN} />
            </Pressable>
            <QuantityInput quantity={quantity} onCommit={(value) => onQuantitySet(product.id, value)} style={styles.productDetailQuantityValue} />
            <Pressable onPress={() => onQuantityChange(product.id, 1)} style={[styles.productDetailQuantityButton, quantity >= stockLimit(product) && styles.buttonDisabled]} accessibilityRole="button" accessibilityLabel="Tăng số lượng">
              <IconPlus size={20} color={BHX_GREEN} />
            </Pressable>
          </View>
        ) : stockLimit(product) === 0
          ? <Pressable accessibilityRole="button" accessibilityState={{ disabled: true }} onPress={() => showToast(OUT_OF_STOCK_MESSAGE)} style={[styles.addCartBtn, styles.soldOutBtn, styles.soldOutDetailBtn]}>
              <Text style={[styles.addCartBtnText, styles.soldOutBtnText]}>HẾT HÀNG</Text>
            </Pressable>
          : <AppButton title="Thêm vào giỏ hàng" onPress={(event) => onAdd(product, event)} />}
        {quantity > 0 && quantity >= stockLimit(product) && <Text style={styles.stateText}>Đã chọn tối đa số lượng còn trong kho.</Text>}
        {quantity > 0 && <AppButton title="Xem giỏ hàng" onPress={onViewCart} />}
      </View>
      {flight && <FlyingProduct key={flight.id} flight={flight} onComplete={onFlightComplete} />}
    </SafeAreaView>
  );
}

function CategorySlideModal({ visible, onRequestClose, children }) {
  const [rendered, setRendered] = useState(visible);
  const [ready, setReady] = useState(false);
  const [animating, setAnimating] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const { width } = useWindowDimensions();

  useEffect(() => {
    if (visible) setRendered(true);
  }, [visible]);

  useEffect(() => {
    if (!rendered || !ready) return undefined;
    setAnimating(true);
    const animation = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    const frame = requestAnimationFrame(() => {
      animation.start(({ finished }) => {
        if (finished) setAnimating(false);
        if (finished && !visible) {
          setRendered(false);
          setReady(false);
        }
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      animation.stop();
    };
  }, [visible, rendered, ready, progress]);

  if (!rendered) return null;
  return (
    <Modal visible transparent hardwareAccelerated animationType="none" onShow={() => setReady(true)} onRequestClose={onRequestClose}>
      <Animated.View
        onLayout={Platform.OS === "web" ? () => setReady(true) : undefined}
        renderToHardwareTextureAndroid={animating}
        shouldRasterizeIOS={animating}
        pointerEvents={visible ? "auto" : "none"}
        style={{ flex: 1, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }}
      >
        {children}
      </Animated.View>
      <ToastHost />
    </Modal>
  );
}

function CustomerInvoice({ order, token, onClose }) {
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setInvoice(null);
    const load = async () => {
      try {
        if (!token) throw new Error("Vui lòng đăng nhập để xem hóa đơn.");
        const response = await fetch(`${API_URL}/storefront/orders/${order.id}/invoice`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(await readError(response));
        const data = await response.json();
        if (active) setInvoice(data);
      } catch (err) {
        if (active) setError(err.message || "Không tải được hóa đơn.");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [order.id, token, retry]);

  const paymentLabels = { paid: "Đã thanh toán", pending: "Chờ thanh toán", failed: "Thất bại", refunded: "Đã hoàn tiền" };
  const invoiceLabels = { issued: "Đã phát hành", paid: "Đã thanh toán", voided: "Đã hủy", refunded: "Đã hoàn tiền" };
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.ordersScreen}>
        <View style={styles.orderDetailHeading}>
          <Pressable onPress={onClose} style={styles.orderBack} accessibilityRole="button" accessibilityLabel="Đóng hóa đơn"><Text style={styles.orderBackText}>‹</Text></Pressable>
          <Text style={styles.orderDetailTitle}>Hóa đơn</Text>
        </View>
        {loading ? <View style={styles.centerState}><ActivityIndicator color={BHX_GREEN} /><Text style={styles.stateText}>Đang tải hóa đơn...</Text></View> : error ? (
          <View style={styles.errorCard}><Text style={styles.errorText}>{error}</Text><AppButton title="Thử lại" onPress={() => setRetry((value) => value + 1)} /></View>
        ) : invoice && (
          <ScrollView contentContainerStyle={styles.orderDetailContent}>
            <View style={styles.responsiveContainer}>
              <View style={styles.orderInfoCard}>
                <Text style={styles.pageTitle}>{invoice.invoiceNumber}</Text>
                <Text style={styles.invoiceText}>Đơn hàng: {invoice.orderNumber}</Text>
                <Text style={styles.invoiceText}>Ngày lập: {new Date(invoice.issuedAt).toLocaleString("vi-VN")}</Text>
                <Text style={styles.invoiceText}>Hóa đơn: {invoiceLabels[invoice.invoiceStatus] || invoice.invoiceStatus}</Text>
                <Text style={styles.invoiceText}>Thanh toán: {paymentLabels[invoice.paymentStatus] || invoice.paymentStatus}</Text>
              </View>
              <View style={styles.orderInfoCard}>
                <Text style={styles.orderInfoLabel}>Thông tin khách hàng</Text>
                <Text style={styles.invoiceText}>{invoice.customerName || "Khách lẻ"}</Text>
                {!!invoice.customerPhone && <Text style={styles.invoiceText}>Điện thoại: {invoice.customerPhone}</Text>}
                {!!invoice.customerEmail && <Text style={styles.invoiceText}>Email: {invoice.customerEmail}</Text>}
                {!!invoice.customerAddress && <Text style={styles.invoiceText}>Địa chỉ: {invoice.customerAddress}</Text>}
              </View>
              <View style={styles.orderItemsCard}>
                {(invoice.items || []).map((item, index) => (
                  <View key={`${item.sku}-${index}`} style={styles.orderItemRow}>
                    <View style={styles.orderItemInfo}><Text style={styles.orderItemName}>{item.productName}</Text><Text style={styles.orderItemQuantity}>{item.quantity} × {money(item.unitPrice)}</Text></View>
                    <Text style={styles.orderItemPrice}>{money(item.totalPrice)}</Text>
                  </View>
                ))}
                <View style={styles.orderTotals}>
                  {[["Tạm tính", money(invoice.subtotal)], ["Thuế", money(invoice.taxAmount)], ["Giảm giá", `−${money(invoice.discount)}`]].map(([label, value]) => (
                    <View key={label} style={styles.summaryLine}><Text style={styles.summaryLabel}>{label}</Text><Text style={styles.summaryValue}>{value}</Text></View>
                  ))}
                  <View style={styles.summaryTotal}><Text style={styles.summaryTotalLabel}>Tổng cộng</Text><Text style={styles.summaryTotalValue}>{money(invoice.totalAmount)}</Text></View>
                </View>
              </View>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

export default function App() {
  const checkoutRequestLock = useRef(false);
  const [customer, setCustomer] = useState(null);
  const [customerToken, setCustomerToken] = useState("");
  const isMember = Boolean(customer?.id && customerToken);
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;
  const isWide = windowWidth >= 1024;

  const [catalogProducts, setProducts] = useState([]);
  const products = catalogProducts;
  const productsRef = useRef(products);
  productsRef.current = products;
  const [categories, setCategories] = useState([]);
  const [cart, setCart] = useState([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const cartSnapshot = useRef({ cart: [], loaded: false });
  const lastFlightTime = useRef(0);
  const cartIconRef = useRef(null);
  const flightSequence = useRef(0);
  const [cartFlight, setCartFlight] = useState(null);
  const finishCartFlight = useCallback((id) => setCartFlight((current) => current?.id === id ? null : current), []);
  const cartScale = useRef(new Animated.Value(1)).current;
  const previousCartCount = useRef(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // The whole catalogue is loaded once (the server keeps it cached in RAM) and reused for the home list,
  // search, category/price filters and flash sale, so the app never re-downloads pages to search.
  const productsHasMore = false;
  const productsLoadingMore = false;
  const productPage = 1;
  const flashSaleProducts = useMemo(
    () => products.filter((product) => productDiscountAmount(product) > 0 && stockLimit(product) > 0),
    [products]
  );
  const flashSaleHasMore = false;
  const flashSalePage = 1;
  const flashSaleLoading = loading;
  const [flashSaleOpen, setFlashSaleOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const homeListRef = useRef(null);
  const [tab, setTab] = useState("home");

  // Bộ lọc & Sắp xếp
  const [sortOption, setSortOption] = useState("default");
  const [priceFilter, setPriceFilter] = useState("all");
  const [advancedFilters, setAdvancedFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [selectedDrawerCatId, setSelectedDrawerCatId] = useState("all");
  const [drawerSearchText, setDrawerSearchText] = useState("");

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [guestCheckoutSelected, setGuestCheckoutSelected] = useState(false);
  const [checkoutAfterLogin, setCheckoutAfterLogin] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({ fullName: "", phone: "", note: "" });
  const [checkoutAddress, setCheckoutAddress] = useState(() => parseDeliveryAddress(""));
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [completedOrder, setCompletedOrder] = useState(null);
  const [pendingCheckout, setPendingCheckout] = useState(null);
  const activeCheckoutAddress = pendingCheckout ? parseDeliveryAddress(pendingCheckout.payload.address) : checkoutAddress;

  const [customerOrders, setCustomerOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderActionBusy, setOrderActionBusy] = useState(false);
  const [orderActionMessage, setOrderActionMessage] = useState("");
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [printingInvoiceOrderId, setPrintingInvoiceOrderId] = useState(null);
  const [orderFilter, setOrderFilter] = useState("all");

  const checkoutOwner = isMember ? customer.id : "guest";
  const storeRequest = useRef(0);
  const customerSession = useRef(null);
  if (!customerSession.current) customerSession.current = createCustomerSession();
  const pendingCheckoutRef = useRef(pendingCheckout);
  pendingCheckoutRef.current = pendingCheckout;
  const [accountReady, setAccountReady] = useState(false);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [registerMode, setRegisterMode] = useState(false);
  const [registerFullName, setRegisterFullName] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPasswordConfirm, setRegisterPasswordConfirm] = useState("");
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [phoneAvailability, setPhoneAvailability] = useState(null);
  const phoneCheckSequence = useRef(0);
  const [accountName, setAccountName] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [accountAddress, setAccountAddress] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [accountMessage, setAccountMessage] = useState("");
  const [profilePage, setProfilePage] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState({ city: "", ward: "", street: "", otherReceiver: false });
  const [addressMessage, setAddressMessage] = useState("");
  const [addressBusy, setAddressBusy] = useState(false);

  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherList, setVoucherList] = useState([]);
  const [voucherSearch, setVoucherSearch] = useState("");
  const [codeResult, setCodeResult] = useState(null);
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [voucherMessage, setVoucherMessage] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState(null);
  const [draftVoucher, setDraftVoucher] = useState(null);
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [voucherContext, setVoucherContext] = useState("checkout");
  const [voucherView, setVoucherView] = useState("available");
  const [voucherHistory, setVoucherHistory] = useState([]);
  const [voucherHistoryTab, setVoucherHistoryTab] = useState("used");

  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [paymentOptions, setPaymentOptions] = useState({ cod: true, momo: false, bank: false, bankDetails: null });
  const [useRewardPoints, setUseRewardPoints] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/storefront/payment-options`)
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("payment options unavailable")))
      .then((options) => {
        if (!active) return;
        setPaymentOptions(options);
        setPaymentMethod((current) => options[current] ? current : "cod");
      })
      .catch(() => { if (active) setPaymentOptions({ cod: true, momo: false, bank: false, bankDetails: null }); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!accountReady) {
      setPendingCheckout(null);
      return () => { active = false; };
    }
    const session = customerSession.current.capture();

    setPendingCheckout(null);
    AsyncStorage.getItem(checkoutStorageKey(checkoutOwner))
      .then((raw) => parsePendingCheckout(raw, checkoutOwner))
      .then((pending) => {
        if (!active || !customerSession.current.isCurrent(session) || !pending) return;
        pendingCheckoutRef.current = pending;
        setPendingCheckout(pending);
        if (checkoutOwner === "guest") setGuestCheckoutSelected(true);
        setCart(pending.cart);
        setCheckoutForm({
          fullName: pending.payload.fullName || "",
          phone: pending.payload.phone || "",
          note: pending.payload.note || "",
        });
        setCheckoutAddress(parseDeliveryAddress(pending.payload.address));
        setPaymentMethod(pending.payload.paymentMethod || "cod");
        setUseRewardPoints((pending.payload.pointsUsed || 0) > 0);
        setAppliedVoucher(pending.voucher || null);
        setOrderError("Có một yêu cầu đặt hàng chưa xác định kết quả. Hãy kiểm tra thông tin và gửi lại để nhận đúng kết quả, không tạo đơn trùng.");
      })
      .catch(() => {
        if (active && customerSession.current.isCurrent(session)) setOrderError("Không đọc được yêu cầu đặt hàng đã lưu. Vui lòng liên hệ nhân viên trước khi đặt đơn khác.");
      });

    return () => { active = false; };
  }, [checkoutOwner, customerToken, accountReady]);


  useEffect(() => {
    let active = true;
    const profileAddress = customer?.id && customerToken ? (customer.address || "").trim() : "";
    const session = customerSession.current.capture();
    setDeliveryAddress(parseDeliveryAddress(profileAddress));
    setCheckoutAddress(parseDeliveryAddress(profileAddress));
    if (!customer?.id || !customerToken) return () => { active = false; };
    AsyncStorage.getItem(`${ADDRESS_KEY}:${customer.id}`).then((stored) => {
      if (!active || !customerSession.current.isCurrent(session) || !stored) return;
      const address = JSON.parse(stored);
      // Only reuse structured fields when they still match the current server profile.
      if ([address.street, address.ward, address.city].filter(Boolean).join(", ") !== profileAddress) return;
      setDeliveryAddress(address);
      if (!pendingCheckoutRef.current) setCheckoutForm(form => ({ ...form, ...deliveryRecipient(customer) }));
    }).catch(() => { });
    return () => { active = false; };
  }, [customer?.id, customer?.address, customerToken]);

  const loadStore = useCallback(async (silent = false) => {
    const sequence = ++storeRequest.current;
    const headers = customerToken ? { Authorization: `Bearer ${customerToken}` } : {};
    // Once products are on screen (cache or an earlier load) refresh them in place instead of
    // replacing the list with a spinner.
    const quiet = silent || productsRef.current.length > 0;
    if (!quiet) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const [productsResponse, categoriesResponse] = await Promise.all([
        fetch(`${API_URL}/storefront/products`, { cache: "no-store", headers }),
        fetch(`${API_URL}/storefront/categories`, { cache: "no-store" }),
      ]);
      if (!productsResponse.ok) throw new Error(await readError(productsResponse));
      if (!categoriesResponse.ok) throw new Error(await readError(categoriesResponse));
      const incoming = await productsResponse.json();
      const categoryData = await categoriesResponse.json();
      if (sequence !== storeRequest.current) return;
      // Replace the list with the server's (new products appear, removed ones disappear) but keep the same
      // object for every unchanged product so memoised cards do not re-render on each refresh.
      setProducts((current) => mergeProducts(current, Array.isArray(incoming) ? incoming : []));
      setCategories((current) => sameJson(current, categoryData) ? current : (Array.isArray(categoryData) ? categoryData : []));
      setLoadError("");
      if (Array.isArray(incoming) && Array.isArray(categoryData))
        AsyncStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ products: incoming, categories: categoryData })).catch(() => {});
    } catch (error) {
      if (!quiet && sequence === storeRequest.current) setLoadError(error.message || "Không thể tải sản phẩm.");
    } finally {
      if (sequence === storeRequest.current) setLoading(false);
    }
  }, [customerToken]);

  const loadFlashSale = useCallback(() => loadStore(true), [loadStore]);

  // Show the last known catalogue at once; loadStore replaces it with live data a moment later.
  useEffect(() => {
    AsyncStorage.getItem(CATALOG_CACHE_KEY).then((stored) => {
      if (!stored || productsRef.current.length) return;
      const cached = JSON.parse(stored);
      if (!Array.isArray(cached?.products) || !cached.products.length) return;
      setProducts((current) => current.length ? current : cached.products);
      setCategories((current) => current.length ? current : (Array.isArray(cached.categories) ? cached.categories : []));
      setLoading(false);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    loadStore();
    // Picks up stock changes, new products and price/promotion changes made in the admin site.
    const stockRefresh = setInterval(() => {
      if (AppState.currentState === "active") loadStore(true);
    }, 15000);
    // Refresh as soon as the app comes back to the foreground.
    const subscription = AppState.addEventListener?.("change", (state) => { if (state === "active") loadStore(true); });
    return () => { clearInterval(stockRefresh); subscription?.remove?.(); };
  }, [loadStore]);

  const productInfoRequest = useRef(null);
  const [descriptionStatus, setDescriptionStatus] = useState(null);
  const openProduct = useCallback((product) => {
    setSelectedProduct(product);
    productInfoRequest.current?.abort();
    const controller = new AbortController();
    productInfoRequest.current = controller;
    setDescriptionStatus({ id: product.id, loading: true });
    // Refresh from the public API, including descriptions edited after app startup.
    fetch(`${API_URL}/storefront/products/${product.id}`, { cache: "no-store", signal: controller.signal,
      headers: customerToken ? { Authorization: `Bearer ${customerToken}` } : {} })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        const latest = await response.json();
        if (!latest) throw new Error("Sản phẩm hiện không còn khả dụng.");
        if (controller.signal.aborted) return;
        setProducts((current) => current.map((item) => item.id === product.id && item.description !== latest.description
          ? { ...item, description: latest.description }
          : item));
        setDescriptionStatus({ id: product.id, loading: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setDescriptionStatus({ id: product.id, loading: false, error: "Không tải được thông tin mới. Vui lòng kiểm tra kết nối và mở lại sản phẩm." });
      });
  }, [customerToken]);
  useEffect(() => () => productInfoRequest.current?.abort(), []);

  useEffect(() => {
    const session = customerSession.current.capture();
    AsyncStorage.getItem(CART_KEY)
      .then((stored) => { if (customerSession.current.isCurrent(session)) setCart(stored ? JSON.parse(stored) : []); })
      .catch(() => { if (customerSession.current.isCurrent(session)) setCart([]); })
      .finally(() => setCartLoaded(true));
  }, []);

  useEffect(() => {
    cartSnapshot.current = { cart, loaded: cartLoaded };
    if (!cartLoaded) return;
    const session = customerSession.current.capture();
    const timer = setTimeout(() => {
      customerSession.current.write(session, () => AsyncStorage.setItem(CART_KEY, JSON.stringify(cart))).catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [cart, cartLoaded]);

  useEffect(() => () => {
    const snapshot = cartSnapshot.current;
    const session = customerSession.current.capture();
    if (snapshot.loaded) customerSession.current.write(session, () => AsyncStorage.setItem(CART_KEY, JSON.stringify(snapshot.cart))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!cartLoaded || loading || loadError || pendingCheckout) return;
    const byId = new Map(products.map((product) => [product.id, product]));
    setCart((current) => {
      // Follow the live catalogue: cap to stock, drop products that are no longer sold and pick up price changes,
      // so the total shown in the cart is the one the server will charge.
      const adjusted = current.map((item) => {
        const product = byId.get(item.id);
        if (!product) return { ...item, quantity: 0 };
        return {
          ...item,
          name: product.productName ?? item.name,
          image: item.image ?? product.imageUrl,
          unitName: product.unitName ?? item.unitName,
          price: product.price,
          originalPrice: product.originalPrice,
          discountAmount: productDiscountAmount(product),
          quantity: Math.min(item.quantity, stockLimit(product)),
        };
      }).filter((item) => item.quantity > 0);
      return adjusted.length === current.length && adjusted.every((item, index) =>
        item.quantity === current[index].quantity && item.price === current[index].price &&
        item.originalPrice === current[index].originalPrice && item.name === current[index].name) ? current : adjusted;
    });
  }, [products, cartLoaded, loading, loadError, pendingCheckout]);

  // ---- Cart saved on the server per account: follows the customer to other devices, never shared between accounts.
  const cartSyncToken = useRef("");
  const lastSyncedCart = useRef("");
  const cartLines = (items) => JSON.stringify(items.map((item) => ({ productId: item.id, quantity: item.quantity })));
  const cartWithServerLines = (current, lines, replace) => {
    const byId = new Map(productsRef.current.map((product) => [product.id, product]));
    const result = replace ? [] : current.map((item) => ({ ...item }));
    for (const line of Array.isArray(lines) ? lines : []) {
      const product = byId.get(line.productId);
      const cap = (quantity) => product ? Math.min(quantity, stockLimit(product)) : quantity;
      const existing = result.find((item) => item.id === line.productId);
      if (existing) { existing.quantity = cap(Math.max(existing.quantity, line.quantity)); continue; }
      const known = current.find((item) => item.id === line.productId);
      const quantity = cap(line.quantity);
      if (quantity <= 0) continue;
      if (known) { result.push({ ...known, quantity }); continue; }
      result.push(product ? {
        id: product.id, name: product.productName, price: product.price, unitName: product.unitName,
        originalPrice: product.originalPrice, discountAmount: productDiscountAmount(product), image: product.imageUrl, quantity,
      } : { id: line.productId, name: "", price: 0, quantity });
    }
    return result.filter((item) => item.quantity > 0);
  };
  const fetchServerCart = (token) => fetch(`${API_URL}/storefront/cart`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } })
    .then((response) => response.ok ? response.json() : Promise.reject(new Error("cart")));

  // Signing in: merge what was put in the cart on this device with the account's saved cart.
  useEffect(() => {
    cartSyncToken.current = "";
    if (!customerToken || !cartLoaded) return undefined;
    let active = true;
    const token = customerToken;
    const session = customerSession.current.capture();
    fetchServerCart(token).then((lines) => {
      if (!active || !customerSession.current.isCurrent(session)) return;
      if (!pendingCheckoutRef.current) setCart((current) => cartWithServerLines(current, lines, false));
      lastSyncedCart.current = JSON.stringify(lines);
      cartSyncToken.current = token;
    }).catch(() => {});
    return () => { active = false; };
  }, [customerToken, cartLoaded]);

  // Every change is saved for the account (debounced).
  useEffect(() => {
    if (!customerToken || cartSyncToken.current !== customerToken) return undefined;
    const body = cartLines(cart);
    if (body === lastSyncedCart.current) return undefined;
    const token = customerToken;
    const timer = setTimeout(() => {
      fetch(`${API_URL}/storefront/cart`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body })
        .then((response) => { if (response.ok && cartSyncToken.current === token) lastSyncedCart.current = body; })
        .catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [cart, customerToken]);

  // Back on this device: pick up changes made on another one, unless this device has unsaved edits.
  useEffect(() => {
    if (!customerToken) return undefined;
    const token = customerToken;
    const refresh = () => {
      if (cartSyncToken.current !== token || pendingCheckoutRef.current) return;
      if (cartLines(cartSnapshot.current.cart) !== lastSyncedCart.current) return;
      fetchServerCart(token).then((lines) => {
        if (cartSyncToken.current !== token || cartLines(cartSnapshot.current.cart) !== lastSyncedCart.current) return;
        const json = JSON.stringify(lines);
        if (json === lastSyncedCart.current) return;
        lastSyncedCart.current = json;
        setCart((current) => cartWithServerLines(current, lines, true));
      }).catch(() => {});
    };
    const subscription = AppState.addEventListener?.("change", (state) => { if (state === "active") refresh(); });
    const onFocus = () => refresh();
    if (Platform.OS === "web" && typeof window !== "undefined") window.addEventListener("focus", onFocus);
    const timer = setInterval(() => { if (AppState.currentState === "active") refresh(); }, 15000);
    return () => {
      subscription?.remove?.();
      if (Platform.OS === "web" && typeof window !== "undefined") window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [customerToken]);

  useEffect(() => {
    let active = true;
    const session = customerSession.current.capture();
    const restoreAccount = async () => {
      try {
        // Retire the old shared address cache so another account cannot reuse it.
        await AsyncStorage.removeItem(ADDRESS_KEY);
        const values = await AsyncStorage.multiGet([CUSTOMER_TOKEN_KEY, CUSTOMER_KEY]);
        const token = values[0][1];
        const storedCustomer = values[1][1] ? JSON.parse(values[1][1]) : null;
        if (!token || !storedCustomer) return;
        const { profile, offline } = await loadCustomerProfile(fetch, `${API_URL}/storefront/account`, token, storedCustomer);
        if (!active || !customerSession.current.isCurrent(session)) return;
        customerSession.current.begin(token);
        setCustomer(profile);
        setCustomerToken(token);
        setAccountName(profile.fullName || "");
        setAccountEmail(profile.email || "");
        setAccountAddress(profile.address || "");
        setCheckoutForm((form) => ({ ...form, fullName: profile.fullName || "", phone: profile.phone || "" }));
        if (offline) setAccountMessage("Chưa kết nối được cửa hàng. Thông tin tài khoản đã lưu vẫn được giữ lại.");
      } catch (error) {
        if (!active || !customerSession.current.isCurrent(session)) return;
        if (error.invalidSession) {
          const clearing = clearCustomerSession({ keepCart: true });
          const loggedOut = customerSession.current.capture();
          await clearing;
          if (active && customerSession.current.isCurrent(loggedOut)) setAccountError(error.message);
        } else if (active && customerSession.current.isCurrent(session)) {
          setAccountError(error.message || "Không tải được tài khoản. Vui lòng thử lại.");
        }
      } finally {
        if (active) setAccountReady(true);
      }
    };
    restoreAccount();
    return () => { active = false; };
  }, []);

  // Reward points (and the rest of the profile) change on the server when the store completes an order or a
  // cancelled order gives points back. Re-read the profile instead of waiting for a page reload.
  const profileRequest = useRef(0);
  const customerRef = useRef(customer);
  customerRef.current = customer;
  const refreshCustomerProfile = useCallback(async () => {
    if (!customerToken) return;
    const sequence = ++profileRequest.current;
    const session = customerSession.current.capture();
    try {
      const response = await fetch(`${API_URL}/storefront/account`, { cache: "no-store", headers: { Authorization: `Bearer ${customerToken}` } });
      if (!response.ok) return;
      const profile = await response.json();
      if (sequence !== profileRequest.current || !customerSession.current.isCurrent(session)) return;
      const current = customerRef.current;
      if (!current || current.id !== profile.id) return;
      const next = { ...current, ...profile };
      if (sameJson(current, next)) return;
      setCustomer(next);
      await customerSession.current.write(session, () => AsyncStorage.setItem(CUSTOMER_KEY, JSON.stringify(next)));
    } catch { /* offline: keep what is shown */ }
  }, [customerToken]);

  useEffect(() => {
    if (!customerToken) return undefined;
    const timer = setInterval(() => { if (AppState.currentState === "active") refreshCustomerProfile(); }, 15000);
    const subscription = AppState.addEventListener?.("change", (state) => { if (state === "active") refreshCustomerProfile(); });
    const onFocus = () => refreshCustomerProfile();
    if (Platform.OS === "web" && typeof window !== "undefined") window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      subscription?.remove?.();
      if (Platform.OS === "web" && typeof window !== "undefined") window.removeEventListener("focus", onFocus);
    };
  }, [customerToken, refreshCustomerProfile]);

  // Opening the account, orders or cart (where points are shown or spent), or an order list refresh
  // (e.g. after cancelling), also re-reads the points.
  useEffect(() => { refreshCustomerProfile(); }, [tab, ordersRefreshKey, refreshCustomerProfile]);

  useEffect(() => {
    if (tab !== "orders" || !customerToken) return undefined;
    let active = true;
    const session = customerSession.current.capture();
    setOrdersLoading(true);
    setOrdersError("");
    fetch(`${API_URL}/storefront/orders`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readError(response));
        return response.json();
      })
      .then((data) => {
        if (!active || !customerSession.current.isCurrent(session)) return;
        const list = Array.isArray(data) ? data : [];
        setCustomerOrders(list);
        // Keep an open order detail in step with the refreshed status (e.g. after paying or cancelling).
        setSelectedOrder((current) => current ? list.find((order) => order.id === current.id) ?? null : null);
      })
      .catch((error) => { if (active && customerSession.current.isCurrent(session)) setOrdersError(error.message || "Không thể tải lịch sử đơn hàng."); })
      .finally(() => { if (active && customerSession.current.isCurrent(session)) setOrdersLoading(false); });
    return () => { active = false; };
  }, [tab, customerToken, ordersRefreshKey]);

  const loginCustomer = async () => {
    if (pendingCheckoutRef.current?.owner === "guest") { setAccountError("Vui lòng hoàn tất yêu cầu mua không đăng nhập đang chờ trước khi đăng nhập."); return; }
    const username = loginUsername.trim();
    if (username.length < 3 || loginPassword.length < 6) {
      setAccountError("Vui lòng nhập số điện thoại/email và mật khẩu hợp lệ.");
      return;
    }

    let session = customerSession.current.begin();
    setAccountBusy(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: loginPassword }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json();
      if (!customerSession.current.isCurrent(session)) return;
      session = customerSession.current.begin(result.token);
      const saved = await customerSession.current.write(session, () => AsyncStorage.multiSet([
        [CUSTOMER_TOKEN_KEY, result.token],
        [CUSTOMER_KEY, JSON.stringify(result.customer)],
      ]));
      if (!saved) return;
      setCustomerToken(result.token);
      setCustomer(result.customer);
      setAccountName(result.customer.fullName || "");
      setAccountEmail(result.customer.email || "");
      setAccountAddress(result.customer.address || "");
      setCheckoutForm((form) => ({ ...form, fullName: result.customer.fullName || "", phone: result.customer.phone }));
      setAccountMessage("Đăng nhập thành công.");
      if (checkoutAfterLogin) { setCheckoutAfterLogin(false); setTab("cart"); setCheckoutOpen(true); }
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setAccountError(error.message || "Không thể đăng nhập.");
    } finally {
      if (customerSession.current.isCurrent(session)) setAccountBusy(false);
    }
  };

  const registerCustomer = async () => {
    if (pendingCheckoutRef.current?.owner === "guest") { setAccountError("Vui lòng hoàn tất yêu cầu mua không đăng nhập đang chờ trước khi đăng ký."); return; }
    const fullName = registerFullName.trim();
    const phone = normalizeVietnamesePhone(registerPhone);
    const email = registerEmail.trim();
    if (loginPassword.length < 6 || fullName.length < 2) {
      setAccountError("Vui lòng nhập họ tên và mật khẩu hợp lệ (ít nhất 6 ký tự).");
      return;
    }
    if (loginPassword !== registerPasswordConfirm) {
      // A filled-in mismatch is already shown under the confirm field; only report the empty case here.
      setAccountError(registerPasswordConfirm ? "" : "Vui lòng nhập lại mật khẩu để xác nhận.");
      return;
    }
    if (!/^0[35789]\d{8}$/.test(phone)) {
      setAccountError("Số điện thoại Việt Nam chưa đúng định dạng.");
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAccountError("Email chưa đúng định dạng.");
      return;
    }
    if (phoneAvailability?.phone === phone && phoneAvailability.available === false) {
      setAccountError("Số điện thoại này đã được đăng ký. Vui lòng đăng nhập hoặc dùng số khác.");
      return;
    }

    let session = customerSession.current.begin();
    setAccountBusy(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: phone, password: loginPassword, fullName, phone, email: email || null }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json();
      if (!customerSession.current.isCurrent(session)) return;
      session = customerSession.current.begin(result.token);
      const saved = await customerSession.current.write(session, () => AsyncStorage.multiSet([
        [CUSTOMER_TOKEN_KEY, result.token],
        [CUSTOMER_KEY, JSON.stringify(result.customer)],
      ]));
      if (!saved) return;
      setCustomerToken(result.token);
      setCustomer(result.customer);
      setAccountName(result.customer.fullName || "");
      setAccountEmail(result.customer.email || "");
      setAccountAddress(result.customer.address || "");
      setCheckoutForm((form) => ({ ...form, fullName: result.customer.fullName || "", phone: result.customer.phone || "" }));
      setLoginPassword("");
      setRegisterFullName("");
      setRegisterPhone("");
      setRegisterEmail("");
      setRegisterPasswordConfirm("");
      if (checkoutAfterLogin) { setCheckoutAfterLogin(false); setTab("cart"); setCheckoutOpen(true); }
      else setTab("home");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setAccountError(error.message || "Không thể tạo tài khoản.");
    } finally {
      if (customerSession.current.isCurrent(session)) setAccountBusy(false);
    }
  };

  const checkRegistrationPhone = async (value) => {
    const phone = normalizeVietnamesePhone(value);
    const sequence = ++phoneCheckSequence.current;
    if (!/^0[35789]\d{8}$/.test(phone)) {
      setPhoneAvailability(null);
      return;
    }
    setPhoneAvailability({ phone, checking: true });
    try {
      const response = await fetch(`${API_URL}/storefront/register/phone-availability?phone=${encodeURIComponent(phone)}`);
      if (!response.ok) throw new Error("phone check failed");
      const result = await response.json();
      if (sequence === phoneCheckSequence.current) setPhoneAvailability({ phone, available: result.available === true });
    } catch {
      if (sequence === phoneCheckSequence.current) setPhoneAvailability({ phone, error: true });
    }
  };

  const markAccountEdited = (setter) => (value) => {
    setter(value);
    // A prior success must not look like confirmation for edits made afterward.
    setAccountMessage("");
    setAccountError("");
  };

  // Coming back from the MoMo / bank page: reload the order list so the new payment status shows.
  useEffect(() => {
    const subscription = AppState.addEventListener?.("change", (state) => {
      if (state === "active" && tab === "orders") setOrdersRefreshKey((key) => key + 1);
    });
    return () => subscription?.remove?.();
  }, [tab]);

  useEffect(() => { setOrderActionMessage(""); }, [selectedOrder?.id]);

  const confirmDialog = (title, message) => new Promise((resolve) => {
    if (Platform.OS === "web") {
      resolve(typeof window !== "undefined" && window.confirm(`${title}\n${message}`));
      return;
    }
    Alert.alert(title, message, [
      { text: "Không", style: "cancel", onPress: () => resolve(false) },
      { text: "Đồng ý", style: "destructive", onPress: () => resolve(true) },
    ]);
  });

  const cancelCustomerOrder = async (order) => {
    const session = customerSession.current.capture();
    if (!(await confirmDialog("Hủy đơn hàng", `Bạn chắc chắn muốn hủy đơn ${order.orderNumber}?`))) return;
    if (!customerSession.current.isCurrent(session)) return;
    setOrderActionBusy(true);
    setOrderActionMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${customerToken}` },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error(await readError(response));
      if (!customerSession.current.isCurrent(session)) return;
      setOrdersRefreshKey((key) => key + 1);
      void loadStore(true); // stock went back to the shelf
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setOrderActionMessage(error.message || "Không thể hủy đơn hàng.");
    } finally {
      if (customerSession.current.isCurrent(session)) setOrderActionBusy(false);
    }
  };

  // Opens the MoMo page (a new attempt each time) or the bank-transfer page for an unpaid order.
  const payOrderOnline = async (order) => {
    const session = customerSession.current.capture();
    setOrderActionBusy(true);
    setOrderActionMessage("");
    try {
      const method = normalizePaymentMethod(order.paymentMethod);
      const response = method === "e_wallet"
        ? await fetch(`${API_URL}/storefront/orders/${order.id}/pay-momo`, { method: "POST", headers: { Authorization: `Bearer ${customerToken}` } })
        : await fetch(`${API_URL}/storefront/orders/${order.id}/payment-status`, { headers: { Authorization: `Bearer ${customerToken}` } });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json();
      if (!customerSession.current.isCurrent(session)) return;
      const url = method === "e_wallet" ? result.payUrl : result.bankSimulatorUrl;
      if (url) {
        await Linking.openURL(url);
      } else if (method === "card") {
        setOrderActionMessage(`Chuyển khoản ${money(result.totalAmount)} với nội dung EMART_${result.orderNumber}. Cửa hàng sẽ xác nhận khi nhận được tiền.`);
      } else {
        throw new Error("Chưa tạo được liên kết thanh toán. Vui lòng thử lại.");
      }
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setOrderActionMessage(error.message || "Không mở được trang thanh toán.");
    } finally {
      if (customerSession.current.isCurrent(session)) setOrderActionBusy(false);
    }
  };

  const changeCustomerPassword = async () => {
    if (passwordForm.current.length < 6 || passwordForm.next.length < 6) {
      setAccountError("Mật khẩu phải có ít nhất 6 ký tự.");
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setAccountError("Mật khẩu mới và xác nhận mật khẩu không khớp.");
      return;
    }
    if (passwordForm.next === passwordForm.current) {
      setAccountError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }
    const session = customerSession.current.capture();
    setAccountBusy(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const response = await fetch(`${API_URL}/me/change-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${customerToken}` },
        body: JSON.stringify({ currentPassword: passwordForm.current, newPassword: passwordForm.next, confirmNewPassword: passwordForm.confirm }),
      });
      if (!response.ok) throw new Error(await readError(response));
      if (!customerSession.current.isCurrent(session)) return;
      // The server revokes every existing session after a password change, so sign in again.
      setPasswordForm({ current: "", next: "", confirm: "" });
      const clearing = clearCustomerSession();
      const loggedOut = customerSession.current.capture();
      await clearing;
      if (customerSession.current.isCurrent(loggedOut)) setAccountMessage("Đổi mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setAccountError(error.message || "Không thể đổi mật khẩu.");
    } finally {
      if (customerSession.current.isCurrent(session)) setAccountBusy(false);
    }
  };

  const saveAccountName = async () => {
    const fullName = accountName.trim();
    if (fullName.length < 2) {
      setAccountError("Họ tên cần có ít nhất 2 ký tự.");
      return;
    }

    const session = customerSession.current.capture();
    setAccountBusy(true);
    setAccountError("");
    setAccountMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/account`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          fullName,
          email: accountEmail.trim() || null,
          address: accountAddress.trim() || null,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const profile = await response.json();
      const saved = await customerSession.current.write(session, () => AsyncStorage.setItem(CUSTOMER_KEY, JSON.stringify(profile)));
      if (!saved) return;
      setCustomer(profile);
      setAccountEmail(profile.email || "");
      setAccountAddress(profile.address || "");
      if (!pendingCheckoutRef.current) setCheckoutForm((form) => ({ ...form, fullName: profile.fullName }));
      setAccountMessage("Đã cập nhật thông tin tài khoản.");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setAccountError(error.message || "Không thể lưu thông tin tài khoản.");
    } finally {
      if (customerSession.current.isCurrent(session)) setAccountBusy(false);
    }
  };

  const saveDeliveryAddress = async () => {
    if (addressBusy) return;
    if (!accountReady) { setAddressMessage("Đang tải tài khoản, vui lòng thử lại sau."); return; }
    if (!customer || !customerToken) { setProfilePage(""); setAccountError("Vui lòng đăng nhập để quản lý địa chỉ."); return; }
    const session = customerSession.current.capture();
    const addressKey = `${ADDRESS_KEY}:${customer.id}`;
    if (!deliveryAddress.city.trim() || !deliveryAddress.ward.trim() || !deliveryAddress.street.trim()) {
      setAddressMessage("Vui lòng chọn tỉnh/thành phố, phường/xã và nhập số nhà, tên đường.");
      return;
    }
    const recipient = deliveryRecipient(customer);
    const address = { city: deliveryAddress.city.trim(), ward: deliveryAddress.ward.trim(), street: deliveryAddress.street.trim() };
    const fullAddress = [address.street, address.ward, address.city].join(", ");
    if (fullAddress.length > 500) { setAddressMessage("Địa chỉ không được vượt quá 500 ký tự."); return; }
    setAddressBusy(true);
    setAddressMessage("");
    try {
      if (customer || customerToken) {
        if (!customer || !customerToken) throw new Error("Vui lòng đăng nhập lại để cập nhật địa chỉ tài khoản.");
        const response = await fetch(`${API_URL}/storefront/account/address`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${customerToken}` },
          body: JSON.stringify({ address: fullAddress }),
        });
        if (!response.ok) throw new Error(await readError(response));
        const profile = await response.json();
        const saved = await customerSession.current.write(session, () => AsyncStorage.multiSet([
          [addressKey, JSON.stringify(address)],
          [CUSTOMER_KEY, JSON.stringify(profile)],
        ]));
        if (!saved) return;
        setCustomer(profile);
        setAccountAddress(profile.address || fullAddress);
      }
      setDeliveryAddress(address);
      setCheckoutAddress({ ...address });
      if (!pendingCheckoutRef.current) setCheckoutForm(form => ({ ...form, ...recipient }));
      setAddressMessage("Đã cập nhật địa chỉ tài khoản.");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setAddressMessage(error.message || "Không thể lưu địa chỉ. Vui lòng thử lại.");
    } finally {
      if (customerSession.current.isCurrent(session)) setAddressBusy(false);
    }
  };

  // keepCart: a session the server ended (locked/revoked) should not throw away what the customer had in the cart.
  const clearCustomerSession = async ({ keepCart = false } = {}) => {
    customerSession.current.begin();
    const customerAddressKey = customer?.id ? `${ADDRESS_KEY}:${customer.id}` : null;
    const sessionKeys = [CUSTOMER_TOKEN_KEY, CUSTOMER_KEY, ADDRESS_KEY, keepCart ? null : CART_KEY, customerAddressKey].filter(Boolean);
    setCustomer(null);
    setCustomerToken("");
    setAccountName("");
    setAccountEmail("");
    setAccountAddress("");
    setLoginUsername("");
    setLoginPassword("");
    setRegisterFullName("");
    setRegisterPhone("");
    setRegisterEmail("");
    setRegisterPasswordConfirm("");
    setAccountError("");
    setAccountMessage("");
    setDeliveryAddress({ city: "", ward: "", street: "", otherReceiver: false });
    setAddressMessage("");
    setProfilePage("");
    setRegisterMode(false);
    setCheckoutOpen(false);
    setCheckoutForm({ fullName: "", phone: "", note: "" });
    setCheckoutAddress(parseDeliveryAddress(""));
    pendingCheckoutRef.current = null;
    setPendingCheckout(null);
    if (!keepCart) {
      setCart([]);
      cartSnapshot.current = { cart: [], loaded: true };
    }
    setAppliedVoucher(null);
    setDraftVoucher(null);
    setUseRewardPoints(false);
    setCustomerOrders([]);
    setSelectedOrder(null);
    setInvoiceOrder(null);
    setCompletedOrder(null);
    setOrdersLoading(false);
    setOrdersError("");
    setOrderActionMessage("");
    setOrderActionBusy(false);
    setOrderError("");
    setOrderSubmitting(false);
    checkoutRequestLock.current = false;
    setOrderFilter("all");
    setVoucherOpen(false);
    setVoucherCode("");
    setVoucherSearch("");
    setVoucherList([]);
    setVoucherHistory([]);
    setCodeResult(null);
    setVoucherMessage("");
    setVoucherBusy(false);
    setVouchersLoading(false);
    setAccountBusy(false);
    setAddressBusy(false);
    setPasswordForm({ current: "", next: "", confirm: "" });
    setPhoneAvailability(null);
    phoneCheckSequence.current += 1;
    setPaymentMethod("cod");
    setAccountReady(true);
    let storageError = false;
    await customerSession.current.run(async () => {
      try {
        await AsyncStorage.multiRemove(sessionKeys);
      } catch {
        storageError = true;
        await Promise.all(sessionKeys.map((key) => AsyncStorage.removeItem(key).catch(() => {})));
      }
    });
    if (storageError) Alert.alert("Đăng xuất", "Đã thoát tài khoản trong ứng dụng nhưng thiết bị chưa xóa được phiên đã lưu.");
  };

  const logoutCustomer = () => {
    const title = "Đăng xuất";
    const message = "Bạn muốn đăng xuất khỏi tài khoản này?";
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(`${title}\n${message}`)) {
        clearCustomerSession();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: "Ở lại", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: clearCustomerSession },
    ]);
  };

  // Search index built once per catalogue refresh, not on every keystroke.
  const searchIndex = useMemo(
    () => products.map((product) => ({ product, text: normalizeSearch(`${product.productName} ${product.categoryName || ""}`) })),
    [products]
  );

  // Lọc và Sắp xếp danh sách sản phẩm
  const categoriesAllOff = allCategoriesOff(advancedFilters, categories);
  const hiddenCategories = hiddenCategoryCount(advancedFilters, categories);
  const visibleProducts = useMemo(() => {
    // Every category switched off means "show nothing", not "no category filter".
    if (categoriesAllOff) return [];
    const keyword = normalizeSearch(query);
    const range = PRICE_FILTERS.find((filter) => filter.id === priceFilter) || PRICE_FILTERS[0];
    let result = searchIndex
      .filter(({ product, text }) =>
        (!keyword || text.includes(keyword)) &&
        (categoryId === "all" || String(product.categoryId) === String(categoryId)) &&
        product.price >= range.min && product.price < range.max && matchesFilters(product, advancedFilters))
      .map(({ product }) => product);

    if (sortOption === "price_asc") {
      result = [...result].sort((a, b) => a.price - b.price);
    } else if (sortOption === "price_desc") {
      result = [...result].sort((a, b) => b.price - a.price);
    } else if (sortOption === "hot") {
      // Real sales from the last 30 days; ties keep the catalogue order.
      result = [...result].sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0));
    }
    return result;
  }, [searchIndex, query, categoryId, sortOption, priceFilter, advancedFilters, categoriesAllOff]);

  const visibleVoucherHistory = useMemo(() => voucherHistory.filter((item) => {
    return item.walletStatus === voucherHistoryTab;
  }), [voucherHistory, voucherHistoryTab]);

  const activeDrawerCategory = useMemo(() => (
    categories.find((category) => String(category.id) === String(selectedDrawerCatId))
  ), [categories, selectedDrawerCatId]);

  // Reuses the same accent-insensitive search index as the home list.
  const drawerProducts = useMemo(() => {
    const keyword = normalizeSearch(drawerSearchText);
    return searchIndex.filter(({ product, text }) => (
      (selectedDrawerCatId === "all" || String(product.categoryId) === String(selectedDrawerCatId))
      && (!keyword || text.includes(keyword))
    )).map(({ product }) => product);
  }, [searchIndex, selectedDrawerCatId, drawerSearchText]);

  const cartItemMap = useMemo(() => {
    const map = {};
    for (const item of cart) {
      map[item.id] = item.quantity;
    }
    return map;
  }, [cart]);

  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  useEffect(() => {
    if (!cartLoaded) return;
    const previousCount = previousCartCount.current;
    previousCartCount.current = itemCount;
    if (previousCount === null || itemCount <= previousCount) return;

    cartScale.stopAnimation();
    cartScale.setValue(1);
    const animation = Animated.sequence([
      Animated.timing(cartScale, { toValue: 1.2, duration: 130, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(cartScale, { toValue: 1, duration: 180, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== "web" }),
    ]);
    animation.start();
    return () => {
      animation.stop();
      cartScale.setValue(1);
    };
  }, [itemCount, cartLoaded, cartScale]);
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const productDiscount = cart.reduce((sum, item) => sum + productDiscountAmount(item) * item.quantity, 0);
  const originalSubtotal = subtotal + productDiscount;
  const eligibleVoucher = isMember ? appliedVoucher : null;
  const activeVoucher = pendingCheckout ? eligibleVoucher : repriceVoucher(eligibleVoucher, subtotal);
  const currentDraftVoucher = repriceVoucher(draftVoucher, subtotal);
  const voucherDiscount = activeVoucher?.discountAmount || 0;
  const afterVoucher = Math.max(0, subtotal - voucherDiscount);
  const maxPointsUsable = isMember ? Math.min(customer?.rewardPoints || 0, Math.floor(afterVoucher / 1000)) : 0;
  const pointsDiscount = pendingCheckout ? (pendingCheckout.payload.pointsUsed || 0) * 1000 : useRewardPoints ? maxPointsUsable * 1000 : 0;
  const payable = pendingCheckout?.payload.expectedTotal ?? Math.max(0, afterVoucher - pointsDiscount);

  useEffect(() => {
    if (!pendingCheckout && appliedVoucher && !repriceVoucher(appliedVoucher, subtotal)) {
      setAppliedVoucher(null);
      setDraftVoucher(null);
      setOrderError("Đã bỏ phiếu giảm giá vì giỏ hàng không còn đáp ứng điều kiện.");
    }
  }, [appliedVoucher, subtotal, pendingCheckout]);

  const openVouchers = async (context = "checkout") => {
    if (!isMember) return;
    if (context === "checkout" && pendingCheckout) return;
    if (context !== "checkout" && !requireAuthenticatedCustomer()) return;
    const session = customerSession.current.capture();
    setVoucherContext(context);
    setVoucherView("available");
    setDraftVoucher(activeVoucher);
    setVoucherOpen(true);
    setVoucherMessage("");
    setVouchersLoading(true);
    try {
      let wallet = [];
      if (isMember) {
        const walletResponse = await fetch(`${API_URL}/storefront/vouchers`, { headers: { Authorization: `Bearer ${customerToken}` } });
        if (!walletResponse.ok) throw new Error(await readError(walletResponse));
        wallet = await walletResponse.json();
      }
      let events = [];
      if (context === "checkout") {
        const response = await fetch(`${API_URL}/storefront/promotions`);
        if (!response.ok) throw new Error(await readError(response));
        events = (await response.json()).filter((promotion) => promotion.type === "event");
      }
      if (customerSession.current.isCurrent(session)) setVoucherList([...events, ...wallet.filter((promotion) => !["used", "expired"].includes(promotion.walletStatus))]);
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setVoucherMessage(error.message || "Không tải được phiếu mua hàng.");
    } finally {
      if (customerSession.current.isCurrent(session)) setVouchersLoading(false);
    }
  };

  const applyVoucher = async (code = voucherCode, eventPromotionId = null) => {
    if (!eventPromotionId && !isMember) { setVoucherMessage("Đăng nhập để sử dụng voucher."); return; }
    const session = customerSession.current.capture();
    const normalizedCode = code.trim();
    if (!eventPromotionId && !normalizedCode) { setVoucherMessage("Nhập mã voucher."); return; }
    if (eventPromotionId) {
      const promotion = voucherList.find((item) => item.id === eventPromotionId);
      const issue = promotion ? eventPromotionIssue(promotion, subtotal) : "Ưu đãi không còn khả dụng. Vui lòng mở lại danh sách.";
      if (issue) { setVoucherMessage(issue); return; }
    }
    setVoucherBusy(true);
    setVoucherMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/promotions/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(customerToken ? { Authorization: `Bearer ${customerToken}` } : {}) },
        body: JSON.stringify({ code: eventPromotionId ? "" : normalizedCode, eventPromotionId, orderAmount: subtotal }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.isValid) throw new Error(result.message || "Phiếu mua hàng không hợp lệ.");
      if (!customerSession.current.isCurrent(session)) return;
      setDraftVoucher({ code: eventPromotionId ? null : normalizedCode, eventPromotionId, discountAmount: result.discountAmount, promotion: result.promotion });
      if (!eventPromotionId) setVoucherCode(normalizedCode);
      setVoucherMessage("");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setVoucherMessage(error.message || "Không thể áp dụng phiếu mua hàng.");
    } finally {
      if (customerSession.current.isCurrent(session)) setVoucherBusy(false);
    }
  };

  const requireAuthenticatedCustomer = useCallback(() => {
    if (customer && customerToken) return true;
    setSelectedProduct(null);
    setCategoryModalOpen(false);
    setProfilePage("");
    setRegisterMode(false);
    setTab("profile");
    return false;
  }, [customer, customerToken]);

  const navigateToTab = (nextTab) => {
    if (nextTab === "home") setFlashSaleOpen(false);
    setTab(nextTab);
  };

  const openVoucherHistory = async () => {
    if (!customerToken) return;
    const session = customerSession.current.capture();
    setVoucherView("history");
    setVouchersLoading(true);
    setVoucherMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/promotions/history`, { headers: { Authorization: `Bearer ${customerToken}` } });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      if (customerSession.current.isCurrent(session)) setVoucherHistory(Array.isArray(data) ? data : []);
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setVoucherMessage(error.message || "Không tải được lịch sử voucher.");
    } finally {
      if (customerSession.current.isCurrent(session)) setVouchersLoading(false);
    }
  };

  // Voucher hunt page. Public vouchers are listed; an Only-code voucher appears only after its code is looked up.
  const openVoucherDiscovery = async (initialCode = "") => {
    if (!requireAuthenticatedCustomer()) return;
    const session = customerSession.current.capture();
    setVoucherContext("account");
    setVoucherView("discover");
    setVoucherOpen(true);
    setVoucherMessage("");
    setVoucherSearch(initialCode);
    setCodeResult(null);
    setVouchersLoading(true);
    try {
      const response = await fetch(`${API_URL}/storefront/vouchers/discover`, { headers: { Authorization: `Bearer ${customerToken}` } });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      if (customerSession.current.isCurrent(session)) setVoucherList(Array.isArray(data) ? data : []);
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setVoucherMessage(error.message || "Không tải được voucher.");
    } finally {
      if (customerSession.current.isCurrent(session)) setVouchersLoading(false);
    }
    if (customerSession.current.isCurrent(session) && initialCode.trim()) await lookupVoucherCode(initialCode);
  };

  // Asks the server for the voucher with exactly this code (works for Public and Only-code vouchers).
  // silent: tự tìm khi đang gõ — không bật trạng thái bận, không báo lỗi khi chưa khớp mã nào.
  const lookupVoucherCode = async (rawCode = voucherSearch, { silent = false } = {}) => {
    const session = customerSession.current.capture();
    const code = rawCode.trim().toUpperCase();
    if (!code) { if (!silent) setVoucherMessage("Nhập mã voucher để tìm."); return; }
    const isLatest = () => customerSession.current.isCurrent(session) && voucherSearchRef.current.trim().toUpperCase() === code;
    if (!silent) { setVoucherBusy(true); setVoucherMessage(""); }
    try {
      const response = await fetch(`${API_URL}/storefront/vouchers/lookup?code=${encodeURIComponent(code)}`, { headers: { Authorization: `Bearer ${customerToken}` } });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json();
      if (isLatest()) { setCodeResult(result); setVoucherMessage(""); }
    } catch (error) {
      if (!isLatest()) return;
      setCodeResult(null);
      if (!silent) setVoucherMessage(error.message || "Không tìm thấy mã voucher.");
    } finally {
      if (!silent && customerSession.current.isCurrent(session)) setVoucherBusy(false);
    }
  };

  // Tự hỏi server sau khi khách ngừng gõ 500ms, để mã Only-code hiện ra mà không cần bấm "Tìm".
  const voucherSearchRef = useRef(voucherSearch);
  voucherSearchRef.current = voucherSearch;
  useEffect(() => {
    const code = voucherSearch.trim();
    if (voucherView !== "discover" || !customerToken || code.length < 3) return;
    const timer = setTimeout(() => { void lookupVoucherCode(code, { silent: true }); }, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherSearch, voucherView, customerToken]);

  // Public list filtered locally by name or code while the customer types.
  const filteredDiscoverVouchers = useMemo(() => {
    const keyword = normalizeSearch(voucherSearch);
    if (!keyword) return voucherList;
    return voucherList.filter((voucher) => normalizeSearch(`${voucher.name || ""} ${voucher.voucherCode || ""}`).includes(keyword));
  }, [voucherList, voucherSearch]);

  const renderVoucherDiscoverCard = (voucher, viaCode) => {
    const isClaimableVoucher = voucher.type === "voucher";
    const blocked = voucher.isClaimed || !!voucher.claimIssue;
    const cannotClaim = !isClaimableVoucher || voucherBusy || blocked;
    // Only-code vouchers can be saved only with their code; Public ones by id.
    const save = () => viaCode || voucher.visibility === "only-code" ? claimVoucher(null, voucher.voucherCode) : claimVoucher(voucher.id);
    return <View key={`${viaCode ? "code" : "list"}-${voucher.id}`} style={styles.voucherDiscoverCard}>
      <View style={styles.voucherDiscoverBadge}>
        <Text style={styles.voucherDiscoverBadgeIcon}>★</Text>
        <Text style={styles.voucherDiscoverBadgeValue}>{voucher.discountType === "percent" ? `GIẢM ${voucher.value}%` : `GIẢM ${money(voucher.value)}`}</Text>
        <Text style={styles.voucherDiscoverBadgeBrand}>{isClaimableVoucher ? "VOUCHER" : voucher.type === "product" ? "SẢN PHẨM" : "SỰ KIỆN"}</Text>
      </View>
      <View style={styles.voucherDiscoverInfo}>
        <Text style={styles.voucherDiscoverName}>{voucher.name || `Giảm ${voucher.discountType === "percent" ? `${voucher.value}%` : money(voucher.value)}`}</Text>
        {voucher.maxDiscount ? <Text style={styles.voucherDiscoverDetail}>Giảm tối đa {money(voucher.maxDiscount)}</Text> : null}
        <Text style={styles.voucherDiscoverDetail}>{Number(voucher.minOrderAmount) > 0 ? `Đơn tối thiểu ${money(voucher.minOrderAmount)}` : "Áp dụng cho mọi đơn hàng"}</Text>
        {isClaimableVoucher ? <>
          <Pressable accessibilityRole="button" disabled={cannotClaim} onPress={save} style={[styles.voucherDiscoverSave, cannotClaim && styles.voucherDiscoverSaveDisabled]}>
            <Text style={[styles.voucherDiscoverSaveText, cannotClaim && styles.voucherDiscoverSaveTextDisabled]}>{voucher.isClaimed ? "Đã lưu" : voucher.claimIssue ? "Chưa thể lưu" : voucherBusy ? "Đang lưu..." : "Lưu mã"}</Text>
          </Pressable>
          {voucher.claimIssue && !voucher.isClaimed ? <Text style={styles.voucherUnavailableText}>{voucher.claimIssue}</Text> : null}
          <Text style={styles.voucherDiscoverConditions}>Mã: {voucher.voucherCode} · Mỗi khách 1 lần · Đã nhận {voucher.claimedCount || 0}/{voucher.claimLimit ?? "∞"}</Text>
          <Text style={styles.voucherDiscoverConditions}>Nhận đến {new Date(voucher.claimEndDate).toLocaleDateString("vi-VN")} · Dùng đến {new Date(voucher.endDate).toLocaleDateString("vi-VN")}</Text>
        </> : <Text style={styles.voucherDiscoverConditions}>Chọn ưu đãi này ở bước thanh toán khi đơn hàng đáp ứng điều kiện · Đến {new Date(voucher.endDate).toLocaleDateString("vi-VN")}</Text>}
      </View>
    </View>;
  };

  const claimVoucher = async (promotionId = null, codeOverride = null) => {
    if (voucherBusy || !requireAuthenticatedCustomer()) return;
    const session = customerSession.current.capture();
    const code = (codeOverride ?? voucherCode).trim().toUpperCase();
    if (!promotionId && !code) { setVoucherMessage("Nhập mã voucher để nhận."); return; }
    setVoucherBusy(true);
    setVoucherMessage("");
    try {
      const response = await fetch(`${API_URL}/storefront/vouchers/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${customerToken}` },
        body: JSON.stringify(promotionId ? { promotionId } : { code }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const received = await response.json();
      if (!customerSession.current.isCurrent(session)) return;
      const savedId = promotionId ?? received.id;
      const markSaved = (item) => item.id === savedId ? { ...item, isClaimed: true, claimIssue: "Bạn đã lưu mã này.", claimedCount: received.claimedCount } : item;
      setVoucherList((current) => current.map(markSaved));
      setCodeResult((current) => current ? markSaved(current) : current);
      if (!promotionId && voucherView !== "discover") { await openVouchers("account"); setVoucherCode(""); }
      if (customerSession.current.isCurrent(session)) setVoucherMessage("Đã lưu voucher vào kho của bạn.");
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setVoucherMessage(error.message || "Không thể nhận voucher.");
    } finally { if (customerSession.current.isCurrent(session)) setVoucherBusy(false); }
  };

  const flyProductToCart = useCallback((product, event) => {
    const x = event?.nativeEvent?.pageX;
    const y = event?.nativeEvent?.pageY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now();
    if (now - lastFlightTime.current < 200) return;
    lastFlightTime.current = now;
    const id = ++flightSequence.current;
    cartIconRef.current?.measureInWindow((targetX, targetY, width, height) => {
      if (id !== flightSequence.current) return;
      setCartFlight({ id, product, x, y, targetX: targetX + width / 2, targetY: targetY + height / 2 });
    });
  }, []);

  const addToCart = useCallback((product, event) => {
    if (pendingCheckout) return;
    if (loading || loadError) return;
    const available = stockLimit(products.find((item) => item.id === product.id));
    if (available === 0) { showToast(OUT_OF_STOCK_MESSAGE); return; }
    if ((cartSnapshot.current.cart.find((item) => item.id === product.id)?.quantity || 0) >= available) {
      showToast(`Chỉ còn ${available} sản phẩm trong kho, bạn đã chọn tối đa.`);
      return;
    }
    flyProductToCart(product, event);
    setCart((current) => {
      const found = current.find((item) => item.id === product.id);
      if (found && found.quantity >= available) return current;
      if (found) return current.map((item) => item.id === product.id ? {
        ...item,
        price: product.price,
        unitName: product.unitName,
        originalPrice: product.originalPrice,
        discountAmount: productDiscountAmount(product),
        quantity: item.quantity + 1,
      } : item);
      return [...current, {
        id: product.id,
        name: product.productName,
        price: product.price,
        unitName: product.unitName,
        originalPrice: product.originalPrice,
        discountAmount: productDiscountAmount(product),
        image: product.imageUrl,
        quantity: 1,
      }];
    });
  }, [pendingCheckout, loading, loadError, products, flyProductToCart]);

  const removeFromCart = useCallback((id) => {
    if (pendingCheckout) return;
    setCart((current) => current.filter((item) => item.id !== id));
  }, [pendingCheckout]);

  const changeQuantity = useCallback(async (id, amount) => {
    if (pendingCheckout) return;
    if (amount > 0 && (loading || loadError)) return;
    const available = stockLimit(products.find((product) => product.id === id));
    const line = cartSnapshot.current.cart.find((item) => item.id === id);
    if (amount > 0 && line && line.quantity >= available) {
      showToast(available === 0 ? OUT_OF_STOCK_MESSAGE : `Chỉ còn ${available} sản phẩm trong kho, bạn đã chọn tối đa.`);
      return;
    }
    // Going below 1 removes the product, so ask first instead of silently dropping it.
    if (amount < 0 && line && line.quantity + amount <= 0
      && !(await confirmDialog("Xóa sản phẩm", `Bỏ ${line.name || "sản phẩm này"} khỏi giỏ hàng?`))) return;
    setCart((current) => {
      const index = current.findIndex((item) => item.id === id);
      if (index < 0) return current;
      const item = current[index];
      const quantity = amount > 0 ? Math.min(item.quantity + amount, available) : item.quantity + amount;
      if (quantity === item.quantity) return current;
      if (quantity <= 0) return current.filter((entry) => entry.id !== id);
      const next = [...current];
      next[index] = { ...item, quantity };
      return next;
    });
  }, [pendingCheckout, loading, loadError, products]);

  const setProductQuantity = useCallback((id, quantity) => {
    if (pendingCheckout) return;
    if (loading || loadError) return;
    if (!Number.isSafeInteger(quantity) || quantity < 1) return;
    const available = Math.min(1000, stockLimit(products.find((product) => product.id === id)));
    if (available < 1) { showToast(OUT_OF_STOCK_MESSAGE); return; }
    if (quantity > available) showToast(`Chỉ còn ${available} sản phẩm trong kho, số lượng đã được điều chỉnh về ${available}.`);
    setCart((current) => {
      const index = current.findIndex((item) => item.id === id);
      const nextQuantity = Math.min(quantity, available);
      if (index < 0 || current[index].quantity === nextQuantity) return current;
      const next = [...current];
      next[index] = { ...current[index], quantity: nextQuantity };
      return next;
    });
  }, [pendingCheckout, loading, loadError, products]);

  const getCartQuantity = (productId) => cart.find((item) => item.id === productId)?.quantity || 0;

  const renderProductDetails = () => selectedProduct && (
    <ProductDetails
      key={selectedProduct.id}
      product={products.find((product) => product.id === selectedProduct.id) || { ...selectedProduct, stockQuantity: 0 }}
      products={products}
      onOpen={openProduct}
      descriptionStatus={descriptionStatus?.id === selectedProduct.id ? descriptionStatus : null}
      quantity={getCartQuantity(selectedProduct.id)}
      getCartQuantity={getCartQuantity}
      onClose={() => setSelectedProduct(null)}
      onAdd={addToCart}
      onQuantityChange={changeQuantity}
      onQuantitySet={setProductQuantity}
      flight={cartFlight}
      onFlightComplete={finishCartFlight}
      onViewCart={() => {
        setSelectedProduct(null);
        setCategoryModalOpen(false);
        navigateToTab("cart");
      }}
    />
  );

  const submitOrder = async () => {
    if (!accountReady || (!isMember && !guestCheckoutSelected) || (!pendingCheckout && (loading || loadError))) return;
    const session = customerSession.current.capture();
    const address = pendingCheckout?.payload.address || formatSelectedDeliveryAddress(administrativeUnits.provinces, checkoutAddress);
    const formToValidate = pendingCheckout?.payload || { ...checkoutForm, address };
    if (!formToValidate.fullName?.trim() || !formToValidate.phone?.trim()) {
      setOrderError("Nhập họ tên và số điện thoại.");
      return;
    }
    if (!formToValidate.address?.trim()) {
      setOrderError("Vui lòng chọn tỉnh/thành phố, phường/xã và nhập số nhà, tên đường.");
      return;
    }
    if (formToValidate.address.length > 500) {
      setOrderError("Địa chỉ không được vượt quá 500 ký tự.");
      return;
    }
    if (!/^(0|\+84)[35789]\d{8}$/.test(formToValidate.phone.trim())) {
      setOrderError("Số điện thoại Việt Nam chưa đúng định dạng.");
      return;
    }
    if (!(pendingCheckout?.cart?.length || cart.length) || checkoutRequestLock.current) return;
    checkoutRequestLock.current = true;
    setOrderSubmitting(true);
    setOrderError("");
    try {
      const storageKey = checkoutStorageKey(checkoutOwner);
      const pending = await preparePendingCheckout(AsyncStorage, checkoutOwner, async () => {
        let guestToken;
        if (!isMember) {
          const guestResponse = await fetch(`${API_URL}/storefront/guest/session`, { method: "POST" });
          if (!guestResponse.ok) throw new Error(await readError(guestResponse));
          guestToken = (await guestResponse.json()).token;
        }
        return {
          owner: checkoutOwner,
          cart,
          voucher: activeVoucher,
          payload: {
            ...(guestToken ? { guestToken } : {}),
            ...checkoutForm,
            address,
            fullName: checkoutForm.fullName.trim(),
            phone: checkoutForm.phone.trim(),
            requestId: createCheckoutRequestId(),
            expectedTotal: payable,
            paymentMethod,
            pointsUsed: isMember && useRewardPoints ? maxPointsUsable : 0,
            items: cart.map((item) => ({ productId: item.id, quantity: item.quantity })),
            promotionCode: isMember ? activeVoucher?.code || null : null,
            eventPromotionId: isMember ? activeVoucher?.eventPromotionId || null : null,
          },
        };
      });
      if (!customerSession.current.isCurrent(session)) return;
      setPendingCheckout(pending);
      const response = await fetch(`${API_URL}/storefront/${isMember ? "orders" : "guest/orders"}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(isMember ? { Authorization: `Bearer ${customerToken}` } : {}),
        },
        body: JSON.stringify(pending.payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!customerSession.current.isCurrent(session)) return;
      if (!response.ok) {
        if (checkoutDefinitelyRejected(response.status, result)) {
          await AsyncStorage.removeItem(storageKey);
          if (!customerSession.current.isCurrent(session)) return;
          setPendingCheckout(null);
        }
        throw new Error(result.message || result.title || "Chưa xác định được kết quả đặt hàng. Hãy thử lại yêu cầu đã lưu.");
      }
      await AsyncStorage.removeItem(storageKey);
      if (!customerSession.current.isCurrent(session)) return;
      setPendingCheckout(null);
      setCompletedOrder({
        ...result,
        isGuest: !isMember,
        paymentMethod: result.paymentMethod || pending.payload.paymentMethod,
        pointsDiscount: (result.pointsUsed ?? pending.payload.pointsUsed) * 1000,
        vietQrUrl: result.vietQrUrl || null,
      });
      if (isMember) {
        const submittedAddress = (pending.payload.address || "").trim();
        const currentSavedAddress = (customer?.address || "").trim();
        const shouldSaveAddress = Boolean(submittedAddress) && submittedAddress !== currentSavedAddress;
        const parsedSubmittedAddress = parseDeliveryAddress(submittedAddress);
        const accountPromise = shouldSaveAddress
          ? fetch(`${API_URL}/storefront/account/address`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${customerToken}` },
            body: JSON.stringify({ address: submittedAddress }),
          }).then(async (addrResponse) => {
            if (addrResponse.ok) return { profile: await addrResponse.json(), addressSaved: true };
            const fallback = await fetch(`${API_URL}/storefront/account`, { headers: { Authorization: `Bearer ${customerToken}` } });
            return { profile: fallback.ok ? await fallback.json() : null, addressSaved: false };
          })
          : fetch(`${API_URL}/storefront/account`, { headers: { Authorization: `Bearer ${customerToken}` } })
            .then(async (accountResponse) => ({ profile: accountResponse.ok ? await accountResponse.json() : null, addressSaved: false }));

        void accountPromise
          .then(async ({ profile, addressSaved }) => {
            if (!profile || !customerSession.current.isCurrent(session)) return;
            setCustomer(profile);
            if (addressSaved) {
              setAccountAddress(profile.address || submittedAddress);
              setDeliveryAddress(parsedSubmittedAddress);
              await customerSession.current.write(session, () => AsyncStorage.multiSet([
                [`${ADDRESS_KEY}:${customer.id}`, JSON.stringify(parsedSubmittedAddress)],
                [CUSTOMER_KEY, JSON.stringify(profile)],
              ]));
            }
          })
          .catch(() => {});
      }
      const placedOrder = {
        ...result,
        paymentMethod: result.paymentMethod || pending.payload.paymentMethod,
        recipientName: result.recipientName || pending.payload.fullName,
        recipientPhone: result.recipientPhone || pending.payload.phone,
        shippingAddress: result.shippingAddress || pending.payload.address,
        note: result.note ?? (pending.payload.note?.trim() || null),
        paymentStatus: result.paymentStatus || "pending",
        orderType: "mobile",
        items: pending.cart.map((item) => ({
          productId: item.id,
          productName: item.name,
          imageUrl: item.image,
          quantity: item.quantity,
          unitPrice: item.price,
          totalPrice: item.price * item.quantity,
        })),
      };
      if (isMember) setCustomerOrders((current) => [placedOrder, ...current.filter((order) => order.id !== placedOrder.id)]);
      setCart([]);
      setAppliedVoucher(null);
      setDraftVoucher(null);
      void loadStore(true);
      setUseRewardPoints(false);
    } catch (error) {
      if (customerSession.current.isCurrent(session)) setOrderError(error.message || "Không thể gửi đơn hàng. Kiểm tra kết nối rồi thử lại.");
    } finally {
      if (customerSession.current.isCurrent(session)) {
        checkoutRequestLock.current = false;
        setOrderSubmitting(false);
      }
    }
  };

  useEffect(() => {
    if (!checkoutOpen || !completedOrder || completedOrder.paymentStatus === "paid") return;
    const controller = new AbortController();
    const session = customerSession.current.capture();
    const orderId = completedOrder.id;
    const headers = completedOrder.isGuest
      ? { "X-Guest-Order-Token": completedOrder.guestAccessToken }
      : { Authorization: `Bearer ${customerToken}` };
    let running = false;
    const refresh = async () => {
      if (running || AppState.currentState !== "active") return;
      running = true;
      try {
        const response = await fetch(`${API_URL}/storefront/${completedOrder.isGuest ? "guest/orders" : "orders"}/${orderId}/payment-status`, { headers, signal: controller.signal });
        if (!response.ok) return;
        const status = await response.json();
        if (!controller.signal.aborted && customerSession.current.isCurrent(session))
          setCompletedOrder((current) => current?.id === orderId ? { ...current, ...status } : current);
      } catch { /* The saved confirmation remains visible during transient connection failures. */ }
      finally { running = false; }
    };
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [checkoutOpen, completedOrder?.id, completedOrder?.isGuest, completedOrder?.guestAccessToken, completedOrder?.paymentStatus, customerToken]);

  const flashSaleEndTimes = useMemo(() => flashSaleProducts
    .map((product) => product.promotionEndsAt ? new Date(product.promotionEndsAt).getTime() : 0), [flashSaleProducts]);

  // Dynamic responsive card styles
  const cardWidthStyle = useMemo(() => {
    if (isWide) return { width: "18.8%" };
    if (isDesktop) return { width: "23.5%" };
    return { width: "48.5%" }; // 2 cột trên điện thoại
  }, [isDesktop, isWide]);

  const selectHomeCategory = useCallback((id) => {
    setCategoryId(String(id));
    homeListRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);

  const renderHomeProduct = useCallback(({ item: product }) => (
    <ProductCard
      product={product}
      cartQty={cartItemMap[product.id] || 0}
      onAdd={addToCart}
      onQuantityChange={changeQuantity}
      onQuantitySet={setProductQuantity}
      onOpen={openProduct}
      cardWidthStyle={cardWidthStyle}
    />
  ), [cartItemMap, addToCart, changeQuantity, setProductQuantity, cardWidthStyle, openProduct]);

  const hasSearchFilters = !!query.trim() || categoryId !== "all" || priceFilter !== "all" || JSON.stringify(advancedFilters) !== JSON.stringify(emptyFilters());

  const renderHome = () => (
    <FlatList
      ref={homeListRef}
      key={isWide ? "wide" : isDesktop ? "desktop" : "mobile"}
      data={(loading || loadError) && !products.length ? [] : visibleProducts}
      keyExtractor={(product) => String(product.id)}
      renderItem={renderHomeProduct}
      numColumns={isWide ? 5 : isDesktop ? 4 : 2}
      initialNumToRender={8}
      maxToRenderPerBatch={6}
      updateCellsBatchingPeriod={32}
      windowSize={5}
      extraData={cartItemMap}
      contentContainerStyle={[styles.scrollContent, styles.responsiveContainer]}
      columnWrapperStyle={styles.homeProductRow}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      ListHeaderComponent={<>
        {/* 1. HERO BANNER BÁCH HÓA XANH */}
        <HeroBanner onOpenOffers={() => openVouchers()} />

        {!hasSearchFilters && !!flashSaleProducts.length && <View style={styles.flashHomeSection}>
          <View style={styles.flashHomeHeading}>
            <View>
              <Text style={styles.flashHomeTitle}>FLASH SALE</Text>
              <View style={styles.flashCountdownRow}>
                <Text style={styles.flashEndingText}>Kết thúc sau</Text>
                <FlashCountdown endTimes={flashSaleEndTimes} />
              </View>
            </View>
            <Pressable onPress={() => setFlashSaleOpen(true)} style={styles.flashShopAllButton}>
              <Text style={styles.flashShopAllText}>XEM TẤT CẢ</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.flashProductRow}>
            {flashSaleProducts.slice(0, 8).map((product) => <Pressable key={product.id} onPress={() => openProduct(product)} style={styles.flashProductCard}>
              <View style={styles.flashProductImageBox}><ProductImage imagePath={product.imageUrl} productId={product.id} categoryName={product.categoryName} style={styles.productImage} /></View>
              <Text style={styles.flashProductName} numberOfLines={2}>{product.productName}</Text>
              <Text style={styles.flashProductPrice}>{money(product.price)}</Text>
              <View style={styles.flashOldPriceRow}>
                <Text style={styles.flashOriginalPrice}>{money(product.originalPrice)}</Text>
                <Text style={styles.flashDiscountBadge}>-{Math.round(product.discountPercent || 0)}%</Text>
              </View>
            </Pressable>)}
          </ScrollView>
        </View>}

        {/* 2. DẢI CAM KẾT VÀNG SIÊU THỊ */}
  

        <View style={styles.filterToolbar}>
          <Pressable accessibilityRole="button" onPress={() => setFiltersOpen(true)} style={[styles.sortPill, { borderColor: BHX_GREEN, borderWidth: 1 }]}><Text style={{ color: BHX_GREEN, fontWeight: "700" }}>☷ Tùy chọn tìm kiếm</Text></Pressable>
          <View style={styles.filterLeft}>
            <Text style={styles.filterResultCount} numberOfLines={1}>
              {hasSearchFilters ? `${visibleProducts.length} sản phẩm phù hợp` : "Tất cả sản phẩm"}
            </Text>
            {hiddenCategories > 0 && <Pressable accessibilityRole="button" accessibilityLabel={`Đang ẩn ${hiddenCategories} danh mục. Bật tất cả danh mục`} onPress={() => { setAdvancedFilters((current) => enableAllCategories(current)); homeListRef.current?.scrollToOffset({ offset: 0, animated: false }); }}>
              <Text style={styles.hiddenCategoryText} numberOfLines={1}>Đang ẩn {hiddenCategories} danh mục · Bật tất cả</Text>
            </Pressable>}
          </View>

          {/* Các nút sắp xếp chuẩn siêu thị */}
          <View style={styles.sortPillsRow}>
            <Pressable
              onPress={() => setSortOption("default")}
              style={[styles.sortPill, sortOption === "default" && styles.sortPillActive]}
            >
              <Text style={[styles.sortPillText, sortOption === "default" && styles.sortPillTextActive]}>Phổ biến</Text>
            </Pressable>
            <Pressable
              onPress={() => setSortOption("hot")}
              style={[styles.sortPill, sortOption === "hot" && styles.sortPillActive]}
            >
              <Text style={[styles.sortPillText, sortOption === "hot" && styles.sortPillTextActive]}>Bán chạy</Text>
            </Pressable>
            <Pressable
              onPress={() => setSortOption(sortOption === "price_asc" ? "price_desc" : "price_asc")}
              style={[styles.sortPill, (sortOption === "price_asc" || sortOption === "price_desc") && styles.sortPillActive]}
            >
              <IconSort size={11} color={sortOption.startsWith("price") ? "#ffffff" : TEXT_MUTED} />
              <Text style={[styles.sortPillText, (sortOption === "price_asc" || sortOption === "price_desc") && styles.sortPillTextActive]}>
                {sortOption === "price_desc" ? "Giá giảm" : "Giá tăng"}
              </Text>
            </Pressable>
          </View>
        </View>

      </>}
      ListEmptyComponent={loading ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="large" color={BHX_GREEN} />
            <Text style={styles.stateText}>Đang cập nhật thực phẩm tươi ngon...</Text>
          </View>
        ) : loadError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>Chưa kết nối được cửa hàng</Text>
            <Text style={styles.errorText}>{loadError}</Text>
            <Text style={styles.apiHint}>API: {API_URL}</Text>
            <AppButton title="Thử kết nối lại" onPress={() => loadStore()} />
          </View>
        ) : categoriesAllOff ? (
          <View style={styles.emptyState}>
            <IconCart size={50} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Bạn đã tắt tất cả danh mục</Text>
            <Text style={styles.stateText}>Mở "Tùy chọn tìm kiếm" và nhấn vào danh mục muốn xem để bật lại, hoặc bật tất cả.</Text>
            <AppButton title="Bật tất cả danh mục" onPress={() => { setAdvancedFilters((current) => enableAllCategories(current)); homeListRef.current?.scrollToOffset({ offset: 0, animated: false }); }} style={styles.emptyCta} />
          </View>
        ) : (
          <View style={styles.emptyState}>
            <IconCart size={50} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Chưa có sản phẩm phù hợp</Text>
            <Text style={styles.stateText}>Hãy chọn ngành hàng khác hoặc bấm xem tất cả.</Text>
            <AppButton title="Xem tất cả sản phẩm" onPress={() => { setQuery(""); setPriceFilter("all"); setAdvancedFilters(emptyFilters()); selectHomeCategory("all"); }} style={styles.emptyCta} />
          </View>
        )}
      ListFooterComponent={<View style={styles.loadMoreFooter}>
        {productsHasMore && <AppButton title={productsLoadingMore ? "Đang tải thêm..." : "Load more"} disabled={productsLoadingMore} onPress={() => loadStore(false, productPage + 1, true)} style={styles.loadMoreButton} />}
      </View>}
    />
  );

  const renderFlashSale = () => (
    <FlatList
      key={`flash-${isWide ? "wide" : isDesktop ? "desktop" : "mobile"}`}
      data={flashSaleProducts}
      keyExtractor={(product) => `flash-${product.id}`}
      renderItem={renderHomeProduct}
      numColumns={isWide ? 5 : isDesktop ? 4 : 2}
      contentContainerStyle={[styles.scrollContent, styles.responsiveContainer]}
      columnWrapperStyle={styles.homeProductRow}
      ListHeaderComponent={<View style={styles.flashPageHeader}>
        <Pressable onPress={() => setFlashSaleOpen(false)} style={styles.flashBackButton}><Text style={styles.flashBackText}>‹</Text></Pressable>
        <View style={{ flex: 1 }}><Text style={styles.flashPageTitle}>Flash Sale</Text><Text style={styles.flashPageSubtitle}>Giá sốc trong thời gian có hạn</Text></View>
        <View style={styles.flashCountdownRow}><FlashCountdown endTimes={flashSaleEndTimes} keyPrefix="page-" /></View>
      </View>}
      ListEmptyComponent={flashSaleLoading ? <View style={styles.centerState}><ActivityIndicator color={BHX_GREEN} /><Text style={styles.stateText}>Đang tải Flash Sale...</Text></View> : <View style={styles.emptyState}><Text style={styles.emptyTitle}>Hiện chưa có sản phẩm Flash Sale</Text></View>}
      ListFooterComponent={<View style={styles.loadMoreFooter}>{flashSaleHasMore && <AppButton title={flashSaleLoading ? "Đang tải thêm..." : "Load more"} disabled={flashSaleLoading} onPress={() => loadFlashSale(flashSalePage + 1, true)} style={styles.loadMoreButton} />}</View>}
    />
  );

  const renderGuestRestrictedState = () => (
    <View style={styles.guestRestrictedState}>
      <View style={styles.guestRestrictedIllustration}>
        <IconReceipt size={70} color={BHX_GREEN} />
      </View>
      <Text style={styles.guestRestrictedTitle}>Đăng nhập / đăng ký để xem đơn hàng</Text>
      <View style={styles.guestRestrictedActions}>
        <AppButton
          title="Đăng nhập / Đăng ký"
          onPress={() => {
            setProfilePage("");
            setRegisterMode(false);
            setTab("profile");
          }}
          style={styles.guestRestrictedButton}
        />
        <AppButton
          title="Trở về trang chủ"
          secondary
          onPress={() => setTab("home")}
          style={[styles.guestRestrictedButton, styles.guestRestrictedHomeButton]}
        />
      </View>
    </View>
  );

  const renderCart = () => (
    <ScrollView contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
      <View style={styles.responsiveContainer}>
        <Text style={styles.pageTitle}>{cart.length} mặt hàng trong giỏ{itemCount > cart.length ? ` (${itemCount} sản phẩm)` : ""}</Text>

        {!cart.length ? (
          <View style={styles.emptyState}>
            <IconCart size={54} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Giỏ hàng đang trống</Text>
            <Text style={styles.stateText}>Hàng ngàn thực phẩm tươi ngon đang chờ bạn!</Text>
            <AppButton title="Đi chợ ngay" onPress={() => setTab("home")} style={styles.emptyCta} />
          </View>
        ) : (
          <View style={isDesktop ? styles.cartDesktopLayout : null}>
            <View style={isDesktop ? styles.cartItemListCol : null}>
              {cart.map((item) => {
                const pricedItem = { ...item, unitName: products.find((product) => product.id === item.id)?.unitName || item.unitName };
                const hasDiscount = Number(item.originalPrice) > Number(item.price);
                return (
                <View key={item.id} style={styles.cartRow}>
                  <View style={styles.cartThumb}>
                    <ProductImage imagePath={item.image} productId={item.id} style={styles.cartImage} />
                  </View>
                  <View style={styles.cartInfo}>
                    <Text style={styles.cartName} numberOfLines={2}>{item.name}</Text>
                    <View style={styles.cartPriceRow}>
                      <Text accessibilityLabel={`${hasDiscount ? "Giá sau giảm" : "Đơn giá"} ${productPriceLabel(pricedItem)}`} style={styles.cartPrice}>{productPriceLabel(pricedItem)}</Text>
                      {hasDiscount && <Text accessibilityLabel={`Giá gốc ${productPriceLabel(pricedItem, item.originalPrice)}`} style={styles.cartOriginalPrice}>{productPriceLabel(pricedItem, item.originalPrice)}</Text>}
                    </View>
                    <View style={styles.cartStepperRow}>
                      <Pressable onPress={() => changeQuantity(item.id, -1)} style={styles.cartStepperBtn}>
                        <IconMinus size={12} color="#334155" />
                      </Pressable>
                      <QuantityInput quantity={item.quantity} onCommit={(value) => setProductQuantity(item.id, value)} style={styles.cartStepperQty} />
                      <Pressable onPress={() => changeQuantity(item.id, 1)} disabled={loading || !!loadError} style={[styles.cartStepperBtn, styles.cartStepperBtnPlus, (loading || !!loadError || item.quantity >= stockLimit(products.find((product) => product.id === item.id))) && styles.buttonDisabled]}>
                        <IconPlus size={12} color="#ffffff" />
                      </Pressable>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Xóa ${item.name} khỏi giỏ hàng`}
                    onPress={() => removeFromCart(item.id)}
                    disabled={!!pendingCheckout}
                    hitSlop={10}
                    style={({ pressed }) => [styles.cartRemoveButton, pressed && styles.cartRemoveButtonPressed, !!pendingCheckout && styles.buttonDisabled]}
                  >
                    <IconClose size={12} color={BHX_RED} />
                  </Pressable>
                </View>
                );
              })}
            </View>

            <View style={[styles.summaryCard, isDesktop ? styles.cartSummaryCol : null]}>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>Tiền hàng</Text>
                <Text style={styles.summaryValue}>{money(subtotal)}</Text>
              </View>
              {isMember && <Pressable disabled={Boolean(pendingCheckout)} style={styles.voucherRow} onPress={() => openVouchers()}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <IconStar size={16} color={BHX_ORANGE} />
                  <Text style={styles.voucherLabel}>Phiếu giảm giá (Voucher)</Text>
                </View>
                <Text style={styles.voucherAction}>
                  {activeVoucher ? `-${money(activeVoucher.discountAmount)} · Đổi` : "Chọn mã  ›"}
                </Text>
              </Pressable>}
              {isMember && activeVoucher && (
                <Pressable disabled={Boolean(pendingCheckout)} onPress={() => setAppliedVoucher(null)}>
                  <Text style={styles.voucherRemove}>✕ Bỏ phiếu mua hàng</Text>
                </Pressable>
              )}

              <View style={styles.summaryTotal}>
                <Text style={styles.summaryTotalLabel}>Tổng thanh toán</Text>
                <Text style={styles.summaryTotalValue}>{money(payable)}</Text>
              </View>

              {orderError ? <Text style={styles.orderError}>{orderError}</Text> : null}
              {!isMember && <Text style={styles.stateText}>Đăng nhập để sử dụng voucher và điểm thưởng.</Text>}
              <AppButton title="Tiến hành đặt hàng  →" disabled={!accountReady || (!pendingCheckout && (loading || !!loadError))}
                onPress={() => { setGuestCheckoutSelected(Boolean(pendingCheckout?.owner === "guest")); setOrderError(""); setCompletedOrder(null); setCheckoutOpen(true); }} />
              <AppButton
                title="Xóa hết giỏ hàng"
                secondary
                disabled={Boolean(pendingCheckout)}
                onPress={async () => {
                  // Alert.alert buttons do nothing on Expo web, so use the cross-platform confirm.
                  if (await confirmDialog("Xóa giỏ hàng", "Bạn có chắc muốn xóa tất cả sản phẩm khỏi giỏ?")) {
                    setCart([]);
                    setAppliedVoucher(null);
                  }
                }}
              />
            </View>
          </View>
        )}
      </View>
    </ScrollView>
  );

  const handlePrintCustomerInvoice = async (order) => {
    if (Platform.OS !== "web") {
      Alert.alert("In hóa đơn", "Tính năng in hóa đơn hiện khả dụng trên bản web.");
      return;
    }
    const printWindow = window.open("", "_blank", "width=800,height=900");
    if (!printWindow) {
      window.alert("Trình duyệt đã chặn cửa sổ in. Hãy cho phép cửa sổ bật lên rồi thử lại.");
      return;
    }
    setPrintingInvoiceOrderId(order.id);
    try {
      const response = await fetch(`${API_URL}/storefront/orders/${order.id}/invoice`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      if (!response.ok) throw new Error(await readError(response));
      const invoice = await response.json();
      printCustomerInvoice(invoice, printWindow);
    } catch (error) {
      printWindow.close();
      window.alert(error.message || "Không tải được hóa đơn.");
    } finally {
      setPrintingInvoiceOrderId(null);
    }
  };

  const orderStatusLabel = (status) => ({
    pending: "Chờ xác nhận",
    processing: "Đang giao",
    completed: "Hoàn thành",
    cancelled: "Đã hủy",
    canceled: "Đã hủy",
  }[String(status || "").toLowerCase()] || status || "Đang xử lý");

  const orderStatusColor = (status) => ({
    pending: BHX_ORANGE,
    processing: "#1d4ed8",
    completed: BHX_GREEN,
    cancelled: BHX_RED,
    canceled: BHX_RED,
  }[String(status || "").toLowerCase()] || TEXT_MUTED);

  const visibleOrders = customerOrders.filter((order) => {
    const status = String(order.status || "").toLowerCase();
    if (orderFilter === "store") return order.orderType === "pos";
    if (orderFilter === "pending") return status === "pending";
    if (orderFilter === "shipping") return status === "processing";
    if (orderFilter === "completed") return status === "completed";
    if (orderFilter === "cancelled") return status === "cancelled" || status === "canceled";
    return true;
  });

  const renderOrders = () => {
    if (!customer || !customerToken) return renderGuestRestrictedState();

    if (selectedOrder) {
      const orderItems = selectedOrder.items || [];
      const purchasedAt = selectedOrder.createdAt
        ? new Date(selectedOrder.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })
        : "";
      const paidAmount = String(selectedOrder.paymentStatus || "").toLowerCase() === "paid"
        ? selectedOrder.totalAmount
        : 0;
      const orderStatus = String(selectedOrder.status || "").toLowerCase();
      const paymentMethod = normalizePaymentMethod(selectedOrder.paymentMethod);
      const isPrepaid = paymentMethod === "e_wallet" || paymentMethod === "card";
      const unpaid = String(selectedOrder.paymentStatus || "").toLowerCase() !== "paid";
      const awaitingOnlinePayment = selectedOrder.orderType !== "pos" && isPrepaid && unpaid && (orderStatus === "pending" || orderStatus === "processing");
      // Customers may cancel only before the store confirms and before any money is taken.
      const canCancel = selectedOrder.orderType !== "pos" && orderStatus === "pending" && (unpaid || !selectedOrder.totalAmount);

      return (
        <View style={styles.ordersScreen}>
          <View style={styles.orderDetailHeading}>
            <Pressable onPress={() => setSelectedOrder(null)} style={styles.orderBack}>
              <Text style={styles.orderBackText}>‹</Text>
            </Pressable>
            <Text style={styles.orderDetailTitle} numberOfLines={1}>Đơn hàng #{selectedOrder.orderNumber}</Text>
          </View>
          <ScrollView contentContainerStyle={styles.orderDetailContent} showsVerticalScrollIndicator={false}>
            <View style={styles.responsiveContainer}>
              <View style={styles.orderInfoCard}>
                <View style={styles.orderInfoTop}>
                  <Text style={styles.orderInfoLabel}>Thông tin đơn hàng</Text>
                  <Text style={styles.orderInfoDate}>{purchasedAt}</Text>
                </View>
                {!!selectedOrder.note && <Text style={styles.orderStatusText}>Ghi chú: {selectedOrder.note}</Text>}
                <Text style={styles.orderStatusText}>Trạng thái: <Text style={{ color: orderStatusColor(selectedOrder.status) }}>{orderStatusLabel(selectedOrder.status)}</Text></Text>
              </View>

              {selectedOrder.orderType !== "pos" && (selectedOrder.recipientName || selectedOrder.recipientPhone || selectedOrder.shippingAddress) && (
                <View style={styles.orderInfoCard}>
                  <Text style={styles.orderInfoLabel}>Thông tin nhận hàng</Text>
                  {!!selectedOrder.recipientName && <Text style={styles.orderRecipientText}>Người nhận: {selectedOrder.recipientName}</Text>}
                  {!!selectedOrder.recipientPhone && <Text style={styles.orderRecipientText}>Số điện thoại: {selectedOrder.recipientPhone}</Text>}
                  {!!selectedOrder.shippingAddress && <Text style={styles.orderRecipientText}>Địa chỉ: {selectedOrder.shippingAddress}</Text>}
                </View>
              )}

              <View style={styles.orderItemsCard}>
                {orderItems.map((item, index) => (
                  <View key={`${item.productId}-${index}`} style={styles.orderItemRow}>
                    <View style={styles.orderItemImageBox}>
                      <ProductImage imagePath={item.imageUrl} productId={item.productId} style={styles.orderItemImage} />
                    </View>
                    <View style={styles.orderItemInfo}>
                      <Text style={styles.orderItemName}>{item.productName}</Text>
                      <Text style={styles.orderItemQuantity}>Số lượng: x{item.quantity}</Text>
                    </View>
                    <View style={styles.orderItemAmount}>
                      <Text style={styles.orderItemPrice}>{money(item.totalPrice ?? item.unitPrice * item.quantity)}</Text>
                      <Text style={styles.orderItemUnitPrice}>{money(item.unitPrice)}</Text>
                    </View>
                  </View>
                ))}
                <View style={styles.orderTotals}>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Tổng đơn hàng</Text>
                    <Text style={styles.summaryValue}>{money(selectedOrder.totalAmount)}</Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>{paidAmount > 0 ? "Đã thanh toán" : isPrepaid ? "Chưa thanh toán" : "Thanh toán khi nhận"}</Text>
                    <Text style={styles.summaryValue}>{money(paidAmount || selectedOrder.totalAmount)}</Text>
                  </View>
                </View>
              </View>
              {orderActionMessage ? <Text style={styles.orderError}>{orderActionMessage}</Text> : null}
              {awaitingOnlinePayment && <AppButton
                title={orderActionBusy ? "Đang mở trang thanh toán..." : paymentMethod === "e_wallet" ? "Thanh toán bằng MoMo" : "Chuyển khoản ngân hàng"}
                onPress={() => payOrderOnline(selectedOrder)}
                disabled={orderActionBusy}
              />}
              {canCancel && <AppButton title={orderActionBusy ? "Đang xử lý..." : "Hủy đơn hàng"} secondary onPress={() => cancelCustomerOrder(selectedOrder)} disabled={orderActionBusy} />}
              {String(selectedOrder.status).toLowerCase() === "completed" && <>
                <AppButton title="Xem hóa đơn" secondary onPress={() => setInvoiceOrder(selectedOrder)} />
                <AppButton title={printingInvoiceOrderId === selectedOrder.id ? "Đang tải hóa đơn..." : "In hóa đơn"} onPress={() => handlePrintCustomerInvoice(selectedOrder)} disabled={printingInvoiceOrderId === selectedOrder.id} />
              </>}
            </View>
          </ScrollView>
        </View>
      );
    }

    const filters = [["all", "Tất cả"], ["pending", "Chờ xử lý"], ["shipping", "Đang giao"], ["completed", "Hoàn thành"], ["cancelled", "Đã hủy"]];
    return (
      <View style={styles.ordersScreen}>
        <Text style={styles.ordersTitle}>Lịch sử đơn hàng</Text>
        <ScrollView horizontal style={styles.orderFilterScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.orderFilterRow}>
          {filters.map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setOrderFilter(key)}
              style={[styles.orderFilterChip, orderFilter === key && styles.orderFilterChipActive]}
            >
              <Text style={[styles.orderFilterText, orderFilter === key && styles.orderFilterTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {ordersLoading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={BHX_GREEN} />
            <Text style={styles.stateText}>Đang tải lịch sử đơn hàng...</Text>
          </View>
        ) : ordersError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{ordersError}</Text>
            <AppButton title="Thử lại" onPress={() => setOrdersRefreshKey((key) => key + 1)} />
          </View>
        ) : visibleOrders.length === 0 ? (
          <View style={styles.emptyState}>
            <IconReceipt size={48} color="#cbd5e1" />
            <Text style={styles.emptyTitle}>Chưa có đơn hàng nào</Text>
            <Text style={styles.stateText}>Các đơn bạn vừa đặt sẽ hiển thị đầy đủ tại đây.</Text>
            <AppButton title="Bắt đầu mua sắm" onPress={() => setTab("home")} style={styles.emptyCta} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.orderListContent} showsVerticalScrollIndicator={false}>
            <View style={styles.responsiveContainer}>
              {visibleOrders.map((order) => {
                const items = order.items || [];
                return (
                  <View key={order.id || order.orderNumber} style={styles.orderListCard}>
                    <View style={styles.orderListHeader}>
                      <Text style={styles.orderListNumber} numberOfLines={1}>Đơn hàng #{order.orderNumber}</Text>
                      <Pressable onPress={() => setSelectedOrder(order)}>
                        <Text style={styles.orderViewLink}>Chi tiết  ›</Text>
                      </Pressable>
                    </View>
                    <Pressable onPress={() => setSelectedOrder(order)} style={styles.orderThumbnailRow}>
                      {items.slice(0, 6).map((item, index) => (
                        <View key={`${item.productId}-${index}`} style={styles.orderThumbnailBox}>
                          <ProductImage imagePath={item.imageUrl} productId={item.productId} style={styles.orderThumbnail} />
                          {index === 5 && items.length > 6 && (
                            <View style={styles.orderMoreOverlay}>
                              <Text style={styles.orderMoreText}>+{items.length - 6}</Text>
                            </View>
                          )}
                        </View>
                      ))}
                      {!items.length && <Text style={styles.orderItemQuantity}>Không có sản phẩm</Text>}
                    </Pressable>
                    <View style={styles.orderListTotals}>
                      <Text style={[styles.orderListStatus, { color: orderStatusColor(order.status) }]}>{orderStatusLabel(order.status)}</Text>
                      <Text style={styles.orderListTotal}>Tổng tiền: {money(order.totalAmount)}</Text>
                    </View>
                    {String(order.status).toLowerCase() === "completed" && <>
                      <AppButton title="Xem hóa đơn" secondary onPress={() => setInvoiceOrder(order)} />
                      <AppButton title={printingInvoiceOrderId === order.id ? "Đang tải hóa đơn..." : "In hóa đơn"} onPress={() => handlePrintCustomerInvoice(order)} disabled={printingInvoiceOrderId === order.id} />
                    </>}
                  </View>
                );
              })}
            </View>
          </ScrollView>
        )}
      </View>
    );
  };

  const renderProfile = () => (
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      {profilePage && customer && customerToken ? <>
        <View style={styles.accountPageHeading}><Pressable style={styles.accountBackButton} onPress={() => { setProfilePage(""); setAccountError(""); setAccountMessage(""); setAddressMessage(""); }}><Text style={styles.accountBack}>‹</Text></Pressable><Text style={styles.accountPageTitle}>{profilePage === "personal" ? "Thông tin tài khoản" : profilePage === "password" ? "Đổi mật khẩu" : "Địa chỉ"}</Text></View>
        {profilePage === "password" ? <View style={styles.infoCard}>
          <TextInput value={passwordForm.current} onChangeText={(value) => setPasswordForm((form) => ({ ...form, current: value }))} placeholder="Mật khẩu hiện tại *" style={styles.accountInput} secureTextEntry autoCapitalize="none" />
          <TextInput value={passwordForm.next} onChangeText={(value) => setPasswordForm((form) => ({ ...form, next: value }))} placeholder="Mật khẩu mới (ít nhất 6 ký tự) *" style={styles.accountInput} secureTextEntry autoCapitalize="none" />
          <TextInput value={passwordForm.confirm} onChangeText={(value) => setPasswordForm((form) => ({ ...form, confirm: value }))} placeholder="Nhập lại mật khẩu mới *" style={styles.accountInput} secureTextEntry autoCapitalize="none" onSubmitEditing={() => { if (!accountBusy) changeCustomerPassword(); }} />
          {accountError ? <Text style={styles.orderError}>{accountError}</Text> : null}
          <AppButton title={accountBusy ? "Đang đổi mật khẩu..." : "Đổi mật khẩu"} onPress={changeCustomerPassword} disabled={accountBusy} />
        </View> : profilePage === "personal" ? <View style={styles.infoCard}>
          <TextInput value={accountName} onChangeText={markAccountEdited(setAccountName)} placeholder="Họ và tên *" style={styles.accountInput} maxLength={150} autoCapitalize="words" />
          <TextInput value={accountEmail} onChangeText={markAccountEdited(setAccountEmail)} placeholder="Email" style={styles.accountInput} keyboardType="email-address" autoCapitalize="none" />
          <TextInput value={accountAddress} onChangeText={markAccountEdited(setAccountAddress)} placeholder="Địa chỉ" style={styles.accountInput} />
          <Text style={[styles.accountInput, styles.phoneReadonly]}><Text style={styles.phoneHint}>Số điện thoại *</Text>{"\n"}{customer?.phone}</Text>
          {accountError ? <Text style={styles.orderError}>{accountError}</Text> : null}
          {accountMessage ? <Text style={styles.accountMessage}>{accountMessage}</Text> : null}
          <AppButton title={accountBusy ? "Đang lưu..." : "Lưu chỉnh sửa"} onPress={saveAccountName} disabled={accountBusy} />

        </View> : <View style={styles.infoCard}>
          <DeliveryAddressSelect value={deliveryAddress} onChange={(address) => { setDeliveryAddress(address); setAddressMessage(""); }} disabled={addressBusy} />
          <TextInput value={deliveryAddress.street} onChangeText={(street) => setDeliveryAddress((a) => ({ ...a, street }))} placeholder="Số nhà, tên đường" style={styles.accountInput} editable={!addressBusy} />
          {addressMessage ? <Text style={styles.accountMessage}>{addressMessage}</Text> : null}
          <AppButton title={addressBusy ? "Đang lưu..." : "Lưu địa chỉ"} onPress={saveDeliveryAddress} disabled={addressBusy || !accountReady} />
        </View>}
      </> : <>
        <Text style={styles.pageTitle}>Tài khoản</Text>
        {!accountReady ? <View style={styles.centerState}><ActivityIndicator color={BHX_GREEN} /><Text style={styles.stateText}>Đang tải tài khoản...</Text></View> : customer ? <>
          <View style={styles.profileCard}>
            <Text style={styles.profileEmoji}>👋</Text>
            <Text style={styles.emptyTitle}>{customer.fullName || "Chào mừng bạn"}</Text>
            <Text style={styles.stateText}>{customer.phone}</Text>
            <View style={{ marginTop: 10, backgroundColor: "#eef7ef", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: 14 }}>⭐</Text>
              <Text style={{ fontSize: 13, fontWeight: "800", color: BHX_GREEN }}>
                {customer.rewardPoints || 0} điểm thưởng
              </Text>
              <Text style={{ fontSize: 11, color: TEXT_MUTED }}>
                (đổi được {money((customer.rewardPoints || 0) * 1000)})
              </Text>
            </View>
          </View>
          <View style={styles.infoCard}><Text style={styles.infoTitle}>Thông tin cá nhân</Text>
            <Pressable style={styles.profileMenuRow} onPress={() => { setAccountName(customer.fullName || ""); setProfilePage("personal"); }}><Text style={styles.profileMenuIcon}>♙</Text><Text style={styles.profileMenuText}>Sửa thông tin cá nhân</Text><Text style={styles.profileMenuArrow}>›</Text></Pressable>
            <Pressable style={styles.profileMenuRow} onPress={() => { setAddressMessage(""); setProfilePage("address"); }}><Text style={styles.profileMenuIcon}>♧</Text><Text style={styles.profileMenuText}>Địa chỉ</Text><Text style={styles.profileMenuArrow}>›</Text></Pressable>
            <Pressable style={styles.profileMenuRow} onPress={() => openVouchers("account")}><Text style={styles.profileMenuIcon}>🎟</Text><Text style={styles.profileMenuText}>Voucher của tôi</Text><Text style={styles.profileMenuArrow}>›</Text></Pressable>
            <Pressable style={styles.profileMenuRow} onPress={() => { setAccountError(""); setAccountMessage(""); setPasswordForm({ current: "", next: "", confirm: "" }); setProfilePage("password"); }}><Text style={styles.profileMenuIcon}>🔒</Text><Text style={styles.profileMenuText}>Đổi mật khẩu</Text><Text style={styles.profileMenuArrow}>›</Text></Pressable>
          </View>
          <View style={styles.infoCard}>
            <AppButton title="Đăng xuất" secondary onPress={logoutCustomer} />
          </View>
        </> : <>
          <View style={[styles.infoCard, styles.registerInfoCard]}>
            <Text style={styles.inputLabel}>{registerMode ? "TẠO TÀI KHOẢN KHÁCH HÀNG" : "ĐĂNG NHẬP KHÁCH HÀNG"}</Text>
            {registerMode ? <TextInput value={registerFullName} onChangeText={setRegisterFullName} placeholder="Họ và tên *" style={styles.formInput} autoCapitalize="words" maxLength={150} /> : null}
            {registerMode ? <TextInput value={registerPhone} onChangeText={(value) => { setRegisterPhone(value); setPhoneAvailability(null); phoneCheckSequence.current += 1; }} onBlur={() => checkRegistrationPhone(registerPhone)} placeholder="Số điện thoại *" style={styles.formInput} keyboardType="phone-pad" maxLength={16} autoComplete="tel" /> : null}
            {registerMode && phoneAvailability ? <Text style={[styles.phoneAvailability, phoneAvailability.available === false || phoneAvailability.error ? styles.phoneUnavailable : styles.phoneAvailable]}>
              {phoneAvailability.checking ? "Đang kiểm tra số điện thoại..." : phoneAvailability.error ? "Chưa kiểm tra được. Số điện thoại sẽ được xác minh khi tạo tài khoản." : phoneAvailability.available ? "Số điện thoại có thể đăng ký." : "Số điện thoại này đã được đăng ký."}
            </Text> : null}
            {registerMode ? <TextInput value={registerEmail} onChangeText={setRegisterEmail} placeholder="Email" style={styles.formInput} keyboardType="email-address" autoCapitalize="none" maxLength={255} /> : null}
            {!registerMode ? <TextInput
              value={loginUsername}
              onChangeText={setLoginUsername}
              placeholder="Số điện thoại/Email"
              accessibilityLabel="Số điện thoại/Email"
              style={styles.formInput}
              autoCapitalize="none"
              autoComplete="username"
              autoCorrect={false}
              spellCheck={false}
              keyboardType="email-address"
              maxLength={255}
              returnKeyType="done"
              onSubmitEditing={() => {
                if (!accountBusy) loginCustomer();
              }}
            /> : null}
            <PasswordInput
              key={registerMode ? "register-password" : "login-password"}
              value={loginPassword}
              onChangeText={setLoginPassword}
              placeholder={registerMode ? "Mật khẩu (ít nhất 6 ký tự) *" : "Mật khẩu"}
              style={styles.formInput}
              autoCapitalize="none"
              autoComplete="password"
              returnKeyType="done"
              onSubmitEditing={() => {
                if (accountBusy) return;
                if (registerMode) registerCustomer();
                else loginCustomer();
              }}
            />
            {registerMode ? <PasswordInput
              value={registerPasswordConfirm}
              visibilityLabel="mật khẩu xác nhận"
              onChangeText={setRegisterPasswordConfirm}
              placeholder="Nhập lại mật khẩu *"
              style={styles.formInput}
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={() => { if (!accountBusy) registerCustomer(); }}
            /> : null}
            {registerMode && registerPasswordConfirm && registerPasswordConfirm !== loginPassword ? <Text style={styles.phoneUnavailable}>Mật khẩu xác nhận chưa khớp.</Text> : null}
            {accountMessage && !customer ? <Text style={styles.accountMessage}>{accountMessage}</Text> : null}
            {accountError ? <Text style={styles.orderError}>{accountError}</Text> : null}
            <AppButton title={accountBusy ? (registerMode ? "Đang tạo tài khoản..." : "Đang đăng nhập...") : (registerMode ? "Tạo tài khoản" : "Đăng nhập")} onPress={registerMode ? registerCustomer : loginCustomer} disabled={accountBusy} />
            <Pressable onPress={() => { setRegisterMode((mode) => !mode); setAccountError(""); setAccountMessage(""); }}>
              <Text style={styles.accountLink}>{registerMode ? "Đã có tài khoản? Đăng nhập" : "Chưa có tài khoản? Đăng ký ngay"}</Text>
            </Pressable>
          </View>
        </>}
      </>}
    </ScrollView>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      {filtersOpen && <ProductFilters visible value={{ ...advancedFilters, ...(categoryId !== "all" ? { excludedCategories: categories.filter((category) => String(category.id) !== String(categoryId)).map((category) => String(category.id)) } : {}), ...(priceFilter !== "all" ? { min: String((PRICE_FILTERS.find((f) => f.id === priceFilter) || PRICE_FILTERS[0]).min), max: Number.isFinite((PRICE_FILTERS.find((f) => f.id === priceFilter) || PRICE_FILTERS[0]).max) ? String((PRICE_FILTERS.find((f) => f.id === priceFilter) || PRICE_FILTERS[0]).max - 1) : "" } : {}) }} categories={categories} products={products} query={query} onApply={(filters, keyword) => { setQuery(keyword); setAdvancedFilters(filters); setPriceFilter("all"); setCategoryId("all"); setFlashSaleOpen(false); setTab("home"); requestAnimationFrame(() => homeListRef.current?.scrollToOffset({ offset: 0, animated: false })); }} onClose={() => setFiltersOpen(false)} />}

      {/* 1. TOP HEADER PHONG CÁCH BÁCH HÓA XANH (TÁCH 2 TẦNG TRÊN MOBILE ĐẢM BẢO KHÔNG BỊ TRÀN) */}
      <View style={styles.header}>
        <View style={styles.headerResponsiveInner}>
          {/* Thanh địa chỉ */}
          <Pressable
            style={styles.locationBar}
            onPress={() => {
              setTab("profile");
              if (!customer || !customerToken) {
                setProfilePage("");
                setAccountError("Vui lòng đăng nhập để quản lý địa chỉ.");
                return;
              }
              setAddressMessage("");
              setProfilePage("address");
            }}
          >
            <View style={styles.locationLeft}>
              <IconLocation size={13} color={BHX_GREEN} />
              <Text style={styles.locationLabel}>Địa chỉ: </Text>
              <Text style={styles.locationAddress} numberOfLines={1}>
                {deliveryAddress?.street ? `${deliveryAddress.street}, ${deliveryAddress.ward || ""}` : "Chọn địa chỉ"}
              </Text>
            </View>
            <View style={styles.locationRight}>
              <Text style={styles.locationChangeText}>Đổi</Text>
              <IconChevronRight size={14} color={BHX_GREEN} />
            </View>
          </Pressable>

    

          {/* Dòng 2: Thanh Tìm Kiếm 100% Full Width Không Bao Giờ Bị Tràn */}
          <View style={styles.searchBar}>
            <Pressable
              onPress={() => {
                setSelectedDrawerCatId(categoryId === "all" ? "all" : categoryId);
                setCategoryModalOpen(true);
              }}
              style={styles.searchCategoryBtn}
              accessibilityRole="button"
              accessibilityLabel="Mở danh mục sản phẩm"
            >
              <IconMenu size={18} color="#ffffff" />
            </Pressable>
            <TextInput
              value={query}
              onChangeText={(text) => { setQuery(text); setTab("home"); }}
              onSubmitEditing={() => { setTab("home"); homeListRef.current?.scrollToOffset({ offset: 0, animated: true }); }}
              placeholder="Bạn tìm thịt cá, rau củ, mì gói, nước giặt..."
              placeholderTextColor="#64748b"
              style={styles.searchInput}
              returnKeyType="search"
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => setQuery("")}
                style={styles.searchClearButton}
                accessibilityRole="button"
                accessibilityLabel="Xóa nội dung tìm kiếm"
              >
                <IconClose size={18} color="#64748b" />
              </Pressable>
            )}
          </View>

          <Pressable accessibilityRole="button" accessibilityLabel="Mở tìm kiếm và bộ lọc nâng cao" onPress={() => setFiltersOpen(true)} style={{ alignSelf: "flex-end", paddingVertical: 8, paddingHorizontal: 6 }}><Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>☷ Tìm kiếm nâng cao / Bộ lọc</Text></Pressable>
          {/* Lọc sản phẩm theo danh mục */}
          {tab === "home" && !flashSaleOpen && <ScrollView horizontal style={styles.quickTagsScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickTagsRow} keyboardShouldPersistTaps="handled">
            {[{ id: "all", name: "Tất cả" }, ...categories].map((category) => (
              <Pressable
                key={category.id}
                onPress={() => selectHomeCategory(category.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: String(categoryId) === String(category.id) }}
                style={[styles.quickTagChip, String(categoryId) === String(category.id) && styles.quickTagChipActive]}
              >
                <Text style={[styles.quickTagText, String(categoryId) === String(category.id) && styles.quickTagTextActive]}>
                  {category.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>}
        </View>
      </View>

      {invoiceOrder && <CustomerInvoice key={`${customer?.id}-${invoiceOrder.id}`} order={invoiceOrder} token={customerToken} onClose={() => setInvoiceOrder(null)} />}

      {/* NỘI DUNG MÀN HÌNH CHÍNH */}
      <View style={styles.screen}>
        {tab === "home" ? (flashSaleOpen ? renderFlashSale() : renderHome()) : tab === "cart" ? renderCart() : tab === "orders" ? renderOrders() : renderProfile()}
      </View>


      {/* Thanh điều hướng: Trang chủ, Giỏ hàng, Đơn hàng, Tài khoản */}
      <View style={styles.bottomNav}>
        <View style={styles.bottomNavInner}>
          {[
            { key: "home", label: "Trang chủ", icon: (active) => <IconHome size={20} color={active ? BHX_GREEN : "#64748b"} active={active} /> },
            { 
              key: "cart", 
              label: "Giỏ hàng", 
              badge: itemCount > 0 ? (itemCount > 99 ? "99+" : itemCount) : null,
              icon: (active) => <IconCart size={20} color={active ? BHX_GREEN : "#64748b"} /> 
            },
            { key: "orders", label: "Đơn hàng", icon: (active) => <IconReceipt size={20} color={active ? BHX_GREEN : "#64748b"} active={active} /> },
            { key: "profile", label: "Tài khoản", icon: (active) => <IconUser size={20} color={active ? BHX_GREEN : "#64748b"} active={active} /> },
          ].map((item) => {
            const isActive = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => navigateToTab(item.key)}
                style={styles.navItem}
              >
                <Animated.View ref={item.key === "cart" ? cartIconRef : undefined} collapsable={false} style={[styles.navIconWrapper, item.key === "cart" && { transform: [{ scale: cartScale }] }]}>
                  {item.icon(isActive)}
                  {item.badge && (
                    <View style={styles.bottomNavBadge}>
                      <Text style={styles.bottomNavBadgeText}>{item.badge}</Text>
                    </View>
                  )}
                </Animated.View>
                <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* ========================================================================= */}
      {/* Danh mục loại sản phẩm và sản phẩm của cửa hàng. */}
      {/* ========================================================================= */}
      <CategorySlideModal
        visible={categoryModalOpen}
        onRequestClose={() => selectedProduct ? setSelectedProduct(null) : setCategoryModalOpen(false)}
      >
        {selectedProduct ? renderProductDetails() : (
        <SafeAreaView style={isDesktop ? styles.drawerDesktopBackdrop : styles.drawerSafeArea}>
          <View style={isDesktop ? styles.drawerDesktopDialog : styles.drawerMobileContainer}>
            {/* Nút điều hướng và ô tìm kiếm cùng một hàng. */}
            <View style={styles.bhxModalHeader}>
              <View style={styles.bhxHeaderActionGroup}>
                <Pressable
                  onPress={() => setCategoryModalOpen(false)}
                  style={styles.bhxHeaderCircleBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng danh mục"
                >
                  <IconCloseCircle size={22} color="#ffffff" />
                  <Text style={styles.bhxHeaderBtnLabel}>Đóng</Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setCategoryModalOpen(false);
                    setTab("home");
                  }}
                  style={styles.bhxHeaderCircleBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Về trang chủ"
                >
                  <IconHome size={22} color="#ffffff" active={true} />
                  <Text style={styles.bhxHeaderBtnLabel}>Trang chủ</Text>
                </Pressable>
              </View>

              {/* Ô tìm kiếm bo tròn chuẩn Bách Hóa Xanh */}
              <View style={styles.bhxModalSearchBox}>
                <IconSearch size={16} color="#64748b" />
                <TextInput
                  value={drawerSearchText}
                  onChangeText={setDrawerSearchText}
                  placeholder="Tìm sản phẩm..."
                  accessibilityLabel="Tìm sản phẩm trong danh mục"
                  placeholderTextColor="#94a3b8"
                  style={styles.bhxModalSearchInput}
                  returnKeyType="search"
                />
                {drawerSearchText.length > 0 && (
                  <Pressable onPress={() => setDrawerSearchText("")} style={{ padding: 4 }}>
                    <IconClose size={14} color="#64748b" />
                  </Pressable>
                )}
              </View>
            </View>

            {/* Chọn loại sản phẩm ở trái, mua sản phẩm ở phải. */}
            <View style={styles.drawerBody}>
              {/* Cột trái: các loại sản phẩm từ cửa hàng. */}
              <View style={[styles.drawerSidebarWrapper, isDesktop ? { width: 200, maxWidth: 200 } : { width: 105, maxWidth: 105, flexBasis: 105 }]}>
                <ScrollView style={styles.drawerSidebar} showsVerticalScrollIndicator={false}>
                  {[{ id: "all", name: "Tất cả" }, ...categories].map((cat) => {
                    const isCur = String(selectedDrawerCatId) === String(cat.id);
                    return (
                      <Pressable
                        key={cat.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isCur }}
                        onPress={() => {
                          setSelectedDrawerCatId(String(cat.id));
                          setDrawerSearchText("");
                        }}
                        style={[styles.bhxSidebarItem, isCur && styles.bhxSidebarItemActive]}
                      >
                        <View style={[styles.bhxSidebarIconBox, isCur && styles.bhxSidebarIconBoxActive]}>
                          {getCategoryIcon(cat.name, 28)}
                        </View>
                        <Text
                          style={[styles.bhxSidebarName, isCur && styles.bhxSidebarNameActive]}
                          numberOfLines={2}
                        >
                          {cat.name}
                        </Text>
                        {isCur && <View style={styles.bhxSidebarActiveBar} />}
                      </Pressable>
                    );
                  })}
                  <View style={{ height: 60 }} />
                </ScrollView>
              </View>

              {/* Sản phẩm thuộc loại đang chọn. */}
              <View style={styles.drawerContentCol}>
                <View style={styles.bhxSubHeaderRow}>
                  <Text style={styles.bhxSubHeaderTitle} numberOfLines={1}>
                    {activeDrawerCategory?.name || "Tất cả"} · {drawerProducts.length}
                  </Text>
                </View>

                <ScrollView key={selectedDrawerCatId} contentContainerStyle={styles.drawerProductGrid} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  {loading ? (
                    <View style={styles.bhxEmptySubState}>
                      <ActivityIndicator color={BHX_GREEN} />
                      <Text style={styles.stateText}>Đang tải sản phẩm...</Text>
                    </View>
                  ) : loadError ? (
                    <View style={styles.bhxEmptySubState}>
                      <Text style={styles.errorText}>{loadError}</Text>
                      <AppButton title="Thử lại" onPress={() => loadStore()} />
                    </View>
                  ) : drawerProducts.map((product) => (
                    <Pressable
                      key={product.id}
                      onPress={() => openProduct(product)}
                      accessibilityRole="button"
                      accessibilityLabel={`Xem chi tiết ${product.productName}`}
                      style={[styles.drawerProductTile, { width: isDesktop ? "25%" : "33.333%" }]}
                    >
                      <View style={styles.drawerProductImageBox}>
                        <ProductImage imagePath={product.imageUrl} productId={product.id} categoryName={product.categoryName} style={styles.productImage} />
                      </View>
                      <Text style={styles.drawerProductName} numberOfLines={2}>{product.productName}</Text>
                      <Text style={styles.drawerProductPrice}>{productPriceLabel(product)}</Text>
                      <ProductStock product={product} reservedQuantity={cartItemMap[product.id] || 0} style={styles.drawerProductStock} />
                    </Pressable>
                  ))}

                  {!loading && !loadError && drawerProducts.length === 0 && (
                    <View style={styles.bhxEmptySubState}>
                      <IconCart size={40} color="#cbd5e1" />
                      <Text style={styles.stateText}>{drawerSearchText.trim() ? "Không tìm thấy sản phẩm phù hợp." : "Loại này chưa có sản phẩm."}</Text>
                    </View>
                  )}
                  {!loading && !loadError && productsHasMore && <View style={styles.drawerLoadMore}>
                    <AppButton title={productsLoadingMore ? "Đang tải thêm..." : "Load more"} disabled={productsLoadingMore} onPress={() => loadStore(false, productPage + 1, true)} />
                  </View>}
                </ScrollView>
              </View>
            </View>

          </View>
        </SafeAreaView>
        )}
      </CategorySlideModal>

      <Modal visible={!!selectedProduct && !categoryModalOpen} animationType="slide" onRequestClose={() => setSelectedProduct(null)}>
        {!categoryModalOpen && renderProductDetails()}
        <ToastHost />
      </Modal>

      {/* MODAL CHECKOUT & THANH TOÁN */}
      <Modal visible={checkoutOpen} transparent animationType="slide" onRequestClose={() => !orderSubmitting && setCheckoutOpen(false)}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={[styles.checkoutSheet, isDesktop ? styles.checkoutSheetDesktop : null]}>
            <View style={styles.sheetHandle} />

            {completedOrder ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.successContent} showsVerticalScrollIndicator={false}>
                <View style={styles.successBadgeCircle}>
                  <IconCheck size={26} color="#ffffff" />
                </View>
                <Text style={styles.eyebrow}>
                  {completedOrder.paymentMethod !== "cod" && completedOrder.paymentStatus !== "paid"
                    ? "ĐƠN HÀNG ĐANG CHỜ THANH TOÁN"
                    : "ĐẶT HÀNG THÀNH CÔNG"}
                </Text>
                <Text style={styles.successTitle}>Cảm ơn bạn đã mua sắm tại E-Mart!</Text>

                <Text style={styles.inputLabel}>MÃ ĐƠN HÀNG</Text>
                <Text selectable style={styles.successCode}>{completedOrder.orderNumber}</Text>
                <Text style={styles.stateText}>{completedOrder.paymentStatus === "paid" ? "Đã thanh toán" : "Chưa thanh toán"}</Text>
                {completedOrder.isGuest && <Text style={styles.stateText}>Vui lòng lưu mã đơn để liên hệ cửa hàng. Đơn mua không đăng nhập không có lịch sử trong tài khoản.</Text>}

                {/* Thanh toán MoMo */}
                {completedOrder.paymentMethod === "momo" && completedOrder.paymentStatus !== "paid" && (
                  <View style={styles.paymentBoxMomo}>
                    <Text style={styles.paymentBoxMomoTitle}>Thanh toán qua Ví MoMo{paymentOptions.simulated ? " (giả lập)" : ""}</Text>
                    <Text style={styles.paymentBoxMomoDesc}>
                      Nhấn nút bên dưới để chuyển tiếp sang Ví MoMo và thanh toán {money(completedOrder.totalAmount)}.
                    </Text>
                    {completedOrder.momoPayUrl ? (
                      <Pressable onPress={() => Linking.openURL(completedOrder.momoPayUrl)} style={styles.momoActionBtn}>
                        <Text style={styles.momoActionText}>Mở App MoMo thanh toán ngay  →</Text>
                      </Pressable>
                    ) : (
                      // The link could not be created: say why and let the customer retry instead of waiting forever.
                      <>
                        <Text style={styles.paymentWaitText}>{completedOrder.paymentError || "Chưa tạo được liên kết MoMo."}</Text>
                        <Pressable
                          disabled={orderActionBusy}
                          onPress={async () => {
                            const session = customerSession.current.capture();
                            setOrderActionBusy(true);
                            try {
                              const response = await fetch(`${API_URL}/storefront/${completedOrder.isGuest ? "guest/orders" : "orders"}/${completedOrder.id}/pay-momo`, { method: "POST", headers: completedOrder.isGuest ? { "X-Guest-Order-Token": completedOrder.guestAccessToken } : { Authorization: `Bearer ${customerToken}` } });
                              if (!response.ok) throw new Error(await readError(response));
                              const result = await response.json();
                              if (!customerSession.current.isCurrent(session)) return;
                              setCompletedOrder((order) => order ? { ...order, momoPayUrl: result.payUrl, paymentError: null } : order);
                            } catch (error) {
                              if (customerSession.current.isCurrent(session)) setCompletedOrder((order) => order ? { ...order, paymentError: error.message || "Vẫn chưa tạo được liên kết MoMo." } : order);
                            } finally {
                              if (customerSession.current.isCurrent(session)) setOrderActionBusy(false);
                            }
                          }}
                          style={styles.momoActionBtn}
                        >
                          <Text style={styles.momoActionText}>{orderActionBusy ? "Đang tạo liên kết..." : "Thử tạo lại liên kết MoMo"}</Text>
                        </Pressable>
                      </>
                    )}
                  </View>
                )}

                {/* Quét mã VietQR */}
                {completedOrder.paymentMethod === "bank" && (
                  <View style={styles.paymentBoxBank}>
                    <Text style={styles.paymentBoxBankTitle}>Quét mã QR ngân hàng (VietQR)</Text>
                    <Text style={styles.paymentBoxBankDesc}>Mở app ngân hàng bất kỳ để quét mã và chuyển khoản siêu tốc:</Text>
                    {completedOrder.vietQrUrl && (
                      <Image source={{ uri: completedOrder.vietQrUrl }} style={styles.vietQrImage} resizeMode="contain" />
                    )}
                    <View style={styles.bankDetailCard}>
                      <Text style={styles.bankDetailLine}>• Ngân hàng: <Text style={styles.bankBold}>{completedOrder.bankDetails?.bankCode || paymentOptions.bankDetails?.bankCode || "—"}</Text></Text>
                      <Text style={styles.bankDetailLine}>• Số tài khoản: <Text style={styles.bankBold}>{completedOrder.bankDetails?.accountNumber || paymentOptions.bankDetails?.accountNumber || "—"}</Text></Text>
                      <Text style={styles.bankDetailLine}>• Chủ tài khoản: <Text style={styles.bankBold}>{completedOrder.bankDetails?.accountName || paymentOptions.bankDetails?.accountName || "—"}</Text></Text>
                      <Text style={styles.bankDetailLine}>• Số tiền: <Text style={styles.bankMoney}>{money(completedOrder.totalAmount)}</Text></Text>
                      <Text style={styles.bankDetailLine}>• Nội dung: <Text style={styles.bankContent}>EMART_{completedOrder.orderNumber}</Text></Text>
                    </View>
                    {completedOrder.bankSimulatorUrl && completedOrder.paymentStatus !== "paid" && (
                      <Pressable onPress={() => Linking.openURL(completedOrder.bankSimulatorUrl)} style={styles.momoActionBtn}>
                        <Text style={styles.momoActionText}>Giả lập chuyển khoản ngân hàng  →</Text>
                      </Pressable>
                    )}
                  </View>
                )}

                <View style={styles.summaryTotal}>
                  <Text style={styles.summaryTotalLabel}>
                    {completedOrder.paymentMethod === "cod" ? "Tiền mặt" : "Tổng đơn hàng"}
                  </Text>
                  <Text style={styles.summaryTotalValue}>{money(completedOrder.totalAmount)}</Text>
                </View>

                <AppButton
                  secondary={completedOrder.paymentMethod !== "cod" && completedOrder.paymentStatus !== "paid"}
                  title={
                    completedOrder.paymentMethod !== "cod" && completedOrder.paymentStatus !== "paid"
                      ? (completedOrder.isGuest ? "Thanh toán sau & Quay lại" : "Thanh toán sau & Xem đơn hàng")
                      : (completedOrder.isGuest ? "Hoàn tất & Tiếp tục mua sắm" : "Hoàn tất & Xem đơn hàng")
                  }
                  onPress={() => { setCheckoutOpen(false); navigateToTab(completedOrder.isGuest ? "home" : "orders"); }}
                />
              </ScrollView>
            ) : !isMember && !guestCheckoutSelected && !pendingCheckout ? (
              <View style={styles.checkoutContent}>
                <Text style={styles.checkoutTitle}>Bạn muốn thanh toán thế nào?</Text>
                <Text style={styles.stateText}>Đăng nhập để sử dụng voucher, điểm thưởng và xem lịch sử đơn hàng. Khách vãng lai vẫn được áp dụng giá giảm sản phẩm.</Text>
                <AppButton title="Đăng nhập" onPress={() => { setCheckoutAfterLogin(true); setCheckoutOpen(false); requireAuthenticatedCustomer(); }} />
                <AppButton title="Tiếp tục không đăng nhập" secondary onPress={() => setGuestCheckoutSelected(true)} />
                <AppButton title="Quay lại giỏ hàng" secondary onPress={() => setCheckoutOpen(false)} />
              </View>
            ) : (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.checkoutContent} showsVerticalScrollIndicator={false}>
                <Text style={styles.eyebrow}>XÁC NHẬN ĐƠN HÀNG</Text>
                <Text style={styles.checkoutTitle}>Thông tin khách hàng</Text>

                <Text style={styles.inputLabel}>HỌ VÀ TÊN</Text>
                <TextInput
                  value={checkoutForm.fullName}
                  editable={!pendingCheckout}
                  onChangeText={(value) => setCheckoutForm((form) => ({ ...form, fullName: value }))}
                  placeholder="Ví dụ: Nguyễn Văn An"
                  style={styles.formInput}
                  maxLength={150}
                  autoCapitalize="words"
                />

                <Text style={styles.inputLabel}>SỐ ĐIỆN THOẠI</Text>
                <TextInput
                  value={checkoutForm.phone}
                  editable={!pendingCheckout}
                  onChangeText={(value) => setCheckoutForm((form) => ({ ...form, phone: value }))}
                  placeholder="Ví dụ: 0912345678"
                  style={styles.formInput}
                  keyboardType="phone-pad"
                  maxLength={13}
                />

                <Text style={styles.inputLabel}>ĐỊA CHỈ</Text>
                <DeliveryAddressSelect
                  singleField
                  value={activeCheckoutAddress}
                  onChange={(address) => { setCheckoutAddress(address); setOrderError(""); }}
                  disabled={orderSubmitting || Boolean(pendingCheckout)}
                />

                <Text style={styles.inputLabel}>GHI CHÚ CHO CỬA HÀNG (NẾU CÓ)</Text>
                <TextInput
                  value={checkoutForm.note}
                  editable={!pendingCheckout}
                  onChangeText={(value) => setCheckoutForm((form) => ({ ...form, note: value }))}
                  placeholder="Ví dụ: Gọi trước khi đến 15 phút..."
                  style={[styles.formInput, styles.noteInput]}
                  multiline
                  maxLength={500}
                />

                {/* PHƯƠNG THỨC THANH TOÁN */}
                <Text style={styles.inputLabel}>PHƯƠNG THỨC THANH TOÁN</Text>
                <View style={{ gap: 8, marginTop: 4, marginBottom: 8 }}>
                  {[
                    { key: "cod", label: "Tiền mặt", desc: "Thanh toán bằng tiền mặt" },
                    { key: "momo", label: "Ví điện tử MoMo", desc: "Thanh toán online qua ứng dụng MoMo" },
                    { key: "bank", label: "Chuyển khoản QR ngân hàng", desc: "Quét mã VietQR chuyển khoản siêu tốc" },
                  ].filter((method) => paymentOptions[method.key]).map((m) => (
                    <Pressable
                      key={m.key}
                      disabled={Boolean(pendingCheckout)}
                      onPress={() => setPaymentMethod(m.key)}
                      style={[styles.paymentMethodOption, paymentMethod === m.key && styles.paymentMethodOptionActive]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.paymentMethodLabel, paymentMethod === m.key && styles.paymentMethodLabelActive]}>
                          {m.label}
                        </Text>
                        <Text style={styles.paymentMethodDesc}>{m.desc}</Text>
                      </View>
                      <View style={[styles.radioCircle, paymentMethod === m.key && styles.radioCircleActive]}>
                        {paymentMethod === m.key && <View style={styles.radioDot} />}
                      </View>
                    </Pressable>
                  ))}
                </View>

                {/* ĐIỂM THƯỞNG KHÁCH HÀNG */}
                {customer && (customer.rewardPoints || 0) > 0 && maxPointsUsable > 0 && (
                  <Pressable
                    disabled={Boolean(pendingCheckout)}
                    onPress={() => setUseRewardPoints(!useRewardPoints)}
                    style={[styles.rewardPointsCard, useRewardPoints && styles.rewardPointsCardActive]}
                  >
                    <IconStar size={18} color="#d97706" />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text style={styles.rewardPointsTitle}>
                        Dùng {maxPointsUsable} điểm tích lũy (-{money(maxPointsUsable * 1000)})
                      </Text>
                      <Text style={styles.rewardPointsDesc}>
                        Bạn đang có {customer.rewardPoints} điểm (1 điểm = 1.000đ)
                      </Text>
                    </View>
                    <View style={[styles.checkSquare, useRewardPoints && styles.checkSquareActive]}>
                      {useRewardPoints && <IconCheck size={13} color="#ffffff" />}
                    </View>
                  </Pressable>
                )}

                {orderError ? <Text style={styles.orderError}>{orderError}</Text> : null}

                <View style={styles.checkoutTotal}>
                  <Text style={styles.summaryLabel}>
                    {cart.length} mặt hàng · {itemCount} sản phẩm{useRewardPoints ? ` · giảm ${money(pointsDiscount)} điểm` : ""}
                  </Text>
                  <Text style={styles.summaryTotalValue}>{money(payable)}</Text>
                </View>

                <AppButton
                  title={orderSubmitting ? "Đang gửi đơn hàng..." : "Xác nhận đặt hàng ngay"}
                  disabled={orderSubmitting || (!pendingCheckout && (loading || !!loadError))}
                  onPress={submitOrder}
                />
                <Pressable disabled={orderSubmitting} onPress={() => setCheckoutOpen(false)} style={styles.cancelCheckout}>
                  <Text style={styles.cancelText}>Quay lại xem giỏ</Text>
                </Pressable>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL PHIẾU GIẢM GIÁ (VOUCHER) */}
      <Modal visible={voucherOpen} transparent animationType="slide" onRequestClose={() => setVoucherOpen(false)}>
        <View style={styles.voucherBackdrop}>
          <View style={[styles.voucherSheet, isDesktop ? styles.voucherSheetDesktop : null]}>
            <View style={styles.voucherHeading}>
              <Pressable style={styles.voucherCloseButton} accessibilityRole="button" accessibilityLabel="Quay lại giỏ hàng" onPress={() => setVoucherOpen(false)}>
                <View style={{ transform: [{ rotate: "180deg" }] }}><IconChevronRight size={24} color="#ee4d2d" /></View>
              </Pressable>
              <Text style={styles.voucherTitle}>{!isMember ? "Ưu đãi sự kiện" : voucherView === "discover" ? "Siêu Voucher" : (voucherView === "history" ? "Lịch sử voucher" : (voucherContext === "account" ? "Voucher của tôi" : "Chọn E-Mart Voucher"))}</Text>
              {voucherView === "discover" ? <Pressable onPress={() => openVouchers("account")} style={styles.voucherHistoryButton}><Text style={styles.voucherHistoryButtonText}>Kho voucher</Text></Pressable> : voucherContext === "account" && <Pressable onPress={voucherView === "history" ? () => openVouchers("account") : openVoucherHistory} style={styles.voucherHistoryButton}><Text style={styles.voucherHistoryButtonText}>{voucherView === "history" ? "Voucher" : "Lịch sử"}</Text></Pressable>}
            </View>

            {voucherView === "available" && voucherContext === "account" && <><View style={styles.voucherCodeRow}>
              <TextInput
                value={voucherCode}
                onChangeText={setVoucherCode}
                placeholder="Nhập mã voucher..."
                autoCapitalize="characters"
                style={styles.voucherInput}
                returnKeyType="search"
                onSubmitEditing={() => { if (voucherCode.trim()) openVoucherDiscovery(voucherCode.trim()); }}
              />
              {/* Show the voucher first; the customer then saves it from the result card. */}
              <Pressable disabled={voucherBusy || !voucherCode.trim()} onPress={() => openVoucherDiscovery(voucherCode.trim())} style={[styles.voucherAdd, (voucherBusy || !voucherCode.trim()) && styles.buttonDisabled]}>
                <Text style={styles.voucherAddText}>{voucherBusy ? "..." : "Tìm mã"}</Text>
              </Pressable>
            </View>
            {voucherContext === "account" && <View style={styles.voucherExploreRow}>
              <Pressable onPress={() => openVoucherDiscovery()} style={styles.voucherExploreButton}><Text style={styles.voucherExploreText}>⌕ Tìm thêm voucher</Text></Pressable>
            </View>}</>}

            <ScrollView style={styles.voucherList} contentContainerStyle={styles.voucherListContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {voucherView === "discover" ? <>
                <View style={styles.voucherDiscoverHero}>
                  <Text style={styles.voucherDiscoverHeroSmall}>E-MART</Text>
                  <Text style={styles.voucherDiscoverHeroTitle}>SIÊU VOUCHER</Text>
                  <Text style={styles.voucherDiscoverHeroText}>Ưu đãi đang hoạt động tại E-Mart</Text>
                </View>
                <View style={styles.voucherDiscoverGuide}>
                  <Text style={styles.voucherDiscoverGuideText}>• Số lượng có hạn, ưu tiên khách hàng nhận mã sớm.</Text>
                  <Text style={styles.voucherDiscoverGuideText}>• Voucher Public có thể lưu vào kho; ưu đãi sự kiện có thể chọn trong giỏ hàng khi đủ điều kiện.</Text>
                </View>
                {/* Typing filters the Public list; "Tìm" asks the server, which also reveals Only-code vouchers. */}
                <View style={styles.voucherCodeRow}>
                  <TextInput
                    value={voucherSearch}
                    onChangeText={(value) => { setVoucherSearch(value); setCodeResult(null); setVoucherMessage(""); }}
                    placeholder="Tìm voucher hoặc nhập mã..."
                    autoCapitalize="characters"
                    returnKeyType="search"
                    onSubmitEditing={() => lookupVoucherCode()}
                    style={styles.voucherInput}
                  />
                  <Pressable disabled={voucherBusy || !voucherSearch.trim()} onPress={() => lookupVoucherCode()} style={[styles.voucherAdd, (voucherBusy || !voucherSearch.trim()) && styles.buttonDisabled]}>
                    <Text style={styles.voucherAddText}>{voucherBusy ? "..." : "Tìm"}</Text>
                  </Pressable>
                </View>
                {codeResult && <View style={styles.voucherDiscoverGrid}>
                  <Text style={styles.voucherDiscoverGuideText}>Kết quả cho mã {codeResult.voucherCode}{codeResult.visibility === "only-code" ? " (voucher chỉ dành cho người có mã)" : ""}</Text>
                  {renderVoucherDiscoverCard(codeResult, true)}
                </View>}
                {vouchersLoading ? <View style={styles.centerState}><ActivityIndicator color="#ee4d2d" /><Text style={styles.stateText}>Đang tải voucher...</Text></View> : <View style={styles.voucherDiscoverGrid}>
                  {filteredDiscoverVouchers.filter((voucher) => voucher.id !== codeResult?.id).map((voucher) => renderVoucherDiscoverCard(voucher, false))}
                </View>}
                {!vouchersLoading && !filteredDiscoverVouchers.length && !codeResult && <View style={styles.voucherDiscoverEmpty}>
                  <Text style={styles.voucherDiscoverEmptyTitle}>{voucherSearch.trim() ? "Không có voucher phù hợp trong danh sách" : "Hiện chưa có ưu đãi đang hoạt động"}</Text>
                  <Text style={styles.voucherDiscoverEmptyText}>Nếu bạn có mã riêng, nhập đúng mã để xem và lưu voucher.</Text>
                </View>}
                {voucherMessage ? <Text style={styles.voucherMessage}>{voucherMessage}</Text> : null}
              </> : voucherView === "history" ? <>
                <View style={styles.voucherHistoryTabs}>
                  {[['used', 'Voucher đã dùng'], ['expired', 'Voucher hết hạn']].map(([key, label]) => <Pressable key={key} onPress={() => setVoucherHistoryTab(key)} style={[styles.voucherHistoryTab, voucherHistoryTab === key && styles.voucherHistoryTabActive]}><Text style={[styles.voucherHistoryTabText, voucherHistoryTab === key && styles.voucherHistoryTabTextActive]}>{label}</Text></Pressable>)}
                </View>
                {vouchersLoading ? <View style={styles.centerState}><ActivityIndicator color={BHX_GREEN} /></View> : visibleVoucherHistory.map((item) => <View key={item.id} style={styles.voucherHistoryCard}>
                  <View style={styles.voucherHistoryIcon}><Text style={styles.voucherHistoryIconText}>%</Text></View>
                  <View style={{ flex: 1, minWidth: 0 }}><Text style={styles.voucherName}>{item.name}</Text>{item.walletStatus === "used" ? <><Text style={styles.voucherMinimum}>Đơn hàng {item.orderNumber}</Text><Text style={styles.voucherExpiry}>Đã dùng ngày {new Date(item.usedAt).toLocaleDateString("vi-VN")}</Text></> : <Text style={styles.voucherExpiry}>Hết hạn ngày {new Date(item.endDate).toLocaleDateString("vi-VN")}</Text>}<Text style={styles.voucherUse}>Mã: {item.voucherCode}</Text></View>
                </View>)}
                {!vouchersLoading && !visibleVoucherHistory.length && <View style={styles.centerState}><Text style={styles.stateText}>Chưa có voucher trong mục này.</Text></View>}
              </> : <>
              {vouchersLoading ? <View style={styles.centerState}><ActivityIndicator color="#ee4d2d" /><Text style={styles.stateText}>Đang tải voucher...</Text></View> : [false, true].map((unavailable) => {
                const vouchers = voucherList.filter((voucher) => !!eventPromotionIssue(voucher, voucherContext === "account" ? null : subtotal) === unavailable);
                if (unavailable && !vouchers.length) return null;
                return <View key={String(unavailable)} style={styles.voucherSection}>
                <Text style={styles.voucherSubheading}>{unavailable ? "Voucher không khả dụng" : "Mã giảm giá"}</Text>
                {!unavailable && !vouchers.length && voucherList.length > 0 && <Text style={styles.voucherEmptyText}>Chưa có mã phù hợp với đơn hàng này.</Text>}
                {vouchers.map((voucher) => {
                const issue = eventPromotionIssue(voucher, voucherContext === "account" ? null : subtotal);
                const disabled = voucherBusy || !!issue;
                const selected = voucher.type === "voucher" ? draftVoucher?.promotion?.id === voucher.id : draftVoucher?.eventPromotionId === voucher.id;
                const usagePercent = Number(voucher.usageLimit) > 0
                  ? Math.min(100, Math.max(0, Math.round((Number(voucher.usedCount) || 0) / Number(voucher.usageLimit) * 100)))
                  : null;
                const toggleVoucher = () => { if (selected) { setDraftVoucher(null); setVoucherMessage(""); } else { applyVoucher(voucher.type === "voucher" ? voucher.voucherCode : "", voucher.type === "event" ? voucher.id : null); } };
                const cardSelectable = voucherContext !== "account" && !disabled;
                return (
                <Pressable key={voucher.id} disabled={!cardSelectable} onPress={toggleVoucher} accessible={false} style={styles.voucherCard}>
                  <View style={styles.voucherCardTop}>
                    <View style={[styles.voucherBadge, !!issue && styles.voucherBadgeUnavailable]}>
                      {[12, 30, 48, 66, 84, 102].map((top) => <View key={top} style={[styles.voucherPerforation, { top }]} />)}
                      <IconCart size={30} color="#fff" />
                      <Text style={styles.voucherBadgeText}>{voucher.discountType === "percent" ? `${voucher.value}%` : money(voucher.value)}</Text>
                      <Text style={styles.voucherBrand}>E-MART</Text>
                    </View>
                    <View style={styles.voucherInfo}>
                      <Text style={[styles.voucherName, !!issue && styles.voucherMuted]}>Giảm {voucher.discountType === "percent" ? `${voucher.value}%` : money(voucher.value)}</Text>
                      <Text style={styles.voucherMinimum}>{Number(voucher.minOrderAmount) > 0 ? `Đơn tối thiểu ${money(voucher.minOrderAmount)}` : "Áp dụng cho mọi đơn hàng"}</Text>
                      <Text style={styles.voucherPromotionName} numberOfLines={2}>{voucher.name || "Ưu đãi sự kiện"}</Text>
                      {voucher.endDate && <Text style={styles.voucherExpiry}>Hạn {new Date(voucher.endDate).toLocaleDateString("vi-VN")}</Text>}
                      <Text style={styles.voucherUsage}>{voucher.type === "voucher" ? `Mã: ${voucher.voucherCode} · Dùng 1 lần` : usagePercent !== null ? `Đã dùng ${usagePercent}%` : `Đã dùng ${voucher.usedCount || 0} lượt · Không giới hạn`}</Text>
                    </View>
                    {voucherContext === "account" ? <View style={styles.voucherSaveLater}><Text style={styles.voucherSaveLaterText}>Dùng sau</Text></View> : <Pressable disabled={disabled} accessibilityRole="radio" accessibilityLabel={`Chọn ${voucher.name || "ưu đãi sự kiện"}`} accessibilityState={{ disabled, checked: selected }} onPress={toggleVoucher} style={styles.voucherSelectTarget}>
                      <View style={[styles.voucherRadio, selected && styles.voucherRadioSelected, !!issue && styles.voucherRadioUnavailable]}>
                        {selected && <Text style={styles.voucherRadioCheck}>✓</Text>}
                      </View>
                    </Pressable>}
                  </View>
                  {!!issue && <Text style={styles.voucherUnavailableText}>{issue}</Text>}
                </Pressable>
                );
                })}</View>;
              })}
              {!vouchersLoading && !voucherList.length && !voucherMessage && (
                <View style={styles.centerState}><Text style={styles.stateText}>Kho chưa có voucher. Vào trang Nhận voucher hoặc nhập mã để nhận.</Text></View>
              )}
              {voucherMessage ? <Text style={styles.voucherMessage}>{voucherMessage}</Text> : null}
              </>}
            </ScrollView>

            {voucherContext === "checkout" && voucherView === "available" && <View style={styles.voucherFooter}>
              <Text style={styles.voucherFooterHint}>{draftVoucher ? "1 voucher đã được chọn." : "Chưa chọn voucher."}</Text>
              {currentDraftVoucher && <Text style={styles.voucherFooterSaving}>Giảm <Text style={styles.voucherSavingAmount}>{money(Math.abs(Number(currentDraftVoucher.discountAmount) || 0))}</Text></Text>}
              <AppButton title={voucherBusy ? "Đang kiểm tra..." : "Đồng ý"} disabled={voucherBusy} style={styles.voucherConfirm} onPress={() => { setAppliedVoucher(currentDraftVoucher); setVoucherOpen(false); }} />
            </View>}
          </View>
        </View>
      </Modal>
      {cartFlight && !selectedProduct && !categoryModalOpen && <FlyingProduct key={cartFlight.id} flight={cartFlight} onComplete={finishCartFlight} />}
      <ToastHost />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  // Keep incomplete rows aligned with the same fixed column positions as full rows.
  homeProductRow: { justifyContent: "flex-start", columnGap: 10, marginBottom: 10 },
  flyingProductOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 100, elevation: 100 },
  flyingProduct: { position: "absolute", top: 0, left: 0, width: 52, height: 52, borderRadius: 26, backgroundColor: "#fff", borderWidth: 2, borderColor: BHX_GREEN, overflow: "hidden" },
  flyingProductImage: { width: "100%", height: "100%" },
  quantityInput: { minWidth: 34, maxWidth: 70, minHeight: 30, paddingVertical: 0, paddingHorizontal: 3, textAlign: "center" },
  safeArea: { flex: 1, backgroundColor: "#f6f8f4" },
  drawerSafeArea: { flex: 1, backgroundColor: BHX_GREEN },
  drawerMobileContainer: { flex: 1, backgroundColor: "#fff" },
  drawerDesktopBackdrop: { flex: 1, backgroundColor: "#14221988", alignItems: "center", justifyContent: "center", padding: 24 },
  drawerDesktopDialog: { width: "100%", maxWidth: 1000, height: "90%", borderRadius: 16, backgroundColor: "#fff", overflow: "hidden" },
  bhxModalHeader: { backgroundColor: BHX_GREEN, flexDirection: "row", alignItems: "center", padding: 10, gap: 10 },
  bhxHeaderActionGroup: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  bhxHeaderCircleBtn: { alignItems: "center", justifyContent: "center", gap: 4, minHeight: 48, minWidth: 44, paddingHorizontal: 2 },
  bhxHeaderBtnLabel: { color: "#fff", fontSize: 11, fontWeight: "700", textAlign: "center" },
  bhxModalSearchBox: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 42, backgroundColor: "#fff", borderRadius: 8, paddingHorizontal: 10 },
  bhxModalSearchInput: { flex: 1, minWidth: 0, color: TEXT_DARK, fontSize: 12, paddingVertical: 8, outlineStyle: "none" },
  drawerBody: { flex: 1, minHeight: 0, flexDirection: "row" },
  drawerLoadMore: { width: "100%", paddingHorizontal: 12, paddingVertical: 16 },
  drawerSidebarWrapper: { backgroundColor: "#f1f5f9", flexShrink: 0 },
  drawerSidebar: { flex: 1 },
  bhxSidebarItem: { alignItems: "center", justifyContent: "center", minHeight: 88, paddingHorizontal: 6, paddingVertical: 10, gap: 5, borderBottomWidth: 1, borderBottomColor: BORDER_COLOR },
  bhxSidebarItemActive: { backgroundColor: "#fff" },
  bhxSidebarIconBox: { width: 38, height: 36, alignItems: "center", justifyContent: "center" },
  bhxSidebarIconBoxActive: { backgroundColor: "#eef8f1", borderRadius: 8 },
  bhxSidebarName: { color: TEXT_MUTED, fontSize: 10, lineHeight: 14, textAlign: "center" },
  bhxSidebarNameActive: { color: BHX_GREEN, fontWeight: "800" },
  bhxSidebarActiveBar: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: BHX_GREEN },
  drawerContentCol: { flex: 1, minWidth: 0 },
  drawerColumnTitle: { color: TEXT_DARK, fontSize: 12, fontWeight: "800", paddingHorizontal: 6, paddingVertical: 12, textAlign: "center", borderBottomWidth: 1, borderBottomColor: BORDER_COLOR },
  drawerProductsTitle: { color: TEXT_DARK, fontSize: 14, fontWeight: "900" },
  drawerProductGrid: { flexDirection: "row", flexWrap: "wrap", padding: 6, paddingBottom: 20, rowGap: 10 },
  drawerProductTile: { paddingHorizontal: 3, paddingVertical: 6, alignItems: "center" },
  drawerProductImageBox: { width: "100%", aspectRatio: 1, maxHeight: 110, alignItems: "center", justifyContent: "center", backgroundColor: "#f7faf8", borderRadius: 8, overflow: "hidden" },
  drawerProductName: { color: TEXT_DARK, fontSize: 10, lineHeight: 14, minHeight: 28, textAlign: "center", marginTop: 5 },
  drawerProductPrice: { color: BHX_GREEN, fontSize: 10, fontWeight: "800", textAlign: "center", marginTop: 4 },
  drawerProductStock: { color: TEXT_MUTED, fontSize: 9, textAlign: "center", marginTop: 4 },
  bhxSubHeaderRow: { padding: 10, gap: 7, borderBottomWidth: 1, borderBottomColor: BORDER_COLOR },
  bhxSubHeaderTitle: { color: TEXT_DARK, fontSize: 13, fontWeight: "800" },
  bhxViewAllCategoryBtn: { alignSelf: "flex-start", paddingVertical: 5 },
  bhxViewAllCategoryText: { color: BHX_GREEN, fontSize: 11, fontWeight: "700" },
  bhxSubGridContainer: { flexDirection: "row", flexWrap: "wrap", padding: 6, paddingBottom: 20, rowGap: 10 },
  bhxSubGridItem: { width: "33.333%", paddingHorizontal: 3, paddingVertical: 6, alignItems: "center" },
  bhxSubImageBox: { width: "100%", height: 62, alignItems: "center", justifyContent: "center", backgroundColor: "#f7faf8", borderRadius: 8 },
  bhxSubTagBadge: { position: "absolute", top: 0, right: 0, borderRadius: 3, backgroundColor: BHX_RED, paddingHorizontal: 3, paddingVertical: 2 },
  bhxSubTagText: { color: "#fff", fontSize: 7, fontWeight: "800" },
  bhxSubName: { color: TEXT_DARK, fontSize: 10, lineHeight: 14, textAlign: "center", marginTop: 5 },
  bhxEmptySubState: { width: "100%", alignItems: "center", paddingVertical: 35, paddingHorizontal: 10 },
  checkoutSheetDesktop: { width: "100%", maxWidth: 560, alignSelf: "center", borderRadius: 22 },
  voucherSheetDesktop: { width: "100%", maxWidth: 560, alignSelf: "center", borderRadius: 22 },
  successBadgeCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center", alignSelf: "center", marginVertical: 16 },
  paymentBoxMomo: { backgroundColor: "#fff1f8", borderRadius: 12, padding: 14, gap: 8, marginTop: 12 },
  paymentBoxMomoTitle: { color: "#a50064", fontSize: 14, fontWeight: "800" },
  paymentBoxMomoDesc: { color: TEXT_MUTED, fontSize: 12, lineHeight: 18 },
  momoActionBtn: { backgroundColor: "#a50064", borderRadius: 8, padding: 12, alignItems: "center" },
  momoActionText: { color: "#fff", fontSize: 12, fontWeight: "800", textAlign: "center" },
  paymentWaitText: { color: TEXT_MUTED, fontSize: 12 },
  paymentBoxBank: { backgroundColor: "#eff6ff", borderRadius: 12, padding: 14, gap: 8, marginTop: 12 },
  paymentBoxBankTitle: { color: "#1d4ed8", fontSize: 14, fontWeight: "800" },
  paymentBoxBankDesc: { color: TEXT_MUTED, fontSize: 12, lineHeight: 18 },
  vietQrImage: { width: "100%", height: 230, alignSelf: "center" },
  bankDetailCard: { backgroundColor: "#fff", padding: 12, borderRadius: 8, gap: 6 },
  bankDetailLine: { color: TEXT_MUTED, fontSize: 12, lineHeight: 18 },
  bankBold: { color: TEXT_DARK, fontWeight: "800" },
  bankMoney: { color: BHX_GREEN, fontWeight: "800" },
  bankContent: { color: "#1d4ed8", fontWeight: "800" },
  paymentMethodOption: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderWidth: 1, borderColor: BORDER_COLOR, borderRadius: 10 },
  paymentMethodOptionActive: { borderColor: BHX_GREEN, backgroundColor: "#eef8f1" },
  paymentMethodLabel: { color: TEXT_DARK, fontSize: 12, fontWeight: "700" },
  paymentMethodLabelActive: { color: BHX_GREEN },
  paymentMethodDesc: { color: TEXT_MUTED, fontSize: 10, lineHeight: 15, marginTop: 4 },
  radioCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: BORDER_COLOR, alignItems: "center", justifyContent: "center" },
  radioCircleActive: { borderColor: BHX_GREEN },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: BHX_GREEN },
  rewardPointsCard: { flexDirection: "row", alignItems: "center", padding: 12, borderWidth: 1, borderColor: BORDER_COLOR, borderRadius: 10, marginVertical: 10 },
  rewardPointsCardActive: { borderColor: BHX_GREEN, backgroundColor: "#eef8f1" },
  rewardPointsTitle: { color: TEXT_DARK, fontSize: 12, fontWeight: "700" },
  rewardPointsDesc: { color: TEXT_MUTED, fontSize: 10, lineHeight: 15, marginTop: 4 },
  checkSquare: { width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: BORDER_COLOR, alignItems: "center", justifyContent: "center" },
  checkSquareActive: { backgroundColor: BHX_GREEN, borderColor: BHX_GREEN },
  voucherUseBtn: { backgroundColor: BHX_GREEN, borderRadius: 7, paddingHorizontal: 12, paddingVertical: 9 },
  voucherUseText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  header: { backgroundColor: BHX_GREEN, paddingHorizontal: 14, paddingTop: 7, paddingBottom: 10, flexShrink: 0 },
  headerResponsiveInner: { width: "100%", maxWidth: 1200, alignSelf: "center" },
  locationBar: { width: "100%", maxWidth: 760, alignSelf: "center", backgroundColor: "#fff", borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, paddingVertical: 7 },
  locationLeft: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 },
  locationLabel: { color: TEXT_DARK, fontSize: 11 },
  locationAddress: { flex: 1, color: TEXT_DARK, fontSize: 11, fontWeight: "700" },
  locationRight: { flexDirection: "row", alignItems: "center", gap: 3 },
  locationChangeText: { color: BHX_GREEN, fontSize: 11, fontWeight: "700" },
  speedText: { color: BHX_YELLOW, fontSize: 10, fontWeight: "800" },
  headerTopLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  brandTextE: { color: "#fff", fontSize: 20, fontWeight: "900", letterSpacing: -1 },
  brandTagBox: { backgroundColor: BHX_YELLOW, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 3 },
  brandTextXanh: { color: BHX_DARK_GREEN, fontSize: 11, fontWeight: "900" },
  headerRightGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  categoryMenuBtn: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 40, paddingHorizontal: 8, borderWidth: 1, borderColor: "#ffffff55", borderRadius: 8 },
  categoryMenuBtnText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  clearSearchBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  searchSubmitBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center" },
  quickTagsScroll: { flexGrow: 0, flexShrink: 0, height: 44 },
  quickTagsRow: { flexDirection: "row", alignItems: "center", gap: 7, paddingTop: 8 },
  quickTagChip: { borderRadius: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: "#fff", paddingHorizontal: 12, paddingVertical: 7 },
  quickTagChipActive: { backgroundColor: BHX_DARK_GREEN },
  quickTagText: { color: TEXT_DARK, fontSize: 12 },
  quickTagTextActive: { color: "#fff", fontWeight: "800" },
  headerTop: { flexDirection: "row", alignItems: "center" },
  brandIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center", marginRight: 9 },
  brandLetter: { color: "#fff", fontSize: 25, fontWeight: "900", fontStyle: "italic" },
  brandName: { color: BHX_GREEN, fontWeight: "900", fontSize: 20, letterSpacing: -0.7 },
  brandTagline: { color: "#8b978e", fontSize: 8, letterSpacing: 1.2, fontWeight: "800", marginTop: -1 },
  headerCart: { backgroundColor: BHX_DARK_GREEN, borderRadius: 10, width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerCartIcon: { fontSize: 20 },
  cartBadge: { position: "absolute", right: -4, top: -4, minWidth: 18, height: 18, borderRadius: 10, backgroundColor: "#dc5a42", alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  cartBadgeText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  searchBar: { height: 44, backgroundColor: "#f4f6f2", borderRadius: 11, marginTop: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center" },
  searchIcon: { color: "#7f8a81", fontSize: 24, marginRight: 7 },
  searchInput: { flex: 1, minWidth: 0, color: TEXT_DARK, fontSize: 13, paddingVertical: 0, outlineStyle: "none" },
  searchClearButton: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  searchCategoryBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center", marginRight: 8 },
  promises: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 9, gap: 9 },
  promiseText: { color: "#708077", fontSize: 10, fontWeight: "600" },
  promiseDot: { color: "#b6c0b8" },
  screen: { flex: 1, minHeight: 0 },
  responsiveContainer: { width: "100%", maxWidth: 1200, alignSelf: "center" },
  heroBanner: { borderRadius: 14, padding: 18, minHeight: 170, justifyContent: "center", overflow: "hidden" },
  bannerInfo: { gap: 8 },
  bannerBadgePill: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start", backgroundColor: "#ffffff22", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5 },
  bannerBadgeText: { color: BHX_YELLOW, fontSize: 10, fontWeight: "800" },
  bannerTitle: { color: "#fff", fontSize: 20, fontWeight: "900" },
  bannerSubtitle: { color: "#fff", fontSize: 12, lineHeight: 18 },
  bannerCtaBtn: { backgroundColor: BHX_YELLOW, alignSelf: "flex-start", borderRadius: 7, paddingHorizontal: 12, paddingVertical: 9 },
  bannerCtaText: { color: BHX_DARK_GREEN, fontSize: 11, fontWeight: "800" },
  bannerDots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 12 },
  bannerDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#ffffff66" },
  bannerDotActive: { width: 20, backgroundColor: BHX_YELLOW },
  flashHomeSection: { marginTop: 16, backgroundColor: "#fff", borderRadius: 12, paddingVertical: 14 },
  flashHomeHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, marginBottom: 12 },
  flashHomeTitle: { color: "#d32f2f", fontSize: 19, fontWeight: "900" },
  flashCountdownRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 7 },
  flashEndingText: { color: TEXT_MUTED, fontSize: 10, marginRight: 3 },
  flashTimeGroup: { alignItems: "center", gap: 2 },
  flashTimeBox: { minWidth: 27, height: 27, borderRadius: 4, backgroundColor: "#c83232", alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  flashTimeText: { color: "#fff", fontSize: 12, fontWeight: "900", fontVariant: ["tabular-nums"] },
  flashTimeLabel: { color: TEXT_MUTED, fontSize: 8, fontWeight: "600" },
  flashShopAllButton: { borderWidth: 1, borderColor: BHX_ORANGE, borderRadius: 5, paddingHorizontal: 10, paddingVertical: 9 },
  flashShopAllText: { color: BHX_ORANGE, fontSize: 10, fontWeight: "800" },
  flashProductRow: { paddingHorizontal: 12, gap: 10 },
  flashProductCard: { width: 145, backgroundColor: "#fff" },
  flashProductImageBox: { height: 130, backgroundColor: "#f7f8f7", borderRadius: 7, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  flashProductName: { color: TEXT_DARK, fontSize: 14, lineHeight: 19, minHeight: 38, marginTop: 7 },
  flashProductPrice: { color: BHX_ORANGE, fontSize: 16, fontWeight: "900", marginTop: 4 },
  flashOldPriceRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 },
  flashOriginalPrice: { color: "#6b7280", fontSize: 12, textDecorationLine: "line-through" },
  flashDiscountBadge: { color: "#fff", backgroundColor: "#d33b35", borderRadius: 3, overflow: "hidden", paddingHorizontal: 4, fontSize: 11, fontWeight: "800" },
  flashPageHeader: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#fff", borderRadius: 12, padding: 12, marginBottom: 14 },
  flashBackButton: { width: 38, height: 42, alignItems: "center", justifyContent: "center" },
  flashBackText: { color: BHX_ORANGE, fontSize: 36, lineHeight: 39 },
  flashPageTitle: { color: TEXT_DARK, fontSize: 19, fontWeight: "900" },
  flashPageSubtitle: { color: TEXT_MUTED, fontSize: 10, marginTop: 3 },
  loadMoreFooter: { paddingVertical: 18, alignItems: "center" },
  loadMoreButton: { width: "100%", maxWidth: 360 },
  trustBar: { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", borderRadius: 10, paddingVertical: 12, marginTop: 10 },
  trustItem: { flex: 1, minWidth: 0, alignItems: "center", gap: 5, paddingHorizontal: 3 },
  trustLabel: { color: TEXT_MUTED, fontSize: 9, textAlign: "center" },
  trustDivider: { width: 1, height: 26, backgroundColor: BORDER_COLOR },
  filterToolbar: { gap: 10, marginTop: 18, marginBottom: 12 },
  filterLeft: { flexDirection: "row", alignItems: "center" },
  filterResultCount: { color: TEXT_MUTED, fontSize: 13 },
  hiddenCategoryText: { color: BHX_GREEN, fontSize: 13, fontWeight: "700", marginTop: 2 },
  filterNumber: { color: BHX_GREEN, fontWeight: "800" },
  sortPillsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  sortPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: BORDER_COLOR },
  sortPillActive: { backgroundColor: BHX_GREEN, borderColor: BHX_GREEN },
  sortPillText: { color: TEXT_MUTED, fontSize: 10 },
  sortPillTextActive: { color: "#fff", fontWeight: "700" },
  scrollContent: { padding: 16, paddingBottom: 20 },
  hero: { minHeight: 176, borderRadius: 18, backgroundColor: "#e8f2e5", padding: 19, overflow: "hidden", justifyContent: "center" },
  heroKicker: { color: "#57936e", fontSize: 9, fontWeight: "900", letterSpacing: 1.1, marginBottom: 8 },
  heroTitle: { color: "#193d2d", fontSize: 23, fontWeight: "900", letterSpacing: -0.7 },
  heroTitleAccent: { color: "#278455", fontSize: 23, fontWeight: "900", letterSpacing: -0.7 },
  heroCaption: { color: "#66776b", fontSize: 10, lineHeight: 15, maxWidth: "76%", marginTop: 8 },
  heroDecoration: { position: "absolute", right: 5, top: 34, width: 105, height: 105, borderRadius: 55, backgroundColor: "#d2e7bd", alignItems: "center", justifyContent: "center" },
  heroBag: { fontSize: 55 },
  sectionHeading: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 23, marginBottom: 11 },
  eyebrow: { color: "#57936e", fontSize: 9, fontWeight: "900", letterSpacing: 1.1 },
  sectionTitle: { color: TEXT_DARK, fontSize: 17, fontWeight: "900", marginTop: 3 },
  categoryRow: { gap: 8, paddingRight: 8 },
  categoryChip: { width: 83, height: 78, borderRadius: 12, backgroundColor: "#fff", borderColor: "#e9eee8", borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  categoryChipActive: { backgroundColor: "#eef7ef", borderColor: "#78aa88" },
  categoryEmoji: { fontSize: 23, marginBottom: 4 },
  categoryName: { color: "#59665e", fontSize: 9, fontWeight: "700", textAlign: "center" },
  refreshButton: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#eaf3e9" },
  refreshText: { color: BHX_GREEN, fontSize: 10, fontWeight: "800" },
  productGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  productCard: { width: "48.5%", backgroundColor: "#fff", borderColor: "#edf0ec", borderWidth: 1, borderRadius: 13, padding: 9 },
  productCardHover: { borderColor: "#9fd5b6" },
  productOpenArea: { flex: 1 },
  productCardActive: { borderColor: BHX_GREEN },
  badgeRow: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  discountBadgeText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  hotBadge: { backgroundColor: BHX_YELLOW, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 3 },
  hotBadgeText: { color: BHX_RED, fontSize: 11, fontWeight: "900" },
  productBody: { flex: 1 },
  fastDeliveryTag: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 5 },
  fastDeliveryText: { color: BHX_ORANGE, fontSize: 12 },
  priceContainer: { marginTop: 8 },
  stepperContainer: { marginTop: "auto", paddingTop: 10 },
  addCartBtn: { minHeight: 36, backgroundColor: BHX_GREEN, borderRadius: 7, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  addCartBtnText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  stepperBox: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: BHX_GREEN, borderRadius: 7, overflow: "hidden" },
  stepperBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", backgroundColor: "#eef8f1" },
  stepperBtnPlus: { backgroundColor: BHX_GREEN },
  stepperQtyText: { color: TEXT_DARK, fontSize: 15, fontWeight: "800", textAlign: "center" },
  productImageBox: { height: 123, borderRadius: 10, backgroundColor: "#f7f8f5", alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 9 },
  productImage: { width: "90%", height: "90%" },
  productEmoji: { fontSize: 40 },
  productCategory: { color: "#5f7266", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  productName: { color: "#26372c", fontWeight: "800", fontSize: 15, lineHeight: 21, minHeight: 42, marginTop: 4 },
  stockLabel: { color: "#2b7550", fontSize: 12, marginTop: 5 },
  productFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  productPrice: { color: "#1e573b", fontSize: 16, fontWeight: "900", flexShrink: 1 },
  originalPrice: { color: "#6b7280", fontSize: 12, marginTop: 2, textDecorationLine: "line-through" },
  productSaving: { color: "#c53b32", fontSize: 12, fontWeight: "800", marginTop: 2 },
  addButton: { width: 29, height: 29, borderRadius: 9, backgroundColor: "#eaf3ea", alignItems: "center", justifyContent: "center", marginLeft: 4 },
  addButtonText: { color: BHX_GREEN, fontSize: 22, lineHeight: 25, fontWeight: "600" },
  centerState: { minHeight: 170, alignItems: "center", justifyContent: "center" },
  stateText: { color: TEXT_MUTED, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 7 },
  emptyState: { alignItems: "center", justifyContent: "center", paddingVertical: 55, paddingHorizontal: 18 },
  emptyEmoji: { fontSize: 51, marginBottom: 9 },
  emptyTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "900", textAlign: "center" },
  emptyCta: { marginTop: 18, alignSelf: "stretch" },
  guestRestrictedState: { flex: 1, minHeight: 400, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 48, backgroundColor: "#f4f4f4" },
  guestRestrictedIllustration: { width: 142, height: 142, borderRadius: 71, alignItems: "center", justifyContent: "center", marginBottom: 28, backgroundColor: "#e7f4ec" },
  guestRestrictedTitle: { color: "#4b5563", fontSize: 22, lineHeight: 30, fontWeight: "600", textAlign: "center" },
  guestRestrictedActions: { width: "100%", maxWidth: 360, marginTop: 24 },
  guestRestrictedButton: { width: "100%", minHeight: 52, borderRadius: 4 },
  guestRestrictedHomeButton: { borderWidth: 1, borderColor: BHX_GREEN, backgroundColor: "transparent" },
  errorCard: { backgroundColor: "#fff", borderRadius: 13, padding: 17, borderWidth: 1, borderColor: "#f0dfda" },
  errorTitle: { color: "#a3443c", fontSize: 14, fontWeight: "900" },
  errorText: { color: "#785f5b", fontSize: 11, lineHeight: 17, marginTop: 6 },
  apiHint: { color: "#89948b", fontSize: 9, marginTop: 8 },
  button: { minHeight: 45, borderRadius: 10, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, marginTop: 13 },
  buttonText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  buttonSecondary: { backgroundColor: "#edf5ed" },
  buttonSecondaryText: { color: BHX_GREEN },
  buttonDisabled: { opacity: 0.65 },
  ordersScreen: { flex: 1, backgroundColor: "#f4f4f4" },
  invoiceText: { color: TEXT_DARK, fontSize: 13, lineHeight: 20, marginTop: 5 },
  ordersTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "900", textAlign: "center", paddingVertical: 13, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e5e7eb" },
  orderFilterScroll: { height: 48, flexGrow: 0, flexShrink: 0 },
  orderFilterRow: { paddingHorizontal: 14, alignItems: "center", gap: 8 },
  orderFilterChip: { paddingHorizontal: 14, paddingVertical: 4, borderRadius: 24, backgroundColor: "#e4eaf7" },
  orderFilterChipActive: { backgroundColor: "#328656" },
  orderFilterText: { color: "#344054", fontSize: 10, fontWeight: "600" },
  orderFilterTextActive: { color: "#fff" },
  orderListContent: { padding: 14, paddingTop: 4, paddingBottom: 20 },
  orderListCard: { backgroundColor: "#fff", borderRadius: 14, padding: 12, marginBottom: 12 },
  orderListHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 },
  orderListNumber: { flex: 1, color: TEXT_DARK, fontSize: 12, fontWeight: "900" },
  orderViewLink: { color: "#344054", fontSize: 10, fontWeight: "700" },
  orderPickup: { flexDirection: "row", alignItems: "center", gap: 9, borderRadius: 9, backgroundColor: "#f0f3fa", padding: 10 },
  orderPickupIcon: { color: "#78857c", fontSize: 15 },
  orderPickupText: { flex: 1, color: "#586273", fontSize: 10, fontWeight: "600" },
  orderThumbnailRow: { flexDirection: "row", gap: 8, paddingVertical: 13, minHeight: 83, alignItems: "center" },
  orderThumbnailBox: { width: 57, height: 68, borderRadius: 7, backgroundColor: "#f7f8f5", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  orderThumbnail: { width: "90%", height: "90%" },
  orderMoreOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "#17202b99", alignItems: "center", justifyContent: "center" },
  orderMoreText: { color: "#fff", fontSize: 17, fontWeight: "900" },
  orderListTotals: { borderTopWidth: 1, borderTopColor: "#edf0ec", paddingTop: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 },
  orderListStatus: { color: BHX_GREEN, fontSize: 11, fontWeight: "800", flexShrink: 1 },
  orderListTotal: { color: TEXT_DARK, fontSize: 11, fontWeight: "700" },
  orderListActions: { flexDirection: "row", marginHorizontal: -12, marginTop: 12, borderTopWidth: 1, borderTopColor: "#edf0ec" },
  orderListAction: { flex: 1, alignItems: "center", paddingVertical: 12 },
  orderListActionText: { color: TEXT_DARK, fontSize: 10, fontWeight: "800" },
  orderDetailHeading: { minHeight: 52, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: "#edf0ec" },
  orderBack: { position: "absolute", left: 13, height: 44, justifyContent: "center", paddingHorizontal: 5 },
  orderBackText: { color: TEXT_DARK, fontSize: 34, lineHeight: 38 },
  orderDetailTitle: { color: TEXT_DARK, fontSize: 15, fontWeight: "900", maxWidth: "82%" },
  orderDetailContent: { padding: 14, paddingBottom: 20 },
  orderInfoCard: { backgroundColor: "#fff", borderRadius: 13, padding: 15, marginBottom: 12 },
  orderInfoTop: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginBottom: 10 },
  orderInfoLabel: { color: "#59636f", fontSize: 13, fontWeight: "900" },
  orderInfoDate: { color: "#67717d", fontSize: 10, textAlign: "right" },
  orderAddress: { color: TEXT_DARK, fontSize: 14, lineHeight: 20 },
  orderStatusText: { color: TEXT_DARK, fontSize: 11, fontWeight: "800", marginTop: 10 },
  orderRecipientText: { color: TEXT_DARK, fontSize: 12, marginTop: 6, lineHeight: 17 },
  soldOutBtn: { backgroundColor: "#e2e8f0" },
  soldOutBtnText: { color: "#64748b" },
  soldOutDetailBtn: { minHeight: 46, borderRadius: 10 },
  toastWrap: { position: "absolute", left: 0, right: 0, bottom: 90, alignItems: "center", paddingHorizontal: 16, zIndex: 9999, elevation: 30 },
  toastBox: { maxWidth: 420, backgroundColor: "rgba(15, 23, 42, 0.92)", borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11 },
  toastText: { color: "#ffffff", fontSize: 13, fontWeight: "600", textAlign: "center", lineHeight: 18 },
  orderItemsCard: { backgroundColor: "#fff", borderRadius: 13, paddingHorizontal: 12, paddingTop: 5, paddingBottom: 12, marginBottom: 12 },
  orderItemRow: { flexDirection: "row", alignItems: "center", minHeight: 92, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#edf0ec", gap: 10 },
  orderItemImageBox: { width: 65, height: 72, alignItems: "center", justifyContent: "center", backgroundColor: "#fff", borderRadius: 7, overflow: "hidden" },
  orderItemImage: { width: "90%", height: "90%" },
  orderItemInfo: { flex: 1 },
  orderItemName: { color: "#344054", fontSize: 12, lineHeight: 18 },
  orderItemQuantity: { color: "#8b95a1", fontSize: 11, marginTop: 5 },
  orderItemAmount: { alignItems: "flex-end", maxWidth: 100 },
  orderItemPrice: { color: TEXT_DARK, fontSize: 13, fontWeight: "900" },
  orderItemUnitPrice: { color: "#9aa2ad", fontSize: 10, marginTop: 5, textDecorationLine: "line-through" },
  orderTotals: { paddingTop: 10 },
  orderDetailActions: { flexDirection: "row", backgroundColor: "#fff", paddingHorizontal: 14, paddingVertical: 10, gap: 10, borderTopWidth: 1, borderTopColor: "#e8ebe8" },
  orderActionSecondary: { flex: 1, minHeight: 45, borderRadius: 10, borderWidth: 1, borderColor: "#cfd7d0", alignItems: "center", justifyContent: "center" },
  orderActionSecondaryText: { color: "#56615a", fontSize: 13, fontWeight: "700" },
  orderActionPrimary: { flex: 1.3, minHeight: 45, borderRadius: 10, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center" },
  orderActionPrimaryText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  pageContent: { padding: 18, paddingBottom: 25 },
  pageTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "900", marginTop: 4, marginBottom: 17 },
  cartRow: { flexDirection: "row", gap: 12, backgroundColor: "#fff", borderRadius: 12, padding: 10, marginBottom: 9, borderWidth: 1, borderColor: "#edf0ec" },
  cartThumb: { width: 67, height: 67, backgroundColor: "#f5f7f3", borderRadius: 9, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  cartImage: { width: "90%", height: "90%" },
  cartInfo: { flex: 1, minWidth: 0, justifyContent: "center" },
  cartRemoveButton: { position: "absolute", top: 2, left: 2, zIndex: 1, width: 20, height: 20, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: BHX_RED, backgroundColor: "#fff" },
  cartRemoveButtonPressed: { backgroundColor: "#fef2f2" },
  cartDesktopLayout: { flexDirection: "row", alignItems: "flex-start", gap: 20 },
  cartItemListCol: { flex: 1, minWidth: 0 },
  cartSummaryCol: { width: 340, marginTop: 0 },
  cartStepperRow: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 9, borderWidth: 1, borderColor: BORDER_COLOR, borderRadius: 7, overflow: "hidden" },
  cartStepperBtn: { width: 36, height: 34, alignItems: "center", justifyContent: "center", backgroundColor: "#f1f5f9" },
  cartStepperBtnPlus: { backgroundColor: BHX_GREEN },
  cartStepperQty: { minWidth: 38, paddingHorizontal: 6, textAlign: "center", color: TEXT_DARK, fontSize: 13, fontWeight: "700" },
  cartName: { color: "#435349", fontSize: 11, fontWeight: "800" },
  cartPriceRow: { alignItems: "flex-start", gap: 3, marginTop: 4 },
  cartOriginalPrice: { color: TEXT_MUTED, fontSize: 12, textDecorationLine: "line-through" },
  cartPrice: { color: BHX_GREEN, fontWeight: "900", fontSize: 14 },
  cartSaving: { color: "#df4c42", fontSize: 10, fontWeight: "800", marginTop: 3 },
  quantityControl: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 7 },
  quantityButton: { width: 25, height: 25, borderWidth: 1, borderColor: "#e2e9e1", borderRadius: 7, alignItems: "center", justifyContent: "center" },
  quantityText: { color: "#526157", fontSize: 16 },
  quantityValue: { color: TEXT_DARK, fontSize: 11, fontWeight: "800" },
  summaryCard: { backgroundColor: "#fff", borderRadius: 13, padding: 15, marginTop: 10, borderWidth: 1, borderColor: "#edf0ec" },
  summaryLine: { flexDirection: "row", justifyContent: "space-between", marginVertical: 5 },
  summaryLabel: { color: TEXT_MUTED, fontSize: 11 },
  summaryValue: { color: "#34463b", fontSize: 11, fontWeight: "800" },
  summaryDiscount: { color: "#df4c42", fontSize: 11, fontWeight: "800" },
  freeShipping: { color: "#258256", fontSize: 11, fontWeight: "800" },
  summaryTotal: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: "#edf0ec", marginTop: 10, paddingTop: 13 },
  summaryTotalLabel: { color: TEXT_DARK, fontSize: 12, fontWeight: "800" },
  summaryTotalValue: { color: "#176843", fontSize: 17, fontWeight: "900" },
  orderCard: { backgroundColor: "#fff", borderRadius: 14, padding: 16, borderColor: "#e7eee6", borderWidth: 1 },
  orderCheck: { width: 34, height: 34, lineHeight: 34, borderRadius: 17, overflow: "hidden", textAlign: "center", color: BHX_GREEN, backgroundColor: "#e8f5eb", fontWeight: "900", fontSize: 19, marginBottom: 10 },
  orderTitle: { color: TEXT_DARK, fontSize: 14, fontWeight: "900" },
  orderCode: { color: BHX_GREEN, fontSize: 13, fontWeight: "900", marginVertical: 12 },
  profileCard: { backgroundColor: "#e8f2e5", borderRadius: 15, alignItems: "center", padding: 20 },
  profileEmoji: { fontSize: 39, marginBottom: 8 },
  infoCard: { backgroundColor: "#fff", borderRadius: 13, padding: 16, marginTop: 13 },
  infoTitle: { color: TEXT_DARK, fontSize: 13, fontWeight: "900" },
  voucherRow: { minHeight: 43, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#edf0ec", marginTop: 8, paddingTop: 7 },
  voucherLabel: { color: "#344054", fontSize: 13, fontWeight: "700" },
  voucherAction: { color: "#83909c", fontSize: 12 },
  voucherRemove: { color: "#b0443c", fontSize: 11, textAlign: "right", marginBottom: 5 },
  voucherBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#14221966" },
  voucherSheet: { height: "94%", backgroundColor: "#f5f5f5", borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: "hidden" },
  voucherHeading: { minHeight: 64, paddingHorizontal: 12, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#eee", flexDirection: "row", alignItems: "center", gap: 10 },
  voucherTitle: { flex: 1, color: "#222", fontSize: 20, fontWeight: "600" },
  voucherCloseButton: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  voucherClose: { color: "#fff", backgroundColor: "#9da8ba", overflow: "hidden", borderRadius: 20, width: 30, height: 30, textAlign: "center", lineHeight: 28, fontSize: 25 },
  voucherCodeRow: { flexDirection: "row", gap: 9, padding: 14, backgroundColor: "#fff", marginBottom: 8 },
  voucherInput: { flex: 1, minHeight: 48, backgroundColor: "#fff", borderColor: "#dce3e9", borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, color: TEXT_DARK, fontSize: 14 },
  voucherAdd: { width: 86, borderRadius: 6, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center" },
  voucherAddText: { color: "#fff", fontSize: 14, fontWeight: "900" },
  voucherHistoryButton: { paddingHorizontal: 8, paddingVertical: 10 },
  voucherHistoryButtonText: { color: "#ee4d2d", fontSize: 13, fontWeight: "700" },
  voucherExploreRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, backgroundColor: "#fff", paddingHorizontal: 12, paddingBottom: 12 },
  voucherExploreButton: { width: "100%", minHeight: 42, borderWidth: 1, borderColor: "#f1c2b7", borderRadius: 7, alignItems: "center", justifyContent: "center" },
  voucherExploreText: { color: "#ee4d2d", fontSize: 13, fontWeight: "700" },
  voucherDiscoverHero: { margin: 12, minHeight: 118, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 18, justifyContent: "center", backgroundColor: "#f4512a", overflow: "hidden" },
  voucherDiscoverHeroSmall: { color: "#fff2d8", fontSize: 11, fontWeight: "800", letterSpacing: 2 },
  voucherDiscoverHeroTitle: { color: "#fff", fontSize: 27, lineHeight: 33, fontWeight: "900", letterSpacing: 0.5 },
  voucherDiscoverHeroText: { color: "#fff7ed", fontSize: 12, marginTop: 4 },
  voucherDiscoverGuide: { paddingHorizontal: 20, paddingTop: 7, paddingBottom: 17, gap: 8 },
  voucherDiscoverEmpty: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingTop: 26, paddingBottom: 36, gap: 9 },
  voucherDiscoverEmptyTitle: { color: TEXT_DARK, fontSize: 14, fontWeight: "800", textAlign: "center" },
  voucherDiscoverEmptyText: { maxWidth: 360, color: TEXT_MUTED, fontSize: 12, lineHeight: 18, textAlign: "center" },
  voucherDiscoverEmptyButton: { marginTop: 5, minHeight: 40, borderRadius: 8, backgroundColor: "#ee4d2d", paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  voucherDiscoverEmptyButtonText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  voucherDiscoverGuideText: { color: "#344054", fontSize: 13, lineHeight: 20 },
  voucherDiscoverGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 12, paddingBottom: 18 },
  voucherDiscoverCard: { width: "48.5%", minHeight: 214, flexDirection: "row", backgroundColor: "#fff", borderWidth: 1, borderColor: "#e7e7e7", borderRadius: 10, overflow: "hidden", elevation: 1, shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 3 },
  voucherDiscoverBadge: { width: 72, paddingHorizontal: 5, paddingVertical: 14, backgroundColor: "#f4512a", alignItems: "center", justifyContent: "center", gap: 7 },
  voucherDiscoverBadgeIcon: { color: "#ffe084", fontSize: 24, fontWeight: "900" },
  voucherDiscoverBadgeValue: { color: "#fff", fontSize: 11, textAlign: "center", fontWeight: "900", lineHeight: 15 },
  voucherDiscoverBadgeBrand: { color: "#fff", fontSize: 9, fontWeight: "800", letterSpacing: 0.7 },
  voucherDiscoverInfo: { flex: 1, minWidth: 0, paddingHorizontal: 9, paddingVertical: 12, justifyContent: "center" },
  voucherDiscoverName: { color: "#1d2939", fontSize: 16, lineHeight: 20, fontWeight: "800" },
  voucherDiscoverDetail: { color: "#475467", fontSize: 10, lineHeight: 15, marginTop: 2 },
  voucherDiscoverSave: { marginTop: 10, minHeight: 31, borderRadius: 5, alignItems: "center", justifyContent: "center", backgroundColor: "#f4512a" },
  voucherDiscoverSaveDisabled: { backgroundColor: "#d0d5dd" },
  voucherDiscoverSaveText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  voucherDiscoverSaveTextDisabled: { color: "#667085" },
  voucherDiscoverConditions: { color: "#447bc3", fontSize: 10, textAlign: "center", marginTop: 5, fontWeight: "700" },
  voucherFilterChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 16, backgroundColor: "#f2f3f5" },
  voucherFilterChipActive: { backgroundColor: "#ee4d2d" },
  voucherFilterText: { color: TEXT_MUTED, fontSize: 13 },
  voucherFilterTextActive: { color: "#fff", fontWeight: "700" },
  voucherHistoryTabs: { flexDirection: "row", backgroundColor: "#fff", marginBottom: 10 },
  voucherHistoryTab: { flex: 1, alignItems: "center", paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: "transparent" },
  voucherHistoryTabActive: { borderBottomColor: "#ee4d2d" },
  voucherHistoryTabText: { color: TEXT_MUTED, fontSize: 15 },
  voucherHistoryTabTextActive: { color: "#ee4d2d", fontWeight: "800" },
  voucherHistoryCard: { flexDirection: "row", gap: 12, marginHorizontal: 12, marginBottom: 10, padding: 14, backgroundColor: "#fff", borderRadius: 8 },
  voucherHistoryIcon: { width: 70, minHeight: 86, backgroundColor: "#f6a89b", alignItems: "center", justifyContent: "center" },
  voucherHistoryIconText: { color: "#fff", fontSize: 30, fontWeight: "900" },
  voucherSaveLater: { width: 66, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  voucherSaveLaterText: { color: "#ee4d2d", borderWidth: 1, borderColor: "#ee4d2d", borderRadius: 4, paddingHorizontal: 7, paddingVertical: 7, fontSize: 13, textAlign: "center" },
  voucherSubheading: { color: "#222", fontSize: 17, fontWeight: "700", marginBottom: 18 },
  voucherList: { flex: 1 },
  voucherListContent: { paddingBottom: 12 },
  voucherSection: { backgroundColor: "#fff", paddingHorizontal: 12, paddingTop: 20, paddingBottom: 6, marginBottom: 10 },
  voucherEmptyText: { color: TEXT_MUTED, fontSize: 14, paddingBottom: 16 },
  voucherCard: { backgroundColor: "#fff", borderRadius: 3, borderColor: "#ececec", borderWidth: 1, marginBottom: 14, overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1 },
  voucherCardUnavailable: { backgroundColor: "#dfe3e8", borderColor: "#c3cbd5" },
  voucherUseBtnUnavailable: { backgroundColor: "#87929e" },
  voucherUnavailableText: { color: "#6b7280", fontSize: 13, lineHeight: 19, paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#eee", borderStyle: "dashed" },
  voucherCardTop: { flexDirection: "row", alignItems: "stretch", minHeight: 132 },
  voucherBadge: { width: 98, paddingHorizontal: 6, paddingVertical: 18, backgroundColor: BHX_GREEN, alignItems: "center", justifyContent: "center", gap: 6 },
  voucherBadgeUnavailable: { backgroundColor: "#b9dcd5" },
  voucherPerforation: { position: "absolute", left: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: "#fff" },
  voucherBadgeText: { color: "#fff", fontWeight: "800", fontSize: 15, textAlign: "center" },
  voucherBrand: { color: "#fff", fontSize: 10, fontWeight: "600", letterSpacing: 1 },
  voucherInfo: { flex: 1, minWidth: 0, paddingLeft: 12, paddingVertical: 14, justifyContent: "center" },
  voucherName: { color: "#222", fontSize: 17, lineHeight: 23, fontWeight: "700" },
  voucherMuted: { color: "#999" },
  voucherMinimum: { color: "#444", fontSize: 14, lineHeight: 20, marginTop: 4 },
  voucherPromotionName: { color: "#888", fontSize: 11, marginTop: 4 },
  voucherExpiry: { color: "#6b7280", fontSize: 13, lineHeight: 18, marginTop: 5 },
  voucherUsage: { color: "#ee4d2d", fontSize: 12, fontWeight: "600", paddingVertical: 5 },
  voucherSelectTarget: { width: 46, alignItems: "center", justifyContent: "center" },
  voucherRadio: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: "#aaa", alignItems: "center", justifyContent: "center" },
  voucherRadioSelected: { backgroundColor: BHX_GREEN, borderColor: BHX_GREEN },
  voucherRadioUnavailable: { backgroundColor: "#eee", borderColor: "#ccc" },
  voucherRadioCheck: { color: "#fff", fontSize: 17, fontWeight: "700", lineHeight: 21 },
  voucherFooter: { backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#eee", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 20, gap: 6 },
  voucherFooterHint: { color: "#777", fontSize: 13 },
  voucherFooterSaving: { color: "#333", fontSize: 14, fontWeight: "600" },
  voucherSavingAmount: { color: "#ee4d2d", fontWeight: "800" },
  voucherConfirm: { backgroundColor: BHX_GREEN, borderRadius: 6, minHeight: 48, marginTop: 6 },
  voucherUse: { color: "#1f7f5b", fontSize: 14, fontWeight: "900" },
  voucherDescription: { color: "#d58b3d", fontSize: 11, lineHeight: 16, marginTop: 8 },
  voucherMessage: { color: "#b0443c", fontSize: 12, marginVertical: 8, marginHorizontal: 14 },
  accountPageHeading: { minHeight: 54, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: 12, marginBottom: 10, position: "relative" },
  accountBackButton: { position: "absolute", left: 7, top: 5, zIndex: 1, width: 42, height: 44, justifyContent: "center" },
  accountBack: { color: TEXT_DARK, fontSize: 34, lineHeight: 40 },
  accountPageTitle: { color: TEXT_DARK, fontSize: 17, fontWeight: "900" },
  profileMenuRow: { minHeight: 55, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: "#edf0ec", marginTop: 12, paddingTop: 7 },
  profileMenuIcon: { width: 35, color: "#78857c", fontSize: 21 },
  profileMenuText: { flex: 1, color: "#29352f", fontSize: 14 },
  profileMenuArrow: { color: "#111", fontSize: 29, fontWeight: "700" },
  genderText: { color: "#293443", fontSize: 16 },
  accountInput: { minHeight: 53, borderWidth: 1, borderColor: "#dce3e9", borderRadius: 10, paddingHorizontal: 14, color: TEXT_DARK, fontSize: 16, marginBottom: 12, justifyContent: "center" },
  phoneReadonly: { backgroundColor: "#e5eaf6", borderColor: "#e5eaf6", paddingTop: 8, fontSize: 16 },
  phoneHint: { color: "#98a0ac", fontSize: 12 },
  deleteHint: { color: "#293443", fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 22 },
  deleteLink: { color: "#c44343", textDecorationLine: "underline", fontSize: 16, textAlign: "center", marginTop: 12, marginBottom: 5 },
  receiverLine: { color: "#293443", fontSize: 15, marginTop: 5, marginBottom: 10 },
  receiverPhone: { fontWeight: "900" },
  bottomNav: { backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#e9ede8", flexShrink: 0, paddingBottom: 3 },
  bottomNavInner: { width: "100%", maxWidth: 1200, alignSelf: "center", flexDirection: "row", alignItems: "center", minHeight: 60 },
  navItem: { flex: 1, minWidth: 0, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 4 },
  navIconWrapper: { width: 30, height: 24, alignItems: "center", justifyContent: "center" },
  bottomNavBadge: { position: "absolute", top: -5, right: -6, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: BHX_RED, alignItems: "center", justifyContent: "center" },
  bottomNavBadgeText: { color: "#fff", fontSize: 9, fontWeight: "800" },
  navLabelActive: { color: BHX_GREEN, fontWeight: "800" },
  navIcon: { color: "#849087", fontSize: 20, fontWeight: "700", height: 24 },
  navLabel: { color: "#849087", fontSize: 9, fontWeight: "600" },
  navActive: { color: BHX_GREEN, fontWeight: "900" },
  navBadge: { color: "#fff", backgroundColor: "#dc5a42", overflow: "hidden", borderRadius: 8, fontSize: 9, fontWeight: "900" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#14221988" },
  productDetailScreen: { flex: 1, backgroundColor: "#f7f9f6" },
  productDetailTopBar: { backgroundColor: "#fff", paddingHorizontal: 14, paddingTop: 7, paddingBottom: 9, borderBottomWidth: 1, borderBottomColor: "#edf0ec" },
  productDetailSearchBar: { height: 44, backgroundColor: "#f4f6f2", borderRadius: 11, paddingLeft: 12, paddingRight: 5, flexDirection: "row", alignItems: "center" },
  productDetailHeader: { minHeight: 56, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#e8ebe8", alignItems: "center", justifyContent: "center", paddingHorizontal: 56 },
  productDetailBack: { position: "absolute", left: 14, top: 6, width: 42, height: 44, justifyContent: "center", zIndex: 1 },
  productDetailBackText: { color: TEXT_DARK, fontSize: 37, lineHeight: 41 },
  productDetailHeaderTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "900" },
  productDetailContent: { paddingBottom: 20 },
  productDetailImageBox: { height: 350, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  productDetailImage: { width: "92%", height: "92%" },
  flashSaleBanner: { backgroundColor: "#ff8c19", paddingHorizontal: 18, paddingVertical: 13 },
  flashSaleTitle: { color: "#fff", fontSize: 17, fontWeight: "900" },
  flashSaleText: { color: "#fff", fontSize: 12, fontWeight: "700", marginTop: 4 },
  productDetailInfo: { backgroundColor: "#fff", padding: 18, marginTop: 10 },
  productDetailDescription: { color: TEXT_MUTED, fontSize: 14, lineHeight: 22, paddingHorizontal: 18, marginTop: 0, textAlign: "left" },
  relatedProductsSection: { backgroundColor: "#fff", marginTop: 10, paddingVertical: 16 },
  relatedProductsTitle: { color: TEXT_DARK, fontSize: 16, fontWeight: "800", paddingHorizontal: 18, marginBottom: 12 },
  relatedProductsRow: { paddingHorizontal: 18, gap: 10 },
  relatedProductCard: { width: 140, borderRadius: 10, borderWidth: 1, borderColor: BORDER_COLOR, padding: 8 },
  relatedProductImageBox: { height: 110, backgroundColor: "#f7faf8", borderRadius: 8, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  relatedProductName: { color: TEXT_DARK, fontSize: 12, lineHeight: 17, minHeight: 34, marginTop: 8 },
  relatedProductPrice: { color: BHX_GREEN, fontSize: 13, fontWeight: "800", marginTop: 5 },
  productDetailName: { color: TEXT_DARK, fontSize: 22, fontWeight: "900", lineHeight: 30, marginTop: 6 },
  productDetailPriceBlock: { marginTop: 16 },
  productDetailPriceRow: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 9 },
  productDetailPrice: { color: BHX_GREEN, fontSize: 25, fontWeight: "900" },
  productDetailOriginalPrice: { color: "#8b95a1", fontSize: 15, textDecorationLine: "line-through" },
  productDetailSaving: { color: "#df4c42", fontSize: 13, fontWeight: "800", marginTop: 7 },
  discountBadge: { backgroundColor: "#df4c42", overflow: "hidden", borderRadius: 5, paddingHorizontal: 6, paddingVertical: 3 },
  productDetailStock: { color: BHX_GREEN, fontSize: 13, fontWeight: "800", marginTop: 16 },
  productDetailAction: { backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#e8ebe8", paddingHorizontal: 18, paddingTop: 12, paddingBottom: 16 },
  productDetailQuantityControl: { minHeight: 45, borderRadius: 10, backgroundColor: "#eaf3ea", flexDirection: "row", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  productDetailQuantityButton: { width: 58, height: 45, alignItems: "center", justifyContent: "center" },
  productDetailQuantityButtonText: { color: BHX_GREEN, fontSize: 26, lineHeight: 30, fontWeight: "700" },
  productDetailQuantityValue: { minWidth: 54, color: TEXT_DARK, fontSize: 17, fontWeight: "900", textAlign: "center" },
  checkoutSheet: { maxHeight: "92%", backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18 },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "#d7ded7", alignSelf: "center", marginBottom: 15 },
  checkoutContent: { paddingBottom: 10 },
  checkoutTitle: { color: TEXT_DARK, fontSize: 21, fontWeight: "900", marginTop: 4 },
  checkoutDescription: { color: TEXT_MUTED, fontSize: 11, marginTop: 5, marginBottom: 14 },
  registerInfoCard: { width: "100%", maxWidth: 720, alignSelf: "center", padding: 24, marginTop: 10 },
  inputLabel: { color: "#536257", fontSize: 10, fontWeight: "900", letterSpacing: 0.8, marginTop: 2, marginBottom: 14 },
  formInput: { minHeight: 48, marginBottom: 10, backgroundColor: "#fbfcfa", borderWidth: 1, borderColor: "#dfe7df", borderRadius: 10, paddingHorizontal: 14, color: TEXT_DARK, fontSize: 14 },
  addressInput: { minHeight: 62, textAlignVertical: "top", paddingTop: 10 },
  noteInput: { minHeight: 48, textAlignVertical: "top", paddingTop: 9 },
  orderError: { color: "#a33e36", fontSize: 11, backgroundColor: "#fff1ef", borderRadius: 8, padding: 10, marginTop: 10 },
  phoneAvailability: { fontSize: 11, paddingHorizontal: 9, paddingTop: 0, paddingBottom: 9, marginTop: -6 },
  phoneAvailable: { color: BHX_GREEN },
  phoneUnavailable: { color: "#a33e36" },
  accountMessage: { color: BHX_GREEN, fontSize: 11, marginTop: 10, textAlign: "center" },
  accountLink: { color: BHX_GREEN, fontSize: 13, fontWeight: "700", textAlign: "center", marginTop: 14 },
  checkoutTotal: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: "#edf0ec", paddingTop: 13, marginTop: 15 },
  cancelCheckout: { alignItems: "center", paddingVertical: 12 },
  cancelText: { color: TEXT_MUTED, fontSize: 11, fontWeight: "700" },
  successContent: { alignItems: "stretch", paddingBottom: 10 },
  successIcon: { width: 52, height: 52, lineHeight: 52, borderRadius: 26, overflow: "hidden", textAlign: "center", backgroundColor: "#e8f5eb", color: BHX_GREEN, fontSize: 27, fontWeight: "900", alignSelf: "center", marginBottom: 17 },
  successTitle: { color: TEXT_DARK, fontSize: 20, fontWeight: "900", textAlign: "center", marginTop: 8, marginBottom: 18 },
  successCode: { color: BHX_GREEN, fontSize: 16, fontWeight: "900", textAlign: "center", padding: 12, backgroundColor: "#f2f7f1", borderRadius: 9 },
});
