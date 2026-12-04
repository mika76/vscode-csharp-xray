# C# X-Ray — Roadmap

**C# X-Ray** (`csharp-xray`) is an open-source VS Code extension that shows what the C# compiler sees and produces for your code. It's small, separate from C# Dev Kit, and meant to need few updates.

It only *shows* things. It never changes your code, your project files or your settings. (Cleanup and refactoring requests, such as removing usings, syncing namespaces or renaming files, are out of scope.)

| Tool | Status |
|---|---|
| Generated Files | **v1: build now** |
| Syntax Tree | Planned, needs design |
| IL / Lowered C# | Planned, needs design |

---

## 1. Generated Files (v1)

**Problem.** VS Code doesn't show source-generator output anywhere. Visual Studio shows it under *Dependencies → Analyzers*.
- [microsoft/vscode-dotnettools#362](https://github.com/microsoft/vscode-dotnettools/issues/362): open, 21 👍, about 3 years old
- [microsoft/vscode-dotnettools#768](https://github.com/microsoft/vscode-dotnettools/issues/768): closed as duplicate

Microsoft is blocked because C# Dev Kit's Solution Explorer has no way for other components to add child nodes. We don't need that hook: we add our own view to the Explorer sidebar.

**What we have to work with**
- Roslyn's language server already serves generated documents at
  `roslyn-source-generated://<projectId>/<hintName>?documentId=…&assemblyName=…&typeName=…`,
  and the C# extension can open them with full colors and navigation.
- The C# extension exports `experimental.sendServerRequest(...)`, so another extension can send requests to Roslyn.
- **What's missing:** Roslyn has no request that *lists* a project's generated documents.

**Approach, best source first**
1. **Roslyn list request (preferred).** Open a small Roslyn pull request adding a request such as `sourceGenerators/_roslyn_listDocuments(project)` that returns the `roslyn-source-generated://` addresses. Call it through `sendServerRequest`.
2. **Symbol discovery (fallback, works today).** Run workspace symbol search, or look up definitions of `partial` types, and keep results whose scheme is `roslyn-source-generated`. Misses generated files that declare no types.
3. **Files on disk (fallback).** If the project sets `EmitCompilerGeneratedFiles`, show `obj/**/generated/**`. Needs a build and can be stale.

**Tree:** Project → Generator → files. A project that targets several frameworks is shown once ("App · net6.0, net8.0"), each file once; a file whose text differs between frameworks expands to one entry per framework, and clicking the file opens the newest framework's copy. Texts are compared with `workspace/textDocumentContent` (the URI must be sent unencoded, `toString(true)`, like the C# extension does).
Clicking a file opens the real `roslyn-source-generated://` document, not a copy.

**Rules**
- No second .NET process, no files written into the user's project, no settings changed.
- Requires the C# extension (`ms-dotnettools.csharp`). C# Dev Kit is optional.

**Existing alternative:** [Roslyn Generated Explorer](https://github.com/Axvser/Roslyn-Generated-Explorer), first published 2026-12-03. It loads the solution a second time in its own .NET process, writes copies under `obj/`, adds a `.targets` file to the project and edits user-level settings. We want to be the lighter option.

**Open questions**
- Does an empty workspace symbol search return anything? Decides how good fallback 2 is.
- ~~How do we refresh when generators re-run?~~ **Done:** refresh on save, file changes, build end and project load, plus one follow-up 4 s later; only while the view is visible. There is still no Roslyn notification for "generated documents changed".
- ~~A "rerun generators" button?~~ **Done** (calls `csharp.rerunSourceGenerators`). Related: [microsoft/vscode-dotnettools#3345](https://github.com/microsoft/vscode-dotnettools/issues/3345).
- **When does Balanced mode rerun generators?** Tested 2026-12-04 (C# extension 2.160.4), on its own and with C# Dev Kit 3.40.215 on Microsoft's .NET 10.0.404. The integration test logs these as SAVE-EXISTING, SAVE-ONLY, SAVE-AFTER-LOAD and DELETE-ONLY:
  - **Save: yes.** Roslyn's `DidSaveHandler` queues a rerun for the saved document's project. Editing `Described.cs` updated `Order.g.cs` 2.5–3.5 s after save in both setups.
  - **Save of a brand-new file: only once Roslyn has added it to the project.** An earlier run saved too soon and saw nothing, which we first mistook for a bug. Saving again after the file loads works.
  - **Delete or rename: no.** Nothing triggers a rerun, so the old generated file stays until a save, build or Rerun. Expected, given only save/build/Rerun trigger it; not worth an upstream issue.
  - The C# extension itself only sends `workspace/_roslyn_refreshSourceGenerators` for Rerun and when a build task starts or ends.
  - Searched 2026-12-04: no open issue for this in dotnet/vscode-csharp. [dotnet/roslyn#75586](https://github.com/dotnet/roslyn/issues/75586) (Visual Studio, closed) was about diagnostics not catching up after a save-triggered rerun.
  - **Multi-targeting:** a save reruns generators only for the saved document's project, i.e. one framework; the other framework's copy stays stale until build or Rerun (seen in the integration test with a two-framework project).
  - **Multi-targeting, new file (C# extension 11.10.7):** a file created in a two-framework project was loaded as a standalone file-based program and never added to the project (single-framework projects are fine). That's why `sample/Multi` is separate from `sample/Sample`. Possibly worth an upstream issue; not yet checked whether one exists.
  - Setup note: C# Dev Kit can't run on Homebrew's .NET on macOS (its signed process refuses Homebrew's `libhostfxr.dylib`: "different Team IDs"), and it needs .NET runtime ≥ 10.0.9. The test runner points the test window at `/usr/local/share/dotnet` for `WITH_DEVKIT=1`.
- **Breakpoints in generated files.** Checked 2026-12-04 with .NET SDK 10.0.403 and `[GeneratedRegex]`:
  - Generated sources are **embedded in the PDB** by default.
  - The PDB records them at `obj/<Config>/<TFM>/<GeneratorAssembly>/<GeneratorType>/<hintName>`. **No file exists there** unless something writes one.
  - With `EmitCompilerGeneratedFiles=true`, the PDB path becomes `obj/<Config>/<TFM>/generated/…`, which **matches the file on disk**, so breakpoints should bind there.
  - Breakpoints in a `roslyn-source-generated://` editor probably won't bind, because the debugger matches by file path. **Not tested yet in VS Code.**
  - **Later (not v1):** an opt-in **"Debug this file"** action that writes the generated text to the exact path the PDB expects (inside `obj/` only, nothing in the project), then opens that file. Breakpoints only bind if the text matches the last build (the PDB checks a checksum).

---

## 2. Syntax Tree (later)

**Problem.** VS Code has no equivalent of Visual Studio's Syntax Visualizer. The only extension for it ([CSharp Syntax Visualizer](https://marketplace.visualstudio.com/items?itemName=ypyl.syntax-visualizer-csharp), 1.5k installs) hasn't been updated since 2023. Asked for in [dotnet/vscode-csharp#1766](https://github.com/dotnet/vscode-csharp/issues/1766) (closed, unresolved).

**Audience.** People writing source generators and analyzers, the same people who use Generated Files.

**Design questions to settle**
- Data source: can it come from the language server (TypeScript only), or does it need a .NET helper that parses with Roslyn?
- Node, token and trivia view; kinds; spans; properties panel?
- Follow the cursor both ways (cursor selects node, node selects text)?
- Show semantic info (symbol, type, constant value) for the selected node?
- Work on generated documents too?

---

## 3. IL / Lowered C# (later)

**Problem.** No way to see IL, or the "lowered" C# the compiler really emits (async state machines, lambdas, `foreach`, pattern matching), the way SharpLab shows it. Asked for in [microsoft/vscode-dotnettools#1737](https://github.com/microsoft/vscode-dotnettools/issues/1737). The old [C# IL Viewer](https://marketplace.visualstudio.com/items?itemName=josephwoodward.vscodeilviewer) extension (71k installs) has been abandoned since 2017.

**Cost.** The language server doesn't provide IL or lowered code, so this needs a bundled .NET helper that compiles and decompiles (for example with ILSpy's decompiler library). That brings .NET runtime requirements and updates when .NET changes, which is why it's deferred.

**Design questions to settle**
- Scope: the method or type under the cursor, the whole file, or the whole project?
- Input: the last build output (`bin/`), or a fresh in-memory compile of the current editor text?
- Views: IL, lowered C#, both side by side? JIT assembly (out of scope?)?
- Debug or Release, and which target framework?
- Map lines between source and output?
- Helper delivery: framework-dependent on the user's `dotnet`, or self-contained per platform?

---

## Research notes (2026-12-04)

Other gaps found in the C# extension and C# Dev Kit issue trackers. **Not planned**, listed so we don't research them again:

| Request | Issues (👍) | Why not for C# X-Ray |
|---|---|---|
| C# REPL / Interactive window | [dotnet/vscode-csharp#1239](https://github.com/dotnet/vscode-csharp/issues/1239) (102), [dotnet/vscode-csharp#6302](https://github.com/dotnet/vscode-csharp/issues/6302) (4) | Too big; a separate product |
| Remove unused usings / Code Cleanup on save | [dotnet/vscode-csharp#5261](https://github.com/dotnet/vscode-csharp/issues/5261) (21), [dotnet/vscode-csharp#6979](https://github.com/dotnet/vscode-csharp/issues/6979) (6), [microsoft/vscode-dotnettools#2404](https://github.com/microsoft/vscode-dotnettools/issues/2404) (2) | Changes code |
| Loading Roslyn plugins (extra analyzers and refactorings) | [dotnet/vscode-csharp#6790](https://github.com/dotnet/vscode-csharp/issues/6790) (17) | Needs changes inside the C# extension |
| Rename file when renaming a class | [microsoft/vscode-dotnettools#2251](https://github.com/microsoft/vscode-dotnettools/issues/2251) (4) | Changes code |
| Sync namespaces to folders | [microsoft/vscode-dotnettools#2639](https://github.com/microsoft/vscode-dotnettools/issues/2639), [microsoft/vscode-dotnettools#2656](https://github.com/microsoft/vscode-dotnettools/issues/2656) (2 each) | Changes code |
| Change Signature refactoring | [dotnet/vscode-csharp#6296](https://github.com/dotnet/vscode-csharp/issues/6296) (4) | A Roslyn feature |
| Debug source generators | [dotnet/vscode-csharp#8117](https://github.com/dotnet/vscode-csharp/issues/8117), [microsoft/vscode-dotnettools#2214](https://github.com/microsoft/vscode-dotnettools/issues/2214) | Debugger territory |
