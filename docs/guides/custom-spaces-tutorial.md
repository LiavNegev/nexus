# Build your first space

**Goal:** a dashboard of your own, for example a "Kitchen wall" with the shopping list, today's
agenda, your tasks and the living-room lights.

**You need:** a Nexus account. Widgets can only show modules you own or that someone shared with
you.

## How it works

A **space** is a page made of **widgets** on a grid. You choose:
- which widgets;
- whose data each one shows (yours, or something shared with you);
- where each one sits.

Every save creates a new **version**, so you can always go back. A space is private: only you
see it. To give someone else a similar board, share the underlying modules with them; they
build their own space.

The Android app shows the same spaces. On a phone the widgets are stacked in one column, in
reading order (top to bottom, start to end).

## Steps

1. Open **Spaces** in the menu, press **Create**, give it a name (e.g. *Kitchen wall*), and
   press **Create** again.
2. Press **Edit**. The editor shows an empty grid.
3. Press **Add widget**:
   1. *What do you want to add?* Pick a type, e.g. **Shopping list**.
   2. *Whose Shopping list should it show?* **Mine**, or one marked *Shared by …*.
   3. For **Room** or **Device**, also pick the room or device from Home Assistant.
   4. Press **Add**. The widget lands in the first free spot.
4. **Move it:** drag the handle in its corner (**Drag to move**).
   **Resize it:** drag the corner at the other end (**Drag to resize**).
   Without a mouse, select the widget and use the buttons: **Move toward the start / end**,
   **Move up / down**, **Wider**, **Narrower**, **Taller**, **Shorter**.
   Widgets can't overlap. A drop that would overlap is refused and the widget turns red.
5. **Settings** for the selected widget: a **Title** (otherwise the default name), plus options
   that depend on the type. Examples:
   - how many days the agenda shows;
   - which task list;
   - whether ticked items stay visible.
6. **Columns on wide screens:** 4, 8 or 12. Phones always use one column.
7. Press **Preview** to see it as it will look, then **Save**. You see *Saved as version N*.
8. Press **Close editor**. The space refreshes its data every 30 seconds while it is open.
   With **Can edit** access you can tick a shopping item or switch a light right from the
   widget.

**Check it worked:** the space opens from **Spaces** and from the **My spaces** row on the home
page, and each widget shows data (or a clear "no access" or "not available" note).

## Versions and undo

**Version history** in the editor lists every saved version. **Restore this version** saves
that old layout as a new version, so nothing is ever lost.

## What the widget messages mean

| Message | Meaning |
|---|---|
| **No access** | The owner stopped sharing it with you, or it was deleted. Remove the widget. |
| **Not available** | The data source is unreachable right now (e.g. Home Assistant is down, or Google is not connected or needs a reconnect for Tasks). Other widgets keep working. |
| **Admins only** | The **Server** widget is only for admins. |

A layout that still contains a "no access" widget cannot be saved until you remove that
widget. Renaming and reordering spaces still work.

## Reference

The exact layout format (the JSON the app stores, field by field, and the data each widget
receives) is in [../custom-spaces.md](../custom-spaces.md).
