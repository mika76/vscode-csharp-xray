import * as vscode from 'vscode';
import { GeneratedDocument } from './model';
import { DocumentSource } from './tree';

/**
 * Fallback: files written by `<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>`.
 * Default layout: <project>/obj/<Config>/<TFM>/generated/<GeneratorAssembly>/<GeneratorType>/<hintName>
 * These are copies from the last build, so they can be stale.
 */
export class DiskSource implements DocumentSource {
    readonly name = 'Files on disk (EmitCompilerGeneratedFiles)';

    async discover(token: vscode.CancellationToken): Promise<GeneratedDocument[]> {
        // `null` for exclude would include node_modules; obj/ itself must not be excluded.
        const files = await vscode.workspace.findFiles('**/obj/*/*/generated/*/*/**', '**/node_modules/**', 5000, token);
        return files.flatMap(uri => {
            const doc = fromPath(uri);
            return doc ? [doc] : [];
        });
    }
}

const layout = /^(.*)\/([^/]+)\/obj\/([^/]+)\/([^/]+)\/generated\/([^/]+)\/([^/]+)\/(.+)$/;

export function fromPath(uri: vscode.Uri): GeneratedDocument | undefined {
    const m = layout.exec(uri.path);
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
