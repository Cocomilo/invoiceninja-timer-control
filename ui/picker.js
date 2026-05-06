import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const MAX_SEARCH_RESULTS = 30;

/**
 * Searchable picker.
 *
 * Layout: [search entry] -> [results section]
 *
 * Empty query  → "Recent" rows + collapsed Client submenus (browse mode).
 * Non-empty    → flat filtered list of `Client · Project · Task` rows,
 *                plus "+ New task for {client}" shortcuts for matching
 *                client names.
 *
 * Filter: each whitespace-separated token must appear (case-insensitive)
 * somewhere in the row's combined text.
 */
export class Picker {
    constructor({ menu, section, cache, settingsStore, onPick, onNewTask }) {
        this._menu = menu;
        this._section = section;
        this._cache = cache;
        this._settingsStore = settingsStore;
        this._onPick = onPick;
        this._onNewTask = onNewTask;

        // ---- Search entry (built once, never destroyed) ----
        this._searchItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            activate: false,
            style_class: 'inj-search-item',
        });
        this._entry = new St.Entry({
            hint_text: 'Search clients, projects, tasks…',
            can_focus: true,
            x_expand: true,
            style_class: 'inj-search-entry',
            primary_icon: new St.Icon({
                icon_name: 'edit-find-symbolic',
                style_class: 'inj-search-icon',
                icon_size: 14,
            }),
        });
        this._entry.clutter_text.connect('text-changed', () => this._render());
        this._entry.clutter_text.connect('key-press-event', (_a, ev) => {
            const sym = ev.get_key_symbol();
            if (sym === Clutter.KEY_Escape) {
                if (this._entry.get_text()) {
                    this._entry.set_text('');
                } else {
                    this._menu.close();
                }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._searchItem.add_child(this._entry);

        this._resultsSection = new PopupMenu.PopupMenuSection();

        this._section.addMenuItem(this._searchItem);
        this._section.addMenuItem(this._resultsSection);

        // Focus the entry whenever the menu opens; clear text on close.
        this._openHandlerId = this._menu.connect(
            'open-state-changed',
            (_m, open) => {
                if (open) {
                    global.stage.set_key_focus(this._entry);
                } else if (this._entry.get_text()) {
                    this._entry.set_text('');
                }
            }
        );
    }

    setLoading(text = 'Loading…') {
        this._setSingle(text, false);
    }

    setError(message) {
        this._setSingle(message, false);
    }

    rebuild() {
        this._render();
    }

    setCache(cache) {
        this._cache = cache;
    }

    destroy() {
        if (this._openHandlerId) {
            this._menu.disconnect(this._openHandlerId);
            this._openHandlerId = 0;
        }
    }

    // -----------------------------------------------------------------

    _setSingle(text, sensitive) {
        this._resultsSection.removeAll();
        const item = new PopupMenu.PopupMenuItem(text);
        item.setSensitive(sensitive);
        this._resultsSection.addMenuItem(item);
    }

    _render() {
        if (!this._cache) {
            this._setSingle('Loading…', false);
            return;
        }
        const query = this._entry.get_text().trim().toLowerCase();
        this._resultsSection.removeAll();

        if (!this._cache.clients.length) {
            this._setSingle('No clients cached. Use Refresh below.', false);
            return;
        }
        if (!query) this._renderBrowse();
        else this._renderSearch(query);
    }

    _renderBrowse() {
        const sortedClients = this._cache.clients.slice()
            .sort((a, b) => a.name.localeCompare(b.name));
        for (const client of sortedClients) {
            const tasks = this._cache.tasksFor(client.id);
            const sub = new PopupMenu.PopupSubMenuMenuItem(
                `${client.name}${tasks.length ? ` (${tasks.length})` : ''}`
            );
            const newItem = new PopupMenu.PopupMenuItem('+ New task…');
            newItem.connect('activate',
                () => this._onNewTask?.({ client }));
            sub.menu.addMenuItem(newItem);
            if (tasks.length) {
                sub.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
                const sortedTasks = tasks.slice()
                    .sort((a, b) =>
                        a.description.localeCompare(b.description));
                for (const task of sortedTasks) {
                    const project = task.project_id
                        ? this._cache.findProject(task.project_id)
                        : null;
                    const label = project
                        ? `${task.description}  ·  ${project.name}`
                        : task.description;
                    const it = new PopupMenu.PopupMenuItem(label);
                    it.connect('activate',
                        () => this._onPick?.({ client, task, project }));
                    sub.menu.addMenuItem(it);
                }
            }
            this._resultsSection.addMenuItem(sub);
        }
    }

    _renderSearch(query) {
        const tokens = query.split(/\s+/).filter(Boolean);
        const matches = [];
        for (const client of this._cache.clients) {
            const clientName = client.name.toLowerCase();
            const tasks = this._cache.tasksFor(client.id);
            for (const task of tasks) {
                const project = task.project_id
                    ? this._cache.findProject(task.project_id)
                    : null;
                const haystack = [
                    clientName,
                    (project?.name ?? '').toLowerCase(),
                    (task.description ?? '').toLowerCase(),
                ].join(' ');
                if (tokens.every(t => haystack.includes(t))) {
                    matches.push({ client, task, project });
                }
            }
        }
        const matchingClients = this._cache.clients.filter(c =>
            tokens.every(t => c.name.toLowerCase().includes(t))
        );

        if (!matches.length && !matchingClients.length) {
            this._setSingle('No matches', false);
            return;
        }

        for (const m of matches.slice(0, MAX_SEARCH_RESULTS)) {
            this._resultsSection.addMenuItem(
                this._buildFlatRow(m.client, m.task, m.project)
            );
        }
        if (matches.length > MAX_SEARCH_RESULTS) {
            const more = new PopupMenu.PopupMenuItem(
                `… ${matches.length - MAX_SEARCH_RESULTS} more — narrow your search`
            );
            more.setSensitive(false);
            this._resultsSection.addMenuItem(more);
        }
        if (matchingClients.length) {
            this._resultsSection.addMenuItem(
                new PopupMenu.PopupSeparatorMenuItem('Create new')
            );
            for (const c of matchingClients.slice(0, 5)) {
                const it = new PopupMenu.PopupMenuItem(
                    `+ New task for ${c.name}…`
                );
                it.connect('activate',
                    () => this._onNewTask?.({ client: c }));
                this._resultsSection.addMenuItem(it);
            }
        }
    }

    _buildFlatRow(client, task, project) {
        const parts = [client.name];
        if (project) parts.push(project.name);
        parts.push(task.description);
        const item = new PopupMenu.PopupMenuItem(parts.join('  ·  '));
        item.connect('activate',
            () => this._onPick?.({ client, task, project }));
        return item;
    }
}
