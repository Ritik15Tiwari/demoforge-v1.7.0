# Selector reference

The **Selector** box accepts normal CSS selectors plus a few conveniences taken from everyday DevTools and JavaScript habits.

| You type | Meaning |
|---|---|
| `h1` | The first `<h1>`. |
| `.content` / `#main` | By class / by id. |
| `.post.entry` | One element with both classes. A class attribute with spaces is joined with dots. |
| `class="post entry"` | A pasted class attribute is converted to `.post.entry`. |
| `.content p[2]` | The 2nd `<p>` inside `.content`. |
| `.row > div[3]` | The 3rd `div` that is a direct child of `.row`. |
| `.card[last]` | The last match. |
| `.card[-2]` | Second from the end. |
| `.row [2]` | The 2nd child of any kind inside `.row`. |
| `document.querySelectorAll('.x')[2]` | Pasted JavaScript is understood (its index starts at 0). |
| `document.querySelector('#a .b')` | Same, for a single element. |
| `h2, h3[2]` | Alternatives: use the first one that finds an element, otherwise try the next. |

## Counting

`[n]` counts from **1** by default (`p[1]` is the first paragraph). Change *Counting starts at* in the selector help panel to count from 0. `p[0]` is rejected in 1-based mode with a clear message.

## Placement

| Option | Result |
|---|---|
| Before it | Your embed is inserted just before the matched element. |
| After it | Just after the matched element. |
| Inside it, at the start | As the first child. |
| Inside it, at the end | As the last child. |

## Pick on page

Click **🎯 Pick on page** to open a cleaned copy of the page. Hover to highlight, click to choose. Use **Bigger (parent)** or **Smaller** to move up or down the tree, choose **Before** or **After**, then **Use this position**. The selector box is filled in for you and can be edited by hand. In *Separate desktop + mobile* mode, use **Pick on mobile page** for the phone layout.

## When nothing matches

The tool falls back through `article p`, `main p`, `.entry-content p`, `.post-content p`, `h1`, `main` and `body`, and tells you in the log which one it used. Use *Pick on page* when you want an exact, visible choice.

## Removing elements

The **Remove elements from the page** box takes the same selector syntax, one per line.

| Line | Removes |
|---|---|
| `.sticky-banner` | The first `.sticky-banner` |
| `.sidebar .promo[2]` | The 2nd `.promo` inside `.sidebar` |
| `.promo[all]` | **Every** `.promo` on the page |
| `#popup` | The element with that id |

Indexes are counted on the original page, before your embed is inserted, so they always match DevTools and the picker. An element that contains the embed position, and the page `<body>`, are never removed (a warning appears in the log). A line that matches nothing is reported in the log and ignored. Use **🗑 Pick elements to remove** to fill the list by clicking.
