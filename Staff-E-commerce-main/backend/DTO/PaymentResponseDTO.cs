using CsvHelper;
using OfficeOpenXml.Packaging.Ionic.Zip;

namespace backend.DTO
{
    public class PaymentResponseDTO
    {
        public PaymentResponseDTO(string method, string? transaction_ref, string status)
        {
            this.method = method;
            this.transaction_ref = transaction_ref;
            this.status = status;
        }

        public string method {get;set;}

        public string? transaction_ref { get; set; }

        public string status {get;set;}
  
    }
}