import unittest
from unittest.mock import patch
import tutor

class Evidence(unittest.TestCase):
    def answer(self,quote,answer):
        with patch('tutor.infer',return_value={'data':dict(answer=answer,quote=quote)}):
            return tutor.ask(['The model has 6 layers. The model uses 8 heads.'],'How many model layers?',[])['refs']

    def test_wrong_sentence(self):
        self.assertEqual(self.answer('The model has 6 layers.', '模型有8层。'),[])

    def test_invented_quote(self):
        self.assertEqual(self.answer('This model contains 8 layers.', '模型有8层。'),[])

    def test_correct(self):
        self.assertEqual(self.answer('The model has 6 layers.', '模型有6层。'),[dict(page=1,text='The model has 6 layers.')])

    def test_percent(self):
        self.assertEqual(self.answer('The model has 6 layers.', '占比6%。'),[])

    def test_label(self):
        self.assertTrue(self.answer('[1] The model has 6 layers.', '6'))
        self.assertEqual(self.answer('[2] The model has 6 layers.', '6'),[])
