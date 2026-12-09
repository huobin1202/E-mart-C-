// Same rules as backend Helpers/ContactRules.cs, checked before sending so the form can point at the mistake.

// Returns an error message, or "" when the phone is empty or a valid Vietnamese number (10 digits, starting with 0).
export function phoneError(value, label = "Số điện thoại") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let phone = raw.replace(/[\s().-]/g, "");
  if (phone.startsWith("+84")) phone = `0${phone.slice(3)}`;
  else if (phone.startsWith("84") && phone.length === 11) phone = `0${phone.slice(2)}`;
  return /^0[2-9][0-9]{8}$/.test(phone) ? "" : `${label} không hợp lệ. Nhập 10 chữ số, bắt đầu bằng 0 (VD: 0901234567).`;
}

// Staff birth date: not in the future, at least 15 and at most 100 years old.
export function staffBirthDateError(value) {
  if (!value) return "";
  const dob = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return "Ngày sinh không hợp lệ.";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yearsAgo = (years) => new Date(today.getFullYear() - years, today.getMonth(), today.getDate());
  if (dob > today) return "Ngày sinh không được ở tương lai.";
  if (dob > yearsAgo(15)) return "Nhân viên phải đủ 15 tuổi.";
  if (dob < yearsAgo(100)) return "Ngày sinh không hợp lệ.";
  return "";
}

// yyyy-mm-dd of the latest allowed staff birth date, for <input type="date" max>.
export function latestStaffBirthDate() {
  const today = new Date();
  const d = new Date(today.getFullYear() - 15, today.getMonth(), today.getDate());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
