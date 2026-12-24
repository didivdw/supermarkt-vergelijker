"""Center Parcs-prijzen bijhouden in docs/data/centerparcs/ (zie CENTERPARCS.md).

  python scraper/centerparcs.py plan                toont welke zoekopdrachten er nodig zijn (JSON)
  python scraper/centerparcs.py verwerk FILE.json   verwerkt de gevonden prijzen

FILE.json: [{"arrival": "2027-02-08", "nights": 4, "prices": {"305917": 806.48, ...}}, ...]
Een lege "prices" betekent: gezocht, maar niets te boek. Niet-gezochte periodes laat je weg.

  stays.json    elk gevolgd verblijf (park + periode) met de huidige laagste prijs
  history.json  {"<verblijf>": [[datum, prijs of null], ...]} (alleen wijzigingen, null = niet te boek).
                Wordt nooit opgekuist: zo kan je jaren met elkaar vergelijken.
"""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from periodes import LABELS, komende

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data" / "centerparcs"
CONFIG = ROOT / "scraper" / "centerparcs_config.json"


def load(path, default):
    return json.loads(path.read_text("utf-8")) if path.exists() else default


def zoekopdrachten(config, vandaag):
    """Vaste periodes + eigen data uit de config: {(aankomst, nachten): (periode, jaar)}."""
    lijst = {(a.isoformat(), n): (pid, y) for pid, y, a, n in komende(vandaag, config["dagen_vooruit"])
             if pid not in config["sla_periodes_over"]}
    for e in config["eigen_data"]:
        if e["aankomst"] > vandaag.isoformat():
            lijst.setdefault((e["aankomst"], e["nachten"]), (e["naam"], int(e["aankomst"][:4])))
    return dict(sorted(lijst.items()))


def plan(config, vandaag):
    return {"hotel_names": [p["zoeknaam"] for p in config["parken"].values()],
            "number_of_adults": config["volwassenen"], "children_ages": config["leeftijden_kinderen"],
            "ids": {i: p["naam"] for i, p in config["parken"].items()},
            "zoekopdrachten": [{"checkin_date": a, "checkout_date": (date.fromisoformat(a) + timedelta(days=n)).isoformat(),
                                "nights": n, "periode": LABELS.get(pid, pid)}
                               for (a, n), (pid, _) in zoekopdrachten(config, vandaag).items()]}


def controleer(config, resultaten, vandaag):
    """Stopt bij invoer die niet kan kloppen, vóór er iets bewaard wordt."""
    toegelaten, gezien = zoekopdrachten(config, vandaag), set()
    for r in resultaten:
        sleutel = (r["arrival"], r["nights"])
        if sleutel not in toegelaten:
            raise ValueError(f"{sleutel} staat niet in het plan")
        if sleutel in gezien:
            raise ValueError(f"{sleutel} komt twee keer voor")
        gezien.add(sleutel)
        for park, prijs in r["prices"].items():
            if park not in config["parken"]:
                raise ValueError(f"onbekend park-id {park}")
            if type(prijs) not in (int, float) or not 20 <= prijs / r["nights"] <= 3000:
                raise ValueError(f"onwaarschijnlijke prijs {prijs!r} voor {park} op {r['arrival']}")


def verwerk(config, state, history, resultaten, vandaag):
    controleer(config, resultaten, vandaag)
    iso = vandaag.isoformat()
    gezelschap = f"{config['volwassenen']}v" + "".join(f"-k{a}" for a in sorted(config["leeftijden_kinderen"]))
    opdrachten = zoekopdrachten(config, vandaag)
    stays = {s["id"]: s for s in state.get("stays", [])}
    nieuw = {}
    for r in resultaten:
        pid, jaar = opdrachten[r["arrival"], r["nights"]]
        for park in config["parken"]:
            sid = f"{park}|{r['arrival']}|{r['nights']}|{gezelschap}"
            prijs = r["prices"].get(park)
            if prijs is None and sid not in stays:
                continue  # nog nooit te boek geweest
            nieuw[sid] = {"id": sid, "park": park, "period": pid, "year": jaar, "arrival": r["arrival"],
                          "nights": r["nights"], "party": gezelschap, "price": prijs, "checked": iso}
    had = [i for i in nieuw if stays.get(i, {}).get("price") is not None]
    if not any(s["price"] for s in nieuw.values()) or sum(nieuw[i]["price"] is not None for i in had) < 0.5 * len(had):
        raise ValueError("te weinig prijzen in vergelijking met de vorige keer; er is niets gewijzigd")
    for sid, s in nieuw.items():
        stays[sid] = s
        h = history.setdefault(sid, [])
        if h and h[-1][0] == iso:
            h.pop()
        if not h or h[-1][1] != s["price"]:
            h.append([iso, s["price"]])
    state.update({
        "stays": sorted(stays.values(), key=lambda s: (s["arrival"], s["nights"], s["park"])),
        "parks": {**state.get("parks", {}), **{i: p["naam"] for i, p in config["parken"].items()}},
        "periods": LABELS,
        "party": {"adults": config["volwassenen"], "children": config["leeftijden_kinderen"]},
        "updated": datetime.now(timezone.utc).isoformat(timespec="minutes"),
    })


def main(args):
    config, vandaag = load(CONFIG, None), date.today()
    if args == ["plan"]:
        print(json.dumps(plan(config, vandaag), ensure_ascii=False, indent=1))
    elif len(args) == 2 and args[0] == "verwerk":
        state, history = load(DATA / "stays.json", {}), load(DATA / "history.json", {})
        verwerk(config, state, history, json.loads(Path(args[1]).read_text("utf-8")), vandaag)
        DATA.mkdir(parents=True, exist_ok=True)
        for naam, obj in (("stays.json", state), ("history.json", history)):
            (DATA / naam).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"Klaar: {len(state['stays'])} verblijven")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
