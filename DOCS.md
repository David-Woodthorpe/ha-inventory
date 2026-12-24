# Inventory Home Assistant add-on

This repository is also a Home Assistant add-on repository. The add-on runs the
same SvelteKit server as the Docker image, stores its SQLite database and
uploads in the add-on's private `/data` directory, and is available from the
Home Assistant sidebar through ingress.

## Installation

1. In Home Assistant, go to **Settings → Add-ons → Add-on store**.
2. Open the three-dot menu, choose **Repositories**, and add the URL of this
   repository (the Git URL or local folder that contains `repository.yaml`).
3. Install **Inventory** and start it.
4. Turn on **Show in sidebar** on the add-on page, or use **Open Web UI**.

The first start creates an empty database. To load the demo workshop, open a
terminal in the add-on container and run:

```sh
INVENTORY_BASE_URL=http://localhost:3000 node scripts/seed.mjs
```

If you have set an API key, add `INVENTORY_API_KEY=<key>` to that command. The
seed script is idempotent, so it is safe to run again.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `api_key` | *(empty)* | Protect `/api/v1/*` with `Authorization: Bearer <key>` or `X-Api-Key: <key>`. The UI, `/media/*` and `/api/v1/health` stay available. |
| `default_currency` | `GBP` | ISO 4217 currency code used for new items. |
| `enable_pricing` | `true` | Set to `false` to hide price, currency and inventory-value fields in the UI and API. Stored prices are kept and reappear if re-enabled. |
| `max_upload_mb` | `50` | Maximum size of a single upload. |
| `max_backup_mb` | `1024` | Maximum size of a ZIP backup accepted by restore. |
| `public_url` | *(empty)* | Stable public URL of the app, used in `/llms.txt`, the API docs and printed QR labels. Leave empty if you only use ingress. |
| `enable_mqtt` | `true` | Publish locations and items to Home Assistant with MQTT discovery. |
| `mqtt_discovery_prefix` | `homeassistant` | Home Assistant discovery prefix. |
| `mqtt_topic_prefix` | `inventory` | Prefix for the app's state and availability topics. |
| `service_calendar_entity` | *(empty)* | Home Assistant calendar entity ID for service due dates, for example `calendar.inventory_service`. Leave empty to disable calendar sync. |

Changing an option restarts the add-on.

## Ingress and direct access

Ingress is enabled by default, so no port is exposed and Home Assistant handles
authentication. The app detects the changing ingress prefix from
`X-Ingress-Path` and keeps links, redirects, uploads and media inside the
ingress session.

If Home Assistant is behind a TLS-terminating reverse proxy, the app reconciles
a missing or incorrect forwarded scheme with the browser's `Origin` header when
the host matches. It checks the forwarded host, the browser's `Host` header and,
for requests arriving through ingress, the browser's `Sec-Fetch-Site:
same-origin` signal. The ingress panel runs in a sandboxed iframe, so form posts
arrive with an opaque `Origin: null`; those are resolved to the forwarded origin
as well. This keeps same-origin form submissions, such as adding an item or
location, working even when a proxy rewrites the host headers. Every form
submission is logged with its response status and the forwarded headers, so a
remaining 403 can be diagnosed from the add-on log.

For API clients that cannot use ingress, enable the optional `3000/tcp` port on
the add-on page. The API is then reachable at
`http://<home-assistant-host>:3000/api/v1`. Set `api_key` before enabling direct
access if the host is reachable by anyone else.

When the app is behind ingress, set `public_url` only if you also publish it at
a stable address. Ingress URLs contain a per-installation token and are not
suitable for `/llms.txt` or printed labels.

## QR labels

**Locations → QR labels** prints a code for every location; the button on a single location prints
that location and everything inside it. Tap **Scan** at the top of the app and point it
at a label to see what is inside. On the item list, tick some items and tap **Scan drawer** to choose
where they go. This works through ingress with nothing to set up. Live scanning needs Home Assistant
to be open over HTTPS and allowed to use the camera; otherwise, take a photo of the label.

To open labels with the phone's normal camera as well, set a permanent address before printing:

1. On the add-on's **Network** settings, give `3000/tcp` a port, for example `3000`.
2. In **Configuration**, set `public_url` to that address, for example
   `http://homeassistant.local:3000`.

The web interface has no login on that port: anyone on your network can view and change the
inventory. `api_key` protects only the API. If the address changes later, **Scan** still
reads the labels, but the phone's normal camera needs reprinted ones.

## Adding several similar items

To catalogue a batch of similar parts, such as hard drives with different serial numbers, open an
existing item and choose **Add another**, or use **Save and add another** on the edit form. The add
form is copied, the SKU is cleared and focused, and every other field is kept.

A barcode scanner that types the code and presses Enter will save the item and open another
prefilled copy, so you can scan a whole stack without touching the mouse. Choose **Cancel** to stop
and return to the source item.

## Categories and fallback artwork

Open **Categories** in the navigation (under **More** on a phone) to create, rename or delete categories. Each category can have a
built-in icon and an optional uploaded image. Renaming a category updates every item that uses it;
deleting one keeps the items but clears their category label.

When an item has no photo of its own, the item list, overview and item page show its category image
first, or the category icon when no image is set. This keeps the catalogue recognisable without
uploading a photo for every part.

## Home Assistant MQTT discovery

Locations can be published to Home Assistant as MQTT devices, with item
entities grouped underneath them. They appear alongside the rest of your
smart-home entities and can be used in dashboards and automations.

### Setup

1. Install the **Mosquitto broker** add-on.
2. Add the **MQTT** integration under **Settings → Devices & services** (Home
   Assistant usually offers it automatically once Mosquitto is running).
3. Make sure `enable_mqtt` is on (the default) and restart Inventory if you have
   just installed the broker.

The add-on declares `services: [mqtt:want]`, so the Supervisor gives it the
broker address and credentials automatically. Nothing needs to be copied into
the add-on options. If MQTT is not installed, the add-on still starts normally
and discovery stays off.

For a plain Docker install, set `MQTT_HOST` to the broker's LAN address and
optionally `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_SSL` and `MQTT_PORT`. Use the
host's LAN IP rather than `localhost`, because `localhost` inside the container
is the container itself. Set `MQTT_ENABLED=false` to disable discovery.

### Choosing what to publish

Publishing is opt-in. New items and locations start unpublished, while items and
locations that already existed before upgrading stay published. Use the
**Publish this item/location to Home Assistant** checkbox on the edit form, or
the **Publish to Home Assistant** button on the detail page.

- Turning off an item removes only that item.
- Turning off a location removes the location and its sublocations. Items you
  published individually stay visible, so vital low-stock items can still be
  monitored.
- An item whose location is hidden attaches to the nearest published location
  device, or the **Inventory** hub if no location above it is published.
- A child location stays hidden while any parent location is unpublished.
- The hub totals, low-stock counts and Contents tables only include published
  items.

### Entities

| Device | Entities | Details |
| --- | --- | --- |
| **Inventory** (hub) | **Items** sensor, **Low stock items** sensor, **Low stock alert** binary sensor, plus item entities with no published location | Totals across the published inventory. The alert sensor is `problem` when anything published is low. |
| Each **location** | **Contents** sensor, plus the **Quantity** and **Low stock** entities for published items grouped here | The sensor state is the number of published items in the location *and its sublocations*. Its attributes contain the item list, a Markdown table and a `low_stock` count. There is no separate location-level low-stock binary sensor. |

Item entities are grouped onto their nearest published **location** device
rather than creating one device per item, so a room stays a single device.
Each item's entities are named after the item (for example
`Digital multimeter` and `Digital multimeter low stock`). The quantity sensor
uses the item's unit and includes SKU, category, location, threshold and a
`stock` breakdown by location as attributes. Each item's low-stock binary
sensor is `problem` when `quantity <= min_quantity` and `min_quantity > 0`.

Location devices are linked with MQTT `via_device`. The top-level location name
is used as `suggested_area`: Home Assistant suggests that area when it first
creates a device. This gives you room association without any extra
configuration, while still letting you move devices between areas manually.

The **Contents** sensor attributes are:

- `item_count`, `direct_item_count`, `total_quantity`, `low_stock`
- `child_locations` — `[{ id, name }]`
- `items` — `[{ name, sku, category, quantity, unit, min_quantity, low_stock, location, location_id, stock, updated_at }]`
- `contents` — a Markdown table ready for a Markdown card

Example dashboard card:

```yaml
type: markdown
title: Workshop / Shelf A
content: >-
  {{ state_attr('sensor.workshop_shelf_a_contents', 'contents') }}
```

Example automation trigger:

```yaml
triggers:
  - trigger: state
    entity_id: binary_sensor.10k_resistor_low_stock
    to: "on"
actions:
  - action: notify.notify
    data:
      message: >-
        10k resistor is low:
        {{ states('sensor.10k_resistor_quantity') }} left.
```

Entity IDs come from the device and entity names. Search for `contents`,
`quantity` or `low_stock` under **Developer tools → States** if a name differs.

### Behaviour and cleanup

- Discovery configs and state are published with the MQTT retain flag, so Home
  Assistant restores entities after a restart.
- A retained last-will message (`inventory/status` → `offline`) marks all
  entities unavailable when the add-on stops.
- Deleting an item or location clears its retained discovery config and state,
  including after an app restart. The list of published topics is kept in
  `/data/mqtt-discovery-topics.json`.
- MQTT discovery must be enabled in the Home Assistant MQTT integration (it is
  by default). If you use a non-default discovery prefix, set
  `mqtt_discovery_prefix` to match.
- Renaming a device or entity in Home Assistant only changes the Home Assistant
  side; the next sync keeps the app's names.
- If you change the broker or install MQTT after Inventory has started, restart
  the add-on so it can read the new service details.

## Stock across locations and installed components

One item can hold stock in several locations at once. On the item detail page,
**Storage by location** lists each lot. Use **Transfer stock** to move part of
the quantity to another location without changing the item total. The item's
primary location (shown in lists, sorting and Home Assistant grouping) is the
lot with the most stock.

Editing an item's location consolidates all of its stock into the new location.
Use the transfer form when you want to split it.

Parts can also be signed out to another item, for example RAM or a drive fitted
in a PC. On the host item, open **Installed components** and choose **Sign out a
component**. The component's stock is removed immediately and recorded on the
host. **Return** puts all or part of it back into the location it came from.
An item cannot be deleted while it is installed in another item, or while it
still hosts installed components.

## Service history and calendar

Service tracking is optional for every item. Set a **service interval** in
months and a **next service due** date on the item form, then use **Log
service** on the item detail page to record the date, notes, an optional cost
and any number of receipt or document uploads. Each record is kept as dated
history.

When an interval is set, logging a service advances the next due date from the
latest record date plus the interval. For example, a 12-month interval with a
service on 12 May 2026 makes the next due date 12 May 2027. This measures from
when the work actually happened, so a late service does not accumulate missed
cycles. Without an interval, the due date stays exactly as entered. The item
list and detail page mark a schedule as due when the date is today or earlier.

To add due dates to a Home Assistant calendar:

1. Go to **Settings → Devices & services → Add integration** and add **Local
   calendar**. Give it a name such as *Inventory service*.
2. Copy the calendar's entity ID, for example `calendar.inventory_service`.
3. Set the add-on option `service_calendar_entity` to that ID and restart
   Inventory.

The add-on declares `homeassistant_api: true`, so it reaches Core through the
Supervisor proxy using `SUPERVISOR_TOKEN`; no token needs to be copied. Each
scheduled item gets one all-day event. The event is updated when the item, its
notes or its due date changes, and removed when the schedule is cleared or the
item is deleted. Saving an item with a due date creates or updates its event
immediately. After a restart the app also reconciles missed events, and the
item's **Service schedule** card has a **Sync calendar** button to retry one
event. Calendar errors are written to the add-on log and never block an
inventory change.

For plain Docker, set `HA_CALENDAR_ENTITY`, `HA_URL` and `HA_TOKEN` (a
long-lived access token) instead. The app talks to the Home Assistant REST and
WebSocket APIs directly.

## Data, backups and restore

Everything persistent lives in `/data`:

```
/data/
├── inventory.db      # SQLite database (plus -wal / -shm while running)
├── uploads/          # attachment files
└── options.json      # written by the Supervisor
```

The add-on uses `backup: cold`, so Home Assistant stops it before taking a
backup. This makes the SQLite copy consistent. Restore through the normal
Home Assistant backup flow; no separate export is needed.

For an independent full backup, open **Backup & restore** from the
menu or use the API:

```sh
# Download a ZIP with a consistent SQLite snapshot and every upload
curl -H "Authorization: Bearer $INVENTORY_API_KEY" \
  http://<host>:3000/api/v1/backup -o inventory-backup.zip

# Restore it (destructive; replaces the database and uploads)
curl -X POST -H "Authorization: Bearer $INVENTORY_API_KEY" \
  -F 'file=@inventory-backup.zip' \
  http://<host>:3000/api/v1/restore
```

The ZIP contains `inventory.db` and every file from `/data/uploads` under `uploads/`. Restore also
accepts a legacy `.db` snapshot, which replaces only the database and leaves `/data/uploads` alone.
It validates the file with SQLite integrity, schema-version and foreign-key checks, keeps the
previous database and uploads if the restored data cannot be opened, and rejects backups from a newer
add-on version. ZIP archives larger than `max_backup_mb` (default 1024 MB) are refused.

ZIP backups contain items, locations, per-location stock, installed-component allocations,
attachment metadata and files, stock history, service records and category images. The JSON export
endpoint (`/api/v1/export`) is a separate human-readable export and does not include binary files.

## API

Base URL with ingress: use the ingress URL shown by Home Assistant. With the
optional direct port: `http://<home-assistant-host>:3000/api/v1`.

- `/api` — interactive API documentation.
- `/api/v1/openapi.json` — OpenAPI schema.
- `/llms.txt` — compact guide for AI assistants.
- `/api/v1/health` — liveness check, always unauthenticated.
- `/api/v1/backup` and `/api/v1/restore` — full ZIP backup (database and uploads) and restore.

See the main [README](README.md) for the full endpoint list and examples.
