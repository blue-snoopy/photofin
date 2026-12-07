"""Photofin: a Jellyfin-style frontend for Immich.

The browser never talks to Immich directly. This small server keeps the
Immich session token server-side (in a sqlite session table) and proxies a
read-only allowlist of Immich API endpoints.
"""
import asyncio
import glob
import hashlib
import io
import json
import math
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import asynccontextmanager

import httpx
from PIL import Image
from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, StreamingResponse
from starlette.background import BackgroundTask

VERSION = "0.2.0"

DATA = os.environ.get("PHOTOFIN_DATA", "/config")
_base = os.environ.get("PHOTOFIN_URL_BASE", "").strip("/")
URL_BASE = f"/{_base}" if _base else ""
COOKIE = "photofin_session"

# Runtime settings. Each comes from its environment variable if that is set
# (and is then locked in the Settings page), else from the settings table,
# else the default. apply_settings() (re)assigns these module globals.
IMMICH_URL = IMMICH_PUBLIC_URL = ""
VERIFY_TLS = True
SESSION_DAYS = 30
STATIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

# ---------------------------------------------------------------- sessions

_db_lock = threading.Lock()


def db():
    os.makedirs(DATA, exist_ok=True)
    con = sqlite3.connect(os.path.join(DATA, "photofin.db"))
    con.row_factory = sqlite3.Row
    return con


def init_db():
    with _db_lock, db() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL, secret TEXT NOT NULL,
                user_id TEXT, name TEXT, email TEXT,
                created REAL NOT NULL, last_seen REAL NOT NULL)"""
        )
        cols = {row[1] for row in con.execute("PRAGMA table_info(sessions)")}
        if "is_admin" not in cols:
            con.execute("ALTER TABLE sessions ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0")
        con.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        con.execute("CREATE TABLE IF NOT EXISTS prefs (owner TEXT PRIMARY KEY, value TEXT NOT NULL)")


def purge_sessions():
    with _db_lock, db() as con:
        con.execute("DELETE FROM sessions WHERE last_seen < ?", (time.time() - SESSION_DAYS * 86400,))


def _hash(tok: str) -> str:
    return hashlib.sha256(tok.encode()).hexdigest()


def new_session(kind, secret, user):
    tok = secrets.token_urlsafe(32)
    now = time.time()
    with _db_lock, db() as con:
        con.execute(
            "INSERT INTO sessions (id, kind, secret, user_id, name, email, created, last_seen, is_admin)"
            " VALUES (?,?,?,?,?,?,?,?,?)",
            (_hash(tok), kind, secret, user.get("id"), user.get("name"), user.get("email"), now, now,
             1 if user.get("isAdmin") else 0),
        )
    return tok


def drop_all_sessions():
    with _db_lock, db() as con:
        con.execute("DELETE FROM sessions")


def get_session(request: Request):
    tok = request.cookies.get(COOKIE)
    if not tok:
        return None
    sid = _hash(tok)
    with _db_lock, db() as con:
        row = con.execute("SELECT * FROM sessions WHERE id=?", (sid,)).fetchone()
        if not row:
            return None
        if row["last_seen"] < time.time() - SESSION_DAYS * 86400:
            con.execute("DELETE FROM sessions WHERE id=?", (sid,))
            return None
        if time.time() - row["last_seen"] > 300:
            con.execute("UPDATE sessions SET last_seen=? WHERE id=?", (time.time(), sid))
        return dict(row)


def drop_session(sid):
    with _db_lock, db() as con:
        con.execute("DELETE FROM sessions WHERE id=?", (sid,))


def auth_headers(sess):
    if sess["kind"] == "apikey":
        return {"x-api-key": sess["secret"]}
    return {"Authorization": f"Bearer {sess['secret']}"}


# ---------------------------------------------------------------- settings
# key: (environment variable or None, type, default)
SETTINGS_SPEC = {
    "immich_url": ("IMMICH_URL", "url", ""),
    "immich_public_url": ("IMMICH_PUBLIC_URL", "url", ""),
    "verify_tls": ("IMMICH_VERIFY_TLS", "bool", True),
    "session_days": ("PHOTOFIN_SESSION_DAYS", "int", 30),
    "title": ("PHOTOFIN_TITLE", "str", ""),
    "album_id": ("PHOTOFIN_ALBUM_ID", "uuid", ""),
    "subalbum_prefix": ("PHOTOFIN_SUBALBUM_PREFIX", "str", ""),
    "hidden_tabs": (None, "tabs", []),
    "landmarks": ("PHOTOFIN_LANDMARKS", "bool", True),
    "landmark_min_photos": ("PHOTOFIN_LANDMARK_MIN_PHOTOS", "int", 3),
}
HIDEABLE_TABS = ("timeline", "journey", "albums", "people", "places", "favorites")
HIDDEN_TABS: list = []
LANDMARKS_ON = True
LM_MIN_PHOTOS = 3


class BadSetting(ValueError):
    pass


def _parse(key, kind, v):
    """Validate one setting value (from JSON or an env string). Raises BadSetting."""
    if kind == "bool":
        if isinstance(v, str):
            return v.strip().lower() not in ("0", "false", "no", "off", "")
        return bool(v)
    if kind == "int":
        try:
            n = int(v)
        except (TypeError, ValueError):
            raise BadSetting(f"{key}: must be a whole number")
        lo, hi = {"session_days": (1, 365), "landmark_min_photos": (1, 100)}[key]
        if not lo <= n <= hi:
            raise BadSetting(f"{key}: must be between {lo} and {hi}")
        return n
    if kind == "url":
        v = (v or "").strip().rstrip("/") if isinstance(v, str) else None
        if v is None or (v and not re.fullmatch(r"https?://[^\s/?#]+(/[^\s?#]*)?", v)):
            raise BadSetting(f"{key}: must start with http:// or https://")
        if v.endswith("/api"):
            v = v[:-4]
        return v
    if kind == "uuid":
        v = (v or "").strip().lower() if isinstance(v, str) else None
        if v is None or (v and not re.fullmatch(UUID, v)):
            raise BadSetting(f"{key}: not a valid album id")
        return v
    if kind == "str":
        if not isinstance(v, str):
            raise BadSetting(f"{key}: must be text")
        v = v if key == "subalbum_prefix" else v.strip()  # a prefix may end in a space
        if len(v) > 80:
            raise BadSetting(f"{key}: too long")
        return v
    if kind == "tabs":
        if not isinstance(v, list) or not all(isinstance(t, str) and t in HIDEABLE_TABS for t in v):
            raise BadSetting(f"{key}: unknown tab")
        return sorted(set(v))
    raise BadSetting(key)


def env_locked():
    """{setting key: env var name} for settings fixed by the environment."""
    out = {}
    for key, (env, kind, _d) in SETTINGS_SPEC.items():
        if env and os.environ.get(env, "").strip() != "":
            out[key] = env
    return out


def stored_settings():
    with _db_lock, db() as con:
        rows = con.execute("SELECT key, value FROM settings").fetchall()
    out = {}
    for row in rows:
        try:
            out[row["key"]] = json.loads(row["value"])
        except ValueError:
            pass
    return out


def effective_settings():
    stored, locked, out = stored_settings(), env_locked(), {}
    for key, (env, kind, default) in SETTINGS_SPEC.items():
        try:
            if key in locked:
                out[key] = _parse(key, kind, os.environ[env])
            elif key in stored:
                out[key] = _parse(key, kind, stored[key])
            else:
                out[key] = default
        except BadSetting as e:
            print(f"setting ignored: {e}", flush=True)
            out[key] = default
    return out


def save_settings(changes: dict):
    with _db_lock, db() as con:
        for key, v in changes.items():
            con.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (key, json.dumps(v)))


def apply_settings():
    """Load the effective settings into the module globals; drop caches that depend on them."""
    global IMMICH_URL, IMMICH_PUBLIC_URL, VERIFY_TLS, SESSION_DAYS, SITE_TITLE, ALBUM_ID, ALBUM_MODE, SUB_PREFIX
    global HIDDEN_TABS, LANDMARKS_ON, LM_MIN_PHOTOS
    st = effective_settings()
    old_tls = VERIFY_TLS
    IMMICH_URL = st["immich_url"]
    IMMICH_PUBLIC_URL = st["immich_public_url"] or IMMICH_URL
    VERIFY_TLS = st["verify_tls"]
    SESSION_DAYS = st["session_days"]
    SITE_TITLE = st["title"] or "Photofin"
    ALBUM_ID = st["album_id"]
    ALBUM_MODE = bool(ALBUM_ID)
    SUB_PREFIX = st["subalbum_prefix"]
    HIDDEN_TABS = st["hidden_tabs"]
    LANDMARKS_ON = st["landmarks"]
    LM_MIN_PHOTOS = st["landmark_min_photos"]
    _IDX.clear()
    _LM_CACHE.clear()
    return old_tls != VERIFY_TLS


def make_client():
    return httpx.AsyncClient(timeout=httpx.Timeout(30, read=120), verify=VERIFY_TLS, follow_redirects=False)


async def probe_immich(url, verify=True):
    """Check an Immich server answers. Returns its version string; raises BadSetting with a readable reason."""
    try:
        async with httpx.AsyncClient(timeout=10, verify=verify, follow_redirects=False) as c:
            ping = await c.get(f"{url}/api/server/ping")
            if ping.status_code != 200 or (ping.json() or {}).get("res") != "pong":
                raise BadSetting("That address answered, but it doesn't look like Immich.")
            ver = await c.get(f"{url}/api/server/version")
            v = ver.json() if ver.status_code == 200 else {}
            return ".".join(str(v.get(k, "?")) for k in ("major", "minor", "patch")) if v else "unknown"
    except BadSetting:
        raise
    except httpx.ConnectError:
        raise BadSetting("Can't connect to that address from the Photofin server.")
    except httpx.TimeoutException:
        raise BadSetting("Immich didn't answer in time.")
    except httpx.HTTPError as e:
        if "CERTIFICATE" in str(e).upper():
            raise BadSetting("The TLS certificate isn't trusted. Turn off certificate checking if it's self-signed.")
        raise BadSetting(f"Can't reach Immich: {e.__class__.__name__}")
    except ValueError:
        raise BadSetting("That address answered, but it doesn't look like Immich.")


# ---------------------------------------------------------------- read-only allowlist

UUID = r"[0-9a-fA-F-]{36}"
ALLOW_GET = [re.compile(p) for p in (
    r"albums",
    rf"albums/{UUID}",
    rf"albums/{UUID}/map-markers",
    rf"assets/{UUID}",
    rf"assets/{UUID}/thumbnail",
    rf"assets/{UUID}/video/playback",
    rf"assets/{UUID}/original",
    r"people",
    rf"people/{UUID}",
    rf"people/{UUID}/thumbnail",
    rf"people/{UUID}/statistics",
    r"memories",
    rf"memories/{UUID}",
    r"map/markers",
    r"search/(explore|places|cities|person|suggestions)",
    r"timeline/buckets?",
    r"users/me",
    rf"users/{UUID}/profile-image",
    r"server/(about|version|config|features)",
)]
# Search endpoints are POST in Immich but read-only.
ALLOW_POST = [re.compile(p) for p in (r"search/(smart|metadata|random|statistics)",)]

# ---------------------------------------------------------------- album mode
# PHOTOFIN_ALBUM_ID=<uuid> turns Photofin into a viewer for ONE album (e.g. a
# shared "Family" album): every list, search, timeline, map and memory is cut
# down to that album's assets, single assets outside it return 404, people are
# only the named people who appear in it, and the name/merge writes are off.

ALBUM_ID = ""          # set by apply_settings()
ALBUM_MODE = False
SITE_TITLE = "Photofin"
# Optional: albums named "<prefix>…" whose assets all lie inside the main album
# are shown too (prefix stripped), e.g. "Family · Christmas 2023".
SUB_PREFIX = ""
ALBUM_TTL = 600
_IDX: dict[str, tuple[float, dict]] = {}
_idx_locks: dict[str, asyncio.Lock] = {}


class AlbumUnavailable(Exception):
    pass


async def album_index(sess):
    """All assets of the album (with people + exif), cached per user for ALBUM_TTL."""
    key = _owner_key(sess)
    hit = _IDX.get(key)
    if hit and time.time() - hit[0] < ALBUM_TTL:
        return hit[1]
    async with _idx_locks.setdefault(key, asyncio.Lock()):
        hit = _IDX.get(key)
        if hit and time.time() - hit[0] < ALBUM_TTL:
            return hit[1]
        assets, page = [], 1
        while page:
            res = await client.post(f"{IMMICH_URL}/api/search/metadata", headers=auth_headers(sess),
                                    json={"albumIds": [ALBUM_ID], "size": 1000, "page": page,
                                          "withPeople": True, "withExif": True})
            if res.status_code == 401:
                raise AlbumUnavailable(401)
            if res.status_code != 200:
                raise AlbumUnavailable(res.status_code)
            d = res.json()["assets"]
            assets += d["items"]
            page = int(d["nextPage"]) if d.get("nextPage") else None
        ids = {a["id"] for a in assets} | {a["livePhotoVideoId"] for a in assets if a.get("livePhotoVideoId")}
        people: dict[str, dict] = {}
        for a in assets:
            for p in a.get("people") or []:
                if not p.get("name") or p.get("isHidden"):
                    continue
                e = people.setdefault(p["id"], {k: v for k, v in p.items() if k != "faces"} | {"count": 0})
                e["count"] += 1
        subs: dict[str, dict] = {}
        if SUB_PREFIX:
            res = await client.get(f"{IMMICH_URL}/api/albums", headers=auth_headers(sess))
            cands = [a for a in (res.json() if res.status_code == 200 else [])
                     if a.get("albumName", "").startswith(SUB_PREFIX) and a["id"] != ALBUM_ID]
            for al in cands:
                aids, pg = set(), 1
                while pg:
                    r2 = await client.post(f"{IMMICH_URL}/api/search/metadata", headers=auth_headers(sess),
                                           json={"albumIds": [al["id"]], "size": 1000, "page": pg})
                    if r2.status_code != 200:
                        aids = None
                        break
                    d2 = r2.json()["assets"]
                    aids |= {x["id"] for x in d2["items"]}
                    pg = int(d2["nextPage"]) if d2.get("nextPage") else None
                if aids and aids <= ids:  # only albums fully inside the main album
                    subs[al["id"]] = {"album": al, "ids": aids}
        idx = {"ids": ids, "assets": assets, "people": people, "subs": subs}
        _IDX[key] = (time.time(), idx)
        return idx


def _sub_view(al):
    if isinstance(al, dict) and al.get("albumName", "").startswith(SUB_PREFIX):
        al = {**al, "albumName": al["albumName"][len(SUB_PREFIX):].strip() or al["albumName"]}
    return al


def _people_list(idx):
    return sorted(idx["people"].values(), key=lambda p: (-p["count"], p["name"].lower()))


async def _upstream_json(sess, method, path, params=None, body=None):
    res = await client.request(method, f"{IMMICH_URL}/api/{path}", headers=auth_headers(sess),
                               params=params, json=body)
    if res.status_code == 401:
        raise AlbumUnavailable(401)
    return res.status_code, (res.json() if res.headers.get("content-type", "").startswith("application/json") else None)


async def album_gate(path, request, sess):
    """Album mode filter for a proxied call. Returns ('pass', params, body), or ('respond', Response)."""
    params = dict(request.query_params)
    idx = await album_index(sess)
    ids = idx["ids"]
    nf = ("respond", JSONResponse({"error": "not found"}, 404))

    m = re.fullmatch(rf"assets/({UUID})(/.*)?", path)
    if m:
        return ("pass", params, None) if m.group(1).lower() in ids else nf
    allowed = {ALBUM_ID} | set(idx["subs"])
    if path == "albums":
        aid = (params.get("assetId") or "").lower()
        if aid and aid not in ids:
            return ("respond", JSONResponse([]))
        code, al = await _upstream_json(sess, "GET", f"albums/{ALBUM_ID}", {"withoutAssets": "true"})
        subs = [_sub_view(x["album"]) for x in idx["subs"].values() if not aid or aid in x["ids"]]
        subs.sort(key=lambda a: a.get("startDate") or "", reverse=True)
        return ("respond", JSONResponse(([al] if code == 200 else []) + subs, 200))
    m = re.fullmatch(rf"albums/({UUID})(/map-markers)?", path)
    if m:
        aid = m.group(1).lower()
        if aid not in allowed:
            return nf
        if aid != ALBUM_ID and not m.group(2):
            code, al = await _upstream_json(sess, "GET", path, params)
            return ("respond", JSONResponse(_sub_view(al) if code == 200 else al, code))
        return ("pass", params, None)
    if path == "people":
        if params.get("closestPersonId"):
            return ("respond", JSONResponse({"error": "not available here"}, 403))
        lst = _people_list(idx)
        page = int(params.get("page") or 1)
        return ("respond", JSONResponse({"people": lst if page == 1 else [], "total": len(lst), "hidden": 0, "hasNextPage": False}))
    m = re.fullmatch(rf"people/({UUID})(/thumbnail|/statistics)?", path)
    if m:
        p = idx["people"].get(m.group(1).lower())
        if not p:
            return nf
        if m.group(2) == "/statistics":
            return ("respond", JSONResponse({"assets": p["count"]}))
        return ("pass", params, None)
    if path == "search/person":
        q = (params.get("name") or "").lower()
        return ("respond", JSONResponse([p for p in _people_list(idx) if q in p["name"].lower()]))
    if path == "search/cities":
        seen, out = set(), []
        for a in sorted(idx["assets"], key=lambda a: a.get("fileCreatedAt") or "", reverse=True):
            ex = a.get("exifInfo") or {}
            k = (ex.get("city"), ex.get("state"), ex.get("country"))
            if ex.get("city") and k not in seen:
                seen.add(k)
                out.append(a)
        return ("respond", JSONResponse(out))
    if path in ("memories", "map/markers", "search/explore") or re.fullmatch(rf"memories/{UUID}", path):
        code, data = await _upstream_json(sess, "GET", path, params)
        if code != 200 or data is None:
            return ("respond", JSONResponse(data or {"error": "upstream error"}, code))
        if path == "map/markers":
            data = [x for x in data if x.get("id") in ids]
        elif path == "search/explore":
            for grp in data:
                grp["items"] = [it for it in grp.get("items", []) if (it.get("data") or {}).get("id") in ids]
        else:
            mems = data if isinstance(data, list) else [data]
            for mem in mems:
                mem["assets"] = [a for a in mem.get("assets", []) if a.get("id") in ids]
            if isinstance(data, list):
                data = [mem for mem in mems if mem["assets"]]
            elif not data["assets"]:
                return nf
        return ("respond", JSONResponse(data))
    if path.startswith("timeline/"):
        if (params.get("albumId") or "").lower() not in allowed:
            params["albumId"] = ALBUM_ID
        return ("pass", params, None)
    if path.startswith("search/") and request.method == "POST":
        try:
            body = json.loads(await request.body() or b"{}")
        except ValueError:
            return ("respond", JSONResponse({"error": "bad request"}, 400))
        if not isinstance(body, dict):
            return ("respond", JSONResponse({"error": "bad request"}, 400))
        want = body.get("albumIds")
        if not (isinstance(want, list) and want and all(isinstance(x, str) and x.lower() in allowed for x in want)):
            body["albumIds"] = [ALBUM_ID]
        return ("pass", params, json.dumps(body).encode())
    if path == "users/me" or re.fullmatch(rf"users/{UUID}/profile-image", path) or path.startswith("server/"):
        return ("pass", params, None)
    return ("respond", JSONResponse({"error": "not available here"}, 403))


PASS_REQ = ("range", "if-none-match", "if-modified-since", "accept")
PASS_RESP = ("content-type", "content-encoding", "vary", "content-length", "content-range", "accept-ranges", "etag",
             "last-modified", "cache-control", "content-disposition")

# ---------------------------------------------------------------- login throttle

_fails: dict[str, list[float]] = {}


def throttled(ip):
    now = time.time()
    _fails[ip] = [t for t in _fails.get(ip, []) if now - t < 600]
    return len(_fails[ip]) >= 8


def note_fail(ip):
    _fails.setdefault(ip, []).append(time.time())


# ---------------------------------------------------------------- app

client: httpx.AsyncClient


SETUP_CODE = None  # one-time code for the first-run wizard, printed to the log


def new_setup_code():
    global SETUP_CODE
    raw = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
    SETUP_CODE = f"{raw[:4]}-{raw[4:]}"
    bar = "=" * 60
    print(f"\n{bar}\n  Photofin isn't set up yet. Open it in your browser and enter\n"
          f"  this setup code:  {SETUP_CODE}\n{bar}\n", flush=True)


@asynccontextmanager
async def lifespan(_app):
    global client
    init_db()
    apply_settings()
    purge_sessions()
    client = make_client()
    if not IMMICH_URL:
        new_setup_code()
    yield
    await client.aclose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
r = APIRouter(prefix=URL_BASE)


@app.middleware("http")
async def headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    return resp


def secure_cookie(request: Request):
    return request.url.scheme == "https"


@r.get("/healthz")
async def healthz():
    return {"ok": True, "version": VERSION}


async def refresh_admin(sess):
    """Re-check the Immich admin flag (it can change, and pre-0.2 sessions don't have it)."""
    try:
        me = await client.get(f"{IMMICH_URL}/api/users/me", headers=auth_headers(sess), timeout=5)
    except httpx.HTTPError:
        return
    if me.status_code != 200:
        return
    flag = 1 if me.json().get("isAdmin") else 0
    if flag != sess.get("is_admin"):
        sess["is_admin"] = flag
        with _db_lock, db() as con:
            con.execute("UPDATE sessions SET is_admin=? WHERE id=?", (flag, sess["id"]))


@r.get("/api/config")
async def config(request: Request):
    sess = get_session(request)
    if sess and IMMICH_URL:
        await refresh_admin(sess)
    return {
        "version": VERSION,
        "configured": bool(IMMICH_URL),
        "immichUrl": None if ALBUM_MODE else IMMICH_PUBLIC_URL,
        "albumMode": ALBUM_MODE,
        "title": SITE_TITLE,
        "hiddenTabs": HIDDEN_TABS,
        "landmarks": LANDMARKS_ON,
        "user": {"id": sess["user_id"], "name": sess["name"], "email": sess["email"], "kind": sess["kind"],
                 "isAdmin": bool(sess.get("is_admin"))} if sess else None,
        "prefs": load_prefs(sess) if sess else None,
    }


@r.post("/api/login")
async def login(request: Request):
    if not IMMICH_URL:
        return JSONResponse({"error": "Photofin isn't set up yet."}, 503)
    ip = request.client.host if request.client else "?"
    if throttled(ip):
        return JSONResponse({"error": "Too many failed attempts. Try again in a few minutes."}, 429)
    body = await request.json()
    try:
        if body.get("apiKey"):
            kind, secret = "apikey", body["apiKey"].strip()
            me = await client.get(f"{IMMICH_URL}/api/users/me", headers={"x-api-key": secret})
            if me.status_code == 403:  # key valid but without user.read
                probe = await client.get(f"{IMMICH_URL}/api/timeline/buckets", headers={"x-api-key": secret})
                if probe.status_code != 200:
                    note_fail(ip)
                    return JSONResponse({"error": "That API key was rejected by Immich."}, 401)
                user = {"name": "API key"}
            elif me.status_code != 200:
                note_fail(ip)
                return JSONResponse({"error": "That API key was rejected by Immich."}, 401)
            else:
                user = me.json()
        else:
            res = await client.post(f"{IMMICH_URL}/api/auth/login",
                                    json={"email": body.get("email", ""), "password": body.get("password", "")})
            if res.status_code not in (200, 201):
                note_fail(ip)
                return JSONResponse({"error": "Wrong email or password."}, 401)
            d = res.json()
            kind, secret = "bearer", d["accessToken"]
            user = {"id": d.get("userId"), "name": d.get("name"), "email": d.get("userEmail"), "isAdmin": d.get("isAdmin")}
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    tok = new_session(kind, secret, user)
    resp = JSONResponse({"ok": True, "user": {"name": user.get("name"), "email": user.get("email")}})
    resp.set_cookie(COOKIE, tok, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax",
                    secure=secure_cookie(request), path=URL_BASE or "/")
    return resp


@r.post("/api/logout")
async def logout(request: Request):
    sess = get_session(request)
    if sess:
        if sess["kind"] == "bearer":
            try:
                await client.post(f"{IMMICH_URL}/api/auth/logout", headers=auth_headers(sess))
            except httpx.HTTPError:
                pass
        drop_session(sess["id"])
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path=URL_BASE or "/")
    return resp


# ---------------------------------------------------------------- first-run setup
# Only while no Immich address is configured. Needs the code printed in the
# container log, so whoever reaches a fresh install first can't take it over.

def _code_ok(code):
    norm = lambda c: re.sub(r"[^A-Z0-9]", "", (c or "").upper())
    return bool(SETUP_CODE) and secrets.compare_digest(norm(code), norm(SETUP_CODE))


async def _setup_guard(request: Request):
    if IMMICH_URL:
        return None, JSONResponse({"error": "Photofin is already set up."}, 409)
    ip = request.client.host if request.client else "?"
    if throttled(ip):
        return None, JSONResponse({"error": "Too many failed attempts. Try again in a few minutes."}, 429)
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return None, JSONResponse({"error": "bad request"}, 400)
    if not _code_ok(body.get("code")):
        note_fail(ip)
        return None, JSONResponse({"error": "That setup code isn't right. It's printed in the Photofin container log."}, 403)
    try:
        url = _parse("immich_url", "url", body.get("url"))
    except BadSetting:
        return None, JSONResponse({"error": "Enter the Immich address, starting with http:// or https://"}, 400)
    if not url:
        return None, JSONResponse({"error": "Enter the Immich address."}, 400)
    return {**body, "url": url, "verifyTls": body.get("verifyTls", True) is not False}, None


@r.post("/api/setup/check")
async def setup_check(request: Request):
    body, err = await _setup_guard(request)
    if err:
        return err
    try:
        version = await probe_immich(body["url"], body["verifyTls"])
    except BadSetting as e:
        return JSONResponse({"error": str(e)}, 400)
    return {"ok": True, "version": version}


@r.post("/api/setup/finish")
async def setup_finish(request: Request):
    global client
    body, err = await _setup_guard(request)
    if err:
        return err
    try:
        await probe_immich(body["url"], body["verifyTls"])
        async with httpx.AsyncClient(timeout=30, verify=body["verifyTls"]) as c:
            res = await c.post(f"{body['url']}/api/auth/login",
                               json={"email": body.get("email", ""), "password": body.get("password", "")})
    except BadSetting as e:
        return JSONResponse({"error": str(e)}, 400)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res.status_code not in (200, 201):
        note_fail(request.client.host if request.client else "?")
        return JSONResponse({"error": "Wrong email or password."}, 401)
    d = res.json()
    if not d.get("isAdmin"):
        return JSONResponse({"error": "That account isn't an Immich admin. Sign in with an admin account to set up Photofin."}, 403)
    save_settings({"immich_url": body["url"], "verify_tls": body["verifyTls"]})
    tls_changed = apply_settings()
    if tls_changed:
        old, client = client, make_client()
        await old.aclose()
    global SETUP_CODE
    SETUP_CODE = None
    user = {"id": d.get("userId"), "name": d.get("name"), "email": d.get("userEmail"), "isAdmin": True}
    tok = new_session("bearer", d["accessToken"], user)
    resp = JSONResponse({"ok": True})
    resp.set_cookie(COOKIE, tok, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax",
                    secure=secure_cookie(request), path=URL_BASE or "/")
    return resp


# ---------------------------------------------------------------- settings (Immich admins only)

async def require_admin(request: Request):
    """The session, if it belongs to an Immich admin (checked live with Immich), else an error response."""
    sess = get_session(request)
    if not sess:
        return None, JSONResponse({"error": "not signed in"}, 401)
    try:
        me = await client.get(f"{IMMICH_URL}/api/users/me", headers=auth_headers(sess))
    except httpx.HTTPError as e:
        return None, JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if me.status_code == 401:
        drop_session(sess["id"])
        return None, JSONResponse({"error": "Immich session expired"}, 401)
    if me.status_code != 200 or not me.json().get("isAdmin"):
        return None, JSONResponse({"error": "Only Immich admins can change Photofin's settings."}, 403)
    return sess, None


async def _settings_payload():
    try:
        immich = await probe_immich(IMMICH_URL, VERIFY_TLS)
        status = {"ok": True, "version": immich}
    except BadSetting as e:
        status = {"ok": False, "error": str(e)}
    return {
        "values": effective_settings(),
        "locked": env_locked(),
        "defaults": {k: d for k, (_e, _t, d) in SETTINGS_SPEC.items()},
        "hideableTabs": HIDEABLE_TABS,
        "urlBase": URL_BASE,
        "version": VERSION,
        "immich": status,
    }


@r.get("/api/settings")
async def get_settings(request: Request):
    _sess, err = await require_admin(request)
    return err or await _settings_payload()


@r.put("/api/settings")
async def put_settings(request: Request):
    global client
    sess, err = await require_admin(request)
    if err:
        return err
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict) or not body:
        return JSONResponse({"error": "bad request"}, 400)
    locked, changes = env_locked(), {}
    try:
        for key, v in body.items():
            if key not in SETTINGS_SPEC:
                raise BadSetting(f"unknown setting {key}")
            if key in locked:
                raise BadSetting(f"{key} is set by {locked[key]} and can't be changed here")
            changes[key] = _parse(key, SETTINGS_SPEC[key][1], v)
    except BadSetting as e:
        return JSONResponse({"error": str(e)}, 400)
    if changes.get("immich_url") == "":
        return JSONResponse({"error": "The Immich address can't be empty."}, 400)
    old = effective_settings()
    url_changed = "immich_url" in changes and changes["immich_url"] != old["immich_url"]
    verify = changes.get("verify_tls", old["verify_tls"])
    try:
        if url_changed or ("verify_tls" in changes and changes["verify_tls"] != old["verify_tls"]):
            await probe_immich(changes.get("immich_url", old["immich_url"]), verify)
        if changes.get("album_id") and changes["album_id"] != old["album_id"] and not url_changed:
            res = await client.get(f"{IMMICH_URL}/api/albums/{changes['album_id']}", params={"withoutAssets": "true"},
                                   headers=auth_headers(sess))
            if res.status_code != 200:
                raise BadSetting("Your account can't open that album.")
    except BadSetting as e:
        return JSONResponse({"error": str(e)}, 400)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    save_settings(changes)
    if apply_settings():
        old_client, client = client, make_client()
        await old_client.aclose()
    out = await _settings_payload()
    if url_changed:
        # sign-ins belong to the old server
        drop_all_sessions()
        out["signedOut"] = True
    return out


@r.post("/api/settings/test")
async def test_settings(request: Request):
    _sess, err = await require_admin(request)
    if err:
        return err
    try:
        body = await request.json()
        url = _parse("immich_url", "url", body.get("url") or IMMICH_URL)
        version = await probe_immich(url, body.get("verifyTls", VERIFY_TLS) is not False)
    except (BadSetting, ValueError, AttributeError) as e:
        return JSONResponse({"error": str(e) or "bad request"}, 400)
    return {"ok": True, "version": version}


@r.get("/api/settings/albums")
async def settings_albums(request: Request):
    """Albums the admin can pick for album mode (not limited by album mode itself)."""
    sess, err = await require_admin(request)
    if err:
        return err
    out, seen = [], set()
    try:
        for params in ({}, {"shared": "true"}):
            res = await client.get(f"{IMMICH_URL}/api/albums", params=params, headers=auth_headers(sess))
            for al in res.json() if res.status_code == 200 else []:
                if al["id"] in seen:
                    continue
                seen.add(al["id"])
                out.append({"id": al["id"], "name": al.get("albumName", ""), "count": al.get("assetCount", 0),
                            "shared": bool(al.get("shared")), "cover": al.get("albumThumbnailAssetId")})
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    out.sort(key=lambda a: a["name"].lower())
    return out


# ---------------------------------------------------------------- per-person preferences

PREF_SPEC = {
    "startPage": lambda v: v if v in ("home", "timeline", "journey", "albums", "people", "places", "favorites") else None,
    "slideshowSeconds": lambda v: int(v) if isinstance(v, (int, float)) and 2 <= v <= 60 else None,
    "mapCities": lambda v: v if isinstance(v, bool) else None,
    "mapLandmarks": lambda v: v if isinstance(v, bool) else None,
    "placeSort": lambda v: v if isinstance(v, str) and re.fullmatch(r"[a-z-]{1,20}", v) else None,
    "albumSort": lambda v: v if isinstance(v, str) and re.fullmatch(r"[a-z-]{1,20}", v) else None,
    "viewerInfo": lambda v: v if isinstance(v, bool) else None,
}


def load_prefs(sess):
    with _db_lock, db() as con:
        row = con.execute("SELECT value FROM prefs WHERE owner=?", (_owner_key(sess),)).fetchone()
    try:
        return json.loads(row["value"]) if row else {}
    except ValueError:
        return {}


@r.get("/api/prefs")
async def get_prefs(request: Request):
    sess = get_session(request)
    return load_prefs(sess) if sess else JSONResponse({"error": "not signed in"}, 401)


@r.put("/api/prefs")
async def put_prefs(request: Request):
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return JSONResponse({"error": "bad request"}, 400)
    prefs = load_prefs(sess)
    for k, v in body.items():
        check = PREF_SPEC.get(k)
        if check is None:
            return JSONResponse({"error": f"unknown preference {k}"}, 400)
        if v is None:
            prefs.pop(k, None)
            continue
        ok = check(v)
        if ok is None:
            return JSONResponse({"error": f"bad value for {k}"}, 400)
        prefs[k] = ok
    with _db_lock, db() as con:
        con.execute("INSERT INTO prefs (owner, value) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET value=excluded.value",
                    (_owner_key(sess), json.dumps(prefs)))
    return prefs


@r.post("/api/people/{pid}/name")
async def name_person(pid: str, request: Request):
    """The one write Photofin allows: set a person's name (nothing else)."""
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    if ALBUM_MODE:
        return JSONResponse({"error": "not available here"}, 403)
    if not re.fullmatch(UUID, pid):
        return JSONResponse({"error": "bad person id"}, 400)
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad request"}, 400)
    name = body.get("name") if isinstance(body, dict) else None
    if not isinstance(name, str) or len(name.strip()) > 100:
        return JSONResponse({"error": "name must be text, up to 100 characters"}, 400)
    try:
        res = await client.put(f"{IMMICH_URL}/api/people/{pid}", headers=auth_headers(sess), json={"name": name.strip()})
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res.status_code == 401:
        drop_session(sess["id"])
        return JSONResponse({"error": "Immich session expired"}, 401)
    if res.status_code != 200:
        msg = res.json().get("message", res.text) if res.headers.get("content-type", "").startswith("application/json") else res.text
        return JSONResponse({"error": msg}, res.status_code)
    return res.json()


@r.post("/api/albums/{aid}/name")
async def name_album(aid: str, request: Request):
    """Rename an album (albumName only). Immich decides who may: owner or editor."""
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    if not re.fullmatch(UUID, aid):
        return JSONResponse({"error": "bad album id"}, 400)
    aid = aid.lower()
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad request"}, 400)
    name = body.get("name") if isinstance(body, dict) else None
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        return JSONResponse({"error": "name must be 1–100 characters"}, 400)
    name = name.strip()
    try:
        if ALBUM_MODE:
            idx = await album_index(sess)
            if aid != ALBUM_ID and aid not in idx["subs"]:
                return JSONResponse({"error": "not found"}, 404)
            if aid in idx["subs"] and not name.startswith(SUB_PREFIX):
                name = SUB_PREFIX + name  # keep it inside the family set
        res = await client.patch(f"{IMMICH_URL}/api/albums/{aid}", headers=auth_headers(sess), json={"albumName": name})
    except AlbumUnavailable:
        return JSONResponse({"error": "This album isn't available to your account."}, 403)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res.status_code == 401:
        drop_session(sess["id"])
        return JSONResponse({"error": "Immich session expired"}, 401)
    if res.status_code != 200:
        msg = res.json().get("message", res.text) if res.headers.get("content-type", "").startswith("application/json") else res.text
        if res.status_code == 403 or "album.update" in str(msg):
            msg = "Only the album's owner (or an editor) can rename it."
        return JSONResponse({"error": msg}, res.status_code)
    if ALBUM_MODE:
        _IDX.pop(_owner_key(sess), None)  # names are cached in the album index
        return _sub_view(res.json())
    return res.json()


@r.post("/api/albums/{aid}/cover")
async def album_cover(aid: str, request: Request):
    """Set an album's cover photo (albumThumbnailAssetId only). The photo must be in the album."""
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    if not re.fullmatch(UUID, aid):
        return JSONResponse({"error": "bad album id"}, 400)
    aid = aid.lower()
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad request"}, 400)
    asset = body.get("assetId") if isinstance(body, dict) else None
    if not isinstance(asset, str) or not re.fullmatch(UUID, asset):
        return JSONResponse({"error": "bad photo id"}, 400)
    asset = asset.lower()
    try:
        if ALBUM_MODE:
            idx = await album_index(sess)
            if aid != ALBUM_ID and aid not in idx["subs"]:
                return JSONResponse({"error": "not found"}, 404)
        # Immich accepts any asset here, so check membership ourselves.
        chk = await client.post(f"{IMMICH_URL}/api/search/metadata", headers=auth_headers(sess),
                                json={"albumIds": [aid], "id": asset, "size": 1})
        if chk.status_code == 401:
            drop_session(sess["id"])
            return JSONResponse({"error": "Immich session expired"}, 401)
        items = chk.json().get("assets", {}).get("items", []) if chk.status_code == 200 else []
        if not any(i.get("id") == asset for i in items):
            return JSONResponse({"error": "That photo isn't in this album."}, 400)
        res = await client.patch(f"{IMMICH_URL}/api/albums/{aid}", headers=auth_headers(sess),
                                 json={"albumThumbnailAssetId": asset})
    except AlbumUnavailable:
        return JSONResponse({"error": "This album isn't available to your account."}, 403)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res.status_code == 401:
        drop_session(sess["id"])
        return JSONResponse({"error": "Immich session expired"}, 401)
    if res.status_code != 200:
        msg = res.json().get("message", res.text) if res.headers.get("content-type", "").startswith("application/json") else res.text
        if res.status_code == 403 or "album.update" in str(msg):
            msg = "Only the album's owner (or an editor) can change its cover."
        return JSONResponse({"error": msg}, res.status_code)
    if ALBUM_MODE:
        _IDX.pop(_owner_key(sess), None)
    return {"ok": True, "albumThumbnailAssetId": res.json().get("albumThumbnailAssetId")}


# ---------------------------------------------------------------- landmarks
# Bundled landmark database (Wikidata, CC0; built by tools/build_landmarks.py).
# Each photo with GPS is matched to the nearest landmark whose radius covers it;
# resorts (Walt Disney World, Universal Orlando…) catch photos between their parks.

LANDMARKS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "landmarks.json")
_LM = None  # list of dicts
_LM_GRID: dict[tuple[int, int], list[int]] = {}
_LM_CACHE: dict[str, tuple[float, list]] = {}
LM_CELL = 0.1  # degrees


def _lm_load():
    global _LM
    if _LM is not None:
        return _LM
    try:
        raw = json.load(open(LANDMARKS_FILE))["landmarks"]
    except (OSError, ValueError, KeyError):
        _LM = []
        return _LM
    _LM = [{"i": i, "q": q, "name": n, "lat": la, "lon": lo, "r": r, "parent": p, "kind": k}
           for i, (q, n, la, lo, r, p, k) in enumerate(raw)]
    for lm in _LM:
        dlat = lm["r"] / 111000
        dlon = lm["r"] / (111000 * max(math.cos(math.radians(lm["lat"])), 0.05))
        for a in range(math.floor((lm["lat"] - dlat) / LM_CELL), math.floor((lm["lat"] + dlat) / LM_CELL) + 1):
            for b in range(math.floor((lm["lon"] - dlon) / LM_CELL), math.floor((lm["lon"] + dlon) / LM_CELL) + 1):
                _LM_GRID.setdefault((a, b), []).append(lm["i"])
    return _LM


def _dist_m(lat1, lon1, lat2, lon2):
    r = math.pi / 180
    d = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 12742000 * math.asin(math.sqrt(min(1.0, d)))


def lm_match(lat, lon):
    """Index of the landmark a photo at (lat, lon) belongs to, or None."""
    lms = _lm_load()
    best = best_resort = None
    for i in _LM_GRID.get((math.floor(lat / LM_CELL), math.floor(lon / LM_CELL)), ()):
        lm = lms[i]
        d = _dist_m(lat, lon, lm["lat"], lm["lon"])
        if d > lm["r"]:
            continue
        score = d / lm["r"]
        if lm["kind"] == "resort":
            if not best_resort or score < best_resort[0]:
                best_resort = (score, i)
        elif not best or score < best[0]:
            best = (score, i)
    return best[1] if best else best_resort[1] if best_resort else None


def lm_bbox(lm):
    dlat = lm["r"] / 111000
    dlon = lm["r"] / (111000 * max(math.cos(math.radians(lm["lat"])), 0.05))
    return f"{lm['lon'] - dlon:.5f},{lm['lat'] - dlat:.5f},{lm['lon'] + dlon:.5f},{lm['lat'] + dlat:.5f}"


def lm_tally(markers):
    """markers: [{id, lat, lon}] -> list of landmark dicts with photo counts (resorts include their parks)."""
    lms = _lm_load()
    count, cover = {}, {}
    for m in markers:
        if m.get("lat") is None or m.get("lon") is None:
            continue
        i = lm_match(m["lat"], m["lon"])
        if i is None:
            continue
        for j in (i, lms[i]["parent"]):
            if j is None or j < 0:
                continue
            count[j] = count.get(j, 0) + 1
            cover.setdefault(j, m["id"])
    out = []
    for i, n in count.items():
        if n < LM_MIN_PHOTOS:
            continue
        lm = lms[i]
        par = lms[lm["parent"]] if lm["parent"] >= 0 else None
        out.append({"q": lm["q"], "name": lm["name"], "kind": lm["kind"], "lat": lm["lat"], "lon": lm["lon"], "r": lm["r"],
                    "count": n, "cover": cover[i], "bbox": lm_bbox(lm),
                    "parent": {"q": par["q"], "name": par["name"]} if par and count.get(par["i"], 0) >= LM_MIN_PHOTOS else None})
    out.sort(key=lambda x: -x["count"])
    return out

async def user_landmarks(sess):
    if not LANDMARKS_ON:
        return []
    key = _owner_key(sess)
    hit = _LM_CACHE.get(key)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    r = await client.get(f"{IMMICH_URL}/api/map/markers", headers=auth_headers(sess))
    if r.status_code != 200:
        return None
    markers = r.json()
    if ALBUM_MODE:
        ids = (await album_index(sess))["ids"]
        markers = [m for m in markers if m.get("id") in ids]
    res = await asyncio.to_thread(lm_tally, markers)
    _LM_CACHE[key] = (time.time(), res)
    return res


@r.get("/api/landmarks")
async def landmarks(request: Request):
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    try:
        res = await user_landmarks(sess)
    except AlbumUnavailable:
        return JSONResponse({"error": "This album isn't available to your account."}, 403)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res is None:
        return JSONResponse({"error": "Immich refused the map data (map.read permission needed)"}, 403)
    return res


@r.get("/api/landmarks/{q}")
async def landmark(q: str, request: Request):
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    try:
        res = await user_landmarks(sess) or []
    except AlbumUnavailable:
        return JSONResponse({"error": "This album isn't available to your account."}, 403)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    lm = next((x for x in res if x["q"] == q), None)
    if not lm:
        return JSONResponse({"error": "no photos at that landmark"}, 404)
    return {**lm, "children": [x for x in res if (x["parent"] or {}).get("q") == q]}


# ---------------------------------------------------------------- HD portraits
# Immich's person thumbnail is a small face crop. Photofin builds a sharper
# 2:3 portrait instead: among the person's recent photos it picks the one where
# their face is biggest and crops it from that photo's preview. Cached on disk.

PORTRAIT_DIR = os.path.join(DATA, "portraits")
PORTRAIT_DAYS = 14
_portrait_locks: dict[str, asyncio.Lock] = {}
_portrait_sem = asyncio.Semaphore(3)


def _owner_key(sess):
    return _hash(sess["user_id"] or sess["secret"])[:16]


async def _best_face(sess, pid):
    hdr = auth_headers(sess)
    r = await client.post(f"{IMMICH_URL}/api/search/metadata", headers=hdr,
                          json={"personIds": [pid], "type": "IMAGE", "visibility": "timeline", "size": 30, "withExif": True}
                          | ({"albumIds": [ALBUM_ID]} if ALBUM_MODE else {}))
    if r.status_code != 200:
        return None
    assets = r.json()["assets"]["items"]

    async def faces(a):
        fr = await client.get(f"{IMMICH_URL}/api/faces", params={"id": a["id"]}, headers=hdr)
        if fr.status_code != 200:
            return None
        best = None
        for f in fr.json():
            if (f.get("person") or {}).get("id") != pid or not f.get("imageWidth"):
                continue
            w = (f["boundingBoxX2"] - f["boundingBoxX1"]) / f["imageWidth"]
            hgt = (f["boundingBoxY2"] - f["boundingBoxY1"]) / f["imageHeight"]
            if w <= 0 or hgt <= 0:
                continue
            # face size in real pixels of the original photo
            ow = (a.get("exifInfo") or {}).get("exifImageWidth") or a.get("width") or f["imageWidth"]
            oh = (a.get("exifInfo") or {}).get("exifImageHeight") or a.get("height") or f["imageHeight"]
            px = min(w * max(ow, oh), w * 4000)
            # skip faces cut off by the frame edge; they make bad portraits
            edge = min(f["boundingBoxX1"], f["boundingBoxY1"], f["imageWidth"] - f["boundingBoxX2"], f["imageHeight"] - f["boundingBoxY2"])
            score = px * (0.5 if edge < 2 else 1)
            if not best or score > best[0]:
                best = (score, a["id"], f)
        return best

    found = []
    for i in range(0, len(assets), 6):
        found += [x for x in await asyncio.gather(*(faces(a) for a in assets[i:i + 6])) if x]
    return max(found, key=lambda x: x[0]) if found else None


def _crop(img_bytes, f):
    im = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    W, H = im.size
    sx, sy = W / f["imageWidth"], H / f["imageHeight"]
    x1, x2 = f["boundingBoxX1"] * sx, f["boundingBoxX2"] * sx
    y1, y2 = f["boundingBoxY1"] * sy, f["boundingBoxY2"] * sy
    fh = max(y2 - y1, x2 - x1)
    ch = min(fh * 3.0, H)
    cw = ch * 2 / 3
    if cw > W:
        cw = W
        ch = cw * 3 / 2
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    left = min(max(cx - cw / 2, 0), W - cw)
    top = min(max(cy - ch * 0.42, 0), H - ch)
    out = im.crop((round(left), round(top), round(left + cw), round(top + ch)))
    out = out.resize((480, 720), Image.LANCZOS) if out.width > 480 else out
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=86, optimize=True)
    return buf.getvalue()


@r.get("/api/people/{pid}/portrait")
async def portrait(pid: str, request: Request):
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    if not re.fullmatch(UUID, pid):
        return Response(status_code=400)
    if ALBUM_MODE:
        try:
            if pid.lower() not in (await album_index(sess))["people"]:
                return Response(status_code=404)
        except (AlbumUnavailable, httpx.HTTPError):
            return Response(status_code=403)
    os.makedirs(PORTRAIT_DIR, exist_ok=True)
    path = os.path.join(PORTRAIT_DIR, f"{_owner_key(sess)}-{pid}.jpg")
    miss = path + ".none"
    headers = {"Cache-Control": "private, max-age=86400"}
    fresh = lambda p: os.path.exists(p) and time.time() - os.path.getmtime(p) < PORTRAIT_DAYS * 86400
    lock = _portrait_locks.setdefault(path, asyncio.Lock())
    async with lock:
        if not fresh(path) and not fresh(miss):
            async with _portrait_sem:
                try:
                    best = await _best_face(sess, pid)
                    ok = False
                    if best:
                        _, aid, f = best
                        pr = await client.get(f"{IMMICH_URL}/api/assets/{aid}/thumbnail", params={"size": "preview"}, headers=auth_headers(sess))
                        if pr.status_code == 200:
                            data = await asyncio.to_thread(_crop, pr.content, f)
                            with open(path + ".tmp", "wb") as fh:
                                fh.write(data)
                            os.replace(path + ".tmp", path)
                            ok = True
                    if not ok:
                        open(miss, "w").close()
                except (httpx.HTTPError, OSError, ValueError, KeyError) as e:
                    print(f"portrait {pid}: {e!r}", flush=True)
    if fresh(path):
        return FileResponse(path, media_type="image/jpeg", headers=headers)
    # no usable face found: fall back to Immich's own thumbnail
    return RedirectResponse(f"{URL_BASE}/api/immich/people/{pid}/thumbnail")


def drop_portraits(pid):
    for p in glob.glob(os.path.join(PORTRAIT_DIR, f"*-{pid}.jpg*")):
        try:
            os.remove(p)
        except OSError:
            pass


@r.post("/api/people/{pid}/merge")
async def merge_people(pid: str, request: Request):
    """Second allowed write: merge other people into this one (Immich keeps `pid`)."""
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    if ALBUM_MODE:
        return JSONResponse({"error": "not available here"}, 403)
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad request"}, 400)
    ids = body.get("ids") if isinstance(body, dict) else None
    if (not re.fullmatch(UUID, pid) or not isinstance(ids, list) or not 1 <= len(ids) <= 50
            or not all(isinstance(i, str) and re.fullmatch(UUID, i) for i in ids) or pid in ids):
        return JSONResponse({"error": "bad merge request"}, 400)
    try:
        res = await client.post(f"{IMMICH_URL}/api/people/{pid}/merge", headers=auth_headers(sess), json={"ids": ids})
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if res.status_code == 401:
        drop_session(sess["id"])
        return JSONResponse({"error": "Immich session expired"}, 401)
    if res.status_code not in (200, 201):
        msg = res.json().get("message", res.text) if res.headers.get("content-type", "").startswith("application/json") else res.text
        return JSONResponse({"error": msg}, res.status_code)
    drop_portraits(pid)
    return res.json()


@r.api_route("/api/immich/{path:path}", methods=["GET", "POST"])
async def proxy(path: str, request: Request):
    sess = get_session(request)
    if not sess:
        return JSONResponse({"error": "not signed in"}, 401)
    rules = ALLOW_GET if request.method == "GET" else ALLOW_POST
    if not any(p.fullmatch(path) for p in rules):
        return JSONResponse({"error": "not allowed (Photofin is read-only)"}, 403)
    params, content = request.query_params, None
    if ALBUM_MODE:
        try:
            gate = await album_gate(path, request, sess)
        except AlbumUnavailable as e:
            if e.args and e.args[0] == 401:
                drop_session(sess["id"])
                return JSONResponse({"error": "Immich session expired"}, 401)
            return JSONResponse({"error": "This album isn't available to your account."}, 403)
        except httpx.HTTPError as e:
            return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
        if gate[0] == "respond":
            return gate[1]
        params, content = gate[1], gate[2]
    hdrs = auth_headers(sess)
    for h in PASS_REQ:
        if h in request.headers:
            hdrs[h] = request.headers[h]
    if request.method == "POST":
        if content is None:
            content = await request.body()
        hdrs["content-type"] = "application/json"
    req = client.build_request(request.method, f"{IMMICH_URL}/api/{path}",
                               params=params, headers=hdrs, content=content)
    try:
        up = await client.send(req, stream=True)
    except httpx.HTTPError as e:
        return JSONResponse({"error": f"Can't reach Immich: {e.__class__.__name__}"}, 502)
    if up.status_code == 401:
        await up.aclose()
        drop_session(sess["id"])
        return JSONResponse({"error": "Immich session expired"}, 401)
    out = {h: up.headers[h] for h in PASS_RESP if h in up.headers}
    if path.endswith("/thumbnail") and up.status_code == 200:
        out["cache-control"] = "private, max-age=604800"
    return StreamingResponse(up.aiter_raw(), status_code=up.status_code, headers=out,
                             background=BackgroundTask(up.aclose))


# ---------------------------------------------------------------- static

def _static(name):
    return FileResponse(os.path.join(STATIC, name), headers={"Cache-Control": "no-cache"})


_INDEX_CACHE: dict = {}


def _asset_ver(name):
    try:
        with open(os.path.join(STATIC, name), "rb") as fh:
            return hashlib.sha256(fh.read()).hexdigest()[:10]
    except OSError:
        return VERSION


@r.get("/")
async def index():
    # Cache-bust app.js/style.css: proxies/CDNs (Cloudflare) may cache static files
    # despite no-cache, so every new build gets new URLs.
    key = tuple(os.path.getmtime(os.path.join(STATIC, n)) for n in ("index.html", "app.js", "style.css"))
    if _INDEX_CACHE.get("key") != key:
        html = open(os.path.join(STATIC, "index.html"), encoding="utf-8").read()
        for n in ("app.js", "style.css"):
            html = html.replace(f'"static/{n}"', f'"static/{n}?v={_asset_ver(n)}"')
        _INDEX_CACHE.update(key=key, html=html)
    return Response(_INDEX_CACHE["html"], media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})


@r.get("/static/{name}")
async def static(name: str):
    if not re.fullmatch(r"[\w.-]+", name) or not os.path.isfile(os.path.join(STATIC, name)):
        return Response(status_code=404)
    return _static(name)


app.include_router(r)

if URL_BASE:
    @app.get("/")
    async def root_redirect():
        return RedirectResponse(URL_BASE + "/")

    @app.get(URL_BASE)
    async def base_redirect():
        return RedirectResponse(URL_BASE + "/")
