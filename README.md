<p align="center"><img src="static/logo.png" width="140" alt="Photofin logo"></p>

# Photofin

**Your Immich library with a Jellyfin look.**

Photofin is a web front end for [Immich](https://immich.app). It shows your photos and videos the way Jellyfin shows movies: dark theme, big backdrops, poster rows and a full-screen viewer. Immich stays in charge of your library. Photofin only reads from it, apart from naming people, renaming albums and picking album covers (see [What Photofin can change](#what-photofin-can-change)).

![Home](docs/home.png)

| Places | Journey | Landmark |
|---|---|---|
| ![Places](docs/places.png) | ![Journey](docs/journey.png) | ![Landmark](docs/place.png) |

## Features

- **Home**: Jellyfin-style rows: On This Day, Recently Added, Albums, People, Favorites, Rediscover and Places.
- **Timeline**: every photo, month by month, with a year scrubber.
- **Journey** (beta): a glowing horizontal timeline. Hover a year to see a collage from it, click it to zoom into its months and days.
- **Albums, People, Favorites** with backdrops, Play and Shuffle. Click an album's title to rename it.
- **Places**: a glowing world map of where your photos were taken. Places are grouped by country or city, and photos are matched to a **built-in landmark database** (about 9,000 landmarks from Wikidata). Photos taken around Celebration, Florida show up as Walt Disney World, split into Magic Kingdom, EPCOT and the other parks. Search "disney world" or "eiffel tower" and it finds them.
- **Viewer**: full-screen photos and videos, slideshow, live photos, an info panel (camera, lens, place) and keyboard/swipe navigation.
- **People**: name unnamed people right on their card, merge duplicates, and get better portraits. Photofin picks a sharp, well-framed face instead of Immich's small thumbnail.
- **Search**: Immich's smart search ("beach at sunset") plus places, people and landmarks.
- **Album mode**: share one album (say, "Family") as its own site. Everything is limited to that album.
- **Setup wizard, Settings and Preferences** in the web UI. No config files needed.
- Works on phones and tablets.

## Quick start

```yaml
services:
  photofin:
    image: ghcr.io/blue-snoopy/photofin:latest
    container_name: photofin
    restart: unless-stopped
    ports:
      - "8099:8099"
    environment:
      TZ: Etc/UTC
    volumes:
      - ./config:/config
```

```sh
docker compose up -d
docker logs photofin   # shows the one-time setup code
```

Open `http://<host>:8099`. The **setup wizard** asks for:

1. The **setup code** from the container log. It stops anyone else who reaches a fresh install from setting it up first.
2. Your **Immich address**, as the Photofin server reaches it. If Photofin runs in the same Docker network as Immich, use the Immich server's container name, for example `http://immich_server:2283`. Otherwise use any address Photofin can reach, such as `http://192.168.1.10:2283`.
3. An **Immich admin** sign-in, then a site name and whether to show the whole library or [one album](#album-mode).

After that, everyone signs in with their own **Immich email and password**, or with an Immich **API key**, and sees their own library.

![Setup wizard](docs/wizard.png)

## Settings

Immich admins get a **Settings** page in the account menu: the Immich address (with a connection test), site name, which tabs show, how long sign-ins last, album mode with an album picker, and landmarks. Settings are stored in `/config/photofin.db`.

Everyone gets **Preferences**, saved per account so they follow you between devices: start page, slideshow speed, whether the viewer opens with the info panel, and what the Places map shows.

| Settings | Preferences |
|---|---|
| ![Settings](docs/settings.png) | ![Preferences](docs/prefs.png) |

## Environment variables

All optional. A setting given by an environment variable is locked in the Settings page (shown with a padlock), so compose-file setups keep working. With `IMMICH_URL` set, the setup wizard is skipped.

| Variable | Default | What it does |
|---|---|---|
| `IMMICH_URL` | (set in the wizard) | Address Photofin uses to reach Immich, server side. |
| `IMMICH_PUBLIC_URL` | `IMMICH_URL` | Address your browser uses for Immich, for "Open in Immich" links. |
| `IMMICH_VERIFY_TLS` | `true` | Set to `false` if Immich uses a self-signed certificate. |
| `PHOTOFIN_URL_BASE` | (empty) | Serve Photofin under a sub-path, for example `/photofin`. |
| `PHOTOFIN_SESSION_DAYS` | `30` | How long a sign-in lasts. |
| `PHOTOFIN_PORT` | `8099` | Port inside the container. |
| `PHOTOFIN_DATA` | `/config` | Where sessions and settings are stored. |
| `PHOTOFIN_ALBUM_ID` | (empty) | Turns on [album mode](#album-mode) for this album id. |
| `PHOTOFIN_SUBALBUM_PREFIX` | (empty) | Album mode: also show albums whose names start with this prefix. |
| `PHOTOFIN_TITLE` | `Photofin` | Site title, mainly for album mode. |
| `PHOTOFIN_LANDMARKS` | `true` | Set to `false` to turn off landmark matching. |
| `PHOTOFIN_LANDMARK_MIN_PHOTOS` | `3` | Photos needed before a landmark shows up. |
| `TZ` | `Etc/UTC` | Time zone for logs. |

### API keys

An API key with **all permissions** works for everything. For a view-only key, give it at least `asset.read`, `asset.view`, `album.read`, `person.read`, `memory.read`, `map.read` and `face.read` (better portraits). Add `person.update` and `person.merge` to name and merge people, and `album.update` to rename albums and change their covers.

## Album mode

Pick an album under **Settings → Album mode** (or set `PHOTOFIN_ALBUM_ID`) to run Photofin as a site for a single album, for example a "Family" album shared with relatives. Each person still signs in with their own Immich account, and the album must be shared with them in Immich.

In album mode:

- Home, Timeline, People, Places, Search, Memories and the map only show photos from that album.
- Photos outside the album return "not found", even if someone types the address.
- People are the named people who appear in the album. Naming and merging people is turned off.
- With `PHOTOFIN_SUBALBUM_PREFIX`, albums whose names start with the prefix are listed too, as long as every photo in them is also in the main album. The prefix is hidden: with the prefix `Family · `, the album "Family · Christmas 2023" shows as "Christmas 2023".

```yaml
    environment:
      IMMICH_URL: http://immich_server:2283
      PHOTOFIN_ALBUM_ID: 00000000-0000-0000-0000-000000000000
      PHOTOFIN_SUBALBUM_PREFIX: "Family · "
      PHOTOFIN_TITLE: Our Family Photos
```

## What Photofin can change

Photofin is read-only, with four exceptions:

- **Naming a person** (`PUT /people/{id}`).
- **Merging people** (`POST /people/{id}/merge`).
- **Renaming an album** (`PATCH /albums/{id}`, only the album name). Immich only allows this for the album's owner or an editor.
- **Setting an album's cover photo** (`PATCH /albums/{id}`, only the cover). Open a photo from the album and use the picture button in the viewer. Same rule: owner or editor, and the photo must be in that album.

Nothing else can be written, moved or deleted. The browser never talks to Immich directly. Every request goes through Photofin's server, which only forwards an allowlist of read requests. Your Immich token stays on the server; the browser only gets a session cookie.

## Data and credits

- **Landmarks** come from [Wikidata](https://www.wikidata.org) (CC0). Rebuild them with `python3 tools/build_landmarks.py landmarks.json`.
- **Map outlines** come from [Natural Earth](https://www.naturalearthdata.com) (public domain), via `world-atlas` and `us-atlas`. Rebuild with `tools/build_map.py`.
- **Screenshots** use a demo library of public-domain and CC0 photos from Wikimedia Commons. See [docs/demo-credits.md](docs/demo-credits.md).
- Photofin is not affiliated with Immich or Jellyfin.

## License

[GPL-3.0](LICENSE)
