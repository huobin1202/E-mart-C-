using System.ComponentModel.DataAnnotations;

namespace backend.DTO
{
    public class CategoryUpdateActiveDTO
    {
        [Required(ErrorMessage = "Vui lòng chọn trạng thái.")]
        public bool IsActive { get; set; }
    }
}

