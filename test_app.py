from app import *
import unittest
class Tests(unittest.TestCase):
 def test_retrieval(self): self.assertEqual(Retriever().retrieve('SSD wear')[0]['source'],'storage')
 def test_abstain(self): self.assertEqual(Retriever().answer('zzzz')['sources'],[])
 def test_citation(self): self.assertEqual(Retriever().answer('GPU')['sources'][0]['source'],'thermal')
 def test_benchmark(self): self.assertEqual(benchmark()['top1_accuracy'],1)
