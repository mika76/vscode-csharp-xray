/**
 * Decides when to refresh the tree. Has no vscode dependency, so it can be unit-tested.
 *
 * - Requests arriving close together become one refresh (debounce).
 * - While the view is hidden nothing runs; the view refreshes once when it becomes visible again.
 * - A request arriving while a refresh runs causes one more refresh afterwards.
 */
export class RefreshScheduler {
    private timer: unknown;
    private running = false;
    private pendingWhileRunning = false;
    private dirtyWhileHidden = false;
    private visible: boolean;

    constructor(
        private readonly refresh: (reason: string) => Promise<unknown>,
        private readonly delayMs: number,
        options: {
            visible?: boolean;
            setTimer?: (fn: () => void, ms: number) => unknown;
            clearTimer?: (handle: unknown) => void;
        } = {},
    ) {
        this.visible = options.visible ?? true;
        this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
        this.clearTimer = options.clearTimer ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>));
    }

    private readonly setTimer: (fn: () => void, ms: number) => unknown;
    private readonly clearTimer: (handle: unknown) => void;
    private reasons = new Set<string>();

    /** Asks for a refresh soon. */
    request(reason: string): void {
        if (!this.visible) {
            this.dirtyWhileHidden = true;
            return;
        }
        this.reasons.add(reason);
        if (this.timer !== undefined) {
            this.clearTimer(this.timer);
        }
        this.timer = this.setTimer(() => {
            this.timer = undefined;
            void this.run();
        }, this.delayMs);
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        if (visible && this.dirtyWhileHidden) {
            this.dirtyWhileHidden = false;
            this.request('view shown');
        }
    }

    dispose(): void {
        if (this.timer !== undefined) {
            this.clearTimer(this.timer);
            this.timer = undefined;
        }
    }

    private async run(): Promise<void> {
        if (this.running) {
            this.pendingWhileRunning = true;
            return;
        }
        const reason = [...this.reasons].join(', ');
        this.reasons.clear();
        this.running = true;
        try {
            await this.refresh(reason);
        } catch {
            // The refresh logs its own errors.
        } finally {
            this.running = false;
        }
        if (this.pendingWhileRunning) {
            this.pendingWhileRunning = false;
            this.request('changed during refresh');
        }
    }
}
