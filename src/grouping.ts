// No vscode runtime dependency, so unit tests can load it.
import { GeneratedDocument, groupBy } from './model';

/**
 * A project and everything its generators produced, across all its target frameworks.
 * Roslyn loads a multi-targeting project once per framework ("App (net6.0)", "App (net8.0)");
 * here they become one project, and each file is listed once.
 */
export interface ProjectGroup {
    readonly name: string;
    /** Sorted; empty when the label carries no framework. */
    readonly frameworks: readonly string[];
    readonly generators: readonly GeneratorGroup[];
    /** Number of distinct files. */
    readonly fileCount: number;
}

export interface GeneratorGroup {
    readonly assembly: string;
    readonly type: string;
    readonly files: readonly FileGroup[];
}

/** One generated file and its copies, one per framework that produces it. */
export interface FileGroup {
    /** Identifies the file across refreshes: project, generator and hint name. */
    readonly key: string;
    readonly hintName: string;
    /** Sorted by framework. */
    readonly copies: readonly FrameworkCopy[];
}

export interface FrameworkCopy {
    /** e.g. "net8.0", or "net8.0, Release" for files on disk; empty if unknown. */
    readonly framework: string;
    readonly doc: GeneratedDocument;
}

/** "App (net8.0)" -> { name: "App", framework: "net8.0" }. Labels without "(…)" have no framework. */
export function splitProjectLabel(label: string): { name: string; framework: string } {
    const m = /^(.*\S)\s+\(([^()]+)\)$/.exec(label);
    return m ? { name: m[1], framework: m[2] } : { name: label, framework: '' };
}

/** Orders frameworks so net10.0 comes after net8.0. */
export function compareFrameworks(a: string, b: string): number {
    return a.localeCompare(b, undefined, { numeric: true });
}

/** The copy that opens when the file itself is clicked: the newest framework. */
export function defaultCopy(file: FileGroup): FrameworkCopy {
    return file.copies[file.copies.length - 1];
}

export function groupDocuments(docs: readonly GeneratedDocument[]): ProjectGroup[] {
    const withFramework = docs.map(doc => ({ doc, ...splitProjectLabel(doc.projectLabel) }));
    return groupBy(withFramework, d => d.name)
        .map(([name, projectDocs]): ProjectGroup => {
            const generators = groupBy(projectDocs, d => `${d.doc.generatorAssembly}|${d.doc.generatorType}`)
                .map(([generatorKey, generatorDocs]): GeneratorGroup => ({
                    assembly: generatorDocs[0].doc.generatorAssembly,
                    type: generatorDocs[0].doc.generatorType,
                    files: groupBy(generatorDocs, d => d.doc.hintName)
                        .map(([hintName, copies]): FileGroup => ({
                            key: `${name}|${generatorKey}|${hintName}`,
                            hintName,
                            copies: copies
                                .map(c => ({ framework: c.framework, doc: c.doc }))
                                .sort((a, b) => compareFrameworks(a.framework, b.framework)),
                        }))
                        .sort((a, b) => a.hintName.localeCompare(b.hintName)),
                }));
            const frameworks = [...new Set(projectDocs.map(d => d.framework).filter(f => f))].sort(compareFrameworks);
            const fileCount = generators.reduce((n, g) => n + g.files.length, 0);
            return { name, frameworks, generators, fileCount };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Keys of files whose copies don't all have the same text. Reads up to `concurrency` files at a time.
 * A copy that can't be read counts as different, so the user can still open each one.
 */
export async function findDiffering(
    files: readonly FileGroup[],
    read: (doc: GeneratedDocument) => Promise<string>,
    concurrency = 8,
    isCancelled: () => boolean = () => false,
): Promise<Set<string>> {
    const differing = new Set<string>();
    const queue = files.filter(f => f.copies.length > 1);
    const worker = async () => {
        for (let file = queue.shift(); file && !isCancelled(); file = queue.shift()) {
            try {
                const texts = await Promise.all(file.copies.map(c => read(c.doc)));
                if (texts.some(t => t !== texts[0])) {
                    differing.add(file.key);
                }
            } catch {
                differing.add(file.key);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    return differing;
}
