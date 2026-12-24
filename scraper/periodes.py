"""Vlaamse schoolvakanties en feestweekends, elk jaar automatisch berekend.

Omdat elke periode elk jaar dezelfde id houdt, kan de app bv. krokus 2027 met krokus 2028 vergelijken.
"""
from datetime import date, timedelta

LABELS = {
    "krokus-midweek": "Krokusvakantie, midweek",
    "krokus-weekend": "Krokusvakantie, weekend",
    "paas1-midweek": "Paasvakantie week 1, midweek",
    "paas2-midweek": "Paasvakantie week 2, midweek",
    "hemelvaart-weekend": "Hemelvaart, weekend",
    "pinksteren-weekend": "Pinksteren, lang weekend",
    "zomer-begin-juli": "Zomer begin juli, week",
    "zomer-eind-juli": "Zomer eind juli, week",
    "zomer-half-augustus": "Zomer half augustus, week",
    "herfst-midweek": "Herfstvakantie, midweek",
    "herfst-weekend": "Herfstvakantie, weekend",
    "kerst1-midweek": "Kerstvakantie week 1, midweek",
    "kerst2-midweek": "Kerstvakantie week 2, midweek",
}


def pasen(y):
    """Paaszondag (gregoriaanse kalender, algoritme van Meeus/Jones/Butcher)."""
    a, b, c = y % 19, y // 100, y % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(y, month, day + 1)


def _maandag_vanaf(d):
    return d + timedelta(days=-d.weekday() % 7)


def _vakantieweek(feestdag):
    """Maandag van de week met de feestdag; valt die in het weekend, zie de aanroepers."""
    return feestdag - timedelta(days=feestdag.weekday())


def periodes(y):
    """[(id, aankomst, nachten)] voor kalenderjaar y (kerst: het jaar waarin de vakantie begint)."""
    p = pasen(y)
    dag = lambda d, n: d + timedelta(days=n)
    # Op paasmaandag is er geen wissel: die midweek loopt van dinsdag tot vrijdag.
    midweek = lambda d: (dag(d, 1), 3) if d == dag(p, 1) else (d, 4)
    krokus = dag(p, -48)
    if p.month == 3:
        paas = dag(p, 1)
    elif p > date(y, 4, 15):
        paas = dag(p, -13)
    else:
        paas = _maandag_vanaf(date(y, 4, 1))
    zomer = _maandag_vanaf(date(y, 7, 1))
    nov1 = date(y, 11, 1)
    herfst = dag(nov1, 1) if nov1.weekday() == 6 else _vakantieweek(nov1)
    kerstdag = date(y, 12, 25)
    kerst = _maandag_vanaf(kerstdag) if kerstdag.weekday() >= 5 else _vakantieweek(kerstdag)
    return [
        ("krokus-midweek", krokus, 4),
        ("krokus-weekend", dag(krokus, 4), 3),
        ("paas1-midweek", *midweek(paas)),
        ("paas2-midweek", *midweek(dag(paas, 7))),
        ("hemelvaart-weekend", dag(p, 40), 3),
        ("pinksteren-weekend", dag(p, 47), 4),
        ("zomer-begin-juli", zomer, 7),
        ("zomer-eind-juli", dag(zomer, 21), 7),
        ("zomer-half-augustus", dag(zomer, 42), 7),
        ("herfst-midweek", herfst, 4),
        ("herfst-weekend", dag(herfst, 4), 3),
        ("kerst1-midweek", kerst, 4),
        ("kerst2-midweek", dag(kerst, 7), 4),
    ]


def komende(vandaag, dagen):
    """Periodes met aankomst na vandaag en binnen het aantal dagen: [(id, jaar, aankomst, nachten)]."""
    grens = vandaag + timedelta(days=dagen)
    return [(pid, y, a, n) for y in range(vandaag.year - 1, grens.year + 1)
            for pid, a, n in periodes(y) if vandaag < a <= grens]
