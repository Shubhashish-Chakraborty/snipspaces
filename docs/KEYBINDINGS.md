# Keybindings

Browsers reserve some shortcuts (Ctrl/Cmd+W, T, N, Tab; Firefox also Ctrl+Shift+P), so SnipSpaces uses Alt for
tab and gist commands. Alt shortcuts match the physical key (`event.code`), because Alt+letter types special
characters on macOS.

| Action                                | Windows / Linux              | macOS           | Where                                                                       |
| ------------------------------------- | ---------------------------- | --------------- | --------------------------------------------------------------------------- |
| Command palette                       | Ctrl+Shift+P or F1           | ⇧⌘P or F1       | anywhere                                                                    |
| Go to file (Quick Open)               | Ctrl+P                       | ⌘P              | anywhere                                                                    |
| Search in gists                       | Ctrl+Shift+F                 | ⇧⌘F             | anywhere; ↑/↓ walk the results                                              |
| Focus explorer                        | Ctrl+Shift+E                 | ⇧⌘E             | anywhere                                                                    |
| Markdown preview ↔ source             | Ctrl+Shift+V                 | ⇧⌘V             | a Markdown file or its preview; elsewhere it does nothing, and never pastes |
| Save gist to GitHub                   | Ctrl+S                       | ⌘S              | anywhere; in the conflict view it saves the reviewed result                 |
| New gist                              | Alt+N                        | ⌥N              | anywhere                                                                    |
| Close tab                             | Alt+W                        | ⌥W              | anywhere; Delete on a focused tab                                           |
| Toggle side bar                       | Ctrl+B                       | ⌘B              | anywhere                                                                    |
| Move between tabs                     | ← / →                        | ← / →           | tab strip                                                                   |
| Navigate tree                         | ↑ ↓ ← → Home End, type-ahead | same            | explorer tree                                                               |
| Open file (pinned / preview)          | Enter / Space                | same            | explorer tree                                                               |
| Rename                                | F2                           | F2              | explorer tree (file: rename, gist: description)                             |
| Delete                                | Delete                       | Delete (Fn+⌫)   | explorer tree                                                               |
| Context menu (move, duplicate, star…) | Shift+F10 or Menu key        | palette instead | explorer tree                                                               |

While a dialog is open, shortcuts do nothing (and the browser's own action is still prevented).

Status: the browser tests, shortcuts included, pass in Chromium and WebKit (Safari's engine) on macOS and in
Firefox on Linux (docs/QUALITY.md). Automated browsers do not have the real browser's own menus and reserved
keys: in Firefox, Ctrl/Cmd+Shift+P opens a private window (use F1), and it is worth trying ⇧⌘V in a real
Safari and Chrome.
