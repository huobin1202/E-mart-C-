using System;
using System.Text.Json.Serialization;

namespace backend.DTO
{
    public class MomoPaymentResponseDTO
    {
        public string PayUrl { get; set; } = string.Empty;

        public string RequestId { get; set; } = string.Empty;

        public string OrderId { get; set; } = string.Empty;

        public string? Message { get; set; }

        public bool Success { get; set; }

    }
}