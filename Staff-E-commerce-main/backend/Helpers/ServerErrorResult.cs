using Microsoft.AspNetCore.Mvc;

namespace backend.Helpers
{
    public static class ServerErrorResult
    {
        public static ObjectResult ServerError(this ControllerBase controller, Exception exception)
        {
            var context = controller.HttpContext;
            var logger = context.RequestServices.GetRequiredService<ILoggerFactory>()
                .CreateLogger(controller.GetType());
            logger.LogError(exception, "Unhandled error on {Method} {Path}", context.Request.Method, context.Request.Path);
            return controller.StatusCode(500, new
            {
                message = "Đã xảy ra lỗi hệ thống. Vui lòng thử lại hoặc liên hệ quản trị viên.",
                traceId = context.TraceIdentifier
            });
        }
    }
}
