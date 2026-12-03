# Nexus redesign brief: round 2 (owner feedback)

This follows `nexus-redesign-brief.md` and **overrides it wherever the two conflict**. These are the owner's decisions. Apply all of them, in the order of work at the bottom.

## 1. Bring the language and theme switches back to the header

Commit 7e3238c moved language and theme into the account menu (`app-shell.tsx` ~L269). The owner can't find them there, so treat that move as a regression.

- Header (desktop and phone), in this order from the end edge: **Notifications · Language · Theme · Account**.
- Language and theme are back as icon buttons with `aria-label` + `title`, exactly as before (`Languages`, and `Sun`/`Moon`/`Monitor` cycling).
- **Only Sign out stays inside the account menu.**

## 2. Calendar: Nexus's own look, not Google's

Google stays the data source. Everything on screen is drawn in Nexus's style.

### Event colors
- **Keep `colorId` as the stored value.** The owner color-codes events by type in Google (workouts, errands, sleep/wake, brand work, special events), so the categories must keep working both ways.
- **Change only how each colorId is drawn.** In `event-colors.ts`, replace Google's hex values with a Nexus set tuned to the palette. Give each entry a `dark` and a `light` value:

| colorId | Google name | Nexus dark | Nexus light |
|---|---|---|---|
| 11 | tomato | `#FF4D6A` | `#BE123C` |
| 4 | flamingo | `#F49AA6` | `#BE5A6A` |
| 6 | tangerine | `#FF9A4D` | `#C2410C` |
| 5 | banana | `#FACC15` | `#A16207` |
| 2 | sage | `#6EE7B7` | `#047857` |
| 10 | basil | `#4ADE80` | `#15803D` |
| 7 | peacock | `#38BDF8` | `#0369A1` |
| 9 | blueberry | `#7C9CFF` | `#3B5BDB` |
| 1 | lavender | `#A5B4FC` | `#5B63C9` |
| 3 | grape | `#C084FC` | `#7E22CE` |
| 8 | graphite / fallback | `#8E8E93` | `#5D5D63` |

- Put them in `contracts/design-tokens.json` as `event-1` … `event-11` (light + dark), then regenerate. No hex values in components.
- The event dialog's color picker shows these Nexus colors, not Google's.

### Event chip style (replaces the solid saturated blocks)
- Background: the event color at **14% opacity** over `surface`. Use `color-mix(in srgb, var(--event-N) 14%, var(--surface))`.
- A **3px bar on the start edge** in the full event color, `rounded-full`.
- Text: `text` token (Silver in dark, near-black in light). Never white on the color.
- Radius `md`. 2px gap between chips.
- Layout inside a chip: **title first, then time** in `font-mono tabular-nums text-muted`. Give the title its own `<span dir="auto" class="truncate">`, so English titles in the RTL page cut at their end ("Wake u…") and not at the start ("… up").
- **Remove the repeat icon from chips.** Show "repeats" only in the event dialog/details.
- Hover: chip background goes to 22% and gets the glow from section 5.

### Grid
- Cells: `surface`, 1px `border` lines. Weekend columns get a slightly different tint (`surface-2` at 50%).
- Today: the date number sits in a filled orange circle with `accent-fg` text (already there; keep it), and the whole cell gets a 1px orange inner ring.
- Days outside the current month: date number in `muted` at 50% opacity.
- "+N more" (`עוד N`): `text-xs text-muted`, and it opens the day view on click.
- Week/day views use the same chip style. The current-time line is an orange 2px line with a dot at the start edge.

## 3. Phone: the calendar tab shows only the calendar

- On phones, `calendar-app.tsx` (~L55–L133) renders a "יומן | משימות" switch. **Remove the switch and the TasksPanel on phone widths.** The bottom bar already has a Tasks tab.
- Wide screens keep the side tasks panel as it is now.
- Due tasks may still appear as chips inside the calendar (`useDueTasks`). Keep that.

## 4. Finances: round, smooth, glowing

The owner rejects the step chart. Go back to a smooth curve.

- Net-worth and cash-flow charts: `curve="smooth"`, using the existing smooth path that never overshoots. Do not use a spline that can overshoot the data.
- Line: `accent` (Lab Orange), 2.5px, round caps/joins, with a glow: `filter: drop-shadow(0 0 6px color-mix(in srgb, var(--accent) 55%, transparent))`.
- Area under the line: a vertical gradient from `accent` at 28% down to 0%.
- Grid lines: `border` at 60%, dashed 2 4. Axis text: `text-xs text-muted font-mono`.
- Hover point: a 6px orange dot with a soft glow ring. The tooltip is a rounded card (`radius lg`, `surface-2`, 1px `border`, value in mono).
- In the cash-flow card, income/expense dots and labels keep `success`/`danger` (the color plus the text label).

### Rounder, softer surfaces everywhere
- Cards: radius **20px** (add `radius.xl: 20` to the tokens), 1px `border` at 70%, a very soft top highlight: `box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04)`.
- Segmented controls (range pickers, view switches): **pill-shaped** (`rounded-full`) track and thumb.
- Buttons: radius `lg` (16). Primary orange buttons get a resting glow: `0 0 0 1px var(--accent), 0 4px 18px -6px color-mix(in srgb, var(--accent) 60%, transparent)`.
- Inputs: radius `lg`.

## 5. Cursor glow on everything interactive

A soft orange light follows the pointer on interactive surfaces. It lights up the area around the cursor and the element's edge.

### Where
Cards that are links or buttons, buttons, nav items, segmented controls, calendar chips, chart containers. Add a `.glow` class (or a `<Glow>` wrapper) to these. Plain text does not get it.

### How (one listener, no per-element React state)
```ts
// components/glow-tracker.tsx, mounted once in the panel layout
useEffect(() => {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  let frame = 0;
  const onMove = (e: PointerEvent) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const el = (e.target as Element | null)?.closest<HTMLElement>(".glow");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    });
  };
  document.addEventListener("pointermove", onMove, { passive: true });
  return () => { document.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
}, []);
```

```css
.glow { position: relative; isolation: isolate; }
/* the light on the surface */
.glow::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; z-index: -1;
  background: radial-gradient(220px circle at var(--mx, 50%) var(--my, 50%),
              color-mix(in srgb, var(--accent) 14%, transparent), transparent 65%);
  opacity: 0; transition: opacity 200ms ease;
  pointer-events: none;
}
/* the light on the border */
.glow::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px;
  background: radial-gradient(160px circle at var(--mx, 50%) var(--my, 50%),
              color-mix(in srgb, var(--accent) 70%, transparent), transparent 70%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
  opacity: 0; transition: opacity 200ms ease; pointer-events: none;
}
@media (hover: hover) and (pointer: fine) {
  .glow:hover::before, .glow:hover::after { opacity: 1; }
}
/* keyboard users get the same light, centered */
.glow:focus-visible::before, .glow:focus-visible::after { opacity: 1; --mx: 50%; --my: 50%; }
/* touch screens: no tracking; a short static glow while pressed */
@media (hover: none) { .glow:active::before { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .glow::before, .glow::after { transition: none; } }
```

- Light mode: use the same rules. `--accent` is Ember there, so the glow stays visible on white. Lower the surface light to 10%.
- Charts: the glow container is the card. The hover point keeps its own glow from section 4.
- Performance: one `pointermove` listener and one `requestAnimationFrame`. Only CSS variables change. No layout reads except the one `getBoundingClientRect` of the hovered element.

## 6. Small fixes seen in the screenshots

- **Active nav item:** drop the full orange outline box. Use `bg-accent-soft` + orange icon/label + 3px orange start-edge bar + the static glow (`::before` at 50%).
- **Group headers in the sidebar** ("חיים", "בית ומעבדה", "מערכת"): `text-xs text-muted`, 24px space above each group.
- **Tasks panel error** ("Google דחה את הבקשה…"): show it with an icon and a "נסה שוב" (try again) button, not only red text on a red box.

## Order of work

1. Language + theme back in the header
2. Phone calendar tab without tasks
3. Tokens (`radius.xl`, `event-1…11`) + regenerate
4. Calendar chip style and colors
5. Finance charts + rounder surfaces
6. Cursor glow
7. Small fixes

Then run `pnpm tokens:check && pnpm typecheck && pnpm lint && pnpm test`. Check every screen in dark + light, Hebrew + English, phone + desktop.
