using backend.DTO;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers;

[ApiController] // Đánh dấu lớp này là một API
[Route("api/[controller]")] // Đường dẫn gốc: /api/roles
[Authorize] // Bắt buộc phải đăng nhập
public class RolesController : ControllerBase // Lớp "phục vụ" của Vai trò và Phân quyền
{
    private readonly RoleService _service; // Biến giữ "bếp trưởng" Vai trò
    public RolesController(RoleService service) => _service = service; // Hàm khởi tạo: nhận RoleService

    [HttpGet] // GET /api/roles = xem danh sách vai trò
    public async Task<ActionResult<IEnumerable<RoleDTO>>> GetRoles() => Ok(await _service.GetRolesAsync()); // Nhờ Service lấy vai trò (kèm quyền) rồi trả 200

    [HttpGet("permissions")] // GET /api/roles/permissions = xem tất cả mã quyền
    public async Task<ActionResult> GetPermissions() => Ok(await _service.GetPermissionsAsync()); // Nhờ Service lấy danh sách mã quyền rồi trả 200

    [HttpPost] // POST /api/roles = tạo vai trò mới
    public async Task<ActionResult<RoleDTO>> CreateRole(RoleDTO request) // Hàm tạo vai trò; thông tin gửi trong thân request
    {
        if (!ModelState.IsValid) return ValidationProblem(ModelState); // Dữ liệu sai định dạng → 400
        var result = await _service.CreateAsync(request); // Nhờ Service tạo vai trò
        return result.Result is not null // Nếu tạo được...
            ? CreatedAtAction(nameof(GetRoles), new { id = result.Result.Id }, result.Result) // ...trả 201 kèm vai trò mới
            : StatusCode(result.StatusCode, result.Error); // ...không thì trả mã lỗi Service báo (400, 403, 409)
    }

    [HttpPut("{id:int}")] // PUT /api/roles/{id} = sửa vai trò / đổi quyền
    public async Task<ActionResult<RoleDTO>> UpdateRole(int id, RoleDTO request) // Hàm sửa vai trò
    {
        if (!ModelState.IsValid) return ValidationProblem(ModelState); // Dữ liệu sai định dạng → 400
        var result = await _service.UpdateAsync(id, request); // Nhờ Service sửa
        if (result.Result is not null) return Ok(result.Result); // Thành công → 200
        return result.StatusCode == 404 ? NotFound() : StatusCode(result.StatusCode, result.Error); // Không có vai trò → 404; lỗi khác → trả mã Service báo
    }
}
