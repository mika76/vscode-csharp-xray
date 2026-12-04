import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { RefreshScheduler } from '../../refreshScheduler';

/** Manual timers: nothing fires until fire() is called. */
class FakeTimers {
    private next = 1;
    readonly pending = new Map<number, () => void>();
    set = (fn: () => void): unknown => {
        const id = this.next++;
        this.pending.set(id, fn);
        return id;
    };
    clear = (handle: unknown): void => {
        this.pending.delete(handle as number);
    };
    /** Runs every pending timer. */
    fire(): void {
        const fns = [...this.pending.values()];
        this.pending.clear();
        fns.forEach(fn => fn());
    }
}

function setup(visible = true) {
    const timers = new FakeTimers();
    const calls: string[] = [];
    let release: (() => void) | undefined;
    let block = false;
    const scheduler = new RefreshScheduler(
        reason => {
            calls.push(reason);
            return block ? new Promise<void>(r => (release = r)) : Promise.resolve();
        },
        500,
        { visible, setTimer: timers.set, clearTimer: timers.clear },
    );
    return {
        timers,
        calls,
        scheduler,
        blockRefreshes: () => (block = true),
        finishRefresh: async () => {
            block = false;
            release?.();
            await flush();
        },
    };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('requests close together become one refresh with all reasons', async () => {
    const { timers, calls, scheduler } = setup();
    scheduler.request('saved A.cs');
    scheduler.request('saved B.cs');
    scheduler.request('saved A.cs');
    assert.equal(timers.pending.size, 1, 'only one timer pending');
    timers.fire();
    await flush();
    assert.deepEqual(calls, ['saved A.cs, saved B.cs']);
});

test('nothing runs while hidden; one refresh when shown', async () => {
    const { timers, calls, scheduler } = setup(false);
    scheduler.request('saved A.cs');
    scheduler.request('build finished');
    assert.equal(timers.pending.size, 0);
    scheduler.setVisible(true);
    timers.fire();
    await flush();
    assert.deepEqual(calls, ['view shown']);
});

test('showing the view without changes does not refresh', () => {
    const { timers, scheduler } = setup(false);
    scheduler.setVisible(true);
    assert.equal(timers.pending.size, 0);
});

test('a request during a refresh causes exactly one more afterwards', async () => {
    const { timers, calls, scheduler, blockRefreshes, finishRefresh } = setup();
    blockRefreshes();
    scheduler.request('first');
    timers.fire();
    await flush();
    scheduler.request('second');
    timers.fire(); // fires while the first refresh is still running
    scheduler.request('third');
    timers.fire();
    await flush();
    assert.deepEqual(calls, ['first']);

    await finishRefresh();
    timers.fire();
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1], /second/);
    assert.match(calls[1], /third/);
});

test('a failing refresh does not stop later ones', async () => {
    const timers = new FakeTimers();
    let n = 0;
    const scheduler = new RefreshScheduler(async () => {
        n++;
        throw new Error('boom');
    }, 10, { setTimer: timers.set, clearTimer: timers.clear });
    scheduler.request('a');
    timers.fire();
    await flush();
    scheduler.request('b');
    timers.fire();
    await flush();
    assert.equal(n, 2);
});

test('dispose cancels a pending refresh', () => {
    const { timers, scheduler } = setup();
    scheduler.request('a');
    scheduler.dispose();
    assert.equal(timers.pending.size, 0);
});

test('with followUpMs, each refresh is followed by exactly one more', async () => {
    const timers = new FakeTimers();
    const calls: string[] = [];
    const scheduler = new RefreshScheduler(async reason => {
        calls.push(reason);
    }, 10, { followUpMs: 3000, setTimer: timers.set, clearTimer: timers.clear });
    scheduler.request('saved A.cs');
    timers.fire();
    await flush();
    timers.fire();
    await flush();
    assert.equal(timers.pending.size, 0, 'a follow-up does not schedule another');
    assert.deepEqual(calls, ['saved A.cs', RefreshScheduler.FollowUp]);
});

test('a new request merges with a pending follow-up and gets its own', async () => {
    const timers = new FakeTimers();
    const calls: string[] = [];
    const scheduler = new RefreshScheduler(async reason => {
        calls.push(reason);
    }, 10, { followUpMs: 3000, setTimer: timers.set, clearTimer: timers.clear });
    scheduler.request('a');
    timers.fire();
    await flush();
    scheduler.request('b');
    timers.fire();
    await flush();
    assert.deepEqual(calls.slice(0, 2), ['a', 'follow-up, b']);
});
