"""Gedeelde hulpfuncties: beleefd ophalen en eenheden/hoeveelheden herkennen."""
import re
import time
import urllib.robotparser
from urllib.parse import urlparse

import requests

USER_AGENT = "Mozilla/5.0 (compatible; supermarkt-vergelijker/1.0; persoonlijk prijsoverzicht)"
DELAY_SECONDS = 1.0  # pauze tussen verzoeken, om de sites niet te belasten

_session = requests.Session()
_session.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "nl-BE,nl;q=0.9"})
_robots = {}
_last_request = 0.0


def allowed(url):
    """Respecteer robots.txt van elke site."""
    host = urlparse(url).scheme + "://" + urlparse(url).netloc
    if host not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            r = _session.get(host + "/robots.txt", timeout=20)
            rp.parse(r.text.splitlines() if r.ok else [])
        except requests.RequestException:
            rp.parse([])
        _robots[host] = rp
    return _robots[host].can_fetch(USER_AGENT, url)


def get(url, retries=3):
    global _last_request
    if not allowed(url):
        raise PermissionError(f"robots.txt staat niet toe: {url}")
    for attempt in range(retries):
        wait = DELAY_SECONDS - (time.time() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.time()
        try:
            r = _session.get(url, timeout=30)
            if r.status_code == 200:
                return r
            if r.status_code in (403, 404, 410):
                r.raise_for_status()
        except requests.RequestException:
            if attempt == retries - 1:
                raise
        time.sleep(2 ** attempt * 3)
    raise RuntimeError(f"Ophalen mislukt: {url}")


def num(s):
    return float(s.replace(",", "."))


# --- Hoeveelheden herkennen ------------------------------------------------
_UNITS = {
    "kg": ("kg", 1.0), "g": ("kg", 0.001), "gr": ("kg", 0.001), "mg": ("kg", 0.000001),
    "l": ("l", 1.0), "liter": ("l", 1.0), "cl": ("l", 0.01), "ml": ("l", 0.001), "dl": ("l", 0.1),
    "st": ("st", 1.0), "stuk": ("st", 1.0), "stuks": ("st", 1.0), "stk": ("st", 1.0),
    "rollen": ("st", 1.0), "rol": ("st", 1.0), "tabs": ("st", 1.0), "capsules": ("st", 1.0),
    "pads": ("st", 1.0), "zakjes": ("st", 1.0), "wasbeurten": ("st", 1.0), "eieren": ("st", 1.0),
}
_NUM = r"(\d+(?:[.,]\d+)?)"
_UNIT_RE = r"(kg|gr|g|mg|liter|l|cl|ml|dl|stuks|stuk|stk|st|rollen|rol|tabs|capsules|pads|zakjes|wasbeurten|eieren)\b"


def parse_quantity(text):
    """'2 x 300 g' -> (0.6, 'kg'); '1,5 l' -> (1.5, 'l'); 'per kg' -> (1, 'kg').
    Geeft (hoeveelheid, eenheid) of (None, None)."""
    if not text:
        return None, None
    t = text.lower().replace(" ", " ")
    m = re.search(_NUM + r"\s*[x×]\s*" + _NUM + r"\s*" + _UNIT_RE, t)
    if m:
        unit, factor = _UNITS[m.group(3)]
        return round(num(m.group(1)) * num(m.group(2)) * factor, 6), unit
    m = re.search(r"per\s+" + _UNIT_RE, t)
    if m:
        unit, factor = _UNITS[m.group(1)]
        return round(factor, 6) if unit != "st" else 1.0, unit
    m = re.search(_NUM + r"\s*" + _UNIT_RE, t)
    if m:
        unit, factor = _UNITS[m.group(2)]
        return round(num(m.group(1)) * factor, 6), unit
    return None, None


def unit_price(price, qty, unit):
    if price is None or not qty:
        return None
    return round(price / qty, 2)
