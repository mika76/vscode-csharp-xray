# C# X-Ray

See what the C# compiler produces for your code, right in VS Code.

## Generated Files

Source generators (`[GeneratedRegex]`, System.Text.Json, `[LibraryImport]`, CommunityToolkit.Mvvm and many more) add code that never appears in the Explorer. Visual Studio lists it under *Dependencies → Analyzers*; VS Code's Solution Explorer doesn't ([microsoft/vscode-dotnettools#362](https://github.com/microsoft/vscode-dotnettools/issues/362)).

C# X-Ray adds a **Generated Files** view to the Explorer sidebar:

```text
GENERATED FILES
└─ Sample
   ├─ JsonSourceGenerator      System.Text.Json.SourceGeneration
   │  ├─ SampleJsonContext.g.cs
   │  └─ SampleJsonContext.Person.g.cs
   ├─ LibraryImportGenerator   Microsoft.Interop.LibraryImportGenerator
   │  └─ LibraryImports.g.cs
   └─ RegexGenerator           System.Text.RegularExpressions.Generator
      └─ RegexGenerator.g.cs
```

Click a file to open the **live** generated code from the C# extension, with colors, hover and Go to Definition.

A project that targets several frameworks is shown once, and each file is listed once:

```text
Contoso.Gateway   net6.0, net8.0 · 11
└─ SampleSourceGenerator  SampleGenerator
   ├─ Customer.cs
   ├─ Order.cs              net8.0          ← only generated for net8.0
   └─ Invoice.cs      differs by framework
      ├─ net6.0
      └─ net8.0
```

Clicking a file opens the copy for the newest framework. If the copies' text differs, the file expands to one entry per framework.

### Keeping it up to date

The tree refreshes by itself when the projects finish loading, after you save or add, delete or rename files, and after a build task. It only refreshes while the view is visible. Turn this off with `"csharpXray.autoRefresh": false`.

The tree shows what the C# language server has generated. By default (`"dotnet.server.sourceGeneratorExecution": "Balanced"`) the language server reruns generators when you save a file, build, or ask it to; not while you type. Deleting or renaming a file doesn't rerun them, and neither does saving a new file before the language server has added it to the project. If a change doesn't show up:

- press **Rerun Source Generators** in the view's title bar (or build), or
- set `"dotnet.server.sourceGeneratorExecution": "Automatic"` so generators run as you type (costs more CPU; needs a restart).

### What it does not do

- It doesn't start its own .NET process, write files into your project, or change your settings. It only asks the C# extension's language server.
- No build is needed.

### Requirements

- The [C# extension](https://marketplace.visualstudio.com/items?itemName=ms-dotnettools.csharp) (installed automatically). C# Dev Kit is optional.

### Known limitations

- Roslyn has no request that lists generated files, so C# X-Ray finds them through symbol search. A generated file that declares no types or members (for example only assembly attributes) won't show up.
- If the language server finds nothing, C# X-Ray falls back to files written by `<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>` under `obj/`. Those are from your last build and can be stale.
- Breakpoints in live generated documents probably don't bind yet; see [ROADMAP.md](ROADMAP.md).
- If the C# language server isn't ready within 30 s, the view says so at the top, shows files on disk if there are any, and catches up when the server finishes loading.
- In a project that targets several frameworks, saving a file may rerun generators for only one of them, so the copies can differ until you build or press **Rerun Source Generators**.
- Timings for each lookup, and why each refresh ran, are in the **C# X-Ray** output panel.

## Development

```bash
npm install
npm test                  # unit tests
npm run test:integration  # opens a VS Code window on sample/ (uses your installed VS Code and C# extension)
WITH_DEVKIT=1 npm run test:integration  # same, with C# Dev Kit loaded too
npm run package           # builds csharp-xray-<version>.vsix
```

Press F5 in VS Code to run the extension on the `sample/` project.

Planned tools (Syntax Tree, IL / Lowered C#) are described in [ROADMAP.md](ROADMAP.md).

## License

MIT
