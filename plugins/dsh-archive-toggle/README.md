# Archived toggle

One persistent control in the left sidebar foot that flips archived conversations
between hidden and shown.

## Why

The sidebar's archived filter is a three-way choice — **Hide archived** (the
default), **All conversations (show archived)**, **Archived only** — and it lives
two levels deep in the view-options menu. The archive notice's *filter archived
sessions* action switches it to `show` for you, so archived rows can reappear in
the list after archiving with no obvious way back. This package surfaces the same
choice as one button that is always visible.

## What it adds

A button at the foot of the left sidebar, above Settings:

- **Hidden** state — a struck archive box, label **Show archived**. Click it to
  mix archived rows into the list, where they render grayed.
- **Shown** state — the archive box with a filled marker, label **Hide archived**.
  Click it to return to the default view where archived rows are not listed.

The icon distinguishes the two states on its own, so the control still reads
correctly in the collapsed 56px rail, where only the glyph is drawn. The icon and
the label also carry the state through color.

## One source of truth

The filter is not duplicated. It lives in the shipped browser view store
(`dsh.workspace.view.v5`, owned by `@deepseek-ai/dsh-client-ui-workspace`), and
this package attaches to that very store instance through the `sidebar.workspaces`
slot entry that publishes it. The button only ever calls the store's own
`setArchivedFilter` action, so:

- the view-options menu, its keyboard path, and this button always agree;
- the choice persists across reloads exactly where it already did;
- nothing about the archive set, the session logs, or row ordering is touched.

Search follows the same filter, so archived conversations stay out of search
results while they are hidden.

## Turning it off

Removing or disabling the bundle removes the button. The view-options menu keeps
its three-way filter, and whatever state the filter was left in stays in effect.
