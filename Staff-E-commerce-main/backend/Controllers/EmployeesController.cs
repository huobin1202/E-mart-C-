using backend.DTO;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc: /api/employees
    [Authorize] // Bắt buộc phải đăng nhập mới gọi được
    public class EmployeesController : ControllerBase // Lớp "phục vụ" của chức năng Nhân viên
    {
        private readonly EmployeeService _service; // Biến giữ "bếp trưởng" Nhân viên
        public EmployeesController(EmployeeService service) => _service = service; // Hàm khởi tạo: hệ thống tự đưa EmployeeService vào

        [HttpGet] // GET /api/employees = xem danh sách nhân viên
        public async Task<ActionResult<IEnumerable<EmployeeDTO>>> GetAll() // Hàm lấy tất cả nhân viên
        {
            return Ok(await _service.GetAllAsync()); // Nhờ Service lấy danh sách rồi trả 200
        }

        [HttpGet("{id:int}")] // GET /api/employees/{id} = xem chi tiết 1 nhân viên
        public async Task<ActionResult<EmployeeDTO>> Get(int id) // Hàm xem chi tiết, id lấy trên URL
        {
            var employee = await _service.GetByIdAsync(id); // Nhờ Service tìm nhân viên theo id
            return employee == null ? NotFound() : Ok(ToDto(employee)); // Không thấy trả 404, thấy thì trả 200 kèm thông tin
        }

        [HttpPost] // POST /api/employees = thêm nhân viên mới
        public async Task<ActionResult<EmployeeDTO>> Create(EmployeeDTO request) // Hàm thêm nhân viên; thông tin gửi trong thân request
        {
            if (!ModelState.IsValid) return ValidationProblem(ModelState); // Dữ liệu gửi lên sai định dạng (VD thiếu họ tên) → trả lỗi 400
            var employee = await _service.CreateAsync(request); // Nhờ Service thêm nhân viên
            return CreatedAtAction(nameof(Get), new { id = employee.Id }, employee); // Trả 201 (đã tạo mới) kèm nhân viên vừa thêm
        }

        [HttpPut("{id:int}")] // PUT /api/employees/{id} = sửa nhân viên
        public async Task<ActionResult<EmployeeDTO>> Update(int id, EmployeeDTO request) // Hàm sửa: id trên URL, thông tin mới trong thân request
        {
            var employee = await _service.GetByIdAsync(id); // Tìm nhân viên trước
            if (employee == null) return NotFound(); // Không có → 404
            if (!ModelState.IsValid) return ValidationProblem(ModelState); // Dữ liệu gửi lên sai định dạng → 400
            try { return Ok(await _service.UpdateAsync(id, request)); } // Nhờ Service sửa, thành công trả 200
            catch (InvalidOperationException ex) { return Conflict(new { message = ex.Message }); } // Service báo xung đột (VD email trùng tài khoản khác) → 409
        }

        [HttpDelete("{id:int}")] // DELETE /api/employees/{id} = xóa nhân viên
        public async Task<IActionResult> Delete(int id) // Hàm xóa nhân viên theo id
        {
            try
            {
                return await _service.DeleteAsync(id) ? NoContent() : NotFound(); // Xóa được trả 204, không tìm thấy trả 404
            }
            catch (InvalidOperationException ex) { return Conflict(ex.Message); } // Nhân viên đang có tài khoản → không cho xóa, trả 409
        }

        private static EmployeeDTO ToDto(EmployeeDTO employee) => employee; // Hàm phụ: dữ liệu đã đúng dạng DTO nên trả nguyên
    }
}
