import sys, unittest
from datetime import date, timedelta
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scraper"))
from periodes import LABELS, komende, pasen, periodes


class Periodes(unittest.TestCase):
    def test_pasen(self):
        self.assertEqual([pasen(y) for y in (2025, 2026, 2027, 2028)],
                         [date(2025, 4, 20), date(2026, 4, 5), date(2027, 3, 28), date(2028, 4, 16)])

    def test_vlaamse_vakanties(self):
        p26 = {i: a for i, a, _ in periodes(2026)}
        p27 = {i: a for i, a, _ in periodes(2027)}
        self.assertEqual(p26["krokus-midweek"], date(2026, 2, 16))
        self.assertEqual(p26["paas1-midweek"], date(2026, 4, 7))
        self.assertEqual(p26["herfst-midweek"], date(2026, 11, 2))
        self.assertEqual(p26["kerst1-midweek"], date(2026, 12, 21))
        self.assertEqual(p27["krokus-midweek"], date(2027, 2, 8))
        self.assertEqual(p27["paas1-midweek"], date(2027, 3, 30))
        self.assertEqual(p27["herfst-midweek"], date(2027, 11, 1))
        self.assertEqual(p27["kerst1-midweek"], date(2027, 12, 27))

    def test_wisseldagen(self):
        for y in range(2025, 2045):
            for pid, a, n in periodes(y):
                self.assertIn(pid, LABELS)
                self.assertNotEqual(a, pasen(y) + timedelta(days=1))
                vertrek = a + timedelta(days=n)
                if "weekend" in pid:
                    self.assertEqual(a.weekday(), 4, (pid, a))
                elif "midweek" in pid:
                    self.assertEqual(vertrek.weekday(), 4, (pid, a))
                else:
                    self.assertEqual((a.weekday(), n), (0, 7), (pid, a))

    def test_feestmaandagen(self):
        p27 = {i: (a, n) for i, a, n in periodes(2027)}
        self.assertEqual(p27["paas1-midweek"], (date(2027, 3, 30), 3))
        self.assertEqual(p27["paas2-midweek"], (date(2027, 4, 5), 4))
        self.assertEqual(p27["pinksteren-weekend"], (date(2027, 5, 14), 4))

    def test_komende_neemt_kerst_vorig_jaar_mee(self):
        ids = [(i, y) for i, y, _, _ in komende(date(2028, 1, 1), 30)]
        self.assertEqual(ids, [("kerst2-midweek", 2027)])


if __name__ == "__main__":
    unittest.main()
