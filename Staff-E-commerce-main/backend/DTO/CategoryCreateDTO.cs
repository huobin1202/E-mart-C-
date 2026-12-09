using System.ComponentModel.DataAnnotations;

namespace backend.DTO
{
    public class CategoryCreateDTO
    {
        [Required(ErrorMessage = "Vui lòng nhập tên danh mục.")]
        [MaxLength(191, ErrorMessage = "Tên danh mục tối đa 191 ký tự.")]
        [MinLength(2, ErrorMessage = "Tên danh mục phải có ít nhất 2 ký tự.")]
        public string Name { get; set; } = string.Empty;

        [MaxLength(500, ErrorMessage = "Mô tả tối đa 500 ký tự.")]
        public string? Description { get; set; }
    }
}

