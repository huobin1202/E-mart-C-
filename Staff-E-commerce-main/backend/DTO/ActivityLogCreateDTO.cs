using System;
using System.Text.Json.Serialization;

namespace backend.DTO
{
    public class ActivityLogCreateDTO
    {

        public string? Username { get; set; }
        public int UserId { get; set; }
        public string Action { get; set; } = string.Empty;
        public string EntityType { get; set; } = string.Empty;
        public string EntityId { get; set; } = string.Empty;
        public string? Payload { get; set; }
        public string? IpAddress { get; set; }
        public DateTime CreatedAt { get; set; }

}
}