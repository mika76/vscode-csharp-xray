# Changelog

## 0.1.1

- Added an icon.
- README links to the Marketplace.

## 0.1.0

First release.

- **Generated Files** view in the Explorer: every source-generated file, grouped by project and generator, opened live from the C# language server.
- Projects that target several frameworks appear once; a file whose code differs between frameworks expands to one entry per framework.
- Refreshes after saves, file changes, builds and project loads, while the view is visible (`csharpXray.autoRefresh`).
- **Rerun Source Generators** button.
- Falls back to `EmitCompilerGeneratedFiles` output under `obj/` when the language server has nothing.
