import * as vscode from 'vscode';

export const CSharpExtensionId = 'ms-dotnettools.csharp';

/**
 * The parts of the C# extension's exports we use.
 * Source: dotnet/vscode-csharp src/csharpExtensionExports.ts
 */
interface CSharpExports {
    isLimitedActivation?: boolean;
    initializationFinished?: () => Promise<void>;
    experimental?: {
        /**
         * Typed as taking vscode-languageclient's RequestType, but it is passed straight to
         * LanguageClient.sendRequest, which also accepts a method name. We pass a string so we
         * don't need vscode-languageclient: a look-alike RequestType object fails, because
         * vscode-jsonrpc compares its `parameterStructures` by identity.
         */
        sendServerRequest: (method: string, params: unknown, token: vscode.CancellationToken) => Promise<unknown>;
    };
}

/** Talks to Roslyn's language server through the C# extension. */
export class RoslynClient {
    private constructor(private readonly exports: CSharpExports) {}

    /** Activates the C# extension and waits until its language server is ready. */
    static async connect(): Promise<RoslynClient> {
        const ext = vscode.extensions.getExtension<CSharpExports>(CSharpExtensionId);
        if (!ext) {
            throw new Error(`${CSharpExtensionId} is not installed`);
        }
        const exports = await ext.activate();
        if (exports.isLimitedActivation) {
            throw new Error('The C# extension is in limited mode (e.g. an untrusted workspace)');
        }
        if (!exports.experimental?.sendServerRequest) {
            throw new Error('This version of the C# extension does not let other extensions send requests');
        }
        await exports.initializationFinished?.();
        return new RoslynClient(exports);
    }

    request<T>(method: string, params: unknown, token: vscode.CancellationToken): Promise<T> {
        return this.exports.experimental!.sendServerRequest(method, params, token) as Promise<T>;
    }
}
