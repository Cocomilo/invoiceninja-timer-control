import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

/**
 * Two-or-more-tab toggle bar that lives inside a PopupMenu.
 *
 * Usage:
 *   const tabs = new Tabs({
 *     tabs: [{key: 'control', label: 'Control'}, {key: 'history', label: 'History'}],
 *     onChange: (key) => ...,
 *     initialKey: 'control',
 *   });
 *   menu.addMenuItem(tabs.menuItem);
 *
 * Behaves like radio buttons — clicking one updates `active` and emits
 * the change callback.
 */
export class Tabs {
    constructor({ tabs, onChange, initialKey } = {}) {
        this._onChange = onChange;
        this._buttons = new Map();
        this._activeKey = initialKey ?? tabs?.[0]?.key ?? null;

        this._item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            activate: false,
            style_class: 'inj-tabs-item',
        });
        const bar = new St.BoxLayout({
            x_expand: true,
            style_class: 'inj-tabs-bar',
        });
        for (const t of (tabs ?? [])) {
            const btn = new St.Button({
                label: t.label,
                style_class: 'inj-tab',
                can_focus: true,
                track_hover: true,
                x_expand: true,
            });
            btn.connect('clicked', () => this.setActive(t.key));
            this._buttons.set(t.key, btn);
            bar.add_child(btn);
        }
        this._item.add_child(bar);
        this._refreshStyles();
    }

    get menuItem() { return this._item; }

    getActive() { return this._activeKey; }

    setActive(key) {
        if (this._activeKey === key) return;
        this._activeKey = key;
        this._refreshStyles();
        this._onChange?.(key);
    }

    _refreshStyles() {
        for (const [key, btn] of this._buttons) {
            if (key === this._activeKey) btn.add_style_class_name('active');
            else btn.remove_style_class_name('active');
        }
    }
}
