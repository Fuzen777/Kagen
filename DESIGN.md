# Kagen Design System

> [!abstract]
> Kagen follows the workspace's shared `Coding/DESIGN.md` zero-chroma dark ladder and maps its signature hue to Gold.

## App Declarations

| Declaration | Value |
| --- | --- |
| Signature color | Gold — Fill `#8d6e11` (`#886a07` in light), Text `#e9be50` |
| Density | Comfortable (`14 px` body, `32 px` desktop controls, `>= 36 px` touch targets on mobile) |
| Icon set | Lucide (`lucide-react`), monochrome |
| Touch support | Yes (Android via Tauri 2) |
| Themes | Dark and Light (Auto default, device-local) |
| Deviations | Desktop uses a custom frameless title bar (`@fuzen/ui/tauri/react`); Android uses native system bars and bottom navigation |

## Layout

- **Option C — Split Title Bar & Collapsible Sidebar (Tsundoku-Inspired Hybrid)**
  - **Desktop (`>= 768 px`)**: Seamless two-column split `TitleBar` (`44 px`):
    - **Left collapsible sidebar** (`w-56` expanded ↔ `w-14` collapsed strip, 200 ms width transition honoring `prefers-reduced-motion`, device-local state): **Kagen** with muted **加減** + collapse/expand button, primary **Add Entry** button, active-view section jump list, and pinned footer ordered **Sync → Templates → Settings**.
    - **Right main column**: Horizontal `ViewTabs` (`Overview`, `Entries`, `Accounts`, `Insights`) with gliding underline, right-aligned `NotificationBell` (with `NotificationHistoryDrawer`) + `ThemeButton` (`Auto` / `Dark` / `Light` cycle) + window controls, above the Bento main workspace.
  - **Phone and narrow window (`< 768 px`)**: One layout for both. A single top row, single-column stacked cards, and a bottom bar with the four tabs (`Overview`, `Entries`, `Accounts`, `Insights`) around a round gold `+` **Add Entry** button that rises above it. The tabs are never repeated at the top.
    - **Phone**: The top row is a sticky header with `Kagen`, the update indicator when applicable, Sync, `Templates` and `Settings`.
    - **Narrow window**: The top row is the title bar, with the update button, Sync, `Templates`, `Settings`, the bell, the theme button and the window buttons. At `360 px` it is full, so the name shortens or hides first and no button ever does.
  - **Android landscape** (`>= 768 px` wide, short height): The system navigation bar auto-hides (swipe to reveal), the sidebar defaults collapsed, sits on the left or right as chosen in Settings, and widens by the camera cutout inset on its side, only its section list scrolls (header, **Add Entry**, and footer stay pinned), and top tabs remain available.

- **Entries header**: Three rows before the list on desktop. First the period bar, the mode switcher and **Add Entry**, then the totals strip, then search, **Filters** and **Sort**. On a phone the first row wraps.
  - **Filters** unfolds a panel in place with every filter, and counts the active ones. While it is closed, each active filter is a removable signature-tinted chip. It is closed each time Entries opens.
  - The same bar serves **This Period**, **All History** and **Recurring Rules** (`EntryFilterBar`), each with its own filters.
- **Setup wizard**: Fills the window under a title bar with only the name, the theme button and the window buttons. The kit's wizard steps (onboarding pace) sit over one centered question per page. A bar docked at the bottom has **Skip** on the left, then **Back** and the primary button on the right. Categories are chips with a gold check, and the count is above them.
- **Dialogs**: All of them go through `Dialog.tsx`, which is Fuzen-Kit's `Modal`: a bottom sheet in a narrow window, centered otherwise. Editors are `480 px` wide, and ask before discarding changes unless **Cancel** is used. Each sits in `DialogExit`, so it can animate out.
- **Accounts**: Cards in a grid, everyday ones neutral and savings ones gold (Signature wash and border). The savings account that is open has a ring, and its curve and history follow below. The `…` button and a right-click open the same menu.
- **Period bar**: The dates open a menu with **Go to Current Period** and **Adjust Start…**. Away from the current period, one more button goes straight back to it.

## Color Tokens

All UI components consume CSS custom properties from `kagen/src/index.css` — never raw hex values.

- Neutrals: Page `#111111`, Surface `#171717`, Control `#262626`, Active/Border `#404040`, Accent `#a1a1a1`, Text Primary `#f5f5f5`, Text Secondary `#a1a1a1`, Text Muted `#737373`.
- Signature: Fill `#8d6e11`, Text `#e9be50` (primary buttons, focus rings, hero action, brand glyph).
- Status: Success `#05df72` (income, healthy balance), Warning `#ffb900` (allowed overdraft, edited-this-period badge), Error `#ff6467` (over overdraft limit, destructive actions).

### Category Colors

- While **Color by Family** is on, category icons and Overview's bars use their family's color: Money In `#1da65a`, Essentials `#3b82f6`, Lifestyle `#a855f7`, Unsorted `#7a7a7a`. Families can be recolored, and any color is adjusted to stay readable on both themes.
- Always go through `resolveCategoryColor`, never a category's own `color`.

### Light Theme Tokens

Matches `@fuzen/ui`'s zero-chroma light neutral ladder via CSS `light-dark(...)`:

- Neutrals: Page `#f3f3f3`, Surface `#ffffff`, Control `#ebebeb`, Control Hover `#e0e0e0`, Active/Border `#d4d4d4`, Soft Border `#e5e5e5`, Accent `#575757`, Text Primary `#1b1b1b`, Text Secondary `#525252`, Text Muted `#737373`.
- Signature: Fill `#886a07`, Fill Hover `#745a05`, Text `#886a07`. Slightly darker than in dark, so it stays readable as text on the light gray page.
- Status: Success `#0f7b0f`, Warning `#9a5b00`, Error `#b3261e`.
- Windows title bar caption border syncs dynamically with the resolved theme via `@fuzen/ui/tauri/react`.

### Window Transparency (Windows)

Follows the shared [Window Transparency](../../DESIGN.md#window-transparency) through Fuzen-Kit (`setBackdrop` and `BackdropPicker`): **Off** (default), **Mica**, **Mica Alt** or **Acrylic**, with **Transparency Strength**, both chosen in Settings and stored per device, separately for the dark and light themes.

- The sidebar and main column carry `.kg-backdrop-scope`, which maps the `--kg-*` neutrals to Fuzen-Kit's translucent `--fui-*` ones while `html[data-fui-backdrop]` is set. Everything outside it (dialogs, drawers, toasts) keeps the solid tokens.
- The title bar and sidebar show only the window's tint. The main column adds `--fui-content`, so it sits below them.
- Inside the scope, floating surfaces use `--kg-popover` and chart dots use `--kg-chart-knockout`, which stay solid.
- The window itself is filled with Page while no effect shows, so the desktop never shows through at startup or while resizing.

## Messages

- A message names its item and what happened, in Title Case: `Phone Plan Skipped`. The line under it adds what isn't obvious.
- `opens` says where a click leads (`notificationTargets.ts`), and its screen shows at the top of the card.
- A success or a toggle whose result is on screen shows no message (`notifyUnlessShown`). Errors, warnings, deletions, sync results and anything that happens elsewhere always do.

## Motion

Follows the workspace's shared [Motion](../../DESIGN.md#motion) rules and tokens (`Selective Spring`, honoring `prefers-reduced-motion`).

- **Month switcher**: Stepping to the previous or next month swaps the month heading and pool summary immediately in place (no horizontal container slide), while changed currency digits in totals roll vertically via **3D Drum Roll Digits** (`230 ms` `--ease-micro`, tabular figures, zero width jitter). It covers the totals of Overview's hero card, its Savings Pool line and the totals strip in Entries, all through `RollingMoney`. Amounts of single entries never roll.

## App Icon

- **Balance Beam (`加減`)**: Monochrome gold (`#e0bf62`, the gold from before the signature was brightened) equilibrium beam on a central fulcrum with `+` and `−` marks on the shared `1024 × 1024` tile (`rx = 200`, `#111111` fill, `#404040` border).
