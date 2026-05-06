import Soup from 'gi://Soup';
import GLib from 'gi://GLib';

const USER_AGENT = 'InvoiceNinjaTimerGnome/0.1';

export class ApiError extends Error {
    constructor(status, body) {
        let msg;
        try {
            const j = JSON.parse(body);
            msg = j.message || j.error || (body || '').slice(0, 200);
        } catch {
            msg = (body || '').slice(0, 200) || `HTTP ${status}`;
        }
        super(`HTTP ${status}: ${msg}`);
        this.status = status;
        this.body = body;
    }
}

function buildSession() {
    const s = new Soup.Session();
    s.timeout = 15;
    s.user_agent = USER_AGENT;
    return s;
}

export class InvoiceNinjaClient {
    constructor({ baseUrl, token }) {
        this._baseUrl = (baseUrl || '').replace(/\/+$/, '');
        this._token = token;
        this._session = buildSession();
    }

    _request(method, path, body = null) {
        return new Promise((resolve, reject) => {
            const url = `${this._baseUrl}/api/v1${path}`;
            const message = Soup.Message.new(method, url);
            if (!message) {
                reject(new Error(`Invalid URL: ${url}`));
                return;
            }
            message.request_headers.append('X-API-TOKEN', this._token);
            message.request_headers.append('X-Requested-With', 'XMLHttpRequest');
            message.request_headers.append('Accept', 'application/json');
            if (body !== null) {
                const data = new TextEncoder().encode(JSON.stringify(body));
                message.set_request_body_from_bytes(
                    'application/json',
                    new GLib.Bytes(data)
                );
            }
            this._session.send_and_read_async(
                message,
                GLib.PRIORITY_DEFAULT,
                null,
                (session, result) => {
                    try {
                        const bytes = session.send_and_read_finish(result);
                        const status = message.get_status();
                        const raw = bytes ? bytes.get_data() : null;
                        const text = raw ? new TextDecoder().decode(raw) : '';
                        if (status < 200 || status >= 300) {
                            reject(new ApiError(status, text));
                            return;
                        }
                        resolve(text ? JSON.parse(text) : null);
                    } catch (e) {
                        reject(e);
                    }
                }
            );
        });
    }

    async ping() {
        const data = await this._request('GET', '/clients?per_page=1');
        const total = data?.meta?.pagination?.total
            ?? data?.meta?.pagination?.count
            ?? data?.data?.length
            ?? 0;
        return { total };
    }

    listClients() {
        return this._request('GET', '/clients?per_page=200');
    }

    listProjects(clientId) {
        const q = clientId
            ? `?client_id=${encodeURIComponent(clientId)}&per_page=200`
            : '?per_page=200';
        return this._request('GET', `/projects${q}`);
    }

    listTasks(clientId) {
        const q = clientId
            ? `?client_id=${encodeURIComponent(clientId)}&per_page=200`
            : '?per_page=200';
        return this._request('GET', `/tasks${q}`);
    }

    getTask(taskId) {
        return this._request('GET', `/tasks/${encodeURIComponent(taskId)}`);
    }

    listUsers() {
        return this._request('GET', '/users?per_page=200');
    }

    listTaskStatuses() {
        return this._request('GET', '/task_statuses?per_page=200');
    }

    createTask({ client_id, project_id = null, description = '' }) {
        const body = { client_id, description };
        if (project_id) body.project_id = project_id;
        return this._request('POST', '/tasks', body);
    }

    updateTask(taskId, patch) {
        return this._request('PUT', `/tasks/${encodeURIComponent(taskId)}`, patch);
    }

    /**
     * Remove a single time_log span from a task on the server.
     *
     * Matches by [startedAt, stoppedAt]. Returns true if a span was removed.
     */
    async deleteTimeLogSpan(taskId, startedAt, stoppedAt) {
        const fresh = await this.getTask(taskId);
        const raw = fresh?.data?.time_log;
        const log = parseTimeLogString(raw);
        const idx = log.findIndex(t => t[0] === startedAt && t[1] === stoppedAt);
        if (idx === -1) return false;
        log.splice(idx, 1);
        await this.updateTask(taskId, { time_log: JSON.stringify(log) });
        return true;
    }

    /**
     * Edit fields of a single time_log span. Patch may include any of
     * { description, billable, startedAt, stoppedAt }. Returns true if
     * something was updated.
     */
    async editTimeLogSpan(taskId, originalStart, originalStop, patch) {
        const fresh = await this.getTask(taskId);
        const log = parseTimeLogString(fresh?.data?.time_log);
        const idx = log.findIndex(
            t => t[0] === originalStart && t[1] === originalStop
        );
        if (idx === -1) return false;
        if ('startedAt' in patch) log[idx][0] = patch.startedAt;
        if ('stoppedAt' in patch) log[idx][1] = patch.stoppedAt;
        if ('description' in patch) log[idx][2] = patch.description;
        if ('billable' in patch) log[idx][3] = !!patch.billable;
        await this.updateTask(taskId, { time_log: JSON.stringify(log) });
        return true;
    }
}

function parseTimeLogString(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try { return JSON.parse(raw); } catch { return []; }
}
