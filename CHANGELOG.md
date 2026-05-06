# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project tries to adhere to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-05-06

### Added

- GNOME Shell 46 ESM extension scaffold (`metadata.json`, `extension.js`, gschema, stylesheet)
- Top-bar `PanelMenu.Button` indicator with idle / running states (white record dot ↔ green stop square + green elapsed time)
- Adwaita preferences window:
  - Server URL (saved continuously to GSettings)
  - API token (stored in the GNOME keyring via libsecret; saved on Apply / Test / window close)
  - Test-connection button
  - Default-billable toggle
  - Cache TTL spinner
- Invoice Ninja v5 REST client (Soup 3, async/Promise) with `X-API-TOKEN` auth and a typed `ApiError`
- Local entries journal at `~/.local/share/invoiceninja-timer-control/entries.json` (atomic write)
- GSettings cache for clients, projects, tasks, users and task statuses (TTL-aware refresh)
- Timer state machine with persistence to GSettings — running state survives shell restarts
- Auto-stop the running timer when the user picks a different task or creates a new one (with desktop notification)
- Searchable Client → Task picker with token-based filter, "+ New task" shortcuts and capped result list
- New-task dialog with description, project, assigned user, task status, hourly rate and billable toggle
- Post-create PUT-fallback for fields Invoice Ninja silently drops on `POST /tasks` (`assigned_user_id`, `rate`)
- Edit-entry dialog (description, billable) — updates both the local journal and the IN `time_log` tuple
- Delete-entry confirm dialog with optional server-side time_log span removal
- Tabbed menu: **Control** (search picker + recent panel) and **History** (today / this-week totals, 7-day Cairo bar chart, 30-row entries list with edit + delete)

### Notes

- Versioning starts at `0.1.0`. The `metadata.json` `shell-version` is `["46"]`.

[Unreleased]: https://github.com/<your-user>/invoiceninja-timer-control/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/<your-user>/invoiceninja-timer-control/releases/tag/v0.1.0
