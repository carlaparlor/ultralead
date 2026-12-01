# Testing

## Automated checks

Run from the repository root with Node.js 22.12+:

```sh
npm ci
npm test
npm run build
npm audit
```

The Vitest suite covers:

- Supplied tab-separated format, spaces, malformed rows, duplicate/conflicting accounts, 3,000-row batches, Active/Archived/60+ filtering and unknown-age review.
- Birthday boundaries, leap dates, local-day formatting and invalid IDs.
- Per-workspace daily shuffling, due callbacks, cooldowns, three-attempt limits, fresh-lead priority, not-interested persistence, manual reset and expiry at age 60.
- Callback upserts, sale stage transitions and duplicate protection, editable package, and the rule that ATT/non-ATT is only recorded at activation (an activation without a type is rejected, and an unactivated sale cannot carry one). Correcting the activation day keeps the recorded time of day, refuses a future or impossible day, leaves a non-activated sale alone, and re-attributes the month. Selective per-record and per-category deletion.
- Exact-cent referral tiers around R200, unknown/invalid prices, referral attribution and duplicate-account protection, excluded or do-not-call referrals absent from the list, normal queue safeguards, stage-derived eligibility, manual payments, stale confirmations, reversals, deletion, corrections and payment snapshots. Paid-review comparisons cover increases, decreases, unchanged tiers, missing prices, reactivations, corrected activation dates and replaced sales without creating an amount due.
- Referrer records: notes and their limit, normalised duplicate detection, editing that bumps `updatedAt` and rejects a stale cross-tab edit, archiving and restoring without touching referrals or payments, refusing new referrals for an archived person while still allowing corrections, and per-referrer summaries from the shared derived states.
- Local persistence, version-1 and version-2 migration, referrer/note validation in backups, same-origin tab updates, corrupt/unavailable storage and clipboard fallback/failure.
- Insight windows: attempt tallies, contact and conversion rates, bucket stacking, funnel and activation rate, days to activate, ATT split, package ranking and previous-period comparison, including an empty workspace.
- Customer notes and call history reachable and editable from All leads, Callbacks, Sales pipeline and Activations, including after a sale and after an activation.
- React workflows from import through age review, callback, sale, vetting, confirmation and activation, including editing an activation date and watching it move month group; paste-anywhere import with undo; remembered replace/add choice; notes surviving list replacement; the `N`/`X`/`C`/`S`/`V` shortcuts and arrow-key cycling; pagination; date filters; and the callback-due/clipboard timing boundary.
- Referral UI workflows from an unlinked introduction through lead creation, age review, sale, activation, payment and correction; missing-price and duplicate handling; and stale cross-tab payment confirmation.
- Payout sheets and statements: only ready and unpaid rewards are listed, grouped by the person owed, longest wait first, with an exact total; marking one paid removes it and never double-counts; text and CSV output escape commas and quotes and never mention banking details; an empty sheet says so. Waiting time is measured in whole clipped local days. Statements collect one person's referrals, totals and payment history (including corrected marks) and never leak another person's customers, while an unknown referrer yields no statement.
- Referrer UI: adding a person with a note, duplicate warnings, editing and the stale-edit refusal, archive/restore with filters, filtering the tracker to one person, searching referrer notes, copying a payout sheet to the clipboard, and opening a statement with its CSV export.
- Axe accessibility smoke checks for the calling desk, referrals, and dialogs. The jsdom checks exclude colour contrast because jsdom has no layout; check contrast in a real browser too.

The production build also type-checks the application and tests. Tests use invented customer details and do not access an external calling system.

A real Chromium smoke pass was also used to check desktop/mobile layouts, backup export and restore, and Axe results across the principal views and dialogs. Automated accessibility tools cannot replace keyboard and assistive-technology testing.

## Manual acceptance checklist

1. Start the app in a fresh browser profile. Confirm **SAMPLE DATA** is visible and importing your own rows removes the sample records. Paste rows with nothing focused and confirm the list imports immediately, then use **UNDO** and confirm the previous workspace returns. Paste into the customer-notes field and confirm the note receives the text instead of an import.
2. Paste a mix of Prospect, Active, Archived, known 60+ and invalid/missing-ID rows. Check preview counts. Confirm only eligible rows enter the queue and that unknown ages require explicit review.
3. Copy a 5- number; paste it into a safe text field. Turn auto-copy off and on, then skip and log an outcome to check clipboard behaviour. Try a browser that denies clipboard permission and check that failure is visible.
4. Add a note, schedule a callback, replace the daily list and reload. Confirm both the callback and note survive. Check that a future callback stays out of the queue until due and that a no-answer callback is postponed.
5. Record a sale with a new package. Confirm no ATT/non-ATT choice is offered before vetting, that the pipeline shows "at activation", and that completing the activation asks for the type and cannot be submitted without it. Approve vetting, complete confirmation, check activation totals and the date filter, edit details, and move the activation back if needed.
6. Open the customer record from a lead, a callback, a sale in vetting and an activation. Confirm the notes match what was typed on the desk, that edits save, and that the call history lists each logged outcome.
7. Delete one lead, callback and activation separately. Use each category clear action after confirming the text; verify other categories survive. Check that returning a previously not-interested or deleted-sale lead requires confirmation.
7. Export a backup, change the workspace, restore the file, and verify the restored data. Attempt to restore invalid JSON and confirm nothing changes.
8. Check the calling desk, lists, dialogs and navigation at desktop and narrow mobile widths. Check keyboard focus, Escape to close a dialog, that arrow keys cycle the queue without logging anything, and that shortcuts do not fire while typing.
9. Set a **Monthly target** in Data & settings, then open **Insights** after logging a mix of outcomes. Check that the four figures show this month only and compare against the whole of last month, that an activation completed a moment ago appears immediately, that the target line shows the remaining count and the day it was reached, and that the day grid and six-month bars agree with the Activations page. Click a month in the bars and confirm the activation log opens on that month.
10. Choose **Clear sample data**, then **Data & settings → Sample data → LOAD SAMPLE DATA**. Check that the sample banner and its leads come back, that the button then reads **LOADED**, and that a workspace you had imported is replaced rather than merged.
11. Open **Activations** with activations from more than one month. Check that each month is a collapsible section with its own ATT/non-ATT split and value subtotal, that the newest month starts open, that searching for a customer opens the month containing them, and that moving an activation back to confirmation keeps the referral warning.
9b. Open **Referrals → Your referrers**. Add someone with a contact and a private note and confirm the card shows both. Add the same name again in different capitals and check the duplicate warning (then cancel). Edit the person and confirm every referral row updates. Archive them, check they disappear from the default list, appear under **ARCHIVED**, cannot be chosen in **Add referral**, and that their referrals and totals are unchanged; restore them. Use **View referrals** and the search box, including a word that only appears in a note.
10. In a clean workspace, add a referral without an account, link it later, add the customer to leads and verify age. Record a sale at R200.00 and take it through vetting, confirmation and activation; check that R20 becomes due only after activation. Try R200.01 and an activation without a price. Record a payment, then change the price across the R200 boundary: check the possible difference, original payment history and zero ready-to-pay balance. Move the activation back and verify no comparison or second payment is offered. Correct a paid mark only as a test and check that its snapshot remains in history. Restore an old version-1 backup and confirm its sale prices are unknown.
11. Open a second tab on the same origin and confirm ordinary edits appear in the other tab. Do not treat this as concurrent multi-user coordination.

Never use real customer data for automated tests. Clipboard permissions, browser storage quotas, private-browsing behaviour, and local time zones vary by browser and should be checked in the actual workplace environment.
