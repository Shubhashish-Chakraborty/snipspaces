# Keybindings

Browsers reserve some shortcuts (Ctrl/Cmd+W, T, N, Tab; Firefox also Ctrl+Shift+P), so SnipSpaces uses Alt for
tab and gist commands. Alt shortcuts match the physical key (`event.code`), because Alt+letter types special
characters on macOS.

| Action                       | Windows / Linux              | macOS         | Where                                           |
| ---------------------------- | ---------------------------- | ------------- | ----------------------------------------------- |
| Save gist to GitHub          | Ctrl+S                       | ⌘S            | anywhere (also inside the editor)               |
| New gist                     | Alt+N                        | ⌥N            | anywhere                                        |
| Close tab                    | Alt+W                        | ⌥W            | anywhere; Delete on a focused tab               |
| Toggle side bar              | Ctrl+B                       | ⌘B            | anywhere                                        |
| Move between tabs            | ← / →                        | ← / →         | tab strip                                       |
| Navigate tree                | ↑ ↓ ← → Home End, type-ahead | same          | explorer tree                                   |
| Open file (pinned / preview) | Enter / Space                | same          | explorer tree                                   |
| Rename                       | F2                           | F2            | explorer tree (file: rename, gist: description) |
| Delete                       | Delete                       | Delete (Fn+⌫) | explorer tree                                   |

Status: verified in Chromium (Playwright). Firefox and Safari verification, and the command palette
(Ctrl/Cmd+Shift+P, F1) and Quick Open (Ctrl/Cmd+P), are Phase 2–3 work.
