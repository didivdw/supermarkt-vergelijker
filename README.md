# Supermarkt Vergelijker 🛒

Een gratis web-app voor je telefoon om supermarktprijzen in België te vergelijken.

- **Zoeken** in alle producten van Aldi en Lidl, met de **prijs per kg / liter / stuk** zodat je eerlijk vergelijkt
- **Boodschappenlijstje** met het **totaal per winkel** en de **slimste verdeling over twee winkels**
- **Promo's**: alle huidige aanbiedingen, gesorteerd op korting
- **Prijsgeschiedenis** per product en een overzicht van **prijsdalingen**; volg producten met ☆ en zie meteen wanneer ze goedkoper worden
- Werkt offline en kan op je beginscherm gezet worden als app

## Welke winkels?

| Winkel | Hoe |
|---|---|
| Aldi | automatisch, elke nacht (openbare productpagina's van aldi.be) |
| Lidl | automatisch, elke nacht (openbare productsitemap van lidl.be; online staat vooral het actuele en wekelijkse aanbod) |
| Colruyt, Delhaize, Carrefour, Albert Heijn | zelf invullen op je lijstje. Deze sites blokkeren automatische toegang of vragen een sleutel. De app probeert dat niet te omzeilen. |

De scraper leeft `robots.txt` na, wacht 1 seconde tussen verzoeken en draait één keer per nacht.

## Installeren (eenmalig, ±5 minuten)

1. Maak een **gratis GitHub-account** en een **nieuwe repository** (bv. `supermarkt-vergelijker`), en zet deze bestanden erin.
2. **Settings → Pages** → *Build and deployment*: Source = **Deploy from a branch**, Branch = **main**, map = **/docs** → *Save*.
3. **Settings → Actions → General** → *Workflow permissions*: kies **Read and write permissions** → *Save*.
4. Ga naar het tabblad **Actions** → **Prijzen bijwerken** → **Run workflow** om de eerste prijzen meteen op te halen (duurt ±15 minuten).
5. Open `https://<jouw-gebruikersnaam>.github.io/supermarkt-vergelijker/` op je telefoon.
   *iPhone:* Deel-knop → **Zet op beginscherm**. *Android:* menu ⋮ → **App installeren**.

Daarna worden de prijzen elke nacht vanzelf bijgewerkt.

## Center Parcs Prijsopvolger 🏕️

Via 🏕️ bovenaan de app (of `/centerparcs/`) volg je de prijzen van de vijf Belgische parken in de Vlaamse
schoolvakanties en feestweekends: huidige prijs, prijsverloop, laagste en hoogste prijs, en dezelfde periode in
verschillende jaren naast elkaar. De geschiedenis begint op 24 december 2026; oudere prijzen zijn er niet.

centerparcs.be blokkeert automatische toegang en de app omzeilt dat niet. De prijzen komen daarom van Booking.com
(goedkoopste cottage), opgehaald door Claude via de Booking.com-koppeling. Dat zit **niet** in de nachtelijke
GitHub-taak; zie [scraper/CENTERPARCS.md](scraper/CENTERPARCS.md) voor het bijwerken en voor je eigen data,
parken en gezelschap.

## Bestanden

```
docs/                  de app (GitHub Pages)
  index.html, app.js, style.css, sw.js, manifest.webmanifest
  data/products.json   huidige producten en prijzen
  data/history.json    prijsgeschiedenis (alleen wijzigingen)
  data/meta.json       laatste update per winkel
  centerparcs/         de Center Parcs Prijsopvolger (data in data/centerparcs/)
scraper/               Python-scripts die de prijzen ophalen
  run.py               start alles, werkt de data bij
  aldi.py, lidl.py     één bestand per winkel
.github/workflows/prijzen.yml   de nachtelijke taak
```

Zelf lokaal draaien: `pip install -r scraper/requirements.txt && python scraper/run.py`, daarna
`python -m http.server -d docs` en open http://localhost:8000.

Je lijstje, gevolgde producten en zelf ingevulde prijzen worden bewaard **op je toestel** (in de browser).
Met *Instellingen → Lijstje exporteren/importeren* zet je ze over naar een ander toestel.

**Let op:** prijzen kunnen per winkel verschillen en de websites kunnen veranderen. Controleer altijd in de winkel.
Gaat een update mis, dan blijven de vorige prijzen staan en zie je een melding in de instellingen.
