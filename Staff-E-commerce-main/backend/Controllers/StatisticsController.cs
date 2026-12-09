using backend.Helpers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using backend.Services;
using backend.DTO;

namespace backend.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    [Authorize]
    public class StatisticsController : ControllerBase
    {
        private readonly StatisticsService _statisticsService;

        public StatisticsController(StatisticsService statisticsService)
        {
            _statisticsService = statisticsService;
        }

        [HttpGet("overview")]
        public async Task<ActionResult<OverviewStatsDTO>> GetOverview()
        {
            try
            {
                var stats = await _statisticsService.GetOverviewStatsAsync();
                return Ok(stats);
            }
            catch (Exception ex)
            {
                return this.ServerError(ex);
            }
        }

        [HttpGet("revenue")]
        public async Task<ActionResult<List<RevenueDataPoint>>> GetRevenue([FromQuery] int days = 7)
        {
            try
            {
                var data = await _statisticsService.GetRevenueByPeriodAsync(days);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return this.ServerError(ex);
            }
        }

        [HttpGet("bestsellers")]
        public async Task<ActionResult<List<ProductSalesDTO>>> GetBestSellers(
            [FromQuery] int limit = 10,
            [FromQuery] int days = 7
        )
        {
            try
            {
                var data = await _statisticsService.GetBestSellersAsync(limit, days);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return this.ServerError(ex);
            }
        }

        [HttpGet("lowstock")]
        public async Task<ActionResult<List<ProductInventoryDTO>>> GetLowStock([FromQuery] int threshold = 10)
        {
            try
            {
                var data = await _statisticsService.GetLowStockProductsAsync(threshold);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return this.ServerError(ex);
            }
        }

        [HttpGet("orders")]
        public async Task<ActionResult<OrderStatsDTO>> GetOrders([FromQuery] int days = 7)
        {
            try
            {
                var stats = await _statisticsService.GetOrderStatsAsync(days);
                return Ok(stats);
            }
            catch (Exception ex)
            {
                return this.ServerError(ex);
            }
        }
    }
}
