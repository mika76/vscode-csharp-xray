using TemplateGenerator;

namespace Sample;

/// <summary>Gets a Describe() method from TemplateGenerator (a Scriban-based generator).</summary>
[Describe]
public partial class Order
{
    public int Id { get; set; }
    public string Customer { get; set; } = "";
}

[Describe]
public partial class Address
{
    public string City { get; set; } = "";
}
