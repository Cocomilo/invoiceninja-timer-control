import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import * as Secrets from './lib/secrets.js';
import { InvoiceNinjaClient } from './lib/api.js';

export default class InvoiceNinjaTimerPrefs extends ExtensionPreferences {
    async fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'Connection',
            icon_name: 'network-wired-symbolic',
        });

        // ---- Invoice Ninja connection ----
        const connGroup = new Adw.PreferencesGroup({
            title: 'Invoice Ninja',
            description: 'Self-hosted v5 instance.',
        });

        const urlRow = new Adw.EntryRow({ title: 'Server URL' });
        urlRow.set_text(settings.get_string('base-url'));
        urlRow.connect('changed', () => {
            const v = urlRow.get_text().trim().replace(/\/+$/, '');
            if (v !== settings.get_string('base-url')) {
                settings.set_string('base-url', v);
            }
        });
        connGroup.add(urlRow);

        const tokenRow = new Adw.PasswordEntryRow({
            title: 'API Token',
            show_apply_button: true,
        });
        let lastSavedToken = '';
        try {
            const existing = await Secrets.getToken();
            if (existing) {
                tokenRow.set_text(existing);
                lastSavedToken = existing;
            }
        } catch (_e) {
            // keyring may not be unlocked yet — leave empty
        }
        const saveToken = async (announce = true) => {
            const value = tokenRow.get_text();
            if (value === lastSavedToken) return;
            try {
                if (value) {
                    await Secrets.setToken(value);
                    if (announce)
                        window.add_toast(new Adw.Toast({ title: 'API token saved' }));
                } else {
                    await Secrets.clearToken();
                    if (announce)
                        window.add_toast(new Adw.Toast({ title: 'API token cleared' }));
                }
                lastSavedToken = value;
            } catch (e) {
                window.add_toast(new Adw.Toast({ title: `Save failed: ${e.message}` }));
            }
        };
        tokenRow.connect('apply', () => saveToken(true));
        // Also persist when the prefs window closes, so users don't lose a
        // token they pasted but forgot to confirm.
        window.connect('close-request', () => {
            saveToken(false);
            return false;
        });
        connGroup.add(tokenRow);

        const testRow = new Adw.ActionRow({
            title: 'Test connection',
            subtitle: 'Calls /api/v1/clients with the values above.',
        });
        const testBtn = new Gtk.Button({
            label: 'Test',
            valign: Gtk.Align.CENTER,
        });
        testBtn.add_css_class('suggested-action');
        testBtn.connect('clicked', async () => {
            testBtn.set_sensitive(false);
            const originalLabel = testBtn.get_label();
            testBtn.set_label('Testing…');
            try {
                const baseUrl = urlRow.get_text().trim().replace(/\/+$/, '');
                const token = tokenRow.get_text();
                if (!baseUrl || !token) {
                    window.add_toast(new Adw.Toast({
                        title: 'URL and token required',
                    }));
                    return;
                }
                // Persist before testing so a successful test = stored values.
                if (baseUrl !== settings.get_string('base-url'))
                    settings.set_string('base-url', baseUrl);
                await saveToken(false);
                const client = new InvoiceNinjaClient({ baseUrl, token });
                const info = await client.ping();
                window.add_toast(new Adw.Toast({
                    title: `Connected — ${info.total} client(s) reachable`,
                }));
            } catch (e) {
                window.add_toast(new Adw.Toast({
                    title: `Failed: ${e.message}`,
                    timeout: 6,
                }));
            } finally {
                testBtn.set_sensitive(true);
                testBtn.set_label(originalLabel);
            }
        });
        testRow.add_suffix(testBtn);
        testRow.set_activatable_widget(testBtn);
        connGroup.add(testRow);

        page.add(connGroup);

        // ---- Behavior ----
        const behaviorGroup = new Adw.PreferencesGroup({ title: 'Behavior' });

        const billableRow = new Adw.SwitchRow({
            title: 'Default new entries to billable',
        });
        settings.bind('default-billable', billableRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(billableRow);

        const ttlRow = new Adw.SpinRow({
            title: 'Cache refresh interval',
            subtitle: 'Minutes between automatic client/task list refreshes.',
            adjustment: new Gtk.Adjustment({
                lower: 1, upper: 1440, step_increment: 1, page_increment: 10,
            }),
        });
        settings.bind('cache-ttl-minutes', ttlRow, 'value',
            Gio.SettingsBindFlags.DEFAULT);
        behaviorGroup.add(ttlRow);

        page.add(behaviorGroup);

        window.add(page);
    }
}
