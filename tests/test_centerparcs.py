import copy, sys, unittest
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scraper"))
from centerparcs import plan, verwerk

CONFIG = {"gezelschappen": [{"volwassenen": 2, "leeftijden_kinderen": [], "volgen": True},
                            {"volwassenen": 2, "leeftijden_kinderen": [8, 5], "volgen": False}],
          "dagen_vooruit": 60, "sla_periodes_over": [], "eigen_data": [],
          "parken": {"1": {"naam": "Een", "zoeknaam": "CP Een"}, "2": {"naam": "Twee", "zoeknaam": "CP Twee"}}}
D1, D2, D3 = (date(2027, 1, d) for d in (5, 6, 7))
KEY = "1|2027-02-08|4|2v"


def res(party="2v", **p):
    return [{"party": party, "arrival": "2027-02-08", "nights": 4, "prices": {k[1:]: v for k, v in p.items()}}]


class Verwerk(unittest.TestCase):
    def setUp(self):
        self.state, self.history = {}, {}

    def dag(self, dag, resultaten):
        verwerk(CONFIG, self.state, self.history, resultaten, dag)

    def test_alleen_wijzigingen(self):
        self.dag(D1, res(p1=500)); self.dag(D2, res(p1=500)); self.dag(D3, res(p1=450))
        self.assertEqual(self.history[KEY], [["2027-01-05", 500], ["2027-01-07", 450]])

    def test_twee_keer_op_een_dag(self):
        self.dag(D1, res(p1=500)); self.dag(D2, res(p1=450)); self.dag(D2, res(p1=500))
        self.assertEqual(self.history[KEY], [["2027-01-05", 500]])

    def test_uitverkocht_wordt_null_en_onbekend_wordt_overgeslagen(self):
        self.dag(D1, res(p1=500))
        self.assertEqual(list(self.history), [KEY])
        self.dag(D2, res(p1=500, p2=600)); self.dag(D3, res(p2=600))
        self.assertEqual(self.history[KEY][-1], ["2027-01-07", None])

    def test_foute_invoer_wijzigt_niets(self):
        self.dag(D1, res(p1=500, p2=600))
        voor = copy.deepcopy((self.state, self.history))
        dubbel = res(p1=500) * 2
        elders = [{"party": "2v", "arrival": "2027-02-09", "nights": 4, "prices": {"1": 500}}]
        for fout in (res(), res(p9=500), res(p1=5), res(p1="500"), res("3v", p1=500), dubbel, elders, []):
            with self.assertRaises(ValueError):
                self.dag(D2, fout)
            self.assertEqual((self.state, self.history), voor)

    def test_gezelschappen_staan_los_van_elkaar(self):
        self.dag(D1, res(p1=500)); self.dag(D2, res("2v-k5-k8", p1=700))
        self.assertEqual(self.history, {KEY: [["2027-01-05", 500]], KEY + "-k5-k8": [["2027-01-06", 700]]})
        self.assertEqual([p["party"] for p in plan(CONFIG, D1)["gezelschappen"]], ["2v"])

    def test_eigen_data(self):
        c = {**CONFIG, "eigen_data": [{"naam": "Verjaardag", "aankomst": "2027-01-15", "nachten": 3}]}
        z = plan(c, D1)["zoekopdrachten"][0]
        self.assertEqual((z["periode"], z["checkout_date"]), ("Verjaardag", "2027-01-18"))


if __name__ == "__main__":
    unittest.main()
