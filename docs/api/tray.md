# Tray

Add rows to the system tray menu. Your rows appear in a submenu titled with your plugin's name, between Omniscio's own top rows and its recovery rows.

<ApiGate namespace="tray" />

A click on one of your rows reaches your backend and your open pages **without opening Omniscio's main window**, so a row works while Omniscio sits in the tray.

Your plugin can also open its own small popup window beside the tray, showing the page declared under `ui.trayPopup` in the manifest.

## TrayMenuItem

```typescript
interface TrayMenuItem {
  id: string                     // Letters, digits and dashes, up to 100 characters
  label: string                  // Up to 50 characters
  icon?: string                  // Accepted, not drawn yet
  position?: 'top' | 'bottom'    // Accepted, not used yet
}
```

## Methods

### `addMenuItem(item: TrayMenuItem): Promise<void>`

Add a row. Adding a row with an id you already used **replaces** that row, so a backend can add its rows every time it starts. At most **10 rows** per plugin; an eleventh new id is refused.

### `removeMenuItem(itemId: string): Promise<void>`

Remove one row. Removing an id you never added does nothing.

### `updateMenuItem(itemId: string, fields: { label?: string; enabled?: boolean; checked?: boolean }): Promise<void>`

Change a row's label, gray it out with `enabled: false`, or show a check mark. A row with `checked` set is drawn as a checkbox row.

### `openPopup(): Promise<'opened' | 'already-open' | 'refused'>`

Opens your `ui.trayPopup` page in a small window beside the system tray. Resolves `'opened'` when a new popup appeared, `'already-open'` when your popup was already open and was brought forward instead, and `'refused'` when it could not be shown (the declared page resolves outside your package, or there is no display to place it on). It rejects when your manifest declares no `ui.trayPopup` page, or without a fresh tray click.

**Only after a tray click, within 5 seconds.** A click on one of your tray menu items grants one `openPopup` call, and that grant expires 5 seconds after the click. Calling `openPopup` without a fresh tray click - at startup, from a timer, or more than 5 seconds later - is refused with an error saying it may open its tray popup only in direct response to a tray click. Call `openPopup` directly from your tray click handler (or your backend's tray click handler). The click grant is used up by the first `openPopup` call; `closePopup` has no click requirement. A phone never gets a tray popup, and the method is refused there.

### `closePopup(): Promise<void>`

Closes your tray popup if it is open. Needs no tray click.

### `onMenuItemClick(callback: (itemId: string) => void): () => void`

Fires when the person clicks one of your rows, on both the backend (`ctx.tray.onMenuItemClick`) and your panel (`Omniscio.tray.onMenuItemClick`). Returns the unsubscribe function. On the backend `ctx.tray` is optional, because an older Omniscio has none; check for it before you use it.

## Tray popup

Declare the page under `ui.trayPopup` in your manifest. The window loads only `trayPopup.entryPoint` and nothing else. It is one at a time: asking again while your popup is open brings the existing window forward instead of opening a second one.

The popup closes itself when the person clicks elsewhere after it has taken focus, presses Escape, or your plugin is switched off. It is not restored when Omniscio restarts, so open it again from your own code each time. It cannot open another window or navigate away from itself, and it runs sandboxed with context isolation on and Node off. `width` and `height` are optional whole pixels between 200 and 900, defaulting to 360 x 440, and the popup is clamped on screen.

## Lifetime

Your rows belong to your plugin. They disappear when it is disabled, and a click on a row that was removed while the menu was open is dropped.

## Language

Tray row labels and the submenu title are drawn exactly as your plugin passes them; Omniscio does
not translate them. In a panel, read the person's language from `window.__AMC_LOCALE__.uiLanguage`
(see [Locale](./index#locale)) and pass localized labels in `addMenuItem` and `updateMenuItem`; a
backend can keep its own language setting or ask its panel for the labels.

## Example (backend)

```typescript
import type { PluginActivate, PluginContext } from '@omniscio/plugin-sdk'

const activate: PluginActivate = (ctx) => ({
  async onEnable() {
    if (!ctx.tray) return
    await ctx.tray.addMenuItem({ id: 'draw', label: 'Draw a card' })
    ctx.tray.onMenuItemClick((itemId) => {
      if (itemId === 'draw') void showDrawnCard(ctx)
    })
  }
})

export default activate
```
