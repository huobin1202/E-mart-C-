namespace backend.Security;

[AttributeUsage(AttributeTargets.Method)]
public sealed class ReadOnlyRequestAttribute : Attribute;
