import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel('C# X-Ray', { log: true });
    context.subscriptions.push(output);
    output.info('C# X-Ray activated');
}

export function deactivate(): void {}
