# Invoice Ninja Timer

A GNOME Shell extension that tracks time straight into a self-hosted [Invoice Ninja v5](https://github.com/invoiceninja/invoiceninja) instance — no browser tab required.

## Features

- Top-bar timer with start / stop and live elapsed time (icon turns green while running)
- Searchable Client → Project → Task picker
- Create new tasks (description, project, assignee, status, hourly rate, billable) without leaving the panel
- Auto-stop when switching tasks
- Tabbed menu — **Control** (search + recent panel) and **History** (today/week totals, 7-day bar chart, full entries list)
- Edit and delete time entries (local + Invoice Ninja in sync)
- Local journal of all entries at `~/.local/share/invoiceninja-timer-control/entries.json` — survives shell restarts and IN downtime
- API token stored in the GNOME keyring (libsecret), never on disk in plaintext
- Resilient: if the Invoice Ninja request fails on stop, the entry is still preserved locally

## Requirements

- **GNOME Shell 46** (Wayland or X11)
- A reachable **Invoice Ninja v5** instance and an API token (Settings → Account Management → API Tokens)

## Install (development)

Clone or symlink the repo into your GNOME extensions directory, compile the schema, log out / log back in, then enable the extension:

```bash
git clone https://github.com/<your-user>/invoiceninja-timer-control.git \
  ~/.local/share/gnome-shell/extensions/invoiceninja-timer-control@connectai.be

glib-compile-schemas \
  ~/.local/share/gnome-shell/extensions/invoiceninja-timer-control@connectai.be/schemas

# Wayland: log out + log back in for the shell to discover the extension.
gnome-extensions enable invoiceninja-timer-control@connectai.be
gnome-extensions prefs invoiceninja-timer-control@connectai.be
```

In the preferences window:

1. Enter your **Server URL** (e.g. `https://invoice.example.com`).
2. Paste your **API Token** and press Enter / click ✓ — it's stored in the GNOME keyring.
3. Click **Test connection** → expected: `Connected — N client(s) reachable`.

## Usage

- Click the record icon in the top bar.
- Type to filter clients / projects / tasks; click a row to start the timer (icon turns green).
- Click **Stop** in the menu to finalise the entry. The span is appended to the task's `time_log` on Invoice Ninja and a record is written to the local journal.
- "+ New task…" opens a dialog to create a new task and immediately start tracking on it.
- Switch to **History** for today / this-week totals, a 7-day chart, and a list of recent entries with inline edit / delete.

## Project structure

```
extension.js              entry point (lifecycle, indicator, glue)
prefs.js                  Adwaita preferences window
metadata.json             extension manifest (uuid, shell-version)
schemas/                  GSettings schema (cache, running-timer state, prefs)
stylesheet.css            panel + dialog styling

lib/
  api.js                  Invoice Ninja v5 REST client (Soup 3)
  cache.js                clients / projects / tasks / users / statuses cache
  secrets.js              libsecret wrapper for the API token
  store.js                GSettings + local entries journal (atomic JSON file)
  timer.js                timer state machine + time_log mutation

ui/
  picker.js               searchable client / task picker
  newTaskDialog.js        modal: create new task
  editEntryDialog.js      modal: edit a time-log entry
  confirmDeleteDialog.js  modal: delete entry (with "also remove from server")
  recentEntries.js        Control-tab recent panel
  historyTab.js           History-tab content
  chartView.js            Cairo bar chart
  tabs.js                 menu tabs widget
```

## Development

After **JS-only** changes, reload the extension (no logout):

```bash
gnome-extensions disable invoiceninja-timer-control@connectai.be \
  && gnome-extensions enable invoiceninja-timer-control@connectai.be
```

After **schema** changes, recompile and log out / log back in:

```bash
glib-compile-schemas schemas/
# Wayland: log out + log back in
```

Tail logs:

```bash
journalctl --user -f -o cat /usr/bin/gnome-shell | grep invoiceninja-timer-control
```

## Status

Early — built iteratively. See [CHANGELOG.md](CHANGELOG.md) for the running history of what's been added.

Known limitations:

- Invoice Ninja v5 sets a task's `rate` to the project's `task_rate` whenever a task has a project; the extension applies a follow-up PUT to override this, but if you change the project later in Invoice Ninja the rate may revert.
- Time-log span edits only cover description and billable; start/stop time editing isn't implemented yet.
- No offline-retry queue — if a sync fails on stop, the entry is preserved locally with a red status dot but isn't auto-retried.

## License

[MIT](LICENSE).

## Acknowledgements

Built with the help of [Claude Code] - yes this is vibecode if you can call it that way. Check code first :) (https://claude.com/claude-code).
