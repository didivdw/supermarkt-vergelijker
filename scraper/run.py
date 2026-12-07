"""Nachtelijke update: haalt prijzen op en werkt docs/data/ bij.

Bestanden:
  products.json  huidige producten van alle winkels
  history.json   prijsgeschiedenis per product: {id: [[datum, prijs], ...]} (alleen wijzigingen)
  meta.json      tijdstip van update en aantallen per winkel
"""
import json
import sys
import traceback
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import aldi
import lidl

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
FETCHERS = {"aldi": aldi.fetch, "lidl": lidl.fetch}
HISTORY_DAYS = 400


def load(name, default):
    f = DATA / name
    return json.loads(f.read_text("utf-8")) if f.exists() else default


def save(name, obj):
    (DATA / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), "utf-8")


def main(stores):
    DATA.mkdir(parents=True, exist_ok=True)
    today = date.today().isoformat()
    old_products = load("products.json", [])
    history = load("history.json", {})
    meta = load("meta.json", {"stores": {}})

    by_store = {}
    for p in old_products:
        by_store.setdefault(p["store"], []).append(p)

    for store in stores:
        try:
            fresh = FETCHERS[store]()
        except Exception:
            traceback.print_exc()
            fresh = []
        info = meta["stores"].setdefault(store, {})
        if len(fresh) < 0.5 * len(by_store.get(store, [])) or not fresh:
            # Waarschijnlijk is de site veranderd of geblokkeerd: oude gegevens houden.
            print(f"{store}: te weinig resultaten ({len(fresh)}), oude gegevens blijven staan")
            info["error"] = f"Update van {today} mislukt; gegevens van {info.get('updated', '?')}"
            continue
        by_store[store] = fresh
        info.update({"updated": today, "count": len(fresh)})
        info.pop("error", None)

    products = [p for s in by_store.values() for p in s]
    for p in products:
        h = history.setdefault(p["id"], [])
        if not h or h[-1][1] != p["price"]:
            if h and h[-1][0] == today:
                h[-1][1] = p["price"]
            else:
                h.append([today, p["price"]])

    cutoff = (date.today() - timedelta(days=HISTORY_DAYS)).isoformat()
    for pid in list(history):
        h = history[pid]
        # behoud het laatste punt vóór de grens zodat de lijn klopt
        while len(h) > 1 and h[1][0] < cutoff:
            h.pop(0)
        if h[-1][0] < cutoff:
            del history[pid]

    meta["updated"] = datetime.now(timezone.utc).isoformat(timespec="minutes")
    save("products.json", products)
    save("history.json", history)
    save("meta.json", meta)
    print(f"Klaar: {len(products)} producten opgeslagen")


if __name__ == "__main__":
    main(sys.argv[1:] or list(FETCHERS))
