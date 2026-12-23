# Marking the same paper on two devices

Both browsers keep their own work. A signed-in teacher still has one
`grading-studio-sync.json` in their private Drive app folder. The student
records, version vectors, quick copies and IndexedDB stores have the same
format as before. Classic and earlier builds can read the same file.

## When changes travel

After a marking edit the normal local save waits half a second. Drive
can start a batch 650 ms after an isolated save. Further saves wait
900 ms, up to three seconds from the first save in the batch. The timer
keeps marking batches at least two seconds apart. Other screens keep
the 15-second delay. Returning to the app and the five-minute check
still run the full sync.

While marking, a visible browser checks the grading file version and the
handshake file version in one listing. A new handshake wakes the direct
link. A new grading revision starts a full read. A successful merge advances
the revision we have seen. Reading metadata alone cannot advance it.

| Time since activity | Marking | Other screens |
| --- | --- | --- |
| Under 90 seconds | 2 s | 10 s |
| 90 seconds to 5 minutes | 10 s | 10 s |
| Over 5 minutes | 60 s | 60 s |

The interval starts after a reply. Hidden and offline pages stop checking.
Reconnect triggers a sync. Transient errors, including 403 and 429, back
off from five seconds to five minutes, with jitter and any longer
`Retry-After`. A 412 starts a fresh merge. When a strong ETag is available
the upload includes `If-Match`. Without one, the version check and upload
are separate operations. The writer records only the revision returned
by its own upload, so a later overwrite is visible on the next check.
If a device goes away during such a race, its browser copy may be needed
on its next connection to finish reconciliation.

A request that says nothing for 20 seconds (longer for a file, by its
size) is given up and counts as a failure. A phone that slept in the
middle of a request can otherwise wait for it for good. Coming back to
the app, coming back online and Sync now give up a request that has
been quiet for a while, and skip our own wait after a failure. A pause
Google asked for is always kept.

On an iPhone or iPad a new sign-in key means leaving for Google's page.
That happens as the app opens, at most once in 50 minutes, and at a
press. A sync never does it while she marks. The address she left, the
open download and the student are kept for the tab
(`gs.gPlace`, `gsn.mark.at`), so she comes back to the same paper.

## The direct link

Only a signed-in marking screen outside the sample loads the WebRTC
transport. Its connection offers and answers use a separate
`grading-studio-signal.json` in the same app folder. This file holds no
marks, paper contents or grades. Papers still follow the normal Drive
download path. There is no relay or public STUN lookup. A direct link
can fail, for example on a network that isolates devices. Drive
continues in either case.

After discovery, a lone visible device reads the handshake file at most
four times per minute. A settled direct link stops those reads. The
grading check also notices another device's handshake without making a
second request. It ignores the revision returned by this device's own
handshake write, so a lone screen can stay idle.

When an edit is committed, the link can send that student's whole record
and its normal revision before the local save timer runs. The save uses
the same revision. The receiver also saves independently. Disconnecting
or dropping a message needs no special replay. Older revisions lose to
their successors, and the normal Drive sync reconciles the copies.
The connection indicator reports the channel state. The receipt time
changes only when the open work actually takes an edit.

## Applying a record

The two paths use the same merge. While the assignment is open, a short
in-memory history can supply a common copy whose vector is exactly the
intersection of the two current vectors. Independent changes to a grade
and a comment, or to different pages, can then be combined. Marks have
no stable identity. On the same page we can combine distinct additions
when both writers kept the entire original mark list as a prefix.
Two rows of one rubric, one scored on each device, are combined when the
rest of the score is as it was in the common copy. The same row scored
twice, points or a status changed beside a row, competing edits of an
existing mark, and unknown ancestors go to the choice screen. Before
accepting a choice the normal merge checks both copies again.

A question holds back only what it is about. This device keeps its own
version, the file in Drive keeps the other's, and every other student
goes on crossing. A question about a setting, or about a student while
the rubric or the files differ too, holds that whole assignment: a score
never goes up under rows it wasn't given on. A question about a card in
the Library holds that card. Until every question is answered the sync
doesn't count as finished (`gs.syncAt` stays).

The receiver takes the ordinary save lock and reads the latest stored
work. An unreadable record stops the write. A pending save, a stroke, an
editor, a menu or an open dialog keeps the update waiting. So does
typing in the comment or the points, until two seconds after the last
key; a caret left in a box holds nothing, and typing holds back only the
student on the screen. A changed local copy forces a new decision.
Hidden names, the lighting, a goal, the covers and marked as returned
come to the open paper as they are. A structural change such as another
rubric or a replacement paper, a change of class, and files left out
wait until the download closes; what is scored here still goes up
whenever both copies have the same rubric and files. When ready, the
receiver updates the existing student, rebases both undo stacks and
redraws only the affected pages. The open viewer, position and zoom stay
in place.

## When the sync has stopped

One line in the marking screen's top bar says what keeps the marks from
Drive (`app/saving/sync-chip.jsx`, loaded on its own): offline, signed
out, a question, a paper to close, or Google not answering. It takes the
receipt's place after three seconds of trouble and goes when a sync is
done. It is a button when a press helps: it opens Google's sign-in or
the choice, or closes the paper. A phone's Home shows the same line.
Nothing else in the marking screen moves when it comes or goes.

The marking screen registers its batch only after opening succeeds.
Leaving stops delivery to that screen at once. Drive, the linked folder
and a quick reopen all wait for the same final save. Only the screen
that registered the batch can release it, even if the same assignment
has opened again. A later sync writes the closed assignment to storage,
so the teacher can reopen the updated work without reloading the app.
Library can still make an example from the last paper until a newer save
or a deletion makes that copy stale.

## Reproducing the checks

After `npm run next:build`, run `node --test next/test/browser/drive-live.test.js`
and `node --test next/test/browser/sync-two-devices.test.js`.
They use two isolated browser stores, synthetic papers and an in-memory
Drive. The real-channel case uses Chromium's own loopback data channel.
For a longer run, set `GS_MARK_BENCH=1` and run
`node --test --test-name-pattern="marking latency|late join" next/test/browser/drive-live.test.js`.
This measures 20 scores and 20 edits on a page of ink for each path,
with a 200 ms delay per Drive request, and counts requests over a minute
of viewing without edits. Times end on the receiving frame showing the
score or changed canvas pixels.

To compare Drive traffic against an earlier live-sync build, set
`GS_MARK_BASE` to its local commit SHA and run the same file with
`--test-name-pattern="steady minute"`. Each build makes one mark per
second for a minute, first with the link unavailable and then connected.
The test counts write attempts, accepted grading writes and reads across
both browsers. It also checks every mark reached both screens and Drive
and reports the extra writes needed to finish after the minute.

To exercise a specific previous build in addition to Classic, set
`GS_PREVIOUS_SYNC` to its local commit SHA and run the browser file with
`--test-name-pattern="previous release"`. The test serves the earlier
build from a git archive in memory, without changing the checkout.

To reproduce the old closed-assignment bug, set `GS_CLOSED_BUILD=6009eff0`
and run the same file with `--test-name-pattern="a closed paper"`. Both
devices then run that release. Unset the variable to run the identical
checks on the current build. The tests read the receiving device’s
IndexedDB record after a sync and check the reopened screen separately.

Loopback cannot establish whether a particular pair of devices can
connect. Check the laptop and phone on the same Wi-Fi and on separate
networks, then lock and wake the phone, fold and unfold it, and switch
networks while drawing. Confirm the status follows the link, the view
stays put and both devices still have the work after reopening.
