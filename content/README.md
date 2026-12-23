# content/

게임 콘텐츠 원본. 에이전트도 직접 수정한다. AI 티가 날 수 있는 항목은 `ai_tell: true`(+ 이유)로 표시하고, 사람이 나중에 골라 바꾼다. 아직 스키마가 `ai_tell`을 받지 않으면 `~/projects/AI_TELLS.md`에 적는다. 진상·결말 같은 핵심 설정을 바꾸는 결정은 `_drafts/`에 제안만 쓴다.

| 경로 | 내용 |
|---|---|
| `facts/truth.yaml` | 사건의 진실, 본명, 주인공 배경, 타임라인, 설명하지 않는 것 목록, 반전 (서버 전용) |
| `rules/rules.yaml` | 편지 규칙 12개 + 지워진 13번: 문안, 쓴 사람, 동기, 버릇, 버전(v0~v4), 판정, 반응 |
| `characters/*.yaml` | sysop(0000), chulgeun(출근중), britpop(브릿팝), byeolsatang(별사탕), dawn3am(새벽세시), eunhasu(은하수), entity_222(02:22의 그것), hgxwch, pisces(물고기자리) |
| `acts/common.yaml` | 공포 연출 원칙, 플레이어 흔적 시스템, 버릇 단서, 반응 이벤트, 규칙 노트, 힌트 |
| `acts/act1~4.yaml` | 막별 출석표, 이벤트, 단서, 게시판·홈페이지·자료실 목록, 엔딩(act4) |
| `config/difficulty.yaml` | 난이도 모드, 벌칙 단계 |
| `config/memo.yaml` | 모니터 옆 할 일 종이. 밤마다 할 일과 줄이 그어지는 조건 |
| `fallback/act1~4.yaml` | LLM 실패·비용 상한 시 대체 대사. 주제 키는 그 막 `topics`에 있고 `server/app/game/topics.py` `_LOOSE`로 고를 수 있어야 함 |
| `bbs/act1/*.md` | 1막 게시판 글 본문 (필수 9개) |
| `logs/*.log`, `logs/filler/log_f_YYMMDD.log` | 새벽세시 자료실 로그 본문 (act3 dawn_archive.files, 일상 로그 14개). summary 인용 대사는 본문에 그대로 |

## 작성 현황
- 완료: 진실, 규칙, 인물 9개, 1~4막 구조와 엔딩, 공포 연출 원칙, 플레이어 흔적 시스템, 1~3막 게시판 (1막 필수 9 + filler 20, 2막 필수 2 + filler 15, 3막 필수 3 + filler 12), 은하수 홈페이지 12쪽·방명록, 1~4막 대체 대사(주제별 줄, 신뢰 0 기준 검증기 통과 테스트), 난이도
- 남음: 2007 에필로그 화면 문안

## 조건·효과 문법 요약
- 조건: `all`, `any`, `not`, `clue`, `flag`, `trust_gte/lte`, `time_gte/lte`, `act_gte`, `topic_asked`, `topic_said`, `event_done`, `read_post`, `view_page`, `rule_violated`, `rule_note_author`, `counter_gte` (`{이름: n}`), `told` (`{npc, topic}`: 플레이어가 대화방에서 흘린 자기 얘기를 그 사람이 들었나. 주제는 server/app/game/recall.py TOPICS), `letters_sent_*`
- `known`(이벤트), `situation`(막): 회원들이 그 일에 대해 아는 것. NPC 프롬프트에 들어가므로 이유·정체·진상은 적지 않는다
- 효과: `unlock_clue`, `set_flag`, `trust`, `give_letter`, `trigger`, `schedule`, `unlock_area`, `set_npc_mode`, `set_star` (회원 대화명에 ★), `set_scene`, `system_msg`, `audio_duck`, `audio_release`, `fx_ramp`, `mirror_typing`, `input_prefill`, `set_counter` (`{이름: "+1"}` 더하기, `{이름: 3}` 값)
- 트리거 조건 (`when`): `on`(플레이어 행동·사건 이름, 예: `player_action`, `rule_violation`, `player_talks_to`)과 그 매개변수 `action`·`target`·`region`·`command`·`value`·`rules`·`month`(서버 로그 달). `after`(앞 이벤트가 끝난 뒤)
- 그 밖의 조건: `messages_sent_gte`(플레이어가 보낸 말 수), `entity_online`(02:22의 그것이 접속 중), `rule_note_mark_unknown`(규칙 노트에서 그 규칙들을 '모름'으로 표시), `rule_note_perfect`(작성자 지목 전부 맞힘), `violations_total_gte`(위반 누적, 값은 `difficulty.*` 참조 가능), `choice`(자정 선택지 id)
- 연출 결과 조건 (`outcomes.*.when`, 이벤트 연출이 끝날 때 판정): `player_sent`(그동안 뭐라도 보냈나), `rule_violated`·`not_violated`(그동안 어긴 규칙), `player_left_room_before`(그 시각 전에 방을 나가 있었나)
- 그 밖의 효과: `start_countdown`(남은 시간 표시 시작), `count`(`{이름: "+n"}` 고백 갈래 등 세기), `compute`(코드 계산, 예: `rule_note_score`), `unlock_action`(행동 허용, 예: 카운터 전화), `advance_clock_to`(게임 시각을 그 시각으로)
- 할 일 종이(`config/memo.yaml`)용 조건: `seen`(본 것 토큰, 예: `letter:r5`), `notes_gte`(쓴 사람을 적은 규칙 수, 맞고 틀림은 안 본다), `accused_gte`(직접 지목한 횟수), `handle_starred`(대화명에 ★)
- 이 목록에 없는 키를 쓰면 검사기가 오류를 낸다. 새 키는 서버 `app/content/grammar.py`에 추가하고 여기 한 줄 적는다
- 서버는 로딩 시 모든 id 참조를 검증하고 누락이 있으면 실패해야 한다.

## 홈페이지

- 페이지 본문은 `homepage/<page id>.html`. 클라이언트 렌더러 허용 목록 안의 1999년식 HTML만 쓴다 (font, center, table, img(/assets/만), a(`hp:<page id>`), bgsound 등).
- 페이지 목록·비밀번호·비밀글은 막 YAML의 `homepage.pages`가 기준이다. 비밀글(posts)은 서버가 본문 끝에 덧붙인다. `notes`는 개발 메모라 보내지 않는다.

## 인물 비밀 (`characters/*.yaml` secrets)

- 비밀은 되도록 `fact:`(사실 id)로 적는다. `knows`에 있는 사실도 그 사실을 가리는 비밀이 열리기 전에는 프롬프트에 들어가지 않고 검증기가 누설로 본다.
- `text:`로만 적은 비밀도 열리기 전에는 검증기가 그 문장과의 겹침을 막는다.
- `leak_terms: [..]`: 비밀이 열리기 전에는 대사에 한 낱말이라도 나오면 안 되는 말 (예: 출근중의 `해고`). 사실 문장과의 겹침 검사로는 한 낱말 누설을 못 잡아서 둔다.
- `smalltalk.yaml`: 인물별 잡담 대사. 주제가 맞으면 모델 대신 한 번씩만 나간다. 주제 이름은 `server/app/game/topics.py`의 `SMALL_TALK`
