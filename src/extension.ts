import * as vscode from 'vscode';
import { RoslynClient } from './csharpExtension';
import { DiskSource } from './diskSource';
import { GeneratedDocument } from './model';
import { RefreshScheduler } from './refreshScheduler';
import { SymbolSource } from './symbolSource';
import { DocumentSource, GeneratedFilesTree } from './tree';

/** Returned from activate() for the integration tests. Not a supported API. */
export interface TestApi {
    refresh(): Promise<readonly GeneratedDocument[] | undefined>;
    /** What the tree shows right now, without refreshing. */
    documents(): readonly GeneratedDocument[] | undefined;
}

const ViewId = 'csharpXray.generatedFiles';
/** Debounce for bursts of saves and file events. */
const RefreshDelayMs = 1000;
/** A second look, for when Roslyn hadn't loaded a new file or rerun generators yet. */
const FollowUpMs = 4000;

export function activate(context: vscode.ExtensionContext): TestApi {
    const log = vscode.window.createOutputChannel('C# X-Ray', { log: true });
    const subscriptions = context.subscriptions;

    // Connect once; retry on the next refresh if it failed (e.g. the server was still starting).
    let client: Promise<RoslynClient> | undefined;
    const connect = () => (client ??= RoslynClient.connect().then(c => {
        subscriptions.push(c.onProjectsLoaded(() => auto('projects loaded')));
        return c;
    }).catch(err => {
        client = undefined;
        throw err;
    }));

    // Live documents first; files on disk only if Roslyn finds none.
    const sources: DocumentSource[] = [new SymbolSource(connect), new DiskSource()];
    const tree = new GeneratedFilesTree(sources, log);
    const view = vscode.window.createTreeView(ViewId, { treeDataProvider: tree, showCollapseAll: true });

    const scheduler = new RefreshScheduler(reason => {
        log.info(`Refreshing: ${reason}`);
        return tree.refresh();
    }, RefreshDelayMs, { visible: view.visible, followUpMs: FollowUpMs });

    /** Automatic refresh, unless turned off in settings. */
    function auto(reason: string): void {
        if (vscode.workspace.getConfiguration('csharpXray').get('autoRefresh', true)) {
            scheduler.request(reason);
        }
    }

    subscriptions.push(
        log,
        tree,
        view,
        scheduler,
        view.onDidChangeVisibility(e => scheduler.setVisible(e.visible)),
        vscode.commands.registerCommand('csharpXray.refresh', () => tree.refresh()),
        vscode.commands.registerCommand('csharpXray.rerunGenerators', async () => {
            await vscode.commands.executeCommand('csharp.rerunSourceGenerators');
            scheduler.request('generators rerun');
        }),
        // Generators read source files, project files and AdditionalFiles (templates, JSON, …).
        vscode.workspace.onDidSaveTextDocument(doc => {
            if (isInput(doc.uri)) {
                auto(`saved ${vscode.workspace.asRelativePath(doc.uri)}`);
            }
        }),
        vscode.workspace.onDidCreateFiles(e => e.files.some(isInput) && auto('files created')),
        vscode.workspace.onDidDeleteFiles(e => e.files.some(isInput) && auto('files deleted')),
        vscode.workspace.onDidRenameFiles(e => e.files.some(f => isInput(f.newUri)) && auto('files renamed')),
        // The C# extension reruns generators when a build task ends.
        vscode.tasks.onDidEndTask(e => e.execution.task.group === vscode.TaskGroup.Build && auto('build finished')),
    );

    void tree.refresh();
    return { refresh: () => tree.refresh(), documents: () => tree.documents };
}

/** Files in the workspace that can change generator output: not build output or git internals. */
function isInput(uri: vscode.Uri): boolean {
    return uri.scheme === 'file'
        && vscode.workspace.getWorkspaceFolder(uri) !== undefined
        && !/\/(obj|bin|\.git|node_modules)\//.test(uri.path);
}

export function deactivate(): void {}
