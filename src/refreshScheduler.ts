/**
 * Decides when to refresh the tree. Has no vscode dependency, so it can be unit-tested.
 *
 * - Requests arriving close together become one refresh (debounce).
 * - While the view is hidden nothing runs; the view refreshes once when it becomes visible again.
 * - A request arriving while a refresh runs causes one more refresh afterwards.
 * - Optionally, each refresh is followed by one more after `followUpMs`: Roslyn may still be
 *   loading a new file or rerunning generators when the first refresh asks.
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
            followUpMs?: number;
            setTimer?: (fn: () => void, ms: number) => unknown;
            clearTimer?: (handle: unknown) => void;
        } = {},
    ) {
        this.visible = options.visible ?? true;
        this.followUpMs = options.followUpMs;
        this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
        this.clearTimer = options.clearTimer ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>));
    }

    private readonly setTimer: (fn: () => void, ms: number) => unknown;
    private readonly clearTimer: (handle: unknown) => void;
    private readonly followUpMs: number | undefined;
    private reasons = new Set<string>();

    static readonly FollowUp = 'follow-up';

    /** Asks for a refresh soon. */
    request(reason: string, delayMs = this.delayMs): void {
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
        }, delayMs);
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
        const isFollowUp = reason === RefreshScheduler.FollowUp;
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
        } else if (!isFollowUp && this.followUpMs !== undefined) {
            this.request(RefreshScheduler.FollowUp, this.followUpMs);
        }
    }
}
