using System;
using System.Text.Json.Serialization;

namespace backend.DTO
{
    public class MomoPaymentRequestDTO
    {

        public int OrderId { get; set; }

        public decimal Amount { get; set; }

        public string ReturnUrl { get; set; } = string.Empty;

        public string NotifyUrl { get; set; } = string.Empty;

    }
}