import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as CheckBox from 'resource:///org/gnome/shell/ui/checkBox.js';

/**
 * Confirm deletion of a recent entry.
 *
 * onConfirm({alsoRemote: boolean}) is called only if the user clicks
 * Delete. Cancel just closes.
 */
export const ConfirmDeleteDialog = GObject.registerClass(
class ConfirmDeleteDialog extends ModalDialog.ModalDialog {
    _init({ entry, onConfirm }) {
        super._init({ styleClass: 'inj-dialog' });
        this._onConfirm = onConfirm;

        const layout = new St.BoxLayout({
            vertical: true,
            style_class: 'inj-dialog-content',
        });

        layout.add_child(new St.Label({
            text: 'Delete time entry?',
            style_class: 'inj-dialog-title',
        }));

        const summary = [entry.clientName];
        if (entry.projectName) summary.push(entry.projectName);
        layout.add_child(new St.Label({
            text: summary.join(' · '),
            style_class: 'inj-dialog-fieldlabel',
        }));
        layout.add_child(new St.Label({
            text: `${entry.description || '(no description)'} — ${formatDuration(entry)}`,
            style_class: 'inj-dialog-subtle',
        }));

        this._removeRemoteCb = new CheckBox.CheckBox(
            'Also remove from Invoice Ninja'
        );
        this._removeRemoteCb.checked = true;
        const cbRow = new St.BoxLayout({ style_class: 'inj-dialog-cbrow' });
        cbRow.add_child(this._removeRemoteCb);
        layout.add_child(cbRow);

        this.contentLayout.add_child(layout);

        this.setButtons([
            { label: 'Cancel', action: () => this.close(),
              key: Clutter.KEY_Escape },
            { label: 'Delete', action: () => this._submit(),
              default: true },
        ]);
    }

    _submit() {
        const alsoRemote = this._removeRemoteCb.checked;
        this.close();
        this._onConfirm?.({ alsoRemote });
    }
});

function formatDuration(entry) {
    const secs = Math.max(0, (entry.stoppedAt ?? 0) - (entry.startedAt ?? 0));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = n => n.toString().padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
