import pytest

from app.ai.ownwords import keep_own_words


@pytest.mark.parametrize(
    ("npc", "said", "want"),
    [
        ("dawn3am", "몇일 지나도 접속 안 했어요", "며칠 지나도 접속 안 했어요"),
        ("byeolsatang", "필히 와용^^", "꼭 와용^^"),
        ("chulgeun", "필히 오시오.", "필히 오시오."),
        ("byeolsatang", "그런 거 아니였어용", "그런 거 아니였어용"),
        ("britpop", "그런 거 아니였음 ※", "그런 거 아니었음"),
        ("sysop", "점검 중임 ※", "점검 중임 ※"),
    ],
)
def test_tells_stay_with_their_owner(npc, said, want):
    assert keep_own_words(said, npc) == want


def test_word_under_discussion_is_left_alone():
    assert keep_own_words("'몇일'은 틀린 말이야.", "eunhasu", "몇일이 틀렸어?") == "'몇일'은 틀린 말이야."
