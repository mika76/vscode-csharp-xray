import * as vscode from 'vscode';
import { RoslynClient } from './csharpExtension';
import { DiskSource } from './diskSource';
import { SymbolSource } from './symbolSource';
import { GeneratedDocument } from './model';
import { DocumentSource, GeneratedFilesTree } from './tree';

/** Returned from activate() for the integration tests. Not a supported API. */
export interface TestApi {
    refresh(): Promise<readonly GeneratedDocument[] | undefined>;
}

export function activate(context: vscode.ExtensionContext): TestApi {
    const log = vscode.window.createOutputChannel('C# X-Ray', { log: true });
    // Connect once; retry on the next refresh if it failed (e.g. the server was still starting).
    let client: Promise<RoslynClient> | undefined;
    const connect = () => (client ??= RoslynClient.connect().catch(err => {
        client = undefined;
        throw err;
    }));
    // Live documents first; files on disk only if Roslyn finds none.
    const sources: DocumentSource[] = [new SymbolSource(connect), new DiskSource()];
    const tree = new GeneratedFilesTree(sources, log);

    context.subscriptions.push(
        log,
        tree,
        vscode.window.registerTreeDataProvider('csharpXray.generatedFiles', tree),
        vscode.commands.registerCommand('csharpXray.refresh', () => tree.refresh()),
    );

    void tree.refresh();
    return { refresh: () => tree.refresh() };
}

export function deactivate(): void {}
