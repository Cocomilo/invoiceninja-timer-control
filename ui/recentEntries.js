import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

/**
 * Recent-entries panel.
 *
 * onDelete(entry) is called when the × button is clicked. The caller is
 * responsible for showing a confirm dialog and actually removing.
 */
export class RecentEntries {
    constructor({ section, entriesStore, count = 5, onDelete }) {
        this._section = section;
        this._store = entriesStore;
        this._count = count;
        this._onDelete = onDelete;
    }

    rebuild() {
        this._section.removeAll();
        const recent = this._store.recent(this._count);
        if (!recent.length) {
            const empty = new PopupMenu.PopupMenuItem('No entries yet');
            empty.setSensitive(false);
            this._section.addMenuItem(empty);
            return;
        }
        for (const entry of recent) {
            this._section.addMenuItem(this._buildRow(entry));
        }
    }

    _buildRow(entry) {
        const item = new PopupMenu.PopupBaseMenuItem({
            activate: false,
            reactive: true,
        });

        const dot = new St.Label({
            text: '●',
            style_class: 'inj-sync-dot',
            y_align: Clutter.ActorAlign.CENTER,
        });
        dot.style = `color: ${syncColor(entry)};`;

        const labels = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const titleParts = [entry.clientName];
        if (entry.projectName) titleParts.push(entry.projectName);
        const title = new St.Label({
            text: titleParts.join(' · '),
            style_class: 'inj-entry-title',
        });
        const subtitle = new St.Label({
            text: `${truncate(entry.description, 40)} — ${formatDuration(entry)}`,
            style_class: 'inj-entry-subtitle',
        });
        labels.add_child(title);
        labels.add_child(subtitle);

        const deleteBtn = new St.Button({
            style_class: 'inj-entry-delete',
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: 14,
            }),
            y_align: Clutter.ActorAlign.CENTER,
            can_focus: true,
        });
        deleteBtn.connect('clicked', () => {
            this._onDelete?.(entry);
        });

        item.add_child(dot);
        item.add_child(labels);
        item.add_child(deleteBtn);
        return item;
    }
}

function syncColor(entry) {
    if (entry.syncError) return '#e01b24'; // red
    if (entry.syncedAt) return '#26a269';  // green
    return '#e5a50a';                      // amber (pending)
}

function truncate(s, n) {
    if (!s) return '';
    return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

function formatDuration(entry) {
    const secs = Math.max(0, (entry.stoppedAt ?? 0) - (entry.startedAt ?? 0));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = n => n.toString().padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
