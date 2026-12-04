import * as vscode from 'vscode';
import { RoslynClient } from './csharpExtension';
import { GeneratedDocument, parseSourceGeneratedUri, SourceGeneratedScheme } from './model';
import { DocumentSource } from './tree';

/**
 * Finds live generated documents through Roslyn's symbol search (`workspace/symbol`).
 *
 * Roslyn has no request that lists generated documents, but symbol search covers them and returns
 * their `roslyn-source-generated://` addresses. An empty query returns nothing, so we ask once per
 * possible first character: prefix matches are case-insensitive, so this finds every type and
 * member. Generated files that declare no types or members (e.g. only assembly attributes) are missed.
 */
export class SymbolSource implements DocumentSource {
    readonly name = 'Roslyn symbol search';

    /** Every character an identifier can start with, ignoring case and non-ASCII names. */
    static readonly queries = [...'abcdefghijklmnopqrstuvwxyz_'];

    constructor(private readonly connect: () => Promise<RoslynClient>) {}

    async discover(token: vscode.CancellationToken): Promise<GeneratedDocument[]> {
        const client = await this.connect();
        // Keyed by the exact string Roslyn returned, which we send back when asking for project names.
        const byUri = new Map<string, vscode.Uri>();

        const results = await Promise.all(
            SymbolSource.queries.map(query =>
                client.request<SymbolInformation[] | null>('workspace/symbol', { query }, token)),
        );
        for (const symbols of results) {
            for (const symbol of symbols ?? []) {
                const uri = symbol.location?.uri;
                if (typeof uri === 'string' && uri.startsWith(`${SourceGeneratedScheme}:`)) {
                    byUri.set(uri, vscode.Uri.parse(uri, true));
                }
            }
        }

        const docs = [...byUri].flatMap(([raw, uri]) => {
            const doc = parseSourceGeneratedUri(uri);
            return doc ? [{ ...doc, raw }] : [];
        });
        const labels = await projectLabels(client, docs, token);
        return docs.map(({ raw: _, ...doc }) => ({ ...doc, projectLabel: labels.get(doc.projectKey) ?? 'Unknown project' }));
    }
}

/** Asks Roslyn for the project name of one document per project. */
async function projectLabels(
    client: RoslynClient,
    docs: readonly { projectKey: string; raw: string }[],
    token: vscode.CancellationToken,
): Promise<Map<string, string>> {
    const firstPerProject = new Map<string, string>();
    for (const doc of docs) {
        if (!firstPerProject.has(doc.projectKey)) {
            firstPerProject.set(doc.projectKey, doc.raw);
        }
    }
    const labels = new Map<string, string>();
    await Promise.all([...firstPerProject].map(async ([key, uri]) => {
        try {
            const contexts = await client.request<ProjectContexts | null>(
                'textDocument/_vs_getProjectContexts',
                { _vs_textDocument: { uri } },
                token,
            );
            const label = contexts?._vs_projectContexts?.[contexts._vs_defaultIndex ?? 0]?._vs_label;
            if (label) {
                labels.set(key, label);
            }
        } catch {
            // Leave it unlabelled rather than fail the whole tree.
        }
    }));
    return labels;
}

/** The fields of LSP SymbolInformation / WorkspaceSymbol we read. */
interface SymbolInformation {
    location?: { uri?: string };
}

/** Result of `textDocument/_vs_getProjectContexts`. */
interface ProjectContexts {
    _vs_projectContexts?: { _vs_label?: string; _vs_id?: string }[];
    _vs_defaultIndex?: number;
}
