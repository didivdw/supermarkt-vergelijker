"""Aldi België: productcategorieën van aldi.be (openbare pagina's, toegestaan door robots.txt)."""
import html
import re

from common import get, num, parse_quantity, unit_price

BASE = "https://www.aldi.be"
SKIP = ("aldi-merken", "eindejaarsassortiment", "barbecue-en-zomer", "dierenvoeding")


def _txt(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def _find(cls_or_testid, tile):
    m = re.search(r'data-testid="' + cls_or_testid + r'"[^>]*>(.*?)</(?:span|p|h2|div)>', tile, re.S)
    return _txt(m.group(1)) if m else ""


def categories():
    page = get(BASE + "/producten.html").text
    links = sorted(set(re.findall(r'href="(https://www\.aldi\.be/producten/[a-z0-9-]+/[a-z0-9-]+\.html)"', page)))
    return [l for l in links if not any(s in l for s in SKIP)]


def parse_tiles(page, category):
    out = []
    for tile in page.split('class="product-tile"')[1:]:
        link = re.search(r'href="(https://www\.aldi\.be/product/[^"]+?-(\d+)\.html)"', tile)
        if not link:
            continue
        price_s = _find("tag-current-price-amount", tile)
        if not price_s:
            continue  # Aldi toont voor sommige (verse) producten geen prijs online
        name = _find("product-name", tile)
        brand = _find("brand-name", tile)
        sales_unit = _find("tag-sales-unit", tile)
        base = _find("tag-base-price", tile)  # bv. "per kg = 7.98"
        old = re.search(r'data-testid="tag-cross-price-label"[^>]*>\s*<span>([\d.,]+)</span>', tile)
        promo = _find("tag-promo-label", tile)
        dates = re.search(r'flag-on-image-flag"[^>]*><span>([^<]+)</span>', tile)
        img = re.search(r'src="(https://s7g10\.scene7\.com/[^"?]+)', tile)

        price = num(price_s)
        qty, unit = parse_quantity(sales_unit) if sales_unit else parse_quantity(name)
        ppu = unit_price(price, qty, unit)
        bm = re.search(r"per\s+(kg|l|liter)\s*=\s*([\d.,]+)", base.lower())
        if bm:
            unit = "l" if bm.group(1).startswith("l") else "kg"
            ppu = num(bm.group(2))
        promo_txt = promo
        old_price = num(old.group(1)) if old else None
        if old_price and old_price > price and not promo:
            promo_txt = f"-{round((1 - price / old_price) * 100)}%"
        if dates and promo_txt:
            promo_txt += " (" + dates.group(1).strip() + ")"
        out.append({
            "id": "aldi-" + link.group(2),
            "store": "aldi",
            "name": name,
            "brand": brand,
            "size": sales_unit,
            "price": price,
            "oldPrice": old_price,
            "promo": promo_txt or None,
            "unit": unit,
            "ppu": ppu,
            "category": category,
            "url": link.group(1),
            "image": img.group(1) + "?wid=240&fmt=webp-alpha" if img else None,
        })
    return out


def fetch(log=print):
    products = {}
    cats = categories()
    log(f"Aldi: {len(cats)} categorieën")
    for url in cats:
        cat = url.rsplit("/", 1)[-1].replace(".html", "").replace("-", " ").capitalize()
        try:
            for p in parse_tiles(get(url).text, cat):
                products.setdefault(p["id"], p)
        except Exception as e:  # één kapotte categorie mag de rest niet stoppen
            log(f"  ! {url}: {e}")
    log(f"Aldi: {len(products)} producten met prijs")
    return list(products.values())
