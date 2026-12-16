# Known limitations (Milestone 2, December 2026)

These were found or confirmed while stabilizing the Excel import on top of the original radial explorer. None of them changes the default portfolio view, which stays pixel-identical to reference commit `f1b3a99` apart from link colours (since the V73 quick wins, links in scenario views are all grey, and in domain views blue marks a signal's main domain) (checked at 1440x900, 1024x768 and 390x844 by `tests/browser/stability.cjs`).

## Readability with large datasets

- The importer accepts up to 80 domains, 800 signals, 30 futures and 30 time windows. All of these load and stay usable without errors, but the radial layout is designed for the portfolio's size (8 domains, 40 signals, 4 futures). Above roughly 12 domains or 60 signals, labels start to overlap. Above roughly 8 futures, the future buttons run past the toolbar and must be scrolled sideways (there is no visible scroll hint, the same as the original toolbar on narrow phones).
- Domains are placed by their `Angle` column. Two domains with the same or very close angles will overlap; leaving `Angle` blank spaces them evenly.
- Names are limited to 60 characters. A single very long word (with no spaces) can still run outside its label area, because labels only wrap at spaces.

## Excel compatibility

- Tested: workbooks written by the project's own generator, by openpyxl (shared strings, numeric cells, a real date cell), and the fictional example re-saved by LibreOffice Calc. A file saved by desktop Microsoft Excel itself has not been run through the importer; Excel's format is the same OOXML, but this is still worth one manual check on Windows.
- Formulas are rejected on purpose (enter plain values). A date typed into `Reference date` (which Excel stores as a day number) is accepted and read as the date it shows.
- Only `.xlsx` is accepted. `.xls`, `.xlsm`, `.csv` and `.ods` are rejected with a message. Strict Open XML (an uncommon Excel "Save as" option) and ZIP64 packages have not been tested.
- Decompression relies on the browser's built-in `DecompressionStream`, which is in current Chrome, Edge, Firefox and Safari but not in older browsers.

## Keyboard and screen readers

- The operating system's file dialog cannot be automated, so keyboard use of the file chooser was checked by focus order only; the rest of the import (Refine, Import Excel, Apply, Close, Escape) was driven by keyboard alone.
- Applying an import, or Restore portfolio, reloads the page, so focus returns to the top of the page afterward.
- Signal and domain nodes are reached with Tab one by one (61 stops for the portfolio). There are no arrow-key shortcuts between nodes.
- No automated screen-reader pass (VoiceOver, NVDA) has been run.

## Data handling

- An import lives in `sessionStorage`: it survives a reload in the same tab and is gone in a new tab or browser session. Use Export JSON to keep a copy.
- Import is local only. Nothing is uploaded, and only datasets marked `synthetic` are accepted.
- The scenario photos are the four portfolio photos, reused in turn for imported futures. They are illustrations, not evidence, and say so in their alt text.

- Text containing `javascript:`, `<script` or `<iframe` is rejected even in plain descriptions. All imported text is escaped before display, so this is a conservative policy that can refuse harmless wording.

## Not covered by these tests

- Real Windows Chrome file picker and a real phone (tests used Chromium with phone screen sizes and touch).
- Fullscreen in the portfolio's own page (`se65-explorer` host).
- Deployment: nothing here has been merged to `main` or deployed.

## Test stability

- The pixel-parity checks occasionally see a few pixels of the centre photo rasterize differently between page loads, also on unchanged `main`. The test re-shoots a failing pair after a reload, up to 3 times, before it reports a difference.
