import * as vscode from 'vscode';
import { DiskSource } from './diskSource';
import { DocumentSource, GeneratedFilesTree } from './tree';

export function activate(context: vscode.ExtensionContext): void {
    const log = vscode.window.createOutputChannel('C# X-Ray', { log: true });
    const sources: DocumentSource[] = [new DiskSource()];
    const tree = new GeneratedFilesTree(sources, log);

    context.subscriptions.push(
        log,
        tree,
        vscode.window.registerTreeDataProvider('csharpXray.generatedFiles', tree),
        vscode.commands.registerCommand('csharpXray.refresh', () => tree.refresh()),
    );

    void tree.refresh();
}

export function deactivate(): void {}
