"""Lidl België: voedingsproducten uit de openbare productsitemap en productpagina's.

De zoek-API van Lidl wordt bewust niet gebruikt: robots.txt verbiedt die."""
import gzip
import html
import json
import re

from common import get, parse_quantity, unit_price

SITEMAP = "https://www.lidl.be/p/export/BE/nl/product_sitemap.xml.gz"
# Voedings- en huishoudproducten hebben een artikelnummer van 8 cijfers (p1xxxxxxx);
# non-food (tuin, kleding, ...) heeft er 9.
FOOD_URL = re.compile(r"<loc>(https://www\.lidl\.be/p/nl-BE/[^<]+/p(\d{8}))</loc>")


def _resolve(data, i, memo=None, stack=None):
    """Pakt de Nuxt-'devalue'-payload uit (waarden verwijzen naar indexen).
    Met memo: elk gedeeld object wordt maar één keer uitgepakt."""
    memo = {} if memo is None else memo
    stack = set() if stack is None else stack
    if i in memo:
        return memo[i]
    if i in stack or i < 0 or i >= len(data):
        return None
    stack.add(i)
    v = data[i]
    ref = lambda x: _resolve(data, x, memo, stack) if type(x) is int else x
    if isinstance(v, dict):
        out = {k: ref(x) for k, x in v.items()}
    elif isinstance(v, list):
        if v and isinstance(v[0], str) and v[0] in ("Reactive", "ShallowReactive", "Ref", "ShallowRef"):
            out = ref(v[1])
        else:
            out = [ref(x) for x in v]
    else:
        out = v
    stack.discard(i)
    memo[i] = out
    return out


def parse_product(page, url, code):
    m = re.search(r'id="__NUXT_DATA__"[^>]*>(.*?)</script>', page, re.S)
    if not m:
        return None
    data = json.loads(m.group(1))
    prod = price = None
    memo = {}
    for i, v in enumerate(data):
        if isinstance(v, dict) and "keyfacts" in v and "price" in v and prod is None:
            prod = _resolve(data, i, memo)
        if isinstance(v, dict) and "oldPrice" in v and "price" in v and price is None:
            price = _resolve(data, i, memo)
    if not prod or not price or not price.get("price"):
        return None
    kf = prod.get("keyfacts") or {}
    name = html.unescape(kf.get("fullTitle") or kf.get("title") or "")
    brand = ((prod.get("brand") or {}).get("name") or "") if isinstance(prod.get("brand"), dict) else ""
    base_text = ((price.get("basePrice") or {}).get("text") or "") if isinstance(price.get("basePrice"), dict) else ""
    packaging = ((price.get("packaging") or {}).get("text") or "") if isinstance(price.get("packaging"), dict) else ""
    desc = re.sub(r"<[^>]+>", " ", html.unescape(kf.get("description") or ""))
    size = packaging or base_text
    qty, unit = parse_quantity(size)
    if not qty:
        qty, unit = parse_quantity(name)
    if not qty:
        qty, unit = parse_quantity(desc)
        size = size or (f"{qty:g} {unit}" if qty else "")
    p = price["price"]
    ppu = unit_price(p, qty, unit)
    explicit = re.search(r"(\d+(?:,\d+)?)\s*EUR/(kg|l)\b", size, re.I)
    if explicit:
        ppu, unit = float(explicit.group(1).replace(",", ".")), explicit.group(2).lower()
    old = price.get("oldPrice") or None
    disc = price.get("discount") or {}
    promo = None
    if old and old > p:
        promo = f"-{round((1 - p / old) * 100)}%"
    if isinstance(disc, dict) and disc.get("discountText"):
        promo = disc["discountText"]
    badges = ((prod.get("stockAvailability") or {}).get("badgeInfo") or {}).get("badges") or []
    note = " ".join(b.get("text", "").strip() for b in badges if isinstance(b, dict)).strip()
    if promo and note:
        promo += f" ({note})"
    cat = (kf.get("wonCategoryPrimary") or "").split("/")[-1]
    imgs = prod.get("image") or ""
    if not (isinstance(imgs, str) and imgs):
        ld = re.search(r'"@type":"Product".*?"image":\["([^"]+)"', page)
        imgs = ld.group(1).replace("w:1278/h:959", "w:320/h:240") if ld else ""
    return {
        "id": "lidl-" + code,
        "store": "lidl",
        "name": name,
        "brand": brand.title() if brand else "",
        "size": size,
        "price": p,
        "oldPrice": old,
        "promo": promo,
        "unit": unit,
        "ppu": ppu,
        "category": cat,
        "url": url,
        "image": imgs if isinstance(imgs, str) and imgs else None,
    }


def fetch(log=print):
    xml = gzip.decompress(get(SITEMAP).content).decode("utf-8")
    urls = sorted(set(FOOD_URL.findall(xml)))
    log(f"Lidl: {len(urls)} voedingsproducten in sitemap")
    out = []
    for n, (url, code) in enumerate(urls, 1):
        try:
            p = parse_product(get(url).text, url, code)
            if p:
                out.append(p)
        except Exception as e:
            log(f"  ! {url}: {e}")
        if n % 100 == 0:
            log(f"  {n}/{len(urls)}")
    log(f"Lidl: {len(out)} producten met prijs")
    return out
