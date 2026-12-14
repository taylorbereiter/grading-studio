# Folding and resizing a paper

The page list, the teacher's marks and the pictures on the screen have different lifetimes. A PDF page can still have text, links, marks and a position in the paper when both dimensions of its canvas are zero.

## What owns the pixels

- `app/screens/mark.jsx` keeps a stable canvas element per page. Its CSS size sets the scroll height. It remembers the page and fraction at the top of the view before a fold changes the spacing between pages.
- `app/mark/paper-view.js` fits those elements as the view changes. It waits 120 ms after the last scale change before drawing at the new size. It draws visible pages first, then immediate neighbours if there is room. At most two paper renders run together. A pointer in the middle of a stroke keeps its drawing surface until the gesture ends.
- `app/mark/paper.js` cancels obsolete tasks and zeros the backing stores. `app/mark/pdflinks.jsx` can keep parsed documents for eight students and read ahead to the next one. Only the open paper keeps display pictures.
- `app/mark/previews.js` queues the nearby previews in Readings, Use as an example, Quick mark boxes, Check the covers, same-score comparisons and the Grade sheet. Layout slots remain when their pictures are released. The paper behind the Quick mark and covers dialogs gives back its own pictures. The shared Quick mark and cover engines let a preview cancel the render, including one that hasn't finished fetching its PDF page.

### Display allowance

Five million pixels are shared across the paper's visible canvases, with at most 4.5 million in one. Each can also have a background **or** its replacement in progress, and one copy with lighting applied. The highlighter uses one shared scratch sheet. Attached readings and the example preview share another four million pixels. Together these use up to 23.5 million pixels, leaving room for the score stamp within a target of 24 million (about 92 MiB of RGBA pixels). The page previews in a separate dialog share 12 million, with at most four million per preview. `app/mark/canvas.js` accounts for both dimensions rounding up to a whole pixel.

This is a target for the app's display canvases. It does not measure total graphics memory, PDF.js internals, decoded images, temporary export surfaces or process memory. The target is 96 MB at four bytes per pixel, under 38% of the smaller of [WebKit's earlier 256 MB](https://bugs.webkit.org/show_bug.cgi?id=193960) and [384 MB](https://bugs.webkit.org/show_bug.cgi?id=195325) limits. They are historical comparisons only. [WebKit removed the aggregate canvas limit in 2023](https://github.com/WebKit/WebKit/pull/14375). [System memory pressure can still end a web process](https://bugs.webkit.org/show_bug.cgi?id=277848).

## Working on a page without a picture

- `screens/mark.jsx` (mount and scroll position), `screens/mark-tools.jsx` (binding), `mark/marking.js` (binding, menus, paste and stamp placement), `mark/editors.js` and `mark/editor-view.js` (positioning), `mark/pdflinks.jsx`, `mark/snip.jsx`, `mark/touch.js` and `engines/gmark.js` (gestures) use the stable element and its CSS bounds. The text lines in `gdraw.loadLines` and the link overlay come from the PDF. The covers and marks are applied again when the picture returns.
- `engines/gdraw.js` skips drawing a page with no bitmap. `mark/light.jsx` and `engines/gfiles.js` check for a bitmap before sampling. The next paint reads the current settings and marks. A released page also forgets its list of name covers so a new cover applied across the whole class takes effect when that page comes back. The marks and the saved covers live independently of the display.
- The Grade sheet reads stored marks and PDF text. Manual boxes use page fractions. Return and print in `engines/gexport.js`, screenshots in `engines/gsnip.js`, copied answers in `engines/gquiz.js` and examples in `class/exsave.jsx` render from the source at their own scales. Do not copy pixels from a display canvas for these outputs.
- Only the new app's Quick mark display passes `previewWidth` when cutting answer cards. Automatic reading in `qrStudent` still requests 1224 pixels across the original page, including for long scans. Classic keeps its original widths too. Copied answers render a separate page at 1600 pixels across before cropping it.
- Use as an example counts covers from the PDF text and saved boxes on every page, even pages never scrolled into view. Saving a whole page still uses the original scale of up to 1600 pixels across the paper. A crop still uses up to 2400.

## Name covers on a returning paper

The display key includes the current student, name-finding preference, boxes and dismissed automatic covers for this file and page. It reads those values from the record itself. Editing a box in **Check the covers**, **Share** or **Use as an example** changes the same key, including after undo. Clearing the covers for a turn or straighten cancels the draw and releases its pictures immediately, even during a fold.

A failed page or cover lookup leaves that sheet blank with a message. Scrolling to another page or folding can trigger a retry. The message stays in place until the paper and its current covers have been drawn successfully. A failed cover preview can be skipped without approving it.

The shared drawing function also refuses to draw page content while names are hidden and the covers are unknown. This applies to pointer and lighting updates and to ink arriving from another device. The live sync test samples the cover through an incoming mark on the visible page, then receives another mark on a released page and checks both the cover and the ink when the page returns.

The anonymous marking test opens two papers in a known order. While the second paper is selected, it draws a new cover in Check the covers and chooses **Use my last box on every paper**. It returns to the first paper and checks both the original and new positions after adding, moving and removing a box. A blue pen line identifies the first frame with actual content. The test checks the pixels after each draw and on animation frames through a fold.

The class-screen window in `screens/present.jsx` renders slides. Examples use previously saved pictures in `class/examples.jsx`. A later change to a name cover cannot change a picture already saved. Assistant papers in `engines/gshare.js` and covered anchor papers in `engines/gexport.js` read the source and current boxes through `sharePage`. Ordinary files for returning to students and grade spreadsheets can contain names even when names are hidden on the marking screen.

For a whole-page screenshot, `engines/gsnip.js` draws the source and applies the current covers. For an area, `mark/snip.jsx` also records the positions of the pages before starting the copy and clears the display canvases in the cloned window. Otherwise a scroll during the copy could leave part of a stale screen picture in the output. The regression test puts a distinct color on the display alone, scrolls a gap between pages under the selection during copying and reads the cover pixel in the actual clipboard PNG.

## Repeating the check

Build with `npm run next:build`. Run `node --test next/test/browser/duo-fold.test.js` for the regression tests. Set `GS_FOLDS=60` for longer pen and keyboard tests. The speech and visual viewport APIs are simulated. The backgrounding test freezes and resumes the same page, closes the tab, opens a fresh one in the same disposable Chrome profile and checks the saved student, grade, ink and name cover.

For a local crash diagnostic, set `GS_CRASH_RENDERER=1` just for `node --test --test-name-pattern=backgrounding next/test/browser/duo-fold.test.js`. This calls [duo-crash.js](../test/browser/duo-crash.js) before closing the first tab. On Linux, Chrome can fail to signal the forced crash and leave the next document request pending, even on the build before the fold changes. An operating system reclaiming a page can behave differently.

Run `node next/test/browser/folds.js out/folds 60 2 8 20 desktop` for a JSON record of each fold, the portrait screenshots and the desktop control. Other cases include `word photo quick home class` and `wide zoom boxes covers reading layers`. These runs use the same document through four sizes at device pixel ratio three. The desktop control opens a 20-page paper five times at 1440 × 900 and scrolls 56 CSS pixels per frame. Set `GS_RECORD_ONLY=1` to measure an older build without enforcing the new ceiling. Each sample includes free physical memory on the test computer. Set `GS_MIN_FREE_MIB=4000` to stop the run if it falls below 4,000 MiB.

The app's error boundary shows a recovery screen when a component fails during rendering. It reports the error to the browser and focuses a single reload button. Reload is always a manual choice. An uncaught event handler error or rejected promise leaves the current screen in place. If the operating system terminates the process, only work that has reached storage can be recovered. Ordinary marking saves are scheduled 500 ms after the last change and still need time to finish writing. An unfinished stroke or open draft can be older than that.
