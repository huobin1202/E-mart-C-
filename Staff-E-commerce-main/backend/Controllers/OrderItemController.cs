using backend.Models;
using backend.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class OrderItemController : ControllerBase
    {
        private readonly OrderItemService _orderItemService;

        public OrderItemController(OrderItemService orderItemService)
        {
            _orderItemService = orderItemService;
        }

        [HttpPost("create")]
        public async Task<IActionResult> CreateOrderItems([FromBody] List<OrderItem> items)
        {
            if (items == null || !items.Any())
                return BadRequest(false);

            try
            {
                bool success = await _orderItemService.SaveOrderItemsAsync(items);
                return Ok(success);
            }
            catch (ArgumentException ex) { return BadRequest(new { message = ex.Message }); }
            catch (Exception)
            {
                return StatusCode(500, false);
            }
        }

        [HttpGet("by-order/{orderId}")]
        public async Task<IActionResult> GetItemsByOrder(int orderId)
        {
            var items = await _orderItemService.GetByOrderIdAsync(orderId);
            return Ok(items);
        }

        [HttpDelete("by-order/{orderId}")]
        public async Task<IActionResult> DeleteItemsByOrder(int orderId)
        {
            try
            {
                await _orderItemService.DeleteByOrderIdAsync(orderId);
                return Ok(new { message = "Đã xóa các item của đơn hàng." });
            }
            catch (ArgumentException ex) { return BadRequest(new { message = ex.Message }); }
        }

        [HttpGet("byorder/{orderId}")]
        public async Task<IActionResult> GetByOrder(int orderId)
        {
            var data = await _orderItemService.GetItemsByOrderAsync(orderId);
            return Ok(data);
        }

}
}
