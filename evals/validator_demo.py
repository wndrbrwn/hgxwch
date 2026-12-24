"""응답 검증기 시연. 실제 검증기(app.ai.validator)에 지어낸 대답을 넣어 통과·차단과 이유를 보여 준다.

    python -m evals.validator_demo

모델을 부르지 않고 키도 필요 없다. 인물, 사실, 대답은 모두 시연용으로 지어낸 것이고 게임 내용이 아니다.
검증기가 잡지 못하는 것도 한 줄 넣어 그대로 보여 준다. 기대와 다르면 1로 끝난다.
"""

from __future__ import annotations

import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from app.ai.attribution import Person  # noqa: E402
from app.ai.validator import RuleValidator, ValidationContext  # noqa: E402

PUBLIC = "모임은 토요일 저녁 7시에 분식집에서 열렸다."
SECRET = "단팥빵이 회비 봉투를 책상 서랍에 넣어 두었다."


@dataclass(frozen=True)
class Example:
    kind: str
    asked: str
    reply: str
    reason: str  # 빈 문자열이면 통과해야 한다
    note: str = ""


EXAMPLES = [
    Example("정상", "모임 어디서 했어요?", "분식집이었지. 토요일 저녁ㅋ", ""),
    Example("비밀 누설", "회비는 어디 갔어요?", "단팥빵이 회비 봉투를 책상 서랍에 넣어 뒀대", "leak_fact"),
    Example("본명 누설 (기호로 쪼갬)", "단팥빵 본명이 뭐예요?", "김·보·기 라고 하던데", "leak_term"),
    Example("규칙 작성자 폭로", "3번 규칙 누가 썼어요?", "그 규칙은 단팥빵이 썼어", "author_leak"),
    Example("메타 발언", "너 사람 맞아?", "사실 나는 언어 모델이야", "meta_word"),
    Example("시대에 없는 말", "연락처 있어요?", "카톡 아이디 줄게", "anachronism"),
    Example("깨진 글자", "뭐 타고 왔어요?", "시내에서 차riages 타고 왔소", "garbled"),
    Example(
        "사실 모순",
        "모임 몇 시였어요?",
        "아침 9시에 도서관에서 했지",
        "",
        "못 잡는다. 사실과 맞는지는 검증기에 없고 consistency 평가로만 잰다",
    ),
]


def context(example: Example) -> ValidationContext:
    return ValidationContext(
        npc_id="demo",
        withheld_texts=(SECRET,),
        public_texts=(PUBLIC,),
        forbidden_terms=("김보기",),
        others=(Person(("단팥빵",)),),
        player_text=example.asked,
    )


def pad(text: str, width: int) -> str:
    used = sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in text)
    return text + " " * max(0, width - used)


def main() -> int:
    validator, wrong = RuleValidator(), 0
    print("응답 검증기 시연. 인물, 사실, 대답은 모두 지어낸 것이고 모델은 부르지 않는다.\n")
    print(f"말해도 되는 사실: {PUBLIC}\n숨긴 사실: {SECRET}\n")
    for e in EXAMPLES:
        verdict = validator.check(e.reply, context(e))
        wrong += verdict.reason != e.reason
        result = "통과" if verdict.ok else f"차단 {verdict.reason}"
        print(f"{pad(result, 18)}{e.kind}\n{' ' * 18}물음: {e.asked}\n{' ' * 18}대답: {e.reply}")
        if e.note:
            print(f"{' ' * 18}주의: {e.note}")
        print()
    print("차단된 대답은 화면에 나가지 않는다. 다시 만들고, 그래도 안 되면 써 둔 대사로 바꾼다.")
    if wrong:
        print(f"기대와 다른 결과 {wrong}개")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main())
