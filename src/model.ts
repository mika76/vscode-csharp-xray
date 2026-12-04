// Type-only import keeps this module free of the vscode runtime, so unit tests can load it.
import type * as vscode from 'vscode';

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

const generatedFileLayout = /^(.*)\/([^/]+)\/obj\/([^/]+)\/([^/]+)\/generated\/([^/]+)\/([^/]+)\/(.+)$/;

/**
 * Reads a file written by `EmitCompilerGeneratedFiles`, default layout:
 * <project>/obj/<Config>/<TFM>/generated/<GeneratorAssembly>/<GeneratorType>/<hintName>
 */
export function parseGeneratedFilePath(uri: vscode.Uri): GeneratedDocument | undefined {
    const m = generatedFileLayout.exec(uri.path);
    if (!m) {
        return undefined;
    }
    const [, parent, project, config, tfm, generatorAssembly, generatorType, hintName] = m;
    const projectLabel = config === 'Debug' ? `${project} (${tfm})` : `${project} (${tfm}, ${config})`;
    return {
        uri,
        projectKey: `${parent}/${project}|${config}|${tfm}`,
        projectLabel,
        generatorAssembly,
        generatorType,
        hintName,
    };
}

/** Groups items by key, keeping first-seen order. */
export function groupBy<T>(items: readonly T[], key: (item: T) => string): [string, T[]][] {
    const map = new Map<string, T[]>();
    for (const item of items) {
        const k = key(item);
        const list = map.get(k);
        if (list) {
            list.push(item);
        } else {
            map.set(k, [item]);
        }
    }
    return [...map.entries()];
}
