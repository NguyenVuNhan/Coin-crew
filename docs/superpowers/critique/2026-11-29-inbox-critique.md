---
target: "review inbox (#118)"
total_score: 22
max_score: 40
na_heuristics: 
p0_count: 1
p1_count: 3
target_identity: "file:C:\\repo\\experience\\coin-crew\\libs\\web\\screens\\src\\screens\\InboxScreen.tsx"
target_fingerprint: "sha256:3fdf8cb6bf58a8c9c2f6c92647d8ce40eea7e99ce34990bcfd199fce143cc0bb"
target_path: "C:\\repo\\experience\\coin-crew\\libs\\web\\screens\\src\\screens\\InboxScreen.tsx"
timestamp: 2026-11-29T15-23-54Z
slug: libs-web-screens-src-screens-inboxscreen-tsx
---
# Critique: review inbox (#118)

Method: dual-agent (A: design review · B: detector)

## Design Health Score: 22/40 (Acceptable)
| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of status | 2 | Disabled "Xác nhận" gives no reason; the day batch button never appears and nothing says why |
| 2 | Match real world | 3 | Natural Vietnamese; "Chưa quen · kiểm tra" is vague; raw "android:com.VCB" in DuplicateSheet; "1 items" |
| 3 | User control | 3 | Restore works; no undo on dismiss; phone sheet closes instead of moving to the next item |
| 4 | Consistency | 2 | Row ✓ confirms what the sheet refuses; two duplicate UIs; "55000 đ" vs "−55.000đ" |
| 5 | Error prevention | 1 | Row ✓ / Enter / batch skip checks; foreign item confirmed as 1.250₫ (server has no currency check) |
| 6 | Recognition | 2 | Rows hide guessed wallet/category; matched transaction not shown; truncated titles in select mode |
| 7 | Flexibility | 2 | Accelerators exist but day batch needs trusted templates, so absent on first use |
| 8 | Minimalism | 3 | Clean; "Chưa quen" pills and identical receipt icons are noise |
| 9 | Error recovery | 3 | InlineError + partial-batch snackbar; disabled confirm unexplained |
| 10 | Help | 1 | Key screen never says how to use a key; empty state points there |

## Priority issues
- [P0] Quick confirm skips checks; foreign amounts recorded in the wrong currency (InboxRow canQuickConfirm, InboxScreen Enter/batch, server buildEntryInputFromCaptureDraft).
- [P1] Enter/arrow keys hijacked page-wide at ≥1024px; focus and selection drift apart (InboxScreen).
- [P1] No fast path on first use: no batch, 4 taps per item, phone sheet closes after each confirm (InboxItemPanel, InboxItemSheet).
- [P1] Duplicates can't be compared: matched card repeats the new amount, no match details; two duplicate UIs (InboxItemPanel, DuplicateSheet).
- [P2] Silent default wallet; "55000 đ" ungrouped; "0 đ" for foreign; raw source/bank codes; plural; dismiss styled destructive.
