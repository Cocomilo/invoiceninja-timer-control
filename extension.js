import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as Secrets from './lib/secrets.js';
import { InvoiceNinjaClient } from './lib/api.js';
import { SettingsStore, EntriesStore } from './lib/store.js';
import { Cache } from './lib/cache.js';
import { Timer } from './lib/timer.js';
import { Picker } from './ui/picker.js';
import { RecentEntries } from './ui/recentEntries.js';
import { NewTaskDialog } from './ui/newTaskDialog.js';
import { ConfirmDeleteDialog } from './ui/confirmDeleteDialog.js';
import { EditEntryDialog } from './ui/editEntryDialog.js';
import { Tabs } from './ui/tabs.js';
import { HistoryTab } from './ui/historyTab.js';

const Indicator = GObject.registerClass(
class Indicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'Invoice Ninja Timer');
        this._extension = extension;

        // ---- Top-bar widget ----
        this._box = new St.BoxLayout({
            style_class: 'panel-status-menu-box inj-panel-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._icon = new St.Icon({
            icon_name: 'media-record-symbolic',
            style_class: 'system-status-icon inj-panel-icon',
            icon_size: 16,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label = new St.Label({
            text: '',
            visible: false,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'inj-timer-label',
        });
        this._box.add_child(this._icon);
        this._box.add_child(this._label);
        this.add_child(this._box);

        // ---- Menu sections ----
        // 1. Status / running task summary
        this._statusItem = new PopupMenu.PopupMenuItem('Idle');
        this._statusItem.setSensitive(false);
        this.menu.addMenuItem(this._statusItem);

        // 2. Stop button (only visible when running)
        this._stopItem = new PopupMenu.PopupMenuItem('Stop');
        this._stopItem.connect('activate', () => extension.stopTimer());
        this._stopItem.actor.visible = false;
        this.menu.addMenuItem(this._stopItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 3. Tabs (Control | History)
        this._tabs = new Tabs({
            tabs: [
                { key: 'control', label: 'Control' },
                { key: 'history', label: 'History' },
            ],
            initialKey: 'control',
            onChange: (key) => this._setActiveTab(key),
        });
        this.menu.addMenuItem(this._tabs.menuItem);

        // 4. Control section (search picker + recent panel)
        this._controlSection = new PopupMenu.PopupMenuSection();
        this._pickerSection = new PopupMenu.PopupMenuSection();
        this._controlSection.addMenuItem(this._pickerSection);
        this._controlSection.addMenuItem(
            new PopupMenu.PopupSeparatorMenuItem('Recent')
        );
        this._recentSection = new PopupMenu.PopupMenuSection();
        this._controlSection.addMenuItem(this._recentSection);
        this.menu.addMenuItem(this._controlSection);

        // 5. History section (totals + chart + entries list)
        this._historySection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._historySection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 6. Actions (always visible)
        this._refreshItem = new PopupMenu.PopupMenuItem('Refresh clients & tasks');
        this._refreshItem.connect('activate', () => extension.refreshCache(true));
        this.menu.addMenuItem(this._refreshItem);

        this.menu.addAction('Preferences', () => extension.openPreferences());

        // Set initial visibility
        this._setActiveTab(this._tabs.getActive());
    }

    _setActiveTab(key) {
        this._controlSection.actor.visible = (key === 'control');
        this._historySection.actor.visible = (key === 'history');
        this._extension?.onTabChanged?.(key);
    }

    getHistorySection() { return this._historySection; }

    setRunning(isRunning, summary, elapsedText = '') {
        this._icon.icon_name = isRunning
            ? 'media-playback-stop-symbolic'
            : 'media-record-symbolic';
        if (isRunning) {
            this._icon.add_style_class_name('inj-icon-running');
            this._label.add_style_class_name('inj-timer-label-running');
        } else {
            this._icon.remove_style_class_name('inj-icon-running');
            this._label.remove_style_class_name('inj-timer-label-running');
        }
        this._label.text = elapsedText;
        this._label.visible = isRunning && elapsedText.length > 0;
        this._statusItem.label.text = isRunning
            ? `▶ ${summary}`
            : 'Idle';
        this._stopItem.actor.visible = isRunning;
    }

    setBusy(text) {
        this._statusItem.label.text = text;
    }

    getPickerSection() { return this._pickerSection; }
    getRecentSection() { return this._recentSection; }
});

export default class InvoiceNinjaTimerExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._settingsStore = new SettingsStore(this._settings);
        this._entriesStore = new EntriesStore();

        this._indicator = new Indicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        this._picker = new Picker({
            menu: this._indicator.menu,
            section: this._indicator.getPickerSection(),
            cache: null, // wired after _initAsync
            settingsStore: this._settingsStore,
            onPick: ({ client, task, project }) =>
                this.startTimer({ client, task, project }),
            onNewTask: ({ client }) => this.openNewTaskDialog(client),
        });
        this._recent = new RecentEntries({
            section: this._indicator.getRecentSection(),
            entriesStore: this._entriesStore,
            count: 5,
            onDelete: (entry) => this.confirmDeleteEntry(entry),
        });
        this._recent.rebuild();

        this._history = new HistoryTab({
            section: this._indicator.getHistorySection(),
            entriesStore: this._entriesStore,
            onEdit: (entry) => this.openEditEntryDialog(entry),
            onDelete: (entry) => this.confirmDeleteEntry(entry),
        });
        this._history.rebuild();

        // Initial picker state — depends on having a token + base URL.
        this._picker.setLoading('Loading clients…');

        this._initAsync().catch(e => {
            this._picker.setError(`Setup failed: ${e.message}`);
            console.error('[invoiceninja-timer-control] enable() failed', e);
        });
    }

    async _initAsync() {
        const baseUrl = this._settingsStore.baseUrl;
        const token = await Secrets.getToken().catch(() => null);
        if (!baseUrl || !token) {
            this._picker.setError('Configure URL & token in Preferences');
            return;
        }
        this._api = new InvoiceNinjaClient({ baseUrl, token });
        this._cache = new Cache({
            api: this._api,
            settingsStore: this._settingsStore,
        });
        this._picker.setCache(this._cache);

        this._timer = new Timer({
            api: this._api,
            settingsStore: this._settingsStore,
            entriesStore: this._entriesStore,
        });
        this._timer.connect('state-changed', () => this._refreshIndicator());
        this._timer.connect('tick', () => this._refreshIndicator());
        this._timer.connect('sync-error', (_t, msg) => {
            console.warn('[invoiceninja-timer-control]', msg);
        });

        // Render whatever cache we have, then refresh in the background.
        if (this._cache.clients.length) this._picker.rebuild();
        await this._cache.ensureFresh();
        this._picker.rebuild();
        this._refreshIndicator();
    }

    async refreshCache(force = false) {
        if (!this._cache) return;
        try {
            this._picker.setLoading('Refreshing…');
            if (force) await this._cache.refresh();
            else await this._cache.ensureFresh();
            this._picker.rebuild();
        } catch (e) {
            this._picker.setError(`Refresh failed: ${e.message}`);
        }
    }

    async startTimer({ client, task, project = null }) {
        if (!this._timer) return;
        try {
            await this._stopIfRunning();
            await this._timer.start({
                task, client, project,
                description: task.description,
                billable: this._settingsStore.defaultBillable,
            });
        } catch (e) {
            console.error('[invoiceninja-timer-control] start failed', e);
        }
    }

    async _stopIfRunning() {
        if (!this._timer?.isRunning()) return;
        const prev = this._timer.runningInfo();
        await this._timer.stop();
        this._recent?.rebuild();
        this._history?.rebuild();
        if (prev) {
            const label = prev.description || prev.clientName || 'previous task';
            Main.notify(
                'Invoice Ninja Timer',
                `Stopped: ${label}`
            );
        }
    }

    openNewTaskDialog(client) {
        if (!this._cache || !this._api) return;
        // Close the panel menu so the modal isn't behind it.
        this._indicator.menu.close();
        const projects = this._cache.projectsFor(client.id);
        const users = this._cache.users;
        const statuses = this._cache.taskStatuses;
        const dialog = new NewTaskDialog({
            client,
            projects,
            users,
            statuses,
            defaultBillable: this._settingsStore.defaultBillable,
            onCreate: async ({ description, projectId, assignedUserId, statusId, rate, billable }) => {
                try {
                    const body = {
                        client_id: client.id,
                        description,
                    };
                    if (projectId) body.project_id = projectId;
                    if (assignedUserId) body.assigned_user_id = assignedUserId;
                    if (statusId) body.status_id = statusId;
                    if (rate !== null && rate !== undefined) {
                        body.rate = Number(rate);
                    }
                    const created = await this._api.createTask(body);
                    const createdId = created?.data?.id;

                    // IN v5 silently drops these fields on POST /tasks
                    // when a project_id is set; re-apply via PUT.
                    const fixups = {};
                    if (createdId && assignedUserId
                        && created?.data?.assigned_user_id !== assignedUserId) {
                        fixups.assigned_user_id = assignedUserId;
                    }
                    if (createdId && rate !== null && rate !== undefined
                        && Number(created?.data?.rate) !== Number(rate)) {
                        fixups.rate = Number(rate);
                    }
                    if (Object.keys(fixups).length) {
                        try {
                            await this._api.updateTask(createdId, fixups);
                        } catch (e) {
                            console.warn(
                                '[invoiceninja-timer-control] post-create fixup failed:',
                                e?.message ?? e
                            );
                        }
                    }
                    const task = {
                        id: created?.data?.id,
                        description,
                        project_id: projectId,
                        time_log: '[]',
                    };
                    // Refresh the cache so the new task appears under the
                    // client immediately.
                    await this._cache.refresh();
                    this._picker.rebuild();
                    const project = projectId
                        ? this._cache.findProject(projectId)
                        : null;
                    // Auto-stop any running timer before starting the new
                    // one — otherwise we'd silently leave an orphan.
                    await this._stopIfRunning();
                    // Start tracking right away (matches the user flow:
                    // "I just made this task to log time on it").
                    await this._timer.start({
                        task, client, project,
                        description, billable,
                    });
                } catch (e) {
                    console.error('[invoiceninja-timer-control] create task failed', e);
                }
            },
        });
        dialog.open();
    }

    confirmDeleteEntry(entry) {
        this._indicator.menu.close();
        const dialog = new ConfirmDeleteDialog({
            entry,
            onConfirm: async ({ alsoRemote }) => {
                try {
                    if (alsoRemote && entry.taskId
                        && entry.startedAt && entry.stoppedAt) {
                        await this._api.deleteTimeLogSpan(
                            entry.taskId,
                            entry.startedAt,
                            entry.stoppedAt
                        );
                    }
                } catch (e) {
                    console.warn(
                        '[invoiceninja-timer-control] remote delete failed; '
                        + 'removing locally anyway',
                        e
                    );
                }
                this._entriesStore.remove(entry.id);
                this._recent?.rebuild();
                this._history?.rebuild();
            },
        });
        dialog.open();
    }

    openEditEntryDialog(entry) {
        if (!this._api) return;
        this._indicator.menu.close();
        const dialog = new EditEntryDialog({
            entry,
            onSave: async ({ description, billable }) => {
                try {
                    if (entry.taskId && entry.startedAt && entry.stoppedAt) {
                        await this._api.editTimeLogSpan(
                            entry.taskId,
                            entry.startedAt,
                            entry.stoppedAt,
                            { description, billable }
                        );
                    }
                } catch (e) {
                    console.warn(
                        '[invoiceninja-timer-control] remote edit failed; '
                        + 'updating locally anyway',
                        e
                    );
                }
                this._entriesStore.update(entry.id, {
                    description,
                    billable,
                });
                this._recent?.rebuild();
                this._history?.rebuild();
            },
        });
        dialog.open();
    }

    onTabChanged(key) {
        if (key === 'history') this._history?.rebuild();
    }

    async stopTimer() {
        if (!this._timer) return;
        try {
            await this._timer.stop();
            this._recent?.rebuild();
            this._history?.rebuild();
        } catch (e) {
            console.error('[invoiceninja-timer-control] stop failed', e);
        }
    }

    _refreshIndicator() {
        if (!this._timer) return;
        const running = this._timer.isRunning();
        const info = this._timer.runningInfo();
        const summary = info
            ? `${info.clientName}${info.description ? ` — ${info.description}` : ''}`
            : '';
        this._indicator.setRunning(running, summary, this._timer.elapsedText());
    }

    disable() {
        this._picker?.destroy();
        this._timer?.destroy();
        this._timer = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._picker = null;
        this._recent = null;
        this._history = null;
        this._cache = null;
        this._api = null;
        this._entriesStore = null;
        this._settingsStore = null;
        this._settings = null;
    }
}
