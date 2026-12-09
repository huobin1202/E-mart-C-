using CsvHelper;
using OfficeOpenXml.Packaging.Ionic.Zip;

namespace backend.DTO
{
    public class OrderItemReponse
    {
        public int id {get;set;}
        public string product {get;set;}
        public int qty {get;set;}
        public int price {get;set;}
        public int total  {get;set;}
    }
}