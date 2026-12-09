using Microsoft.AspNetCore.Mvc;
using backend.Services;
using backend.DTO;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class CustomersController : ControllerBase
    {
        private readonly CustomerService _service;

        public CustomersController(CustomerService service)
        {
            _service = service;
        }

        [HttpGet("")]
        public async Task<ActionResult> GetFilteredAndPaginatedCustomers(
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 10,
            [FromQuery] string? keyword = null,
            [FromQuery] string? status = null)
        {
            var result = await _service.GetFilteredAndPaginatedAsync(page, pageSize, keyword, status);
            return Ok(result);
        }

        [HttpGet("{id:int}")]
        public async Task<ActionResult> GetCustomerById(int id)
        {
            var result = await _service.GetCustomerByIdAsync(id);
            if (!result.Success && result.StatusCode == 404)
            {
                return NotFound(result.Errors);
            }
            return Ok(result.Data);
        }

        [HttpPost("")]
        public async Task<ActionResult> CreateCustomer([FromBody] CustomerCreateDTO createDto)
        {
            try
            {
                var result = await _service.CreateCustomerAsync(createDto);
                return result.Success ? StatusCode(201, result.Data) : Failure(result);
            }
            catch (DbUpdateException exception) when (IsUniqueViolation(exception))
            {
                return Conflict(new { message = "Số điện thoại hoặc email đã được dùng cho khách hàng khác." });
            }
        }

        [HttpPatch("{id:int}")]
        public async Task<ActionResult> UpdateCustomer(int id, [FromBody] CustomerUpdateDTO updateDto)
        {
            try
            {
                var result = await _service.UpdateCustomerAsync(id, updateDto);
                return result.Success ? Ok(result.Data) : Failure(result);
            }
            catch (DbUpdateException exception) when (IsUniqueViolation(exception))
            {
                return Conflict(new { message = "Số điện thoại hoặc email đã được dùng cho khách hàng khác." });
            }
        }

        [HttpPut("{id:int}")]
        public async Task<ActionResult> UpdateActiveCustomer(int id, [FromBody] CustomerUpdateActiveDTO activeDto)
        {
            var result = await _service.UpdateActiveCustomerAsync(id, activeDto.IsActive);
            return result.Success ? Ok(result.Data) : Failure(result);
        }

        [HttpDelete("{id:int}")]
        public async Task<IActionResult> DeleteCustomer(int id)
        {
            if (await _service.HasLoginAccountAsync(id))
                return Conflict(new { message = "Không thể xóa khách hàng đang có tài khoản đăng nhập. Hãy chuyển trạng thái khách hàng sang Không hoạt động để khóa đăng nhập và giữ nguyên lịch sử." });
            if (await _service.HasBusinessHistoryAsync(id))
                return Conflict(new { message = "Khách hàng đã có đơn hàng, hóa đơn, voucher hoặc điểm thưởng nên không thể xóa. Hãy chuyển sang Không hoạt động để giữ nguyên lịch sử." });

            try
            {
                if (!await _service.DeleteCustomerAsync(id))
                    return NotFound(new { message = "Không tìm thấy khách hàng." });
                return NoContent();
            }
            catch (DbUpdateException)
            {
                return Conflict(new { message = "Không thể xóa khách hàng vì hồ sơ đang được dữ liệu nghiệp vụ khác tham chiếu." });
            }
        }

        private ObjectResult Failure<T>(ServiceResultDTO<T> result) =>
            StatusCode(result.StatusCode, new { message = result.Errors.FirstOrDefault() ?? "Yêu cầu không hợp lệ.", errors = result.Errors });

        private static bool IsUniqueViolation(DbUpdateException exception) =>
            exception.InnerException is Microsoft.Data.SqlClient.SqlException sql && (sql.Number == 2601 || sql.Number == 2627);
    }
}
