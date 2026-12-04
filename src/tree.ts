import * as vscode from 'vscode';
import { defaultCopy, FileGroup, findDiffering, FrameworkCopy, GeneratorGroup, groupDocuments, ProjectGroup } from './grouping';
import { GeneratedDocument, shortTypeName } from './model';

/** Somewhere generated documents can be found. */
export interface DocumentSource {
    readonly name: string;
    discover(token: vscode.CancellationToken): Promise<GeneratedDocument[]>;
}

type Node =
    | { kind: 'project'; group: ProjectGroup }
    | { kind: 'generator'; group: GeneratorGroup; project: ProjectGroup }
    | { kind: 'file'; file: FileGroup; project: ProjectGroup }
    | { kind: 'copy'; copy: FrameworkCopy }
    | { kind: 'message'; label: string };

/** Reads a generated document's text, to compare its copies for different frameworks. */
export type TextReader = (doc: GeneratedDocument, token: vscode.CancellationToken) => Promise<string>;

/**
 * Project -> Generator -> file. A project that targets several frameworks is shown once and each
 * file is listed once; a file whose text differs between frameworks expands to one entry per framework.
 */
export class GeneratedFilesTree implements vscode.TreeDataProvider<Node>, vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<Node | undefined>();
    readonly onDidChangeTreeData = this.changed.event;

    private docs: GeneratedDocument[] | undefined;
    private groups: ProjectGroup[] = [];
    /** Keys of files whose copies differ by framework. Kept until the next comparison finishes, to avoid flicker. */
    private differing = new Set<string>();
    private problem: string | undefined;
    private loading: vscode.CancellationTokenSource | undefined;

    constructor(
        private readonly sources: DocumentSource[],
        private readonly readText: TextReader,
        private readonly log: vscode.LogOutputChannel,
    ) {}

    /** What the tree currently shows; undefined before the first refresh finishes. */
    get documents(): readonly GeneratedDocument[] | undefined {
        return this.docs;
    }

    /** Files currently shown as differing between frameworks (for tests). */
    get differingFiles(): ReadonlySet<string> {
        return this.differing;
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
        this.groups = groupDocuments(found);
        this.problem = problem;
        this.changed.fire(undefined);
        await this.compareFrameworks(cts.token);
        return found;
    }

    /** Finds files whose text differs between frameworks, and lets those expand. */
    private async compareFrameworks(token: vscode.CancellationToken): Promise<void> {
        const files = this.groups.flatMap(p => p.generators.flatMap(g => g.files)).filter(f => f.copies.length > 1);
        if (files.length === 0) {
            this.differing = new Set();
            return;
        }
        const started = Date.now();
        let failures = 0;
        const read = async (doc: GeneratedDocument) => {
            try {
                return await this.readText(doc, token);
            } catch (err) {
                if (failures++ === 0) {
                    this.log.warn(`Couldn't read ${doc.uri.toString()}: ${err instanceof Error ? err.message : String(err)}`);
                }
                throw err;
            }
        };
        const differing = await findDiffering(files, read, 8, () => token.isCancellationRequested);
        if (token.isCancellationRequested) {
            return;
        }
        this.log.info(`Compared ${files.length} file(s) across frameworks in ${Date.now() - started} ms: `
            + `${differing.size} differ${failures ? `, ${failures} read(s) failed` : ''}`);
        const same = differing.size === this.differing.size && [...differing].every(k => this.differing.has(k));
        this.differing = differing;
        if (!same) {
            this.changed.fire(undefined);
        }
    }

    getChildren(node?: Node): Node[] {
        if (!node) {
            if (!this.docs) {
                return [{ kind: 'message', label: 'Looking for generated files…' }];
            }
            if (this.docs.length === 0) {
                return [{ kind: 'message', label: 'No generated files found' }];
            }
            return this.groups.map((group): Node => ({ kind: 'project', group }));
        }
        switch (node.kind) {
            case 'project':
                return [...node.group.generators]
                    .sort((a, b) => shortTypeName(a.type).localeCompare(shortTypeName(b.type)))
                    .map((group): Node => ({ kind: 'generator', group, project: node.group }));
            case 'generator':
                return node.group.files.map((file): Node => ({ kind: 'file', file, project: node.project }));
            case 'file':
                return node.file.copies.map((copy): Node => ({ kind: 'copy', copy }));
            default:
                return [];
        }
    }

    getTreeItem(node: Node): vscode.TreeItem {
        switch (node.kind) {
            case 'project': {
                const { group } = node;
                const item = new vscode.TreeItem(group.name, vscode.TreeItemCollapsibleState.Expanded);
                item.iconPath = new vscode.ThemeIcon('project');
                item.description = [group.frameworks.join(', '), `${group.fileCount}`].filter(s => s).join(' · ');
                return item;
            }
            case 'generator': {
                const item = new vscode.TreeItem(shortTypeName(node.group.type), vscode.TreeItemCollapsibleState.Collapsed);
                item.iconPath = new vscode.ThemeIcon('symbol-misc');
                item.description = node.group.assembly;
                item.tooltip = `${node.group.type}\n${node.group.assembly}`;
                return item;
            }
            case 'file': {
                const { file, project } = node;
                const differs = this.differing.has(file.key);
                const item = new vscode.TreeItem(file.hintName,
                    differs ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
                const open = defaultCopy(file);
                item.resourceUri = open.doc.uri;
                const frameworks = file.copies.map(c => c.framework).filter(f => f);
                const inAll = frameworks.length === project.frameworks.length;
                item.description = differs ? 'differs by framework' : inAll ? undefined : frameworks.join(', ');
                item.tooltip = [
                    open.doc.uri.scheme === 'file' ? open.doc.uri.fsPath : file.hintName,
                    frameworks.length > 1 ? `Frameworks: ${frameworks.join(', ')}` : undefined,
                    differs ? `Opens the ${open.framework} copy; expand to open another.` : undefined,
                ].filter(s => s).join('\n');
                item.command = openCommand(open.doc);
                return item;
            }
            case 'copy': {
                const item = new vscode.TreeItem(node.copy.framework || node.copy.doc.projectLabel, vscode.TreeItemCollapsibleState.None);
                item.iconPath = new vscode.ThemeIcon('file-code');
                item.tooltip = node.copy.doc.uri.scheme === 'file' ? node.copy.doc.uri.fsPath : node.copy.doc.projectLabel;
                item.command = openCommand(node.copy.doc);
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

function openCommand(doc: GeneratedDocument): vscode.Command {
    return { command: 'vscode.open', title: 'Open', arguments: [doc.uri, { preview: true }] };
}
