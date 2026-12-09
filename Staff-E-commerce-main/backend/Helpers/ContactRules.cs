using System.Text.RegularExpressions;

namespace backend.Helpers;

// Shared checks for phone numbers and birth dates typed in staff/supplier forms.
public static class ContactRules
{
    // Vietnamese numbers: 0 + 9 digits (mobile 03/05/07/08/09, landline 02x). Spaces, dots, dashes and +84 are accepted.
    private static readonly Regex VietnamesePhone = new("^0[2-9][0-9]{8}$", RegexOptions.Compiled);

    // Returns the phone in 0xxxxxxxxx form, null when empty; throws ArgumentException (→ 400) when it is not a phone number.
    public static string? NormalizeOptionalPhone(string? value, string label = "Số điện thoại")
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var phone = Regex.Replace(value.Trim(), @"[\s().-]", string.Empty);
        if (phone.StartsWith("+84", StringComparison.Ordinal)) phone = $"0{phone[3..]}";
        else if (phone.StartsWith("84", StringComparison.Ordinal) && phone.Length == 11) phone = $"0{phone[2..]}";
        if (!VietnamesePhone.IsMatch(phone))
            throw new ArgumentException($"{label} không hợp lệ. Nhập 10 chữ số, bắt đầu bằng 0 (VD: 0901234567).");
        return phone;
    }

    // Staff must be 15–100 years old; a birth date in the future is a typing mistake.
    public static void EnsureValidStaffBirthDate(DateTime? dateOfBirth)
    {
        if (dateOfBirth is not { } dob) return;
        var today = DateTime.Today;
        if (dob.Date > today) throw new ArgumentException("Ngày sinh không được ở tương lai.");
        if (dob.Date > today.AddYears(-15)) throw new ArgumentException("Nhân viên phải đủ 15 tuổi.");
        if (dob.Date < today.AddYears(-100)) throw new ArgumentException("Ngày sinh không hợp lệ.");
    }
}
