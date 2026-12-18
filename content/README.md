# content/

게임 콘텐츠 원본. **사람만 수정한다.** 에이전트는 읽기만 하고, 제안은 `_drafts/`에 쓴다.

| 경로 | 내용 |
|---|---|
| `facts/truth.yaml` | 사건의 진실, 본명, 주인공 배경, 타임라인, 설명하지 않는 것 목록, 반전 (서버 전용) |
| `rules/rules.yaml` | 편지 규칙 12개 + 지워진 13번: 문안, 쓴 사람, 동기, 버릇, 버전(v0~v4), 판정, 반응 |
| `characters/*.yaml` | sysop(0000), chulgeun(출근중), britpop(브릿팝), byeolsatang(별사탕), dawn3am(새벽세시), eunhasu(은하수), entity_222(02:22의 그것), hgxwch, pisces(물고기자리) |
| `acts/common.yaml` | 공포 연출 원칙, 플레이어 흔적 시스템, 버릇 단서, 반응 이벤트, 규칙 노트, 힌트 |
| `acts/act1~4.yaml` | 막별 출석표, 이벤트, 단서, 게시판·홈페이지·자료실 목록, 엔딩(act4) |
| `config/difficulty.yaml` | 난이도 모드, 벌칙 단계 |
| `fallback/*.yaml` | LLM 실패·비용 상한 시 대체 대사 |
| `bbs/act1/*.md` | 1막 게시판 글 본문 (필수 9개) |

## 작성 현황
- 완료: 진실, 규칙, 인물 9개, 1~4막 구조와 엔딩, 공포 연출 원칙, 플레이어 흔적 시스템, 1막 필수 게시판 글 9개, 1막 대체 대사, 난이도
- 남음: 2~3막 필수 게시판 글 5개 + 분위기용 약 50개, 은하수 홈페이지 페이지·방명록, 런던.wav 대사, 자료실 로그 본문 21개, 2~4막 대체 대사, 2007 에필로그 화면 문안

## 조건·효과 문법 요약
- 조건: `all`, `any`, `not`, `clue`, `flag`, `trust_gte/lte`, `time_gte/lte`, `act_gte`, `topic_asked`, `topic_said`, `event_done`, `read_post`, `view_page`, `rule_violated`, `rule_note_author`, `counter_gte`, `letters_sent_*`
- 효과: `unlock_clue`, `set_flag`, `trust`, `give_letter`, `trigger`, `schedule`, `unlock_area`, `set_npc_mode`, `set_scene`, `system_msg`, `audio_duck`, `audio_release`, `fx_ramp`, `mirror_typing`, `input_prefill`
- 서버는 로딩 시 모든 id 참조를 검증하고 누락이 있으면 실패해야 한다.
