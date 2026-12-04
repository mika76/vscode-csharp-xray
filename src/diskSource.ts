import * as vscode from 'vscode';
import { GeneratedDocument, parseGeneratedFilePath } from './model';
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
            const doc = parseGeneratedFilePath(uri);
            return doc ? [doc] : [];
        });
    }
}
