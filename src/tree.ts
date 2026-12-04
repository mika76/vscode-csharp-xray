import * as vscode from 'vscode';
import { GeneratedDocument, groupBy, shortTypeName } from './model';

/** Somewhere generated documents can be found. */
export interface DocumentSource {
    readonly name: string;
    discover(token: vscode.CancellationToken): Promise<GeneratedDocument[]>;
}

type Node =
    | { kind: 'project'; key: string; label: string; docs: GeneratedDocument[] }
    | { kind: 'generator'; label: string; description: string; docs: GeneratedDocument[] }
    | { kind: 'file'; doc: GeneratedDocument }
    | { kind: 'message'; label: string };

/** Project -> Generator -> file. */
export class GeneratedFilesTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<Node | undefined>();
    readonly onDidChangeTreeData = this.changed.event;

    private docs: GeneratedDocument[] | undefined;
    private problem: string | undefined;
    private loading: vscode.CancellationTokenSource | undefined;

    constructor(
        private readonly sources: DocumentSource[],
        private readonly log: vscode.LogOutputChannel,
    ) {}

    /** What the tree currently shows; undefined before the first refresh finishes. */
    get documents(): readonly GeneratedDocument[] | undefined {
        return this.docs;
    }

    /**
     * A short note for the top of the view when the preferred source failed, e.g. the
     * C# language server isn't ready and the tree shows files from the last build instead.
     */
    get notice(): string | undefined {
        if (!this.problem) {
            return undefined;
        }
        return this.docs?.length
            ? `Showing files from the last build: ${this.problem}.`
            : `Couldn't ask the C# language server: ${this.problem}. See the C# X-Ray output.`;
    }

    /** Re-runs discovery and redraws the tree. Returns what was found, or undefined if superseded. */
    async refresh(): Promise<readonly GeneratedDocument[] | undefined> {
        this.loading?.cancel();
        const cts = (this.loading = new vscode.CancellationTokenSource());
        const found: GeneratedDocument[] = [];
        let problem: string | undefined;
        for (const source of this.sources) {
            const started = Date.now();
            try {
                const docs = await source.discover(cts.token);
                this.log.info(`${source.name}: ${docs.length} generated document(s) in ${Date.now() - started} ms`);
                found.push(...docs);
                // The first source that finds anything wins; later ones are fallbacks.
                if (docs.length > 0) {
                    break;
                }
            } catch (err) {
                if (cts.token.isCancellationRequested) {
                    return undefined; // A newer refresh replaced this one; not a failure.
                }
                const message = err instanceof Error ? err.message : String(err);
                this.log.warn(`${source.name} failed after ${Date.now() - started} ms: ${message}`);
                problem ??= message;
            }
            if (cts.token.isCancellationRequested) {
                return undefined;
            }
        }
        this.docs = found;
        this.problem = problem;
        this.changed.fire(undefined);
        return found;
    }

    getChildren(node?: Node): Node[] {
        if (!node) {
            if (!this.docs) {
                return [{ kind: 'message', label: 'Looking for generated files…' }];
            }
            if (this.docs.length === 0) {
                return [{ kind: 'message', label: 'No generated files found' }];
            }
            return groupBy(this.docs, d => d.projectKey)
                .map(([key, docs]): Node => ({ kind: 'project', key, label: docs[0].projectLabel, docs }))
                .sort((a, b) => label(a).localeCompare(label(b)));
        }
        if (node.kind === 'project') {
            return groupBy(node.docs, d => `${d.generatorAssembly}|${d.generatorType}`)
                .map(([, docs]): Node => ({
                    kind: 'generator',
                    label: shortTypeName(docs[0].generatorType),
                    description: docs[0].generatorAssembly,
                    docs,
                }))
                .sort((a, b) => label(a).localeCompare(label(b)));
        }
        if (node.kind === 'generator') {
            return [...node.docs]
                .sort((a, b) => a.hintName.localeCompare(b.hintName))
                .map((doc): Node => ({ kind: 'file', doc }));
        }
        return [];
    }

    getTreeItem(node: Node): vscode.TreeItem {
        switch (node.kind) {
            case 'project': {
                const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
                item.iconPath = new vscode.ThemeIcon('project');
                item.description = `${node.docs.length}`;
                return item;
            }
            case 'generator': {
                const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Collapsed);
                item.iconPath = new vscode.ThemeIcon('symbol-misc');
                item.description = node.description;
                item.tooltip = `${node.docs[0].generatorType}\n${node.description}`;
                return item;
            }
            case 'file': {
                const item = new vscode.TreeItem(node.doc.hintName, vscode.TreeItemCollapsibleState.None);
                item.resourceUri = node.doc.uri;
                item.tooltip = node.doc.uri.scheme === 'file' ? node.doc.uri.fsPath : node.doc.hintName;
                item.command = { command: 'vscode.open', title: 'Open', arguments: [node.doc.uri, { preview: true }] };
                return item;
            }
            case 'message':
                return new vscode.TreeItem(node.label);
        }
    }

    dispose(): void {
        this.loading?.cancel();
        this.changed.dispose();
    }
}

function label(node: Node): string {
    return node.kind === 'file' ? node.doc.hintName : node.label;
}
