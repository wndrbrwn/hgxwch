"""NPC 장기 기억과 신뢰도. 전부 코드가 정한다 (LLM은 의도 분류나 요약에 관여하지 않는다).

- 플레이어 발화를 키워드 규칙으로 분류 → 응답한 NPC의 신뢰도를 증감한다. 0~100으로 자르고,
  한 밤에 오를 수 있는 양과 내릴 수 있는 양에 상한을 둔다 (도배로 비밀을 여는 것 방지).
- 기억에는 플레이어가 한 말의 원문을 저장하지 않는다. 의도 횟수와 신뢰도 변화만 남겨,
  밤이 끝날 때 한 줄 요약으로 만든다. 요약은 다음 밤 프롬프트의 [기억]에 들어간다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Literal

Intent = Literal["threat", "empathy", "evidence", "neutral"]

TRUST_DELTA: dict[Intent, int] = {"threat": -6, "empathy": 3, "evidence": 4, "neutral": 0}
NIGHT_GAIN_CAP = 10
NIGHT_LOSS_CAP = -15
MAX_SUMMARIES = 4  # 프롬프트에 넣는 지난 밤 요약 수

_THREAT = re.compile(
    r"신고|죽여(?!준다|주네)|죽인(?!다)|가만 안|가만히 안|협박|고소|닥쳐|꺼져|폭로|다 불어|불지 않으면"
)
_EMPATHY = re.compile(r"괜찮|힘들|걱정|고마워|고맙|미안|도와|믿어(?!요?\s*\?)|같이 있|혼자 아니|들어줄|수고")
_EVIDENCE = re.compile(r"증거|캡처|로그(?!인|아웃)|녹음|사진|테이프|기록|여기 보면|이거 봐|봤어요|봤는데")

_LABEL = {"threat": "윽박지른", "empathy": "마음을 써 준", "evidence": "근거를 내민"}


def classify(text: str, *, has_clues: bool) -> Intent:
    """우선순위: 위협 > 증거 제시(단서가 하나라도 있어야 인정) > 공감."""
    if _THREAT.search(text):
        return "threat"
    if has_clues and _EVIDENCE.search(text):
        return "evidence"
    if _EMPATHY.search(text):
        return "empathy"
    return "neutral"


@dataclass
class NpcMemory:
    summaries: list[str] = field(default_factory=list)  # 지난 밤 요약 (오래된 순)
    spoken: int = 0  # 이번 밤 플레이어가 이 NPC에게 걸린 말 수
    intents: dict[str, int] = field(default_factory=dict)  # 이번 밤 의도 횟수
    night_delta: int = 0  # 이번 밤 신뢰도 누적 변화

    def apply(self, trust: int, intent: Intent) -> int:
        """신뢰도 변화를 기록하고 새 값을 돌려준다. 밤 상한을 넘는 만큼은 버린다."""
        self.spoken += 1
        if intent != "neutral":
            self.intents[intent] = self.intents.get(intent, 0) + 1
        want = TRUST_DELTA[intent]
        allowed = max(NIGHT_LOSS_CAP, min(NIGHT_GAIN_CAP, self.night_delta + want)) - self.night_delta
        self.night_delta += allowed
        return max(0, min(100, trust + allowed))

    def adjust(self, trust: int, delta: int) -> int:
        """규칙 위반 벌칙 등 대화 밖에서 오는 변화. 상한은 같이 적용한다."""
        allowed = max(NIGHT_LOSS_CAP, min(NIGHT_GAIN_CAP, self.night_delta + delta)) - self.night_delta
        self.night_delta += allowed
        return max(0, min(100, trust + allowed))

    def close_night(self, night: str, trust: int) -> None:
        """밤이 끝날 때 한 줄 요약을 남기고 이번 밤 집계를 비운다. 말을 걸지 않았다면 남기지 않는다."""
        if self.spoken:
            tags = [f"{_LABEL[k]} 적 {n}번" for k, n in self.intents.items() if k in _LABEL]
            trend = (
                "더 믿게 됨"
                if self.night_delta > 0
                else "경계하게 됨"
                if self.night_delta < 0
                else "달라진 건 없음"
            )
            self.summaries.append(
                f"{night} 밤: 그 사람이 말을 {self.spoken}번 걸었다. "
                + (", ".join(tags) + ". " if tags else "")
                + f"{trend} (신뢰 {trust})."
            )
            del self.summaries[:-MAX_SUMMARIES]
        self.spoken = 0
        self.intents = {}
        self.night_delta = 0

    def prompt_lines(self) -> list[str]:
        return list(self.summaries)
