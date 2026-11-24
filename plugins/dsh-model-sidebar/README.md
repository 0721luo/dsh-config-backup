# Model column

Model selection as a second column inside the DeepSeek Harness Web GUI's right
sidebar.

## What it adds

The right sidebar already shows one content tree with a tab strip. This plugin
registers a tab type (`model`) and two ways to open it:

- a model glyph in the session header's utility row, and
- a **Model selection** card on the right sidebar's start page.

Opening the column runs the right sidebar's own split and then lands the model
page in the new pane. The tab you already had stays in the left pane, so the
sidebar becomes two side-by-side columns: your content on the left, the model
picker on the right. Because this is the sidebar's native split, both columns
keep their own chips, divider, drag handle, width ratio, and per-session saved
layout.

When the product's two-pane budget is already spent, or the column is too narrow
for two working halves, the split is refused and the panel opens as an ordinary
tab in the active pane instead — the plugin degrades rather than fighting the
layout.

## Where the data comes from

Selection reads and writes the shipped per-session model directory
(`ctx.modelDirectories`) — the same directory behind the composer's model control
and the `/model` command. A switch in any of those places is what the others show
next. Nothing is duplicated, cached separately, or written to the session log by
this plugin.

The composer's own model control is left in place.

## Inside the column

- Model rows grouped by provider, current choice checked, pending choice marked
  with a spinner.
- Reasoning-effort chips for the selected model, including the adapter's default.
- Search once the catalog passes four models.
- Inline strips for catalog load errors, per-provider failures, and rejected
  selections, each with a retry where retry applies.

Addressed subagent sessions have no model directory and show a notice instead of
a picker.

## Turning it off

Removing or disabling the bundle removes the header control, the start-page card,
and the tab type together. The composer model control and `/model` keep working,
since they belong to the shipped model-selection package.
