# A Popup window is its own page with its own Hub connection

A pane, session or Aside can move to a Popup window: a separate browser window that holds one pane. The popup loads its own claude-ui page with a URL that names the pane, and opens its own Hub connection. The main window does not render into it. Chosen so the popup keeps working when the main window reloads or closes, and so a reload of the popup itself restores the same pane.

## Considered options

- **DOM portal from the main window** (rendered by the main page into a `window.open` document): shared memory and no second connection, but every popup dies or goes blank when the main window reloads or closes.
- **Document Picture-in-Picture**: always on top, but Chromium only, one per tab, and closes when the main tab navigates.
- **Own page** (chosen): survives the main window; costs a second socket per popup and state shared only through the Hub or browser storage.

## Consequences

- Anything the popup needs from the main window (pane identity, return target, window geometry per pane kind) goes through the URL, browser storage or the Hub, never through a JS reference to the opener.
- Popups are not reopened after a browser restart: browsers block opening a window without a user click.
- Moving a pane back (↙ button or drag into the main window) is a message between two pages, not a DOM move.
- An Aside opens in its popup before the Aside exists (GH-1264): the main window opens a pending page inside the user's gesture and, once `aside.open` answers, navigates that window to the Aside's popup URL. The URL stays the only carrier of identity; the pending page has no connection.
- A session popup (GH-1265) renders the main window's dock frame without its titlebar and sidebar, keeps its dock state under its own `claude-ui.popupDocks.*` keys, and reads the popup registry to show panes that are popped out of it.
