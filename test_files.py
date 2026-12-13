import unittest, tempfile
from pathlib import Path
from search_files import search

class SearchTests(unittest.TestCase):
    def test_attribution(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"info.txt"
            f.write_text("x "*600+"deployment Friday")
            self.assertIn("char900",search("Friday",[f])["evidence"][0]["source"])
            self.assertEqual(search("budget",[f])["evidence"],[])
    def test_no_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"empty.txt"
            f.write_text("")
            with self.assertRaises(ValueError):
                search("Friday",[f])
