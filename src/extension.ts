import * as vscode from 'vscode';
import { RoslynClient } from './csharpExtension';
import { DiskSource } from './diskSource';
import { GeneratedDocument } from './model';
import { RefreshScheduler } from './refreshScheduler';
import { SymbolSource } from './symbolSource';
import { DocumentSource, GeneratedFilesTree, TextReader } from './tree';

/** Returned from activate() for the integration tests. Not a supported API. */
export interface TestApi {
    refresh(): Promise<readonly GeneratedDocument[] | undefined>;
    /** What the tree shows right now, without refreshing. */
    documents(): readonly GeneratedDocument[] | undefined;
    /** Keys of files shown as differing between target frameworks. */
    differingFiles(): ReadonlySet<string>;
}

const ViewId = 'csharpXray.generatedFiles';
/** How long a refresh waits for the C# language server before falling back. */
const ConnectTimeoutMs = 30_000;
/** Debounce for bursts of saves and file events. */
const RefreshDelayMs = 1000;
/** A second look, for when Roslyn hadn't loaded a new file or rerun generators yet. */
const FollowUpMs = 4000;

export function activate(context: vscode.ExtensionContext): TestApi {
    const log = vscode.window.createOutputChannel('C# X-Ray', { log: true });
    const subscriptions = context.subscriptions;

    // Connect once; retry on the next refresh if it failed (e.g. the server was still starting).
    let client: Promise<RoslynClient> | undefined;
    const connect = () => (client ??= RoslynClient.connect(ConnectTimeoutMs).catch(err => {
        client = undefined;
        throw err;
    }));

    // Live documents first; files on disk only if Roslyn finds none.
    const sources: DocumentSource[] = [new SymbolSource(connect), new DiskSource()];
    // Used to compare a file's copies for different target frameworks.
    const readText: TextReader = async (doc, token) => {
        if (doc.uri.scheme === 'file') {
            return Buffer.from(await vscode.workspace.fs.readFile(doc.uri)).toString('utf8');
        }
        const result = await (await connect()).request<{ text: string } | null>(
            // Unencoded, like the C# extension sends URIs: Roslyn can't parse a percent-encoded query.
            'workspace/textDocumentContent', { uri: doc.uri.toString(true) }, token);
        return result?.text ?? '';
    };
    const tree = new GeneratedFilesTree(sources, readText, log);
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
        tree.onDidChangeTreeData(() => (view.message = tree.notice)),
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

    // Registered up front, so a tree that gave up waiting catches up once the server is ready.
    RoslynClient.onProjectsLoaded(() => auto('projects loaded')).then(
        d => subscriptions.push(d),
        err => log.warn(`Can't watch the C# language server: ${err instanceof Error ? err.message : String(err)}`));

    void tree.refresh();
    return { refresh: () => tree.refresh(), documents: () => tree.documents, differingFiles: () => tree.differingFiles };
}

/** Files in the workspace that can change generator output: not build output or git internals. */
function isInput(uri: vscode.Uri): boolean {
    return uri.scheme === 'file'
        && vscode.workspace.getWorkspaceFolder(uri) !== undefined
        && !/\/(obj|bin|\.git|node_modules)\//.test(uri.path);
}

export function deactivate(): void {}
