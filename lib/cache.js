/**
 * Pulls clients + tasks from Invoice Ninja and caches them in GSettings.
 *
 * Cached shape:
 *   clients:  [{ id, name, number }, ...]
 *   tasks:    { [clientId]: [{ id, description, project_id, time_log }, ...] }
 *   projects: { [clientId]: [{ id, name }, ...] }   (placeholder; step 4)
 */
export class Cache {
    constructor({ api, settingsStore }) {
        this._api = api;
        this._store = settingsStore;
    }

    get clients() { return this._store.getCache('clients'); }
    get tasks() { return this._store.getCache('tasks'); }
    get projects() { return this._store.getCache('projects'); }
    get users() { return this._store.getCache('users'); }
    get taskStatuses() { return this._store.getCache('task-statuses'); }
    tasksFor(clientId) { return this.tasks[clientId] ?? []; }
    projectsFor(clientId) { return this.projects[clientId] ?? []; }

    findProject(projectId) {
        if (!projectId) return null;
        for (const list of Object.values(this.projects)) {
            const p = list.find(p => p.id === projectId);
            if (p) return p;
        }
        return null;
    }

    findUser(userId) {
        if (!userId) return null;
        return this.users.find(u => u.id === userId) ?? null;
    }

    isStale() {
        const ttlMs = this._store.cacheTtlMinutes * 60 * 1000;
        const age = Date.now() - this._store.cacheRefreshedAt;
        return age > ttlMs;
    }

    findClient(clientId) {
        return this.clients.find(c => c.id === clientId) ?? null;
    }

    findTask(taskId) {
        for (const list of Object.values(this.tasks)) {
            const t = list.find(t => t.id === taskId);
            if (t) return t;
        }
        return null;
    }

    findTaskWithClient(taskId) {
        for (const [clientId, list] of Object.entries(this.tasks)) {
            const task = list.find(t => t.id === taskId);
            if (task) {
                const client = this.findClient(clientId);
                return client ? { task, client } : null;
            }
        }
        return null;
    }

    async refresh() {
        const [clientsResp, tasksResp, projectsResp, usersResp, statusesResp] = await Promise.all([
            this._api.listClients(),
            this._api.listTasks(),
            this._api.listProjects(),
            this._api.listUsers().catch(e => {
                console.error('[invoiceninja-timer] listUsers failed:', e?.message ?? e);
                return { data: [] };
            }),
            this._api.listTaskStatuses().catch(e => {
                console.error('[invoiceninja-timer] listTaskStatuses failed:', e?.message ?? e);
                return { data: [] };
            }),
        ]);

        const clients = (clientsResp?.data ?? []).map(c => ({
            id: c.id,
            name: c.display_name || c.name || c.id_number || '(unnamed)',
            number: c.number ?? '',
        }));

        const projectsByClient = {};
        for (const p of (projectsResp?.data ?? [])) {
            const cid = p.client_id;
            if (!cid) continue;
            (projectsByClient[cid] ??= []).push({
                id: p.id,
                name: p.name || '(unnamed project)',
            });
        }

        const tasksByClient = {};
        for (const t of (tasksResp?.data ?? [])) {
            const cid = t.client_id;
            if (!cid) continue;
            (tasksByClient[cid] ??= []).push({
                id: t.id,
                description: t.description || '(no description)',
                project_id: t.project_id || null,
                time_log: t.time_log || '[]',
            });
        }

        const users = (usersResp?.data ?? []).map(u => ({
            id: u.id,
            firstName: u.first_name || '',
            lastName: u.last_name || '',
            email: u.email || '',
            displayName: userDisplay(u),
        }));

        const taskStatuses = (statusesResp?.data ?? [])
            .slice()
            .sort((a, b) => (a.status_order ?? 0) - (b.status_order ?? 0))
            .map(s => ({
                id: s.id,
                name: s.name || '(unnamed status)',
                color: s.color || null,
            }));

        this._store.setCache('clients', clients);
        this._store.setCache('tasks', tasksByClient);
        this._store.setCache('projects', projectsByClient);
        this._store.setCache('users', users);
        this._store.setCache('task-statuses', taskStatuses);
        this._store.cacheRefreshedAt = Date.now();
        return {
            clients,
            tasks: tasksByClient,
            projects: projectsByClient,
            users,
            taskStatuses,
        };
    }

    async ensureFresh() {
        if (this.clients.length === 0 || this.isStale()) {
            await this.refresh();
        }
    }
}

function userDisplay(u) {
    const full = `${u.first_name || ''} ${u.last_name || ''}`.trim();
    return full || u.email || `User ${u.id}`;
}
