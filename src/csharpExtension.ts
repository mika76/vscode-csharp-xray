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
         * Typed as taking vscode-languageclient's RequestType. The C# extension rebuilds that type from
         * `method` and `parameterStructures` (which may be the string 'auto'), so a plain object is
         * enough and we don't need vscode-languageclient at runtime.
         * See dotnet/vscode-csharp src/lsptoolshost/extensions/roslynLanguageServerExportChannel.ts.
         * (A bare method string is NOT enough: it arrives without a method and crashes the server.)
         */
        languageServerEvents?: {
            onServerStateChange: vscode.Event<{ state: number; workspaceLabel?: string }>;
        };
        sendServerRequest: (type: { method: string; parameterStructures: 'auto' }, params: unknown, token: vscode.CancellationToken) => Promise<unknown>;
    };
}

/** Talks to Roslyn's language server through the C# extension. */
export class RoslynClient {
    private constructor(private readonly api: CSharpExports) {}

    /** Activates the C# extension and waits until its language server is ready. */
    static async connect(): Promise<RoslynClient> {
        const ext = vscode.extensions.getExtension<CSharpExports>(CSharpExtensionId);
        if (!ext) {
            throw new Error(`${CSharpExtensionId} is not installed`);
        }
        // Not named `exports`: in CommonJS output that would shadow the module's own exports object.
        const api = await ext.activate();
        if (api.isLimitedActivation) {
            throw new Error('The C# extension is in limited mode (e.g. an untrusted workspace)');
        }
        if (!api.experimental?.sendServerRequest) {
            throw new Error('This version of the C# extension does not let other extensions send requests');
        }
        await api.initializationFinished?.();
        return new RoslynClient(api);
    }

    /**
     * Fires when Roslyn has finished loading (or reloading) the projects.
     * ServerState.ProjectInitializationComplete in dotnet/vscode-csharp src/lsptoolshost/server/languageServerEvents.ts.
     */
    onProjectsLoaded(listener: () => void): vscode.Disposable {
        const ProjectInitializationComplete = 3;
        return this.api.experimental?.languageServerEvents?.onServerStateChange(e => {
            if (e.state === ProjectInitializationComplete) {
                listener();
            }
        }) ?? new vscode.Disposable(() => {});
    }

    request<T>(method: string, params: unknown, token: vscode.CancellationToken): Promise<T> {
        return this.api.experimental!.sendServerRequest({ method, parameterStructures: 'auto' }, params, token) as Promise<T>;
    }
}
