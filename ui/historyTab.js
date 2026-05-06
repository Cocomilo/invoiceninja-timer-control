import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { ChartView } from './chartView.js';

const HISTORY_LIMIT = 30;

/**
 * History tab content: today/week totals, last-7-days bar chart, and a
 * scrollable list of recent entries with edit + delete buttons.
 *
 * Owns no state; rebuild() repaints from the EntriesStore.
 */
export class HistoryTab {
    constructor({ section, entriesStore, onEdit, onDelete }) {
        this._section = section;
        this._store = entriesStore;
        this._onEdit = onEdit;
        this._onDelete = onDelete;

        // ---- Totals strip ----
        this._totalsItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false, can_focus: false, activate: false,
            style_class: 'inj-totals-item',
        });
        const totalsBox = new St.BoxLayout({
            x_expand: true,
            style_class: 'inj-totals',
        });
        this._todayValue = makeStat('Today', '0m');
        this._weekValue = makeStat('This week', '0m');
        totalsBox.add_child(this._todayValue.box);
        totalsBox.add_child(new St.Widget({ x_expand: true }));
        totalsBox.add_child(this._weekValue.box);
        this._totalsItem.add_child(totalsBox);
        this._section.addMenuItem(this._totalsItem);

        // ---- Chart ----
        this._chart = new ChartView({ height: 64 });
        this._chartItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false, can_focus: false, activate: false,
            style_class: 'inj-chart-item',
        });
        this._chartItem.add_child(this._chart.actor);
        this._section.addMenuItem(this._chartItem);

        this._section.addMenuItem(
            new PopupMenu.PopupSeparatorMenuItem('Entries')
        );

        // ---- Entries list ----
        this._entriesSection = new PopupMenu.PopupMenuSection();
        this._section.addMenuItem(this._entriesSection);
    }

    rebuild() {
        // Totals
        const startOfToday = startOfDayTs();
        const startOfWeek = startOfWeekTs();
        this._todayValue.setValue(formatHM(this._store.totalSecondsSince(startOfToday)));
        this._weekValue.setValue(formatHM(this._store.totalSecondsSince(startOfWeek)));

        // Chart
        this._chart.setData(this._store.perDayHours(7));

        // Entries
        this._entriesSection.removeAll();
        const entries = this._store.latest(HISTORY_LIMIT);
        if (!entries.length) {
            const empty = new PopupMenu.PopupMenuItem('No entries yet');
            empty.setSensitive(false);
            this._entriesSection.addMenuItem(empty);
            return;
        }
        for (const entry of entries) {
            this._entriesSection.addMenuItem(this._buildRow(entry));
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
        labels.add_child(new St.Label({
            text: titleParts.join(' · '),
            style_class: 'inj-entry-title',
        }));
        labels.add_child(new St.Label({
            text: `${truncate(entry.description, 38)}  —  `
                + `${formatDuration(entry)}  ·  ${formatWhen(entry)}`,
            style_class: 'inj-entry-subtitle',
        }));

        const editBtn = iconButton(
            'document-edit-symbolic',
            'inj-entry-edit',
            () => this._onEdit?.(entry),
        );
        const deleteBtn = iconButton(
            'window-close-symbolic',
            'inj-entry-delete',
            () => this._onDelete?.(entry),
        );

        item.add_child(dot);
        item.add_child(labels);
        item.add_child(editBtn);
        item.add_child(deleteBtn);
        return item;
    }
}

// ---------- helpers ----------

function makeStat(label, initialValue) {
    const box = new St.BoxLayout({
        vertical: true,
        style_class: 'inj-totals-cell',
    });
    box.add_child(new St.Label({
        text: label,
        style_class: 'inj-totals-label',
    }));
    const valueLabel = new St.Label({
        text: initialValue,
        style_class: 'inj-totals-value',
    });
    box.add_child(valueLabel);
    return {
        box,
        setValue: (v) => { valueLabel.text = v; },
    };
}

function iconButton(iconName, styleClass, onClick) {
    const btn = new St.Button({
        style_class: styleClass,
        child: new St.Icon({
            icon_name: iconName,
            icon_size: 14,
        }),
        y_align: Clutter.ActorAlign.CENTER,
        can_focus: true,
    });
    btn.connect('clicked', onClick);
    return btn;
}

function syncColor(entry) {
    if (entry.syncError) return '#e01b24';
    if (entry.syncedAt) return '#26a269';
    return '#e5a50a';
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

function formatHM(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
}

function formatWhen(entry) {
    const d = new Date((entry.stoppedAt ?? 0) * 1000);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dDay = new Date(d);
    dDay.setHours(0, 0, 0, 0);
    const days = Math.round((today.getTime() - dDay.getTime()) / 86400000);
    const hh = d.getHours().toString().padStart(2, '0');
    const mm = d.getMinutes().toString().padStart(2, '0');
    if (days === 0) return `today ${hh}:${mm}`;
    if (days === 1) return `yest. ${hh}:${mm}`;
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString();
}

function startOfDayTs() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime() / 1000;
}

function startOfWeekTs() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const dow = d.getDay() || 7; // Sunday → 7, Monday → 1
    d.setDate(d.getDate() - (dow - 1));
    return d.getTime() / 1000;
}
