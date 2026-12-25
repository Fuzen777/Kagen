# Kagen Design System

> [!abstract]
> Kagen follows the workspace's shared `Coding/DESIGN.md` zero-chroma dark ladder and maps its signature hue to Gold.

## App Declarations

| Declaration | Value |
| --- | --- |
| Signature color | Gold — Fill `#8f6b14`, Text `#e0bf62` |
| Density | Comfortable (`14 px` body, `32 px` desktop controls, `>= 36 px` touch targets on mobile) |
| Icon set | Lucide (`lucide-react`), monochrome |
| Touch support | Yes (Android via Tauri 2) |
| Themes | Dark only |
| Deviations | Desktop uses a custom frameless title bar (`@fuzen/ui/tauri/react`); Android uses native system bars and bottom navigation |

## Layout

- **Option B — Two-Column Cockpit**
  - **Desktop (`>= 768 px`)**: Custom `TitleBar` + `196 px` left sidebar (`Kagen`, `Overview`, `Entries`, `Insights`, `+ Add Entry`, sync status, `Settings` pinned bottom) + Bento main workspace.
  - **Mobile (`< 768 px` / Android)**: Compact top header (`Kagen`, sync icon, `Settings`), single-column stacked cards, and a touch-friendly bottom navigation bar (`Overview`, `Entries`, `Insights`, `+` button).

## Color Tokens

All UI components consume CSS custom properties from `kagen/src/index.css` — never raw hex values.

- Neutrals: Page `#111111`, Surface `#171717`, Control `#262626`, Active/Border `#404040`, Accent `#a1a1a1`, Text Primary `#f5f5f5`, Text Secondary `#a1a1a1`, Text Muted `#737373`.
- Signature: Fill `#8f6b14`, Text `#e0bf62` (primary buttons, focus rings, hero action, brand glyph).
- Status: Success `#05df72` (income, healthy balance), Warning `#ffb900` (allowed overdraft, edited-this-period badge), Error `#ff6467` (over overdraft limit, destructive actions).

## App Icon

- **Balance Beam (`加減`)**: Monochrome Gold (`#e0bf62`) equilibrium beam on a central fulcrum with `+` and `−` marks on the shared `1024 × 1024` tile (`rx = 200`, `#111111` fill, `#404040` border).
