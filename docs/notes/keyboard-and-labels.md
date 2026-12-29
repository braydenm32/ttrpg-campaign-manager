# Keyboard, screen readers and labels

Working notes for Claude (`CLAUDE.md`'s index says when to read this file). From the pre-launch audit, December 2026 (A11Y-1 to A11Y-19). `tests/a11y.spec.ts` holds most of it.

- An upload button is a `<label className="button">` round `<input type="file" className="sr-only">`, never `hidden`: a hidden box can't be reached with Tab. The label shows the ring (`src/index.css`, by `.sr-only`). A test scans `src/` for it.
- A box that finds something by typing (`src/PagePicker.tsx`, the search box) keeps the focus in the box; the arrow keys move the lit line, which is told to a screen reader with `aria-activedescendant`, and its buttons are `tabIndex={-1}`. Every line that can be pressed is reachable by the arrows (Clear and Make too). Enter there never presses the form's Save while a name is being typed: it picks the lit line, and with nothing found it only moves to the first Make button, so a page is made on the second Enter.
- `<Help>` (`src/help.tsx`, `nameAround`) names its own “?” after what it stands beside (“Status: what’s this?”), keeps itself out of the heading's name, and ties a label it stands in to the label's own box. So a “?” may stand inside a label or a heading as before; nothing has to be added.
- Escape closes the nearest thing only: a tip before the pop-up it is in.
- One of a set of buttons that is chosen says so: `aria-pressed` (or `role="radio"` with `aria-checked`, and then one Tab stop with the arrow keys moving the choice, as `src/theme.tsx` and `MapSideSwitch`). The class `on` is only its colour, and high-contrast mode takes colours away: `@media (forced-colors: active)` in `src/index.css` marks what has the attribute.
- An error on the page is `className="error" role="alert"`.
- What changes far from the focus is said with `<Said>` (`src/said.tsx`): whose turn it is, a roll, what is on the table. It says nothing about what was there when the screen opened. To players it says only words the screen shows them.
- When a press takes away the thing pressed (a row removed, a form closed), call `keepFocus` (`src/keepFocus.ts`) from the press with where the focus should go. A form or panel opened with the keyboard (`byKeyboard(event)`) takes the focus; with a mouse or a finger it doesn't, so nothing pops up on a phone.
- Pins, towns and regions on a map get their name, Enter and Space, and the way into the card and back from `usePinKeys` (`src/mapPinKeys.ts`); doors do it themselves (`src/mapDoorsLayer.tsx`).
- What the keyboard lands on scrolls clear of the bars by the `scroll-margin-block` rule for `.content` in `src/index.css`; it weighs nothing, so a screen's own `scroll-margin` wins. A new bar fixed at the foot goes into its sum, and into `.editor-bar`'s `bottom` (`src/playingBar.css`).
