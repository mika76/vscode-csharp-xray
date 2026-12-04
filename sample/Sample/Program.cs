using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

// Three built-in source generators, so the sample needs no NuGet packages:
// RegexGenerator, System.Text.Json's JsonSourceGenerator and LibraryImportGenerator.
// Plus TemplateGenerator (../TemplateGenerator), a custom generator using Scriban templates.
var person = new Person("Ada", 36);
Console.WriteLine(Patterns.Digits().IsMatch("abc123"));
Console.WriteLine(JsonSerializer.Serialize(person, SampleJsonContext.Default.Person));
Console.WriteLine(new Sample.Order { Id = 7, Customer = "Ada" }.Describe());

public record Person(string Name, int Age);

[JsonSerializable(typeof(Person))]
internal partial class SampleJsonContext : JsonSerializerContext;

internal static partial class Patterns
{
    [GeneratedRegex(@"\d+")]
    public static partial Regex Digits();
}

internal static partial class Native
{
    [System.Runtime.InteropServices.LibraryImport("libc", EntryPoint = "getpid")]
    public static partial int GetPid();
}
