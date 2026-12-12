# Brief: Simple Todo (Apple Notes style)

## 1. Discovery
- **Who:** Joey, testing on his own iPhone 17 while away from his desk.
- **What:** One list of todos that looks and feels like Apple Notes' checklist. Add, check off, edit and delete items. Data stays in `localStorage`. Checking an item off fires confetti.
- **Done for Joey:** He opens a public HTTPS link on his phone, adds a few items, ticks one and sees confetti. He reloads and the items are still there. Optional: Share → Add to Home Screen opens it full screen with no Safari chrome.
- **Throwaway:** This is a one-off test. No accounts, no sync, no tests beyond smoke checks, no framework.

## 2. Stack + cost
| Piece | Choice | Cost |
|---|---|---|
| App | One `index.html` file with inline CSS and vanilla JS. No build step. | $0 |
| Confetti | `canvas-confetti` v1 from jsDelivr CDN (~6 KB) | $0 |
| Storage | `localStorage` key `todos.v1` | $0 |
| Hosting | GitHub Pages from the repo's `main` branch, root folder | $0 (free tier, public repo) |
| Demo | Pages URL sent to Joey as a clickable link. A Playwright screenshot at 402×874 (iPhone 17 viewport) goes alongside it as proof. | $0 |

Token budget: about 3 builder turns. A single file keeps context tiny, and the CDN means confetti code doesn't have to be written from scratch.

## 3. Look
- Matches iOS: system font stack (`-apple-system, SF Pro`), a large bold "Todo" title, and Notes-yellow `#E5A50A`-ish as the accent for the checkbox ring and the add button.
- Light and dark themes via `prefers-color-scheme`. Dark is true black `#000` with `#1C1C1E` grouped surfaces.
- Each row has a round checkbox (22 px ring, filled accent with a ✓ when done) and the text. Completed rows strike through, fade to 40% and sink to the bottom.
- Adding: a fixed bottom bar with an input and a round "+" button. It respects `env(safe-area-inset-bottom)` and Enter adds the item.
- Editing: tap the text to edit in place (contenteditable). Deleting: swipe left to reveal a red Delete button, with a long-press fallback.
- Confetti bursts from the checkbox's position using Notes yellow, white and soft pastel colours. It's skipped under `prefers-reduced-motion`.
- Viewport: `width=device-width, viewport-fit=cover`. Includes `apple-mobile-web-app-capable`, a theme-color tag, an inline SVG icon and a manifest so Add to Home Screen works.
- Tap targets are at least 44 px. Font size is at least 16 px in the input so iOS doesn't zoom.

## Gate (step 4)
Stopped here as instructed. No repo has been created. Before anything is built, Joey needs to approve the brief and confirm that a **public** GitHub repo is OK, because GitHub Pages only works on public repos on the free tier.

Suggested team: small
