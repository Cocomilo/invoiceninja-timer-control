import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const ENTRIES_DIR = GLib.build_filenamev([
    GLib.get_user_data_dir(),
    'invoiceninja-timer',
]);
const ENTRIES_PATH = GLib.build_filenamev([ENTRIES_DIR, 'entries.json']);

function ensureDir() {
    const dir = Gio.File.new_for_path(ENTRIES_DIR);
    try {
        dir.make_directory_with_parents(null);
    } catch (e) {
        if (!(e instanceof Gio.IOErrorEnum) ||
            e.code !== Gio.IOErrorEnum.EXISTS) {
            // ignore "already exists"; rethrow anything else
            if (e?.matches?.(Gio.io_error_quark(), Gio.IOErrorEnum.EXISTS))
                return;
            throw e;
        }
    }
}

function readJson(path, fallback) {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null)) return fallback;
    try {
        const [ok, contents] = file.load_contents(null);
        if (!ok) return fallback;
        const text = new TextDecoder().decode(contents);
        return text ? JSON.parse(text) : fallback;
    } catch (_e) {
        return fallback;
    }
}

function writeJsonAtomic(path, data) {
    ensureDir();
    const tmp = `${path}.tmp`;
    const file = Gio.File.new_for_path(tmp);
    const text = JSON.stringify(data, null, 2);
    const bytes = new TextEncoder().encode(text);
    file.replace_contents(
        bytes, null, false,
        Gio.FileCreateFlags.REPLACE_DESTINATION, null
    );
    Gio.File.new_for_path(tmp).move(
        Gio.File.new_for_path(path),
        Gio.FileCopyFlags.OVERWRITE, null, null
    );
}

/**
 * Local time-entries journal.
 *
 * Each record:
 * {
 *   id: string (uuid-ish),
 *   taskId: string,
 *   clientId: string,
 *   clientName: string,
 *   projectId: string|null,
 *   projectName: string|null,
 *   description: string,
 *   billable: boolean,
 *   startedAt: number (unix s),
 *   stoppedAt: number (unix s),
 *   timeLogIndex: number|null,   // index into task.time_log when synced
 *   syncedAt: number|null,
 *   syncError: string|null
 * }
 */
export class EntriesStore {
    constructor() {
        this._entries = readJson(ENTRIES_PATH, []);
    }

    all() {
        return this._entries.slice();
    }

    recent(n = 5) {
        return this._entries.slice(-n).reverse();
    }

    /** Newest-first list, optionally capped. */
    latest(n = 50) {
        return this._entries.slice(-n).reverse();
    }

    /** Sum of (stoppedAt - startedAt) for entries since unix-second `sinceTs`. */
    totalSecondsSince(sinceTs) {
        let sum = 0;
        for (const e of this._entries) {
            if (e.stoppedAt >= sinceTs)
                sum += Math.max(0, e.stoppedAt - e.startedAt);
        }
        return sum;
    }

    /** Per-day buckets for the last `days` days, oldest first. */
    perDayHours(days = 7) {
        const out = [];
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        for (let i = days - 1; i >= 0; i--) {
            const start = new Date(today);
            start.setDate(today.getDate() - i);
            const end = new Date(start);
            end.setDate(start.getDate() + 1);
            const sTs = start.getTime() / 1000;
            const eTs = end.getTime() / 1000;
            let sum = 0;
            for (const en of this._entries) {
                if (en.stoppedAt >= sTs && en.startedAt < eTs)
                    sum += Math.max(0, en.stoppedAt - en.startedAt);
            }
            out.push({ date: start, hours: sum / 3600 });
        }
        return out;
    }

    add(entry) {
        this._entries.push(entry);
        this._flush();
        return entry;
    }

    update(id, patch) {
        const i = this._entries.findIndex(e => e.id === id);
        if (i < 0) return null;
        this._entries[i] = { ...this._entries[i], ...patch };
        this._flush();
        return this._entries[i];
    }

    remove(id) {
        const before = this._entries.length;
        this._entries = this._entries.filter(e => e.id !== id);
        if (this._entries.length !== before) this._flush();
    }

    _flush() {
        writeJsonAtomic(ENTRIES_PATH, this._entries);
    }
}

export function newEntryId() {
    // Lightweight unique id — wallclock + random suffix.
    const t = Date.now().toString(36);
    const r = Math.floor(Math.random() * 0xffffff).toString(36);
    return `${t}-${r}`;
}

/**
 * Thin GSettings wrapper for the running-timer state and recent-task list.
 */
export class SettingsStore {
    constructor(settings) {
        this._s = settings;
    }

    get baseUrl() { return this._s.get_string('base-url'); }
    get defaultBillable() { return this._s.get_boolean('default-billable'); }
    get cacheTtlMinutes() { return this._s.get_int('cache-ttl-minutes'); }

    getRunningTimer() {
        const raw = this._s.get_string('running-timer');
        if (!raw) return null;
        try { return JSON.parse(raw); } catch { return null; }
    }

    setRunningTimer(state) {
        this._s.set_string('running-timer', state ? JSON.stringify(state) : '');
    }

    clearRunningTimer() {
        this._s.set_string('running-timer', '');
    }

    getCache(kind) {
        const raw = this._s.get_string(`${kind}-cache`);
        const isFlatList = kind === 'clients' || kind === 'users'
            || kind === 'task-statuses';
        try { return JSON.parse(raw || (isFlatList ? '[]' : '{}')); }
        catch { return isFlatList ? [] : {}; }
    }

    setCache(kind, data) {
        this._s.set_string(`${kind}-cache`, JSON.stringify(data));
    }

    get cacheRefreshedAt() { return this._s.get_int64('cache-refreshed-at'); }
    set cacheRefreshedAt(v) { this._s.set_int64('cache-refreshed-at', v); }

    getRecentTaskIds() {
        return this._s.get_strv('recent-task-ids');
    }

    pushRecentTaskId(taskId, max = 8) {
        const cur = this.getRecentTaskIds().filter(id => id !== taskId);
        cur.unshift(taskId);
        this._s.set_strv('recent-task-ids', cur.slice(0, max));
    }
}
