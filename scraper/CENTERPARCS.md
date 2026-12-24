# Center Parcs-prijzen bijwerken

Uit te voeren door Claude met de Booking.com-koppeling, bv. wekelijks.

1. `python scraper/centerparcs.py plan` toont de zoekopdrachten.
2. Voer elke zoekopdracht uit, voor elk gezelschap in het plan, met `accommodations_search_headless`: `destination`
   "Belgium", `hotel_names`, `number_of_adults` en (indien niet leeg) `children_ages` uit het plan, `currency` "EUR", `user_country_code` "be",
   `user_locale` "nl-be".
3. Schrijf `[{"party", "arrival", "nights", "prices": {"<id>": <price.book>}}]` naar een tijdelijk bestand.
   - Neem enkel resultaten op waarvan de `id` in het plan staat, en neem `price.book` exact over.
   - `hotel_names_no_availability` → lege `prices`. Bij elke andere fout: laat die periode volledig weg.
   - Vul nooit een prijs in die niet letterlijk in een resultaat stond.
4. `python scraper/centerparcs.py verwerk <bestand>`. Bij een foutmelding wordt er niets gewijzigd; forceer niets.
5. Commit enkel `docs/data/centerparcs/`.

## Aanpassen (`centerparcs_config.json`)

- `gezelschappen`: elk gezelschap heeft een eigen prijsreeks. Het eerste is de standaard in de app. Met `"volgen": false`
  stoppen de updates maar blijft de geschiedenis staan. Elk extra gevolgd gezelschap vraagt
  opnieuw één zoekopdracht per periode.
- Worden de kinderen een jaar ouder, voeg dan een nieuw gezelschap toe. De app vergelijkt jaren op het *aantal*
  volwassenen en kinderen, dus die vergelijking loopt gewoon door.
- `parken`: Booking.com-id met een naam en zoeknaam.
- `sla_periodes_over`: ids uit `periodes.py`, bv. `["hemelvaart-weekend"]`.
- `eigen_data`: bv. `[{"naam": "Verjaardag", "aankomst": "2027-06-11", "nachten": 3}]`. Gebruik elk jaar dezelfde naam
  om jaren te vergelijken. Weekend = vrijdag tot maandag, midweek = maandag tot vrijdag; rond een feestmaandag
  verschuift de wissel naar dinsdag.
