import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as CheckBox from 'resource:///org/gnome/shell/ui/checkBox.js';

/**
 * Edit a single time-log entry's description and billable flag.
 *
 * Time-log entries on Invoice Ninja v5 store [start, stop, description,
 * billable]. We surface the editable subset; start/stop edits can come
 * later if you want them.
 *
 * onSave({description, billable}) is invoked only on Save.
 */
export const EditEntryDialog = GObject.registerClass(
class EditEntryDialog extends ModalDialog.ModalDialog {
    _init({ entry, onSave }) {
        super._init({ styleClass: 'inj-dialog' });
        this._onSave = onSave;

        const layout = new St.BoxLayout({
            vertical: true,
            style_class: 'inj-dialog-content',
        });

        layout.add_child(new St.Label({
            text: 'Edit time entry',
            style_class: 'inj-dialog-title',
        }));

        const summary = [entry.clientName];
        if (entry.projectName) summary.push(entry.projectName);
        layout.add_child(new St.Label({
            text: summary.join(' · '),
            style_class: 'inj-dialog-subtle',
        }));

        layout.add_child(new St.Label({
            text: 'Description',
            style_class: 'inj-dialog-fieldlabel',
        }));
        this._descEntry = new St.Entry({
            text: entry.description ?? '',
            can_focus: true,
            x_expand: true,
            style_class: 'inj-dialog-entry',
        });
        this._descEntry.clutter_text.connect('activate', () => this._submit());
        layout.add_child(this._descEntry);

        this._billableCb = new CheckBox.CheckBox('Billable');
        this._billableCb.checked = !!entry.billable;
        const cbRow = new St.BoxLayout({ style_class: 'inj-dialog-cbrow' });
        cbRow.add_child(this._billableCb);
        layout.add_child(cbRow);

        this.contentLayout.add_child(layout);

        this.setButtons([
            { label: 'Cancel', action: () => this.close(),
              key: Clutter.KEY_Escape },
            { label: 'Save', action: () => this._submit(),
              default: true },
        ]);
    }

    open() {
        super.open();
        global.stage.set_key_focus(this._descEntry);
    }

    _submit() {
        const description = this._descEntry.get_text().trim();
        const billable = this._billableCb.checked;
        this.close();
        this._onSave?.({ description, billable });
    }
});
