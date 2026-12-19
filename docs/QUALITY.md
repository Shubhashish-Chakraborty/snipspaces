# Quality checks (19 December 2026)

Measured on an Apple M4 laptop with the production build and the fake GitHub. Figures from the live site and
from real GitHub are not included.

## Accessibility

axe-core (WCAG 2.1 A and AA rules) in the browser tests, in the dark and light themes, with no violations on:
sign-in, welcome, explorer, editor, settings, search results, favorites, Quick Open, command palette, timeline,
diff and conflict views, Markdown preview, account, gist and tab menus, the new-gist, secret-warning and
sign-out dialogs, and the Privacy, Terms, Cookies and Licenses pages. The tree and tabs are tested by keyboard.

Not covered by these checks: a screen reader tried by a person, and browser zoom.

## Speed

| Measure                                              | Result                   | Target (spec) |
| ---------------------------------------------------- | ------------------------ | ------------- |
| Explorer visible after a reload, 3,200 gists cached  | 105 ms (median of 5)     | under 1.5 s   |
| Scrolling the explorer (31,000 px), frame time       | 16.7 ms median, 16.8 p95 | smooth        |
| Search 5,115 files (20 MB): rare / common / no match | 3 ms / 46 ms / 4 ms      | about 100 ms  |

Repeat with `pnpm build && node scripts/measure-performance.mjs`.

Lighthouse 13.9.1 (desktop preset), local Cloudflare runtime, so without real network delay: sign-in page and
Privacy page scored 100 in performance, accessibility, best practices and SEO; largest contentful paint 0.4 s
and 0.2 s; 309 KiB transferred.

### Download size

| Part                                   | Size   | Compressed |
| -------------------------------------- | ------ | ---------- |
| App (loaded first)                     | 916 kB | 275 kB     |
| Code editor (loaded when a file opens) | 4.1 MB | 1.0 MB     |
| Markdown preview (loaded when opened)  | 171 kB | 52 kB      |
| Licences list (Licenses page only)     | 403 kB | 45 kB      |

## Browsers

The whole browser suite (42 tests), shortcuts included:

| Engine                   | Where                    | Result |
| ------------------------ | ------------------------ | ------ |
| Chromium                 | macOS; Node server       | 42/42  |
| Chromium                 | Cloudflare Workers build | 42/42  |
| WebKit (Safari's engine) | macOS                    | 42/42  |
| Firefox                  | Linux container          | 41/42  |

The Firefox failure is the testing tool: the page crashes when the accessibility scanner runs while the first
download of file contents is still going. Without the scanner the same steps work, and the scanner passes there
once loading has finished. Two things found on the way:

- Firefox words a bad search pattern differently; the message now always names the regular expression.
- The test tool's multi-line "insert text" adds the text twice in Firefox. Typing and copy-paste were checked
  separately and are correct, so the two affected tests insert one line at a time.

Automated engines are not the real browsers: menus and reserved keys differ (`KEYBINDINGS.md`).
