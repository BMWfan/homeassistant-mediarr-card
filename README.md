<p align="center"><img src="brand/icon.png" width="72" height="72" alt="Mediarr clapperboard icon"></p>

# Mediarr Card for Home Assistant

A visual overview card for Home Assistant that combines media servers, media managers, and discovery/request sources in one Lovelace card.

## Adaptive cache developer version

Pair **Card v0.6.0-dev.11** with **Mediarr sensor v0.8.0-dev.10**, updating the
integration first and restarting HA, then reloading the card frontend. These
are HACS beta versions; stable releases and main are unchanged.

Existing library data stays visible during background checks. A delayed film
reel appears only on an empty first load and respects reduced motion. Typed,
verified movie identities survive backend restarts; availability updates across
Trending, search and library views without removing the film from the library.
Failed sources retain bounded last-good rows and report stale state. Explicit
waiting-only filters exclude ready titles. Good covers remain stable; missing
artwork gets a short retry policy. The refresh icon forces a new library and
connection check.

See [cache design and research](docs/specs/adaptive-cache/research.md) and the
[installation/acceptance guide](docs/cinema-prerelease-testing.md). No Redis,
service worker, extra recommendation engine or provider webhook is required.

## Cinema developer version

See the [existing-instance testing and compatibility guide](docs/cinema-prerelease-testing.md) for exact HACS selections, required backend versions and rollback.

The current candidate also includes the legacy security fixes from PR #15.
Release workflows no longer publish on main pushes. A manual dispatch requires
an explicit approved release type and exact version confirmation; developer
versions cannot become stable/latest. No release workflow was dispatched by
these tests. Runtime screenshots are uploaded only through an explicit file list.

Request fix in 0.6.0-dev.6: known IDs are preserved for sensor and catalog titles,
TV requests use a native season dialog, and unconfirmed service calls time out
after 30 seconds. Check Seerr before retrying a timed-out request; it may still
have been accepted remotely. Nothing is marked requested solely on timeout.

Tool actions stay disabled until their connection has been checked. Seerr's
read-only service API checks its actual default non-4K Radarr/Sonarr target,
profile and root folder; no test title is added. Checks repeat every 30 seconds
with a short shared backend cache. Requests require the updated sensor version.
Play requires an available authorized Plex player. Refresh/retry controls remain
usable for recovery, and commands still handle outages occurring after a check.

Pair **card 0.6.0-dev.11** with **sensor integration 0.8.0-dev.10**. These are HACS

prereleases: enable beta versions and select the versions explicitly. Main and
stable releases are unchanged until user approval. Update the sensor first and
restart Home Assistant, then update the card and reload the frontend.

Use the panel YAML below with `view: library`. The large page now has one search,
a cinematic highlight, selectable recent/unwatched/started/Plex-collection rails,
trending, personal TMDB recommendations, upcoming titles and actual queue progress.
There are no additional Mediarr navigation menus. Opening a poster shows full
details; the back button retains query, filters and position. The compact card
still opens the same cinema page. `library_layout: classic` retains the old layout.

The full-page card grows with its content and uses Home Assistant's scroll surface.
The fullscreen overlay opened from the compact card retains its own scroll area.
For series, Unwatched counts available unplayed episodes after the furthest
played/partially played episode; older gaps and specials do not revive the show.
One poster displays counts and ranges such as `3 new episodes · S04 E06–E08`.
Never-started series show all regular unwatched episodes. Status uses the configured
Plex account, not an automatically selected HA user's Plex profile. Missing episode
status is labelled, and older backends retain the old aggregate watched fallback.
Details offer an official TMDB-sourced YouTube trailer when present, opening an
floating in-page player after a click, with fullscreen support and an external fallback. Closing stops playback. Waiting titles use public manager
cover artwork, with a TMDB metadata fallback when no cover is supplied.

Cinema preserves loaded poster nodes and unchanged details during HA live updates. The player dialog can refresh the current HA list and explains disabled/unavailable clients; refresh does not wake devices. Open Plex on the target device and allow remote control before retrying.

The current-playback strip shows the title and target for each active Plex player.
Pause and resume are offered only when supported. HA state updates drive the icon
and status; an accepted command alone does not mark a device paused or playing.
The authorized player list refreshes every 15 seconds while visible, with live HA
state used between refreshes. Offline/idle devices are not shown as active.

**Personal recommendations:** in the Mediarr integration's TMDB options, keep your
existing API key and optionally add your **TMDB API Read Access Token** (from your
TMDB API settings). In the cinema page choose **TMDB-Konto verbinden**, open TMDB's
authorization page, approve it and choose **Ich habe bestätigt**. No TMDB password
or long-lived account credential is put in Lovelace YAML. Each HA user has their
own connection; account tokens stay in private HA storage. Recommendations are
returned by TMDB's account API, with known owned/tracked titles hidden. We do not
recreate Netflix/Immaculaterr or import Netflix/Prime histories. Until connected,
the page displays a connection prompt instead of invented personal suggestions.

**Plex playback:** use an online Plex media-player entity from HA's official Plex
integration. The card lets you choose a permitted player and delegates the exact
server/item URI to HA. Open Plex on your TV so it is detected. An Android TV entity
alone does not provide a Plex playback client. Missing/offline players and rejected
playback are shown explicitly; no direct server token is needed in the card.

Plex movie/show artwork, added dates and in-progress state come from the backend.
When the Cinema library row is in view, the card prepares up to 72 upcoming
covers. Scrolling right at two or more row widths per second raises the target
to 96. Each expansion reuses the loaded images and refills the buffer. Visible
covers take priority. Save-Data disables speculative requests. Loading ahead
uses extra bandwidth and memory, and fast scrolling can still outrun downloads.

Smart collections are read on demand; no Kometa installation is required. Release
dates are labelled as cinema/digital/disc/episode when known and do not guarantee
download availability. Tests and screenshots use synthetic media and mock external
responses; real production server/account approval still needs your test.

## Stable / classic media page (0.5.0 + Mediarr integration 0.7.0)

Keep `view: compact` for the dashboard overview and its fullscreen opening button.
Choose **Full-page media library** in the card editor, or use `view: library` on
a Home Assistant **panel** view to fill the available dashboard content area:

```yaml
views:
  - title: Medien
    path: medien
    panel: true
    cards:
      - type: custom:mediarr-card
        view: library
        streaming_region: DE
```

Since 0.5.1-dev.1, a card with only `type: custom:mediarr-card` defaults to the library
when no sensor entities are configured. On 0.5.0, explicitly include
`view: library`; omitting it without sensors causes a configuration error.

Developer versions are GitHub prereleases and can be selected in HACS after
enabling beta/prerelease versions for this repository. The card editor shows
the loaded build so a stale frontend resource can be identified. Main/stable
updates require the user's explicit approval after testing a developer version.

The backend needs Plex configured in Mediarr (manual credentials or its supported
Home Assistant Plex connection). The full library reads all movie/show sections,
not just recently-added sensors. In the classic layout, **Meine Bibliothek** includes watched titles;
**Vorhang auf** focuses on available, unwatched titles. Radarr/Sonarr configuration
provides complete managed lists and queue progress, refreshed about once a minute
while the large view is open. Partial/unavailable sources are explicitly labelled.
Large catalogs are loaded in API pages and displayed in batches of 60 rows.

Search combines local matches with new TMDB titles after two characters. It needs
the existing TMDB credential in the integration. New titles use Mediarr's Seerr
request services, which route to the configured Radarr/Sonarr servers. No direct
Radarr/Sonarr request button is advertised when Seerr services are unavailable.
Requests from catalog results carry the exact selected TMDB ID.

Suggestions continue to come from the configured discovery integrations.
Mediarr does not implement a second recommendation engine or imitate Netflix.
Immaculaterr is optional and can be excluded using the data-source selection.
Plex watch state belongs to the account of the configured Plex token, not
necessarily to each individual Home Assistant user.

Details show streaming offers for `streaming_region` (default `DE`), separating
subscriptions from rentals and purchases. Availability data comes from
JustWatch via TMDB and may change; links allow checking the current offer.
This feature does not connect personal Netflix/Prime accounts or import histories.
Netflix/Prime exports and preference-feedback storage are not implemented.
Personal TMDB account authorization is available in the Cinema developer versions
described above, not in the older stable releases.

## Fork Notes

This fork includes significant UX and maintenance updates compared to the upstream baseline.
See [CHANGELOG.md](CHANGELOG.md) for full details.

Highlights in this fork:

- Improved readability and contrast behavior for dark/bright backdrops
- Centralized EN/DE label system with dynamic section-title localization
- Better Seer request/status UX (modal-based actions, toast feedback)
- HACS-ready metadata updates (`content_in_root`) and migration notes
- Single-file HACS bundle output to avoid missing submodule files at runtime

## Development Build

Edit `mediarr-card.main.js` and the section/style modules, then generate the distributable file:

```bash
./scripts/build-single-file.sh
```

## Compact dashboard and fullscreen media view

The default `view: compact` shows recently added posters and a smaller watchlist
row. A poster opens that title directly in the large view; the watchlist link
opens the waiting category. The small outlined opening button opens the whole
library. No additional Home Assistant sidebar entry is created.

`compact_items` controls the first poster row (1–8, default 4); the watchlist row
shows up to eight posters with the full count in its header. When no titles are
available yet, the first row shows discovery recommendations instead. Empty and
unavailable sources have explicit empty states. Both options are available in
the card editor. Choose `view: legacy` to retain the previous source sections
and inline details/now-playing layout.

Use the understated **Open Mediarr** button at the bottom of the card to open
an overlay covering the entire Home Assistant page. The dashboard card stays in place and the sidebar remains unchanged. Close with **Back**, Escape or browser Back to return
to the dashboard. On desktop, media lists and details appear side by side;
on phones they stack vertically.

The large view groups configured sources into **Dein nächster Filmabend**
(discovery), **Deine Merkliste** (already added, awaiting availability) and
**Vorhang auf** (available in the library). Source selection is shared between compact and large views. Matching typed TMDB/TVDB/IMDb IDs are combined; a title/year fallback
is used only without conflicting IDs. Films and series remain separate. Data
sources are available in an unobtrusive disclosure in the detail view.

The detail view includes a fading backdrop, overlapping poster/title,
synopsis, metadata and cast portraits when provided. Legacy Plex/Jellyfin
payloads are normalized: `number: S01E03` denotes TV, a four-digit movie
`number` supplies the year, and a movie's legacy `episode` field supplies the
short synopsis. A series episode title is not treated as its full synopsis.
Ambiguous media types stay unknown rather than being silently treated as movies.

When the selected title lacks complete metadata, the card requests
`mediarr/media_details` through the authenticated Home Assistant WebSocket.
This requires `BMWfan/mediarr_sensor` v0.6.2 or newer; v0.6.1 does not
provide that command. The backend uses the TMDB credential already configured
in Mediarr and returns only public title metadata. Do not enter TMDB keys in
card YAML or frontend URLs. Missing backend support/configuration and failures
are explicitly shown with a retry action. Results are cached per language and
title and cannot overwrite a different selection when a slow request finishes.
For automatic cast loading, update the sensor integration to v0.6.2 and restart
Home Assistant, then update this card to v0.4.1 and reload the frontend. The
backend must have a valid TMDB credential configured.

Search filters titles, years and descriptions from your currently loaded
Mediarr sensor lists. It is not a global movie-catalog search. The watchlist
button invokes an advertised `mediarr.submit_movie_request` or
`mediarr.submit_tv_request` service (with season selection for TV), or the
existing Immaculaterr suggestion service when supported. The configured backend
routes requests to the media manager. The card does not connect directly to
Radarr/Sonarr or create a separate bookmark-only watchlist. Failed requests
remain visible and can be retried; successful requests await sensor confirmation.

Availability, release dates, download progress and watch status depend on the
fields supplied by your integrations. Unknown watch status is not treated as
unwatched. Explicitly watched records are hidden from the large view. A Plex
play action is shown only when the existing Plex connection and item key are
configured. It uses the existing client selector, not a browser movie player.

## Home Assistant development environment

Run the card in an isolated Home Assistant instance with synthetic data and
Playwright browser checks. See [dev/README.md](dev/README.md) for setup, startup,
test commands and the current coverage.

## Features

- Expandable title details with synopsis, ratings, cast, director, genres and runtime when supplied by the sensor (no additional API key required)
- Stable banner artwork on hover
- Collapsible sections
- Dynamic card/media backdrops
- Plex and Jellyfin recently-added support
- Sonarr and Radarr support (up to 2 instances each)
- Overseerr/Jellyseerr requests with status actions
- Immaculaterr Observatory suggestions with `Request` and `Not interested` actions
- Trakt and TMDB discovery sections

## Screenshots

![VIEW](https://github.com/user-attachments/assets/e5eda74d-e50b-4dde-9985-45282dc99a51)
![Screenshot 2025-01-21 at 14-51-50 mediarr – Home Assistant](https://github.com/user-attachments/assets/4c73b44a-680a-42ea-8d2b-0d96806fb1c6)

## Installation

### Prerequisite

Install and configure the sensor backend first:
https://github.com/Vansmak/mediarr_sensor

### HACS (Recommended)

1. Open `HACS` -> `Frontend`.
2. Open the menu `⋮` -> `Custom repositories`.
3. Add your fork URL (example: `https://github.com/BMWfan/mediarr-card`).
4. Category: `Dashboard`.
5. Install `Mediarr Card`.
6. Restart Home Assistant.

If you migrate from manual `/local/mediarr-card/...` resources, remove the old manual resource after installing via HACS.
Detailed migration steps: [MIGRATION_TO_HACS.md](MIGRATION_TO_HACS.md).

### Manual Installation (Legacy)

1. Copy this folder to:
   `/config/www/mediarr-card/`
2. Add Lovelace resource:
   `/local/mediarr-card/mediarr-card.js`
3. Type: `JavaScript Module`
4. Restart Home Assistant.

Configuration

Step 1: Install and configure the Mediarr Server sensors

🔗 Mediarr Server Repository github.com/Vansmak/mediarr_server

Step 2: Add the Card to Lovelace

Mediarr Card Configuration Guide

UI Configuration (recommended):
- In Lovelace, add `custom:mediarr-card`.
- Use the card editor to choose visible sections and assign sensor entities.
- You no longer need to manage section visibility via YAML manually.
- The editor now shows only sensor choices that are currently active in Home Assistant.

Basic Configuration
Add the following YAML to your dashboard. The sections will appear in the same order as they are listed in this configuration:
Labels are optional 
```
type: custom:mediarr-card
media_player_entity: media_player.entity # optional for visual of whats currently playing
plex_entity: sensor.plex_mediarr
jellyfin_entity: sensor.jellyfin_mediarr
sonarr_entity: sensor.sonarr_mediarr
sonarr_label: 1st sonarr instance
radarr_entity: sensor.radarr_mediarr
radarr_label: 1st radarr instance
radarr_release_types: 
  - Digital
  - Theatres
  - Physical
sonarr2_entity: sensor.sonarr2_mediarr
sonarr2_label: 2nd sonarr instance
radarr2_entity: sensor.radarr2_mediarr
radarr2_label: 2nd radarr instance
seer_entity: sensor.seer_mediarr
immaculaterr_movies_entity: sensor.immaculaterr_mediarr_movies
immaculaterr_tv_entity: sensor.immaculaterr_mediarr_tv
trakt_entity: sensor.trakt_mediarr
tmdb_entity: sensor.tmdb_mediarr
```
Item Limit Configuration
Control how many items show in each section:
```
# Global settings (applies to all sections)
max_items: 15  # Show a maximum of 15 items per section
days_to_check: 30  # For sections that use date filtering (Sonarr/Radarr)

# Section-specific overrides
plex_max_items: 20  # Override just for Plex section
sonarr_max_items: 10  # Override just for Sonarr section
radarr_max_items: 12  # Override just for Radarr section
tmdb_max_items: 25  # Override just for TMDB sections
```
Visual Configuration
Control the appearance of background images:
```
# Controls transparency of background images (0-1)
# 0 = completely transparent, 1 = fully opaque
# Recommended: 0.7 for good balance of visibility
opacity: 0.7

# Optional blur effect for backgrounds (in pixels)
blur_radius: 5
```
Optional Seer Lists
Additional Seer content sections can be added:
```
seer_trending_entity: sensor.seer_mediarr_trending
seer_discover_entity: sensor.seer_mediarr_discover
seer_popular_movies_entity: sensor.seer_mediarr_popular_movies
seer_popular_tv_entity: sensor.seer_mediarr_popular_tv
```
Optional Immaculaterr Lists
Add one or both Observatory suggestion sensors:
```
immaculaterr_movies_entity: sensor.immaculaterr_mediarr_movies
immaculaterr_tv_entity: sensor.immaculaterr_mediarr_tv
immaculaterr_max_items: 12
```
Optional TMDB Lists
Additional TMDB content sections can be added:
```
tmdb_airing_today_entity: sensor.tmdb_mediarr_airing_today
tmdb_now_playing_entity: sensor.tmdb_mediarr_now_playing
tmdb_upcoming_entity: sensor.tmdb_mediarr_upcoming
tmdb_on_air_entity: sensor.tmdb_mediarr_on_air
```
Media Player Integration
For progress tracking of currently playing media:
```
media_player_entity: media_player.your_plex_player
```
Configuration Options Explained

max_items: Controls the maximum number of items displayed in each section. This is useful for limiting the number of items shown in the UI, even if your sensor retrieves more data. Default is 10.
days_to_check: Applies to Sonarr and Radarr sections. Controls the number of days to look ahead for upcoming releases. Default is 60.
Section-specific max_items: You can override the global max_items setting for individual sections by adding [section_name]_max_items to your configuration. 
opacity: Controls how transparent the background images appear. A value between 0 and 1:

0.5 = 50% transparent (50% opaque)
0.7 = 30% transparent (70% opaque) - generally provides good readability
1.0 = 0% transparent (fully opaque)

radarr_release_types: # Exclude physical releases by not including them
  - Digital
  - Theatres
  - Physical

blur_radius: Optional setting to add a blur effect to background images, measured in pixels. Higher values create more blur.

Note: All entity configurations are optional. Use only what you need for your setup. The order of entities in your configuration determines the order they appear in the card.

Upcoming Features

🚀 Emby support maybe
🎬 Click-to-play functionality for Plex/Jellyfin (still pondering)
🔍 More integrations based on user feedback! 

Contributors

- 👤 Vansmak (aka Vanhacked)
- 👤 BMWfan


---

License

📜 MIT License


---

## Notification links and local branding

Tagged builds starting with 0.6.0-dev.21 publish the standalone
`mediarr-card.js` and canonical `brand/icon.png` (asset name `icon.png`).
Releases starting with 0.6.0-dev.23 (including 0.6.0-dev.24) also package both files at the root of
`mediarr-card.zip`, using the [Marketplace dashboard ZIP format](https://contributors.home-assistant.io/marketplace/guides/dashboard/#ship-it-as-a-zip-file)
supported by Home Assistant 2026.12 and later. The separate assets and
`hacs.json` remain unchanged for HACS 2.0.5 and older installers.

Use the logo URL matching your installer:

- HACS: `/hacsfiles/mediarr-card/icon.png`
- Home Assistant Marketplace: `/local/community/mediarr-card/icon.png`

For a developer prerelease, enable prerelease versions in the repository's
Marketplace/HACS settings before selecting the exact tagged candidate. A
default-branch or JS-only installation may not include the image. Verify that
the URL returns HTTP 200 with image content before configuring AlertTicker.
These are the expected paths; Marketplace live acceptance of the ZIP candidate
is pending. Neither path requires external requests at runtime.

Example for one alert with a **fixed** movie ID and dashboard path. Replace the
path and sensor with yours. Use one immutable target per notification.

```yaml
type: custom:alert-ticker-card
overlay_mode: true
overlay_layout: toast
overlay_stack: true
overlay_tap_action: true
alerts:
  - entity: binary_sensor.movie_12_added
    state: "on"
    message: Movie 12 is ready
    overlay_source_name: Mediarr
    # Marketplace: use /local/community/mediarr-card/icon.png instead.
    overlay_source_logo: /hacsfiles/mediarr-card/icon.png
    tap_action:
      action: navigate
      navigation_path: "/dashboard-media/medien?mediarr_source=plex&mediarr_entity=sensor.plex&media_type=movie&mediarr_id=12"
```

Generate each URL when the notification is created. For Plex use the exact
configured sensor entity ID and the positive decimal `plex_id` from Mediarr
sensor 0.8.0-dev.13 or newer. Movies use ratingKey and series use
grandparentRatingKey. Alternatively use `?tmdb_id=123&media_type=tv` for a known
TMDB match. Both forms require movie or tv. Duplicate parameters, ambiguous
matches and unsupported sources are ignored. Data may arrive after navigation.
The first matching card consumes the link, keeping unrelated parameters and
the fragment. Missing items cannot open until they appear in the library.

AlertTicker 1.3.34 evaluates navigation templates at **tap time**. Looking up
data[0] then can open a newer film. For dynamic stacks from a single changing
sensor, AlertTicker needs to snapshot a distinct action per notification
([upstream context](https://github.com/djdevil/AlertTicker-Card/issues/257)).
Use separate literal paths for stacked alerts or generate immutable navigation
actions in the producer. Cancellation of a confirmation keeps the banner open.

### Candidate verification

Run the Node tests and, after npm ci in dev, run
`node tests/e2e/notifications.mjs` with Playwright Chromium installed.
Run `python3 -m unittest discover -s tests/release` to check the release
policy and ZIP contents. In disposable instances, test fresh installation and
upgrade from a previous JS-only tag and from 0.6.0-dev.21 in both HACS 2.0.5
and Marketplace (HA 2026.12.3 or later). Enable prereleases and record the
selected tag, release assets and actual installation route. Verify the JS
resource and PNG both load locally, the logo URL returns HTTP 200 with
`image/png` and exact `brand/icon.png` bytes, and the card still opens.
Trigger two distinct movie/series alerts, click the older one first, check
dismissal, reload, navigate from another dashboard and repeat in kiosk mode.
Reinstall the previous tag to roll back. Candidate validation is pending.
