import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as CheckBox from 'resource:///org/gnome/shell/ui/checkBox.js';

/**
 * Modal dialog: create a new task for a known client.
 *
 * Inputs:
 *   - description (required)
 *   - project (optional, single-select list)
 *   - assigned user (optional, single-select list)
 *   - rate (optional, decimal entry)
 *   - billable (toggle)
 *
 * onCreate({description, projectId, assignedUserId, rate, billable})
 * is called when Create is clicked. Caller does the api.createTask.
 */
export const NewTaskDialog = GObject.registerClass(
class NewTaskDialog extends ModalDialog.ModalDialog {
    _init({
        client,
        projects = [],
        users = [],
        statuses = [],
        defaultBillable = true,
        onCreate,
    }) {
        super._init({ styleClass: 'inj-dialog' });
        this._onCreate = onCreate;

        this._selectedProjectId = null;
        this._selectedUserId = null;
        this._selectedStatusId = null;

        const layout = new St.BoxLayout({
            vertical: true,
            style_class: 'inj-dialog-content',
        });

        layout.add_child(new St.Label({
            text: `New task for ${client.name}`,
            style_class: 'inj-dialog-title',
        }));

        // Description
        layout.add_child(this._fieldLabel('Description'));
        this._descEntry = new St.Entry({
            hint_text: 'What are you working on?',
            can_focus: true,
            x_expand: true,
            style_class: 'inj-dialog-entry',
        });
        this._descEntry.clutter_text.connect('activate', () => this._submit());
        layout.add_child(this._descEntry);

        // Project (optional)
        layout.add_child(this._fieldLabel(
            projects.length
                ? 'Project (optional)'
                : 'Project (no projects exist for this client)'
        ));
        this._projectList = makeSingleSelectList({
            items: [{ id: null, name: 'No project' }, ...projects],
            initialId: null,
            onChange: (item) => { this._selectedProjectId = item.id; },
            disabled: !projects.length,
        });
        layout.add_child(this._projectList.actor);

        // Assigned user (optional)
        layout.add_child(this._fieldLabel(
            users.length ? 'Assign to (optional)' : 'Assign to (no users cached)'
        ));
        this._userList = makeSingleSelectList({
            items: [{ id: null, displayName: 'Unassigned' }, ...users],
            getLabel: (u) => u.displayName,
            initialId: null,
            onChange: (item) => { this._selectedUserId = item.id; },
            disabled: !users.length,
        });
        layout.add_child(this._userList.actor);

        // Task status (optional)
        layout.add_child(this._fieldLabel(
            statuses.length
                ? 'Status (optional)'
                : 'Status (no statuses cached)'
        ));
        this._statusList = makeSingleSelectList({
            items: [{ id: null, name: 'Default (Backlog)' }, ...statuses],
            initialId: null,
            onChange: (item) => { this._selectedStatusId = item.id; },
            disabled: !statuses.length,
        });
        layout.add_child(this._statusList.actor);

        // Rate
        layout.add_child(this._fieldLabel('Hourly rate (leave blank to use default)'));
        this._rateEntry = new St.Entry({
            hint_text: 'e.g. 75.00',
            can_focus: true,
            x_expand: true,
            style_class: 'inj-dialog-entry',
        });
        layout.add_child(this._rateEntry);

        // Billable
        this._billableCb = new CheckBox.CheckBox('Billable');
        this._billableCb.checked = defaultBillable;
        const cbRow = new St.BoxLayout({ style_class: 'inj-dialog-cbrow' });
        cbRow.add_child(this._billableCb);
        layout.add_child(cbRow);

        this.contentLayout.add_child(layout);

        this.setButtons([
            { label: 'Cancel', action: () => this.close(),
              key: Clutter.KEY_Escape },
            { label: 'Create', action: () => this._submit(),
              default: true },
        ]);
    }

    open() {
        super.open();
        global.stage.set_key_focus(this._descEntry);
    }

    _fieldLabel(text) {
        return new St.Label({
            text,
            style_class: 'inj-dialog-fieldlabel',
        });
    }

    _submit() {
        const description = this._descEntry.get_text().trim();
        if (!description) {
            global.stage.set_key_focus(this._descEntry);
            return;
        }
        const rateText = this._rateEntry.get_text().trim().replace(',', '.');
        let rate = null;
        if (rateText !== '') {
            const n = Number(rateText);
            if (!Number.isFinite(n) || n < 0) {
                global.stage.set_key_focus(this._rateEntry);
                return;
            }
            rate = n;
        }
        const result = {
            description,
            projectId: this._selectedProjectId,
            assignedUserId: this._selectedUserId,
            statusId: this._selectedStatusId,
            rate,
            billable: this._billableCb.checked,
        };
        this.close();
        this._onCreate?.(result);
    }
});

/**
 * Inline scrollable single-select list, used for project & user pickers.
 *
 * Each item must have an `id` (null is allowed for the "none" row).
 *
 * Returns { actor, getSelectedId(), setSelectedId(id) }.
 */
function makeSingleSelectList({
    items,
    getLabel = (i) => i.name,
    initialId = null,
    onChange,
    maxHeight = 140,
    disabled = false,
}) {
    let selectedId = initialId;
    const buttons = new Map();

    const box = new St.BoxLayout({
        vertical: true,
        style_class: 'inj-dialog-list',
        x_expand: true,
    });

    for (const item of items) {
        const btn = new St.Button({
            label: getLabel(item),
            style_class: 'inj-dialog-listitem',
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            can_focus: !disabled,
            reactive: !disabled,
        });
        if (item.id === selectedId)
            btn.add_style_class_name('selected');
        btn.connect('clicked', () => {
            for (const b of buttons.values())
                b.remove_style_class_name('selected');
            btn.add_style_class_name('selected');
            selectedId = item.id;
            onChange?.(item);
        });
        buttons.set(item.id ?? '__none__', btn);
        box.add_child(btn);
    }

    const scroll = new St.ScrollView({
        style_class: 'inj-dialog-scroll',
        hscrollbar_policy: St.PolicyType.NEVER,
        vscrollbar_policy: St.PolicyType.AUTOMATIC,
        x_expand: true,
    });
    scroll.style = `max-height: ${maxHeight}px;`;
    scroll.set_child(box);

    return {
        actor: scroll,
        getSelectedId: () => selectedId,
        setSelectedId: (id) => {
            for (const b of buttons.values())
                b.remove_style_class_name('selected');
            const k = id ?? '__none__';
            buttons.get(k)?.add_style_class_name('selected');
            selectedId = id;
        },
    };
}
