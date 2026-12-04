import * as vscode from 'vscode';

/** Scheme Roslyn's language server uses for source-generated documents. */
export const SourceGeneratedScheme = 'roslyn-source-generated';

/** One generated file, wherever it was found. */
export interface GeneratedDocument {
    /** What opens when the user clicks it: a live `roslyn-source-generated://` document, or a file on disk. */
    readonly uri: vscode.Uri;
    /** Groups documents by project. A Roslyn project id (GUID) for live documents, the project folder for files on disk. */
    readonly projectKey: string;
    /** Shown on the project node, e.g. "Sample (net10.0)". */
    readonly projectLabel: string;
    /** e.g. "System.Text.RegularExpressions.Generator". */
    readonly generatorAssembly: string;
    /** e.g. "System.Text.RegularExpressions.Generator.RegexGenerator". */
    readonly generatorType: string;
    /** File name the generator chose, e.g. "RegexGenerator.g.cs". May contain folders. */
    readonly hintName: string;
}

/**
 * Reads the parts of a `roslyn-source-generated://<projectId>/<hintName>?…` URI.
 * Format: dotnet/roslyn src/LanguageServer/Protocol/Extensions/SourceGeneratedDocumentUri.cs
 */
export function parseSourceGeneratedUri(uri: vscode.Uri): Omit<GeneratedDocument, 'projectLabel'> | undefined {
    if (uri.scheme !== SourceGeneratedScheme) {
        return undefined;
    }
    const query = new URLSearchParams(uri.query);
    const hintName = query.get('hintName') ?? uri.path.replace(/^\//, '');
    const generatorAssembly = query.get('assemblyName') ?? 'Unknown generator';
    const generatorType = query.get('typeName') ?? generatorAssembly;
    return { uri, projectKey: uri.authority.toLowerCase(), generatorAssembly, generatorType, hintName };
}

/** Last dotted segment: "A.B.RegexGenerator" -> "RegexGenerator". */
export function shortTypeName(typeName: string): string {
    const i = typeName.lastIndexOf('.');
    return i >= 0 ? typeName.slice(i + 1) : typeName;
}
