# Changelog

Release notes for the Inventory Home Assistant add-on. Home Assistant shows this
file on the add-on page, so keep entries user-facing: what changed and what it
means for someone using the app, not file names.

## 1.18.0 — 2026-12-23

- **Edit several items in one go.** Tick the items you want on the item list and choose **Edit** to
  change their category, supplier, low-stock threshold or tags together. Fields left empty stay as
  they are, tags can be added or removed without clearing the others, and if one item can’t be changed
  none of them are.
- **Reorder list grouped by supplier.** Open it from the Low stock card on Overview or from the item
  list when the low-stock filter is on. It gathers everything at or below its threshold by supplier,
  with part numbers and supplier links, and can be copied as text or printed.
- **Download the item list as a spreadsheet.** The **CSV** button exports every page matching your
  current search, filters and order, including price columns when pricing is enabled.
- **Category bars on Overview are filled in again.**
- **Missing items and refused deletes now explain themselves.** Links to a deleted item show a clear
  not-found page instead of a server error, and deleting an item that can’t be removed shows the
  reason.
- **Tidier on phones.** Scrolling over a drawer map no longer drags bins — tap a bin first, then drag
  it. Location names are no longer cut off, and iPhone browsers no longer zoom in when you tap a
  field.

## 1.17.0 — 2026-12-23

- **Back up everything in one file.** **System → Backup & restore** now downloads a ZIP containing the
  database and every uploaded photo, document, service receipt and category image. Restore that ZIP to
  bring both the inventory and its files back together; old `.db` backups still work and replace the
  database while leaving uploads alone.
- **Larger restores work by default.** ZIP backups up to 1 GB can be restored out of the box, and the
  limit is configurable with `MAX_BACKUP_MB` (`max_backup_mb` in the add-on).

## 1.16.0 — 2026-12-22

- **Scan a drawer to see what’s in it.** Print QR labels from **Locations**, or from any single
  location, then tap **Scan** at the top of the app. It works inside Home Assistant with nothing to
  set up. To use your phone’s normal camera instead, turn on the add-on’s direct port and set
  `public_url` before printing.
- **Scan where things are going.** Tick some items and tap **Scan drawer** to pick the destination
  from its label. On a plain `http://` address the scanner reads a photo instead of live video.
- **`PUBLIC_BASE_URL` now takes effect.** Docker installs that set it were still shown the address they
  opened the app at. It now applies to `/llms.txt`, the API page, calendar events and Home Assistant links.
- **Find and move parts faster on a phone.** Search results sit right below the search bar,
  filters open on demand, and the batch-move bar appears when you tick an item.
- **See what’s in stock without scrolling past photos.** Overview puts low-stock items one
  tap away, and item pages show the quantity on hand with shortcuts to storage and stock adjustments.

## 1.15.0 — 2026-11-28

- **Take the photo from the app.** The photo upload on an item or location has a new **Take photo**
  button. Open it for a live preview and capture a frame, so a phone, tablet or a webcam on an
  overhead arm can add a picture without leaving the page. When more than one camera is connected,
  pick the one you want, and on a phone the camera app is used when the browser will not share a live
  stream.
- **Check the shot before uploading.** The upload form now shows a thumbnail of the chosen photo, so
  a blurry or wrong picture can be replaced before anything is saved.
- **Live camera needs HTTPS.** Browsers only share a camera over HTTPS or `localhost` — the Home
  Assistant panel qualifies, a plain `http://` LAN address does not. There the button opens the
  phone's camera app instead, and choosing files still works as before.

## 1.14.2 — 2026-11-26

- **Service calendar events now repair themselves.** Saving an item with a next due date creates or
  updates its all-day event, and the app now reconciles any missed events on startup — for example
  after adding the calendar option later, or after Home Assistant was unavailable when the item was
  saved. The item's **Service schedule** card also has a **Sync calendar** button to retry one event.

## 1.14.1 — 2026-11-15

- **Adding and editing items works again from the Home Assistant sidebar.** A browser security check
  could reject the form when the add-on was shown inside Home Assistant's sandboxed panel, ending in
  a "webpage might be having issues" error. Form submissions and uploads from the ingress panel are
  now accepted, while direct cross-site requests are still refused.

## 1.14.0 — 2026-11-15

- **Fitted parts show on the rack.** A device with components installed — a disk shelf full of drives —
  now reads `2 fitted` on its block and in the mounted list, so a cabinet shows at a glance which
  shelves are populated and which are empty.
- **An item page shows its rack slot.** An item mounted in a rack gets an *In the rack* card: a strip
  of the cabinet with its own slot picked out and its U range, the rack equivalent of the drawer mini
  map. Open a disk shelf and see where it sits as well as what is in it.
- **Tidier short devices.** A 1U block no longer squeezes a slot label next to a truncated name; the U
  range stays in the tooltip, the gutter and the list below.

## 1.13.0 — 2026-11-15

- **The rack elevation is now interactive.** Select a mounted device and drag it up or down the
  cabinet: the block snaps to whole U, turns red where it would collide, and saves as soon as you let
  go. Or focus it and use ↑ ↓ to nudge it a slot at a time. Click an empty slot to start a new mount
  there, as before.
- **Unmount is where you can see it.** Selecting a device shows a toolbar with its name, slot range and
  height, and an **Unmount** button — no more hunting for the list further down the page. `Delete` does
  the same from the keyboard, and the confirmation says the contents stay put.
- **Racks refuse to lie while you drag.** Overlapping another device, running past the top or dropping
  below U1 is shown as blocked on the block itself, with the reason in a message instead of a silent
  refusal after the save.

## 1.12.0 — 2026-11-15

- **Signed-out parts are findable from the items list.** An item installed in another item now shows a
  badge naming its host — *→ Disk Shelf #1 - HP D2600* — and its Location column reads
  *Signed out · Office / Server Cabinet* instead of leaving a blank. That is the host's own location, so
  a drive fitted in the rack can be found by looking where the rack is, without pretending the drive is
  stock on that shelf.
- **The API says the same.** Items carry `signed_out_to`, listing each host with the quantity and the
  host's location, so a script can answer "where is this part" without walking allocations.

## 1.11.3 — 2026-11-15

- **Items with a reorder point keep their place.** If an item has a low-stock level set, running out no
  longer clears its location: it stays in its bin at zero, marked **Low stock**, because that is where
  the replacement belongs and the empty slot is the reminder. Items without a low-stock level still
  clear their location when the last unit leaves, so signed-out parts do not linger.
- **The item page explains an empty bin.** When an item has no stock but is still kept somewhere, the
  Storage card says so and links to the location, instead of only saying nothing is recorded.

## 1.11.2 — 2026-11-15

- **A fully signed-out item leaves its bin.** If the last unit of an item goes into another item — a
  drive fitted in a shelf, a stick of RAM in a server — the item no longer lingers in the storage
  location showing a quantity of zero. It is not stored anywhere at that point, so its location is
  cleared, and returning it to stock puts it back exactly where it came from.
- **The item page says where it went.** A signed-out item now carries a *Signed out to …* badge, so a
  part with no stock and no location explains itself instead of looking lost.
- **Existing stale records were corrected.** Items left pointing at a bin they no longer occupied were
  cleared, which is what removed the two IBM drives from the Sorting Tray.

## 1.11.1 — 2026-11-15

- **Quantity fields step in whole numbers.** The browser's own spinner on a quantity field behaved
  differently across browsers — one stepped by a millionth, another did nothing — because the field
  has to accept decimals. Quantity, low-stock threshold, stock adjustment and transfer amounts now
  have their own − and + buttons that move by one, while the field still takes a typed decimal such
  as 2.5 m of wire.

## 1.11.0 — 2026-11-15

- **Equipment racks.** Give a cabinet its height — 42U for a full one — under Edit, and a **Rack** tab
  draws the elevation with U numbers down the side. Mount servers, switches and UPSes at the slots they
  occupy, and mount rack shelves too: a shelf is a location, so whatever sits on it stays inside it.
  Click an empty slot to start a mount there, and the free-space count treats gaps honestly rather
  than assuming the rack is packed.
- **Mounting is a position, not a stock move.** A device racked in the cabinet stays stored wherever
  it is stored, so the rack can't quietly relocate your stock. If an item is racked here but stored
  elsewhere, the elevation marks it, and the item page still points at its real home.
- **Racks refuse to lie.** Two devices cannot claim the same U, nothing can run past the top, a shelf
  has to be a sublocation of that rack, and the rack cannot shrink below its highest mount.

## 1.10.2 — 2026-11-15

- **Sublocations fold away.** The Sublocations card on a location page starts collapsed, showing the
  count, and expands on click. A wall rack of a hundred bins no longer pushes the items below it off
  the screen, and the card remembers nothing between visits, so it always starts tidy.

## 1.10.1 — 2026-11-15

- **Generated bin names are neutral.** An unnamed bin is now called *1x2 bin* with the code
  `BIN1x2-1` rather than naming a particular brand — the same sizing and numbering work for tubs in a
  wall rack or any other divided storage.

## 1.10.0 — 2026-11-15

- **Unnamed bins name themselves.** Adding a bin without typing a name now calls it after its
  footprint — *1x2 gridfinity bin* — and gives it a counting shortcode: `GF1x2-1`, `GF1x2-2`, `GF1x2-3`,
  counted per size so a 2x2 bin starts its own series at `GF2x2-1`. Fill a drawer with printed bins
  first and label them later.
- **Numbers are not recycled.** The next code is read from the highest one that exists, so deleting a
  bin does not hand its number to a different bin — anything you have already written on a label stays
  true. Naming a bin yourself still takes precedence, and a bin you name keeps the code you typed, if
  any.

## 1.9.0 — 2026-11-15

- **See where an item lives.** When an item sits in a bin on a drawer map, its page now draws that
  drawer with the holding bin highlighted, under the list of locations. An item spread over two
  bins shows both highlighted, and the drawer name links to the map with that bin already selected
  — so "where does this actually go back?" is a glance rather than a search.
- **Links land on the right bin.** A map URL can carry `?bin=<id>`, which selects that bin and opens
  its contents, making the link from an item page a working shortcut.

## 1.8.0 — 2026-11-15

- **An unsorted area.** Mark any location — the existing *Sorting Tray* is the obvious one — with
  **Mark as unsorted** on its page. Only one location can hold the role, so the answer to "where do
  unfiled parts go" is always a single place.
- **File parts while you look at the drawer.** A new **Unsorted** toggle on a drawer map opens a
  panel listing everything waiting to be filed. Each row takes a quantity and an arrow, and the
  arrow honours the bin you have selected: pick a tray and the parts go into it, pick nothing and
  they land loose in the drawer. **File all** empties the unsorted area into the drawer in one go.
- **Move a drawer's bins elsewhere in one action.** The new **Rearrange** card moves every bin in a
  drawer to another drawer or back to the unsorted area. Bins keep their size, rotation and
  contents; they lose their position, because cells belong to a particular grid, and wait in the
  unplaced list until you place them again.

## 1.7.3 — 2026-11-15

- **See what is in a bin without leaving the map.** Selecting a bin now lists its contents with
  quantities beside the grid, so a tray holding eighteen DIMMs says so, and an empty one says it
  is empty. Each name links to the item.
- **One request for the whole picture.** The map returns every bin's contents with the layout, so
  the panel costs no extra round trip and stays right as items are put away.

## 1.7.2 — 2026-11-15

- **Put away part of a stock lot.** A bin can now take a chosen quantity instead of everything. If
  a DIMM tray holds eight sticks but you own twenty, move eight in, leave twelve loose on the map
  and fill the next tray with those. The item then appears in both bins with its stock split
  between them, and the loose list shows what is left here rather than the total on hand.
- **Stock elsewhere is never dragged along.** Assigning from the map moves only the stock sitting
  loose in that drawer, so a part that also lives in another drawer stays put.

## 1.7.1 — 2026-11-15

- **Turning a bin is now a two-way toggle.** It used to step through four positions, two of
  which only faced the label edge at the back of the drawer. Select a bin and press **Turn**,
  or press `R`, to switch between portrait and landscape; a square bin says so instead of
  turning for no reason.
- **Put loose items away without leaving the map.** Select a bin and every item sitting loose
  in the drawer gets an arrow beside it that moves that item straight into the bin. The whole
  bin's worth of parts can be put away in a row, with the selection kept and each move
  recorded in the item's history.

## 1.7.0 — 2026-11-15

- **Drawer maps.** Any location can now be given a grid — a Bisley drawer full of
  42 mm Gridfinity bins is 5 cells wide by 8 deep — and its bins arranged on a Map tab.
  Drag a bin to another cell, or focus it and use the arrow keys; press `R` to turn it
  90°, which is what lets an odd-sized bin fit. Positions are checked on the server, so
  two bins can never be dropped on the same cell, and a bin cannot be pushed outside
  the drawer. The map also reports how many cells are used and free, which is what makes
  it useful for planning where the next part goes.
- **Bins are locations.** A bin in a drawer is an ordinary sublocation with a position,
  so it keeps its items, photos and history and can be moved to another drawer later —
  its position is cleared and it waits in the unplaced list until you place it again.
  One bin can hold several different items, which suits a printed caddy of DIMMs or a
  shared value family.
- **A drawer's loose items are visible.** Items that sit in a drawer rather than in a bin
  are listed beside the map instead of quietly disappearing into the total.
- **New API endpoints.** `GET /locations/{id}/layout` returns a drawer's grid, its placed
  bins and anything unplaced; `PUT /locations/{id}/layout` replaces the whole map. Set
  the grid itself with `PATCH /locations/{id}` and `grid_cols`/`grid_rows`.

## 1.6.0 — 2026-11-15

- **Batch move between locations.** Tick several items on the Items page, choose a
  destination, and move them all at once. Useful when rearranging drawers, shelves
  or bins: quantities are unchanged and every move is recorded in the item's history.
  Also available as `POST /api/v1/items/move`, which reports partial success with
  HTTP 207 when some items could not be moved.
- **Fixed stock consolidation.** Moving an item to a location that already held its
  largest lot used to leave the remaining lots behind. A move now always merges every
  lot into the destination, which also fixes the same case when editing an item's
  location.
- **Documentation for AI assistants.** Added `AGENTS.md`, a checklist of documents
  that must be updated alongside code changes, and `docs/label-printing.md`, design
  notes for QR label printing.

## 1.5.0 — 2026-11-14

- **Managed categories.** Create, rename and delete categories in one place. Each
  category can have a built-in icon or an uploaded image, and items without a photo
  fall back to their category artwork.
- Renaming a category updates every item in it; deleting one keeps the items and
  clears their category.

## 1.4.0 — 2026-11-14

- **Multi-location stock.** One item can hold stock in several locations at once.
  Transfer part of the quantity between locations without changing the total, and
  see per-location stock lots on the item page.
- **Installed components.** Sign a part out to another item, such as RAM fitted to a
  computer. The component's stock is removed immediately and can be returned, wholly
  or partly, to the location it came from.

## 1.3.0 — 2026-11-14

- **Service history.** Log maintenance per item with a date, notes, an optional cost
  and receipt or document uploads.
- **Recurring service schedule.** Set an interval in months and a next due date;
  logging a service advances the due date. An optional Home Assistant local calendar
  can hold the next due date as an all-day event.

## 1.2.0 — 2026-11-12

- **Rapid repeat entry.** **Save and add another** copies the current item, clears and
  focuses the SKU, and keeps the rest of the form ready, so a barcode scanner can fill
  a stack of similar parts without touching the mouse.

## 1.1.1 — 2026-11-12

- Removed the location-level low-stock binary sensor. Item-level low-stock sensors and
  the hub-wide alert remain, which avoids duplicate alerts for the same item.

## 1.1.0 — 2026-11-12

- Item entities are grouped under their nearest published **location** device instead
  of creating one device per item, so a room stays a single device in Home Assistant.

## 1.0.9 — 2026-11-12

- Items published individually stay visible when their location is unpublished, so
  important low-stock items can still be monitored.

## 1.0.8 — 2026-11-12

- Publishing to Home Assistant is opt-in per item and per location. New items and
  locations start unpublished; existing ones stay published.

## 1.0.x — 2026-11-10 to 2026-11-11

- Backup and restore of the SQLite database, with validation and rollback.
- Home Assistant MQTT discovery for locations and items, including contents tables and
  low-stock triggers.
- Location pages list items in their sublocations.
- Fixes for CSRF and origin handling behind Home Assistant ingress.

## 1.0.0 — 2026-11-10

- First release: items, nested locations, categories, tags, custom fields, photos and
  documents, stock movements, search, and a JSON REST API with an `/llms.txt` guide for
  AI assistants.
