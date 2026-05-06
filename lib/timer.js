import GObject from 'gi://GObject';
import GLib from 'gi://GLib';

import { newEntryId } from './store.js';

/**
 * Timer state machine + Invoice Ninja time_log writer.
 *
 * - start(task, ctx) appends a [now, 0, desc, billable] tuple to the task's
 *   time_log on the server, persists running state locally, and emits
 *   'state-changed'. Local state is written first so a network failure
 *   doesn't lose the start moment.
 *
 * - stop() captures `now`, replaces the trailing 0 with it on the server,
 *   appends the entry to the local journal, clears running state, emits
 *   'state-changed'.
 *
 * Note on time_log: Invoice Ninja v5 stores time_log as a JSON-encoded
 * STRING inside the task JSON, shape [[start, end, desc, billable], ...].
 * end == 0 means running. We enforce "at most one running tuple".
 */
export const Timer = GObject.registerClass({
    Signals: {
        'state-changed': {},
        'tick': {},
        'sync-error': { param_types: [GObject.TYPE_STRING] },
    },
}, class Timer extends GObject.Object {
    _init({ api, settingsStore, entriesStore }) {
        super._init();
        this._api = api;
        this._settings = settingsStore;
        this._entries = entriesStore;
        this._tickSourceId = 0;

        // Restore running state from GSettings (survives shell restart)
        this._running = this._settings.getRunningTimer();
        if (this._running) this._startTicking();
    }

    isRunning() { return this._running !== null; }

    runningInfo() { return this._running; }

    elapsedSeconds() {
        if (!this._running) return 0;
        return Math.max(0, Math.floor(Date.now() / 1000) - this._running.startedAt);
    }

    elapsedText() {
        const s = this.elapsedSeconds();
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        const pad = n => n.toString().padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
    }

    async start({ task, client, project = null, description = '', billable = true }) {
        if (this._running)
            throw new Error('A timer is already running.');
        const now = Math.floor(Date.now() / 1000);
        const desc = description || task.description || '';
        const state = {
            entryId: newEntryId(),
            taskId: task.id,
            clientId: client.id,
            clientName: client.name,
            projectId: project?.id ?? null,
            projectName: project?.name ?? null,
            description: desc,
            billable,
            startedAt: now,
        };
        // Persist locally first so we don't lose the start moment.
        this._running = state;
        this._settings.setRunningTimer(state);
        this._settings.pushRecentTaskId(task.id);
        this._startTicking();
        this.emit('state-changed');

        try {
            const fresh = await this._api.getTask(task.id);
            const log = parseTimeLog(fresh?.data?.time_log);
            stripStrayRunning(log); // safety
            log.push([now, 0, desc, billable]);
            await this._api.updateTask(task.id, {
                time_log: encodeTimeLog(log),
            });
        } catch (e) {
            this.emit('sync-error', `Start sync failed: ${e.message}`);
        }
    }

    async stop() {
        if (!this._running) return;
        const state = this._running;
        const stoppedAt = Math.floor(Date.now() / 1000);

        // Always write a local entry, even if server sync fails.
        const localEntry = {
            id: state.entryId,
            taskId: state.taskId,
            clientId: state.clientId,
            clientName: state.clientName,
            projectId: state.projectId,
            projectName: state.projectName,
            description: state.description,
            billable: state.billable,
            startedAt: state.startedAt,
            stoppedAt,
            timeLogIndex: null,
            syncedAt: null,
            syncError: null,
        };

        try {
            const fresh = await this._api.getTask(state.taskId);
            const log = parseTimeLog(fresh?.data?.time_log);
            // Find our running tuple (start matches, end == 0). If multiple
            // running tuples exist (shouldn't), close the latest match.
            let idx = -1;
            for (let i = log.length - 1; i >= 0; i--) {
                if (log[i][1] === 0 && log[i][0] === state.startedAt) {
                    idx = i;
                    break;
                }
            }
            if (idx === -1) {
                // Fallback: any open tuple
                for (let i = log.length - 1; i >= 0; i--) {
                    if (log[i][1] === 0) { idx = i; break; }
                }
            }
            if (idx === -1) {
                // No matching open tuple — append a closed one to preserve time
                log.push([state.startedAt, stoppedAt, state.description, state.billable]);
                idx = log.length - 1;
            } else {
                log[idx][1] = stoppedAt;
                // Make sure desc/billable are persisted
                log[idx][2] = state.description;
                log[idx][3] = state.billable;
            }
            await this._api.updateTask(state.taskId, {
                time_log: encodeTimeLog(log),
            });
            localEntry.timeLogIndex = idx;
            localEntry.syncedAt = Math.floor(Date.now() / 1000);
        } catch (e) {
            localEntry.syncError = e.message;
            this.emit('sync-error', `Stop sync failed: ${e.message}`);
        }

        this._entries.add(localEntry);
        this._running = null;
        this._settings.clearRunningTimer();
        this._stopTicking();
        this.emit('state-changed');
    }

    _startTicking() {
        if (this._tickSourceId) return;
        this._tickSourceId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, 1,
            () => {
                this.emit('tick');
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    _stopTicking() {
        if (!this._tickSourceId) return;
        GLib.source_remove(this._tickSourceId);
        this._tickSourceId = 0;
    }

    destroy() {
        this._stopTicking();
    }
});

function parseTimeLog(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try { return JSON.parse(raw); } catch { return []; }
}

function encodeTimeLog(log) {
    // IN expects time_log as a JSON-encoded string.
    return JSON.stringify(log);
}

function stripStrayRunning(log) {
    // Defensive: if the server somehow has stale open tuples, close them
    // with their start time so they don't interfere. Mutates in place.
    for (const tup of log) {
        if (tup[1] === 0) tup[1] = tup[0];
    }
}
