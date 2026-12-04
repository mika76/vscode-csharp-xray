using TemplateGenerator;

namespace Multi;

/// <summary>The same on every framework, so Circle.g.cs is shown once.</summary>
[Describe]
public partial class Circle
{
    public double Radius { get; set; }
}

/// <summary>Has an extra property on net10.0, so Square.g.cs differs between frameworks.</summary>
[Describe]
public partial class Square
{
    public double Side { get; set; }
#if NET10_0_OR_GREATER
    public string Color { get; set; } = "";
#endif
}
