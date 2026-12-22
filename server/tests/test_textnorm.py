"""판정용 글자 정리."""

from app.textnorm import nfkc, squash


def test_nfkc_turns_full_width_into_plain():
    assert nfkc("０１０－１２３４ ＡＩ ＠") == "010-1234 AI @"


def test_nfkc_keeps_compatibility_jamo_and_syllables():
    assert nfkc("ㅋㅋ ㅅㅂ 은하수") == "ㅋㅋ ㅅㅂ 은하수"


def test_squash_drops_symbols_spaces_zero_width_and_case():
    assert squash("윤·상-우 \u200bＨＧＸ_wch!") == "윤상우hgxwch"
