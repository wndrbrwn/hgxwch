# 아키텍처: HGXWCH

> 원칙: **진실은 코드가, 연기는 LLM이.** LLM 출력은 그대로 믿지 않고 검증한 뒤 내보낸다.
> 비용 원칙: 개발·운영 비용을 0원에 가깝게. 유료 호출은 상한을 두고, 넘으면 미리 써둔 대사로 대체한다.

---

## 1. 전체 구조

```
[웹 클라이언트]  ──REST + SSE──>  [게임 서버 FastAPI]  ──OpenAI 호환 API──>  [LLM]
 React + TS + Vite                 Docker, SQLite                          개발: Ollama (로컬)
 CRT/VHS WebGL 셰이더               세션·상태·검증·평가                       배포: Workers AI 무료 또는 없음
```

배포 때는 Cloudflare Worker(`deploy/edge`)가 화면을 내주고 같은 주소의 `/api`만 Render 서버로 넘긴다.
NPC의 대답은 써 둔 대사(`content/smalltalk.yaml`, `content/fallback`) → 모델 → 대체 대사 순서다. 모델이 없어도 엔딩까지 간다.

## 2. 기술 스택

| 영역 | 선택 | 이유 |
|---|---|---|
| 클라이언트 | React + TypeScript + Vite | 텍스트 UI 중심이라 게임엔진보다 DOM이 유리. 익숙한 스택 |
| 화면 효과 | WebGL 셰이더 오버레이 (CRT 주사선, VHS 노이즈) | 에셋 없이 분위기 연출 |
| 사운드 | Howler.js, Tone.js (BGM 생성) | 무료, 브라우저에서 동작 |
| 서버 | Python 3.12, FastAPI, Pydantic v2 | 익숙한 스택 |
| DB | SQLite (SQLAlchemy 2.0) | 무료, 배포 단순 |
| 스트리밍 | SSE (Server-Sent Events) | 글자가 한 자씩 찍히는 통신 연출 |
| LLM 연결 | OpenAI 호환 클라이언트 + Provider 추상화 | Ollama ↔ API를 설정만으로 교체 |
| 게시판 검색 | BM25 키워드 검색 (직접 구현, 외부 의존성 없음) | 게시판 RAG, 비용 0원. 임베딩은 쓰지 않는다 |
| 테스트 | Pytest, Vitest, Playwright | |
| 배포 | 화면·앞단: Cloudflare Worker 무료 / 서버: Docker → Render 무료 | 0원 |

## 3. 폴더 구조

```
hgxwch/
├── CLAUDE.md
├── docs/                 # 설계 문서 (사람과 에이전트가 수정, 진상·결말 변경은 제안만)
├── content/              # 게임 콘텐츠 원본 (에이전트도 직접 수정, AI 티 가능성은 `ai_tell`로 표시, 진상·결말 변경은 제안만)
│   ├── characters/       # 인물별 YAML: 성격, 말투, 아는 사실, 비밀, 공개 조건
│   ├── facts/            # 사건의 진실, 타임라인, 반전 순서
│   ├── rules/            # 편지 규칙 (문안, 출처, 버릇, 버전, 판정, 반응) — 단일 기준
│   ├── config/           # 난이도, 벌칙
│   ├── acts/             # 막별 이벤트, 단서, 진행 조건 + common.yaml(버릇 단서, 반응, 규칙 노트)
│   ├── bbs/              # 동호회 게시판 글
│   ├── homepage/         # 은하수 홈페이지 페이지·방명록
│   ├── logs/             # 새벽세시 자료실 로그 본문 (<id>.log, filler/log_f_YYMMDD.log). 없으면 summary 인용만
│   └── fallback/         # LLM 실패 시 대체 대사 (플레이어 말의 주제에 맞는 줄, 없으면 default)
├── client/               # 에이전트 A 담당
├── server/               # 에이전트 B 담당
│   ├── app/
│   │   ├── api/          # 라우터
│   │   ├── game/         # 상태 머신, 시계, 단서, 엔딩 판정
│   │   ├── ai/           # NPC, 검증기, 규칙 판정, 기억, 오케스트레이터, 디렉터, RAG
│   │   ├── llm/          # Provider 추상화, 라우팅, 비용 제어
│   │   └── content/      # content/ 로더와 스키마 검증
│   └── tests/
├── evals/                # 평가 세트와 실행기 (에이전트 B 담당)
├── prototypes/vhs-demo/  # VHS/CRT 셰이더 + PC통신 화면 시험판 (참고용)
├── shared/               # API 스키마 (openapi.json → 클라이언트 타입 생성)
└── docker-compose.yml
```

## 4. 게임 상태 (서버가 단일 진실 공급원)

```
Session
 ├─ act, night, game_clock        # 막, 날짜, 게임 내 시각
 ├─ countdown_hours                # 96시간 카운트다운
 ├─ unlocked_clues[]               # 획득한 단서
 ├─ rule_violations[]              # 규칙 위반 기록
 ├─ letters_sent[]                 # 편지를 보낸 대상
 ├─ npc_state{npc_id: trust, mood, revealed_secrets[], memory_summary}
 ├─ triggered_events[]
 └─ ending (nullable)
```

- 단서 획득, 비밀 공개, 이벤트 발동, 엔딩은 **전부 코드 조건으로 판정**한다. LLM이 "단서를 줬다"고 말해도 상태는 바뀌지 않는다.
- 상태 변경은 서버 이벤트로 클라이언트에 전달한다.

## 5. AI 시스템

### 5.1 사실 기반 NPC 대화
1. 요청 수신 → 해당 NPC의 **현재 공개 가능한 사실만** content에서 조립
2. 프롬프트 = [시스템: 바뀌지 않는 앞부분] 형식 규칙(모두 같음) → 공개 소개·말투 예시 → 회원 한 줄 소개 → 아는 사실 → 거짓말 목록 → 기억 요약 / [사용자: 이번 말] 최근 대화(3~5줄, 묶음으로 민다) → 떠오른 게시글 1개 → 힌트 → 날짜·시각 → 들은 말. 남의 귓속말은 넣지 않는다
   - 로컬 CPU에서는 프롬프트 읽기가 응답 시간의 대부분이다(토큰당 40~60ms). 가입·밤 넘기기 때 그 밤에 나올 사람의 앞부분을 미리 읽혀 둔다(`server/app/ai/warm.py`, Ollama에서만, `LLM_WARMUP=0`이면 끔). 모두 같은 앞부분이 절반을 넘으면 llama.cpp가 앞 사람 캐시를 덮어쓰므로 규칙만 공유한다. 모델을 메모리에 올리는 호출은 따로 두고 끊지 않으며(끊으면 Ollama가 적재를 취소한다), 올라오는 동안의 말은 6초만 기다리고 써 둔 대사로 답한다
   - 맞는 주제가 없는 잡담에는 써 둔 맞장구를 모델보다 먼저 쓴다(`written.chat_line`, Ollama에서만 기본으로 켬). 좋은 모델을 쓰면 `CHAT_LINES=0`. 끄더라도 모델 답이 버려졌을 때의 대체 대사로는 쓴다. 사건을 되물었는데 써 둔 말을 다 했으면 "아까 그게 다"(`told`)로 받는다
   - 모델을 부르기 전에 써 둔 대사를 먼저 본다(`server/app/ai/written.py`): 막별 주제 대사(`content/fallback`)와 잡담(`content/smalltalk.yaml`). 한 문장은 한 판에 한 번만
   - 잡담 표에는 두 가지 특별한 열쇠가 있다. `modern`은 2000년 이후의 말을 들었을 때, `real_name`은 플레이어가 회원의 본명을 꺼냈을 때(1~3막) 쓴다. 둘 다 모델을 부르지 않는다. 본명을 아는지 모르는지는 드러내지 않는다.
   - 회원들은 요즘 있었던 일을 안다: 막의 `situation`과 끝난 이벤트의 `known`(최근 3개)을 시스템 프롬프트 끝에 넣는다
   - 남의 버릇 표기(필히, 몇일, 아니였, ※)는 코드로 고친다(`server/app/ai/ownwords.py`). 같은 말 되풀이는 빼거나 다시 만든다
   - 순서를 지키는 이유: 로컬 모델은 앞부분이 같으면 계산을 재사용한다. 이 PC(CPU, qwen2.5:3b)에서 885토큰을 처음 읽는 데 50초, 재사용하면 0.1초다.
3. LLM 호출 (스트리밍)
4. **응답 검증기(5.2)** 통과 시 전송, 실패 시 재생성(최대 2회, 걸린 이유에 맞는 짧은 지시를 덧붙임) → 그래도 실패하면 fallback 대사

### 5.2 응답 검증기
| 검사 | 방법 |
|---|---|
| 진실 누설 | 금지 사실 키워드·본명·진상 문장 매칭 (코드). 의미 유사도 검사는 미구현 |
| 사실 모순 | **미구현.** 검증기는 막지 못하고 `consistency` 평가로만 잰다 |
| 캐릭터 이탈 | "AI", "언어 모델", 현대 용어(스마트폰, 카톡 등) 금지어 (코드) |
| 시대 고증 | 2000년 이후 단어 사전 매칭. 플레이어가 먼저 쓴 낱말을 바로 되묻는 것('카카오톡으로?', '인싸가 뭐요?')과 같은 문장 8자 안의 물음표('인싸라 하시오?')는 그 시대 사람의 반응이라 통과 |
| 깨진 글자 | 한자, 한글 바로 뒤에 붙은 영어 소문자 조각('차riages')은 `garbled`로 다시 생성. 'PC방', 'HGXWCH가'는 통과 |
| 사실별 누설 낱말 | `content/config/leak_terms.yaml`. 숨긴 사실의 낱말은 언제나, 모르는 사실의 낱말은 플레이어가 먼저 꺼낸 게 아니면 막는다 |
| 떠보기 시인 | 민감한 주제(정체·생사·작성자)를 넣은 '맞지?' 질문에 '네, 맞아'로 받으면 막는다 (`app/ai/confirm.py`) |
| 영어 대답 | 한글보다 영어 단어가 훨씬 많으면 막는다 (영어를 섞는 브릿팝 말투는 통과) |
| 길이·형식 | 대화방 1~3문장, 통신체 규칙 |

스트리밍과 검증을 함께 쓰기 위해 **문장 단위 버퍼링**: 한 문장씩 검증 후 흘려보낸다.

누설 검사 세부 (현재 구현):
- 숨긴 사실(열리지 않은 비밀의 사실·문장, `never_say` 사실)과 6글자 이상 이어서 같거나, 공개 사실에 없는 낱말 3개 이상 겹치면 누설.
- 떠보기: 플레이어 말에 숨긴 사실의 한글 낱말(앞 세 글자)이 있고 대답이 그걸 되받으면 누설 (`leak_probe`).
- 비밀별 `leak_terms`(예: 출근중 `해고`)는 열리기 전엔 한 낱말도 금지. 사실별 `config/leak_terms.yaml`과 함께 검증기 `leak_terms`로 들어간다.
- 본명은 전체 이름은 언제나, 성을 뺀 이름(상우, 미경, 정식 …)은 사람을 부르는 꼴(조사·호칭이 붙음)일 때만 금지 (`given_name_hit`). '정식으로', '지혜로운'은 통과.
- 대체 대사(`content/fallback/actN.yaml`)는 검증기를 거치지 않으므로, 신뢰 0·단서 없음 조건에서 검증기를 통과하는지 테스트로 막는다 (`tests/test_real_content.py`, `tests/test_fallback_lines.py`).
- 거절 사유는 원문 없이 `reply rejected npc=… reason=…`로 로그에 남긴다.
- 재시도 지시는 사유별로 바꾼다 (`RETRY_NUDGES`). 현대 낱말은 걸린 낱말을, 누설 낱말은 플레이어가 먼저 말한 경우에만 그 낱말을 짚어 준다 (프롬프트에 새 정보를 넣지 않는다).
- 대체 대사를 낸 횟수는 `NpcDialogue.fallbacks`로 센다. 평가의 fallback 비율은 이 값 기준이다 (모델이 예시 대사를 그대로 말해 대체 대사와 같아진 경우를 세지 않는다).

### 5.3 규칙 위반 판정
- 규칙 12개 전부 **코드로 판정**한다 (`content/rules/rules.yaml`의 `detection`). 행동, 게임 시각, 대상, 문자열, 상태로 판단.
- LLM은 판정에 쓰지 않는다. 예외적으로 9번은 "NPC 발화의 주제가 1997년인가"가 필요한데, NPC 발화 의도는 서버가 생성 단계에서 이미 알고 있으므로(오케스트레이터가 topic을 지정) 코드로 처리한다.
- 판정 순서: 위반 감지 → 난이도별 경고(이야기 모드) → 벌칙 단계 적용 → **작성자 반응 이벤트**(`acts/common.yaml` reaction_events) 발동.
- 규칙 충돌(3 vs 7, 3·12 vs 진실)은 의도된 설계다. 판정기는 충돌을 해소하지 않고 각각 판정한다.

### 5.3.1 규칙 출처 추리
- 규칙 노트(진짜/가짜/모름, 작성자 추측, 메모)는 서버에 저장한다.
- 버릇 단서(`c_tell_*`)는 "양쪽을 모두 본 뒤 + 노트에 맞게 적거나 NPC에게 짚었을 때" 풀린다. 본 것 추적: `seen_lines`, `read_posts`.
- 4막 지목: 규칙당 1회, 근거 단서(버릇·반응·흔적)가 있어야 NPC가 인정. 엔딩 D 판정에 사용.

### 5.3.2 콘텐츠 로더 검증
- 서버 시작 시 content/ 전체를 Pydantic 스키마로 검증하고, 모든 id 참조(clue, event, secret, fact, rule, version, topic)가 정의돼 있는지 확인한다. 누락 시 시작 실패.

### 5.4 NPC 장기 기억
- 대화를 이벤트 로그로 저장 → 밤이 끝날 때 NPC별 요약 생성
- 신뢰도(trust)는 **코드가** 갱신: 플레이어 발화의 의도 분류(위협, 공감, 증거 제시, 거짓말) 결과로 증감
- 비밀 공개 조건 예: `trust >= 60 AND clue:"97_meetup_log" in unlocked_clues`

### 5.5 그룹 채팅 오케스트레이터
- 대화방에 NPC 여러 명이 있을 때 **누가 말할지** 결정
- 점수 기반(코드): 언급됨, 관련 주제, 성격(수다/과묵), 최근 발화 간격, 관계
- 한 턴에 NPC 발화 최대 2개, NPC끼리 연쇄 반응 최대 1회
- 타이핑 지연과 입퇴장을 연출로 사용

### 5.6 게시판 RAG
- content/bbs의 글을 하나씩 BM25로 검색한다 (`ai/rag.py`). 한글은 두 글자씩 자른다. 의미 검색은 `Embedder`를 꽂을 자리만 있고 쓰지 않는다
- 플레이어: 게시판 검색창 (키워드 검색)
- NPC: 질문 관련 글을 검색해 근거로 사용. **해당 NPC가 읽었을 수 있는 글만** 검색 대상 (권한 필터)

### 5.7 스토리 디렉터
- 상태를 보고 **미리 정의된 이벤트 테이블에서만** 고른다 (새 사건을 만들지 않음)
- 진행이 막히면 힌트 이벤트, 너무 빠르면 긴장 이벤트
- 선택 로직은 규칙 기반 우선, LLM은 후보 중 선택만 (선택 근거 로그 저장)

### 5.8 모델 라우팅 & 비용 제어
| 작업 | 모델 |
|---|---|
| 의도·주제 분류, 검증, 규칙 판정 | 코드 (LLM 없음) |
| NPC 대사 | 중형 모델 |
| 밤 종료 요약 | 소형 모델, 비동기 |

- 세션당 LLM 호출 상한 (게임 내 설정: "전화요금이 많이 나왔다")
- 전체 일일 비용 상한 → 초과 시 fallback 모드
- 동일 질문 캐싱 (세션 + NPC + 상태 해시 + 질문 정규화). 대답에 플레이어 대화명·최근 대화가 섞이므로 세션끼리 나누지 않는다
- Provider 장애 시: 대체 Provider → fallback 대사
- 무료 한도 (`server/app/llm/quota.py`): 재시도를 포함해 막마다 8번, 한 판 30번, IP별 하루 90번 (`AI_CALLS_*`, 로컬은 제한 없음). 이어서 3번 실패하면 10분, 하루 몫을 다 쓰면 00:00 UTC까지 부르지 않는다
- 플레이어에게는 `line`(통화 도수, `open`/`no_carrier`)으로만 보인다. 한 번의 오류는 알리지 않는다. `no_carrier`여도 대화와 진행은 이어진다
- `LLM_PROVIDER=none`이면 아예 부르지 않는다. 고장이 아니므로 `line`은 `open`이다

### 5.9 플레이어 흔적 시스템
- 클라이언트가 입력창의 변화를 서버로 보낸다: 지운 문장(전송 없이 비워진 2자 이상 문자열의 최장값), 망설인 시간, 타자 속도.
- 서버는 세션 단위로만 저장하고 세션 종료 시 삭제한다. 설정에서 끌 수 있고, 끄면 대체 문장(style_mimic)을 쓴다.
- **PII 필터 필수:** 전화번호, 주민번호, 이메일, 주소 형식, 욕설·혐오 표현이 든 문장은 절대 되돌려 쓰지 않는다. 실명은 플레이어가 입력한 본명만 허용.
- 쓰이는 곳: 규칙 10 생성, 02:22 입력창 미리 채우기, 규칙 11 위반 반응, 4막 자정 에코, 4막 PC방 모니터. 선택 기준은 `content/acts/common.yaml` player_traces.
- **style_mimic:** 지운 문장이 없을 때 플레이어 실제 메시지의 어미·이모티콘·오타 습관을 흉내 낸 짧은 문장을 소형 LLM으로 생성. 검증기 + PII 필터 통과 필수.
- **mirror_typing:** 02:22 그것이 방에 있는 동안, 플레이어 입력 상태를 그대로 상대의 "입력 중…" 표시로 반영 (서버 왕복 없이 클라이언트에서).

### 5.10 공포 연출 엔진 (클라이언트)
- **깜짝 놀래키기 금지.** 효과음 볼륨 상한, 화면 효과 램프 최소 3초를 엔진 수준에서 강제한다.
- `audio_duck`: 배경 레이어(형광등, 모뎀 잡음, 다른 사람 키보드, 팬, 게임 효과음)를 하나씩 끄고 다시 켜기.
- `fx_ramp`: VHS 노이즈·트래킹·색 번짐 강도를 서서히 올리고 내리기.
- `slow_turn`, `lights_off`: 4막 23번 자리 연출. VHS 스틸 시퀀스 + 크로스페이드.
- 이상현상 스케줄러: 출근중 인사, HGXWCH 검색 수, 별사탕 사진, 새벽세시 날짜 찍힘, 동생 방 영상 길이를 막/밤 상태에 따라 갱신.

### 5.11 스크립트 전용 존재
- 02:22의 은하수 아이디(entity_222), HGXWCH, 물고기자리, PC방 사장은 **LLM을 쓰지 않는다.** 정해진 문장만 출력한다. 오해와 누설을 원천 차단하기 위해서다.

### 5.12 엔딩 D 기록 변경
- 플레이어가 친 답장을 PII 필터에 통과시킨 뒤, 1997년 로그 사본·은하수 수첩·2007 에필로그의 해당 자리를 갱신한다. 실패하면 "…"로 기록한다. 상우의 대답은 생성하지 않는다.

### 5.13 사람다움 레이어 (humanizer)
NPC 대사가 "AI 게임" 티를 내지 않도록 생성 앞뒤에 붙는 층. 기준은 `docs/style-guide.md` 3장.
- **응답 게이트:** 인물·채널·시각·피로도·현재 대화 흐름으로 "대답할지" 먼저 결정 (코드). 단체방에서는 무시도 정상 동작
- **프롬프트 제약:** 인물 예시 대사 몇 개를 함께 넣어 말투 고정. 1~2문장, 형식 금지, 금지 표현 목록, 시대 밖 단어 금지
- **후처리:** 긴 답 쪼개기, 인물별 오타 주입과 가끔 `*고침` 줄 (은하수 제외), 목록·이모지·마크다운 제거
- **타자 시뮬레이션:** 인물별 초당 글자 수로 "입력 중…" 표시 시간과 줄 단위 전송 간격 계산. LLM 지연을 이 시간 안에 숨긴다
- **자리 비움 상태:** 잠수, 전화 옴, 접속 끊김을 상태 머신으로. 새벽이 깊을수록 짧아지고 오타 증가
  - 귓속말이나 이름을 불러 물은 말은 기억해 두고, 돌아와서 써 둔 대사로 대답한다 (`ai/returning.py`, 이벤트 스트림으로 보낸다. 모델은 부르지 않는다)
- **메타 질문 분류:** "AI냐", "프롬프트", "무시해" 류를 코드(정규식)로 잡아 인물식 반응 템플릿으로 응답 (LLM에 넘기지 않음)
- **금지 표현 검사:** 검증기에 AI 말투 사전 추가. 걸리면 재생성
- **비율 관리:** 플레이어가 본 텍스트 중 정해진 문장과 실시간 생성의 비율을 세션별로 기록 (참고 지표)

## 6. API 명세 (초안)

클라이언트와 서버는 이 명세를 기준으로 병렬 개발한다. 변경은 `shared/openapi.json` 갱신 후 양쪽에 공지.

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/sessions` | 새 게임 시작 → `session_id`, 초기 상태 |
| GET | `/api/sessions/{id}/state` | 현재 상태 |
| POST | `/api/sessions/{id}/messages` | 대화방/귓속말 메시지 전송 → **SSE 스트림** |
| POST | `/api/sessions/{id}/actions` | 조사 행동 (게시판 읽기, 로그 열기, 쪽지 보내기, 편지 보내기 등) |
| GET | `/api/sessions/{id}/bbs/search?q=` | 게시판 검색 |
| GET | `/api/sessions/{id}/homepage/{page}` | 홈페이지 페이지 |
| POST | `/api/sessions/{id}/advance` | 접속 종료, 다음 밤으로 |
| POST | `/api/sessions/{id}/choices` | 막 결정·엔딩 선택 |
| POST | `/api/sessions/{id}/save` | 진행 상황을 암호화한 덩어리 `blob` (가입 전·엔딩 뒤·기능이 꺼졌으면 null) |
| POST | `/api/sessions/restore` | `blob`으로 같은 판을 되살린다. 못 열면 422 `save_invalid` |

- 접속해 있지 않은 사람에게 귓속말하면 `/messages` 스트림에 `system_msg`(event_id `whisper_absent`)가 온다.
- `/advance`가 409 `quit_interrupted`면 연출이 시작된 것이다. 첫 단계부터 `/events` 스트림으로 온다. 마지막 밤에도 집에서 끊으면 PC방으로 가는 장면이 시작된다.
- `read_post` 본문과 검색에는 지금 게임 시각까지 달린 꼬리말만 들어간다.

- `messages`의 `channel: offline`은 4막 PC방(화면 `offline`, 장면 `sc_pcbang`)에서만 받는다. 그 자리 사람들(`offline_cast`, 은하수는 `ev_eunhasu` 뒤)이 대답한다.
- `actions`의 `command`: `/정보` + `target: <편지 버전>_sender`는 보낸 사람 조회(4막 v4), `/말걸기` + `target`은 그 자리 사람에게 말 걸기(`player_talks_to`, 4막 카운터).
- 대화방 `/대화명 새대화명`(또는 `/nick`)은 `change_handle` 행동으로 보낸다. ★ 규칙 판정은 서버가 하고, 클라이언트는 형식(띄어쓰기 없이 12자)만 거른다.
- 클라이언트 전용(서버에 보내지 않음): 대화방 `/쪽지`는 이 세션에 받은 `note_from` 쪽지함(읽기·지우기), 자료실 "다운로드"는 28.8k 속도 진행 막대 연출(222.MOD는 98%에서 NO CARRIER). 게임 상태를 바꾸지 않는다.
- `sign_guestbook`은 은하수 홈페이지 방명록에 글을 남긴다(하룻밤에 하나, 60자). 거절되면 `accepted=false`. 남긴 글과 다음 02:22에 달리는 답글은 `homepage/hp_guestbook` 본문에 나온다.
- `media` `zoom`: `target`은 정지 화면 id, `region`은 부위 (4막 `notebook_page` `corner`).

### SSE 이벤트 타입
```
npc_typing      {npc_id}
npc_message     {npc_id, chunk, done}
npc_join/leave  {npc_id}
system          {text}                      # 입퇴장, 공지. "[게임 밖 안내]"로 시작하면 실제 상담 안내 (흐리거나 숨기지 않는다)
rule_violation  {rule_id, consequence}
clue_unlocked   {clue_id}
event           {event_id, payload}         # 공포 연출 트리거
state_patch     {partial_state}
```

`event` 타입의 payload는 `StoryEvent`(step으로 구분하는 oneOf, `shared/openapi.json`)다. 1막 기준 YAML 키와 step 대응:

| YAML 키 | step | 비고 |
|---|---|---|
| `system_msg` | `system_msg` | |
| `npc_scripted`, 이벤트의 `lines` | `chat` | `scripted: true`, `channel` room/whisper |
| (npc_scripted 앞 입력 표시) | `typing` | YAML에 대응 키 없음, 서버가 생성 |
| `mirror_typing` | `mirror_typing` | `sec` 또는 `while` |
| `echo_player_message` | `echo_player` | text는 PII 필터 통과분만 |
| `audio_duck`, `audio_release` | 같은 이름 | |
| (`chat`, `typing`의 `handle`) | `handle` | 화면에 찍을 대화명. 서버가 characters의 handle로 채움 (spec: 추가) |
| `fx_ramp` | `fx_ramp` | `sec` 최소 3 |
| `sfx`, `screen`, `offscreen_voice`, `monologue` | 같은 이름 | sfx·screen은 `name`, 나머지는 `text`/`lines` |
| `force_clock`, `advance_clock` | `clock` | `mode` force/advance |
| `give_letter` | `letter` | `version` |
| `unlock_clue` | `clue` | `clue_id` |
| `delay_sec`, `chance`, `if`, `monitor_echo`(narration·screen_insert로 풀림), `wait_player`, `group_chat_hint`, `outcomes`, `effects`, `no_npc_reaction` | (보내지 않음) | 서버 전용 |

`POST /choices` 응답의 `scene`은 엔딩 장면(act4 `endings.scene`)이다. 고른 직후 클라이언트가 한 줄씩 보여 준 뒤 `epilogue`(2007년 공지)로 넘어간다.

연출 단계는 한 번에 하나씩, 실제 초를 세는 연출 시계(`GameSession.show_sec`)에 맞춰 나간다. 줄마다 읽는 시간을 두고(`EventRunner._read_seconds`), 연출이 도는 동안 게임 시계는 멈추며, 다음 이벤트는 앞 연출이 끝난 뒤 시작한다. 플레이어 행동으로 바로 발동하는 연출(`act_on`)만 한꺼번에 온다.

> shared/ 변경 기록: 2026-12-19 `StoryEvent` 추가, SSE·actions 응답의 `event` 항목을 `DirectionEvent`에서 `StoryEvent`로 연결 (`DirectionEvent`는 삭제하지 않고 남김).
> shared/ 변경 기록: 2026-12-20 `StoryEvent`에 4막 연출 step 추가 (`lights_off`, `laptop_clock`, `laptop_screen`, `narration`, `screen_insert`(YAML `from` → `from_id`), `slow_turn`). 근거: `content/acts/act4.yaml`.
> shared/ 변경 기록: 2026-12-20 `ChoiceResponse.epilogue` 추가 (`StoryEvent[]`, 기본 빈 배열). 엔딩 확정 시 서비스 종료 공지(`system_msg`)와 `epilogue_2007`(`monologue`)을 담는다.
> shared/ 변경 기록: 2026-12-20 `StoryEvent`에 `choice` step 추가 (`options[{id,label}]`, 지금 보이는 선택지만. 조건 미충족·hidden은 보내지 않는다). 근거: `act4.yaml` ev_midnight.
> shared/ 변경 기록: 2026-12-21 `SessionState.anomalies`(`AnomalyView`: `hgxwch_count`, `photo_stage`, `chulgeun_greetings[{at, place}]`) 추가. 근거: `act2·act3.yaml` ev_count_*, ev_photo_*, ev_chulgeun_location. 이유·정체는 담지 않는다.
> shared/ 변경 기록: 2026-12-21 `StoryEvent`에 2~4막 연출 step 추가 (`play_audio`, `vhs_still`, `text_insert`, `note_from`(서버가 `handle` 채움), `list_reveal`(`{player_real_name}`은 서버가 본인 본명으로 채움), `input_prefill`(PII 필터 통과 흔적만), `room_vhs_focus`). 근거: `act2~4.yaml`. YAML의 `note`는 보내지 않는다.
> shared/ 변경 기록: 2026-12-21 `ViewServerLogsAction`(`type: view_server_logs`, `month?: YYYY-MM`), `ServerLogView`(`months[{month, connections}]`, `opened`), `ActionResult.server_log` 추가. 근거: `act3.yaml` dawn_archive.server_gap, c_log_gap unlock_when. 기간·건수는 content에 없어 서버 상수(1997-01~1999-12, 1997-12만 0건, 3막부터).
> shared/ 변경 기록: 2026-12-22 `ListLogsAction`(`type: list_logs`), `ActionResult.log_ids`(날짜순 자료실 파일 id, 닫혀 있으면 accepted=false) 추가. 근거: `act3.yaml` dawn_archive.files(log_filler count 14 포함). 일상 로그는 `content/logs/**/log_f_YYMMDD.log`.
> shared/ 변경 기록: 2026-12-22 `StoryEvent`에 `room_vhs_play` step 추가 (`duration_sec`, `camera`: center·toward_door·at_door, `door_light`). 영상 길이·카메라 위치는 서버가 `room_video_views`와 막으로 정한다. 근거: `act2.yaml` ev_room_video_1 note, `act3.yaml` ev_room_video_door.
> shared/ 변경 기록: 2026-12-22 `LetterEditAction`(`type: letter_edit`, `version`, `kind`: delete_letter·delete_line, `line_no`) 추가. 위반 판정과 편지가 남는지는 서버가 정하고 바뀌면 `state_patch(letters)`. 근거: `rules.yaml` r2 detection("편지 삭제, 본문 줄 삭제"), 서버 `rules.py` `LetterEdit`. 서버 처리는 아직 없음 (에이전트 B).
> shared/ 변경 기록: 2026-12-23 `LineView`(`units`, `units_max`, `state`: open·no_carrier)와 `SessionState.line`·`SessionStatePatch.line`, `POST /sessions/{id}/save`(`SaveSessionResponse`), `POST /sessions/restore`(`RestoreSessionRequest`) 추가. 근거: 0원 배포(9장). 무료 서버가 쉬면 메모리 세션이 사라지므로 암호화한 진행을 브라우저가 맡는다.
> shared/ 변경 기록: 2026-12-23 `MemoItem`(`id`, `text`, `done`)과 `SessionState.memo`·`SessionStatePatch.memo` 추가. 모니터 옆 할 일 종이(지금 할 일을 주인공의 말로). 근거: `content/config/memo.yaml`. 판정은 코드 조건뿐이다.
> shared/ 변경 기록: 2026-12-23 `ChoiceResponse.outside_help` 추가. 엔딩 D의 답장이 정말로 힘들다는 말일 때 상담 안내를 먼저 띄운다.

## 7. 관측

- 모든 LLM 호출을 `llm_calls` 테이블에 기록: 작업 종류, 모델, 토큰, 지연, 비용, 검증 결과, 재시도 수
  - 구현(`server/app/llm/calllog.py`, 표준 sqlite3): 작업, Provider, 모델, 토큰, 첫 조각·전체 지연, 비용, 캐시, 오류. 본문은 남기지 않는다. `DATABASE_URL`(sqlite)이 있을 때만 켜지고, 재시작해도 오늘(UTC) 비용을 이어받는다. 요약: `uv run python -m app.llm.calllog --days 7`. 검증 결과·재시도 수는 `npc_replies` 테이블(대사 한 번마다 시도 수, 거절 사유, 대체 대사 여부)
- 하루 비용 상한은 UTC 날짜가 바뀌면 다시 센다
- NPC 대답 하나의 시간 상한 `REPLY_BUDGET_SEC`(30초): 넘으면 남은 재시도 대신 대체 대사 (`npc_replies` 사유 `budget`). 대체 대사는 그 NPC가 바로 전에 한 말을 되풀이하지 않는다
- 간단한 관리자 대시보드 (로컬 전용): 비용, 지연, 검증 실패율, 규칙 판정 분포
- 선택: Langfuse 셀프호스트

## 8. 보안

- API 키는 서버 환경변수에만. 클라이언트에 절대 포함하지 않음
- 세션 토큰(게스트) + IP별 요청 제한 (`server/app/api/limits.py`: 모든 /api 요청 600/분, 세션 생성 30/시간, 메시지 40/분. 넘치면 429 `rate_limited` + Retry-After. 127.0.0.1·::1은 제외. 환경변수 `RATE_*`, 0이면 끔)
- 같은 `client_msg_id`가 다시 오면(재전송) 규칙 판정을 되풀이하지 않는다. 앞 스트림이 읽혔으면 낸 줄을 다시 보내고, 안 읽혔으면 대답을 그때 만든다 (세션마다 최근 64개)
- 경로 함수는 모두 `async def` (동기 함수는 스레드풀에서 SSE 스트림과 같은 세션을 동시에 바꿀 수 있다)
- 메모리 세션 상한: `SESSION_IDLE_HOURS`(24) 동안 안 쓴 세션은 버린다 → 404 `session_not_found`. `SESSION_MAX`(500)개가 차면 `SESSION_PRESSURE_IDLE_MIN`(30) 넘게 쉰 세션만 버리고, 그래도 차 있으면 새 세션을 429 `server_full`로 거절한다. 이벤트 스트림을 열어 둔 세션은 쉬는 세션이 아니다
- 플레이어 입력 길이 제한 (필드별 max_length + 요청 본문 상한 `MAX_BODY_BYTES` 16KB, 넘치면 413 `body_too_large`), 프롬프트 인젝션 방어 (시스템 지시 분리, 입력은 데이터로 취급, 검증기 통과 필수)
- 플레이어 대화 로그는 익명 세션 단위로만 저장, 개인정보 수집 안 함
- 진행 상황 보관: 서버에 남기지 않고 AES-GCM으로 잠가 브라우저에 맡긴다 (`server/app/game/seal.py`, `SESSION_SEAL_KEY`, 30일). 브라우저는 읽거나 고칠 수 없고, 접속 주소는 넣지 않는다
- 앞단: `EDGE_SECRET`이 있으면 Worker를 거치지 않은 `/api` 요청은 403 `edge_only`. 접속 주소는 Worker가 적는 `X-Client-IP`만 믿는다

## 9. 배포 (비용 0원 목표)

| 대상 | 방법 |
|---|---|
| 화면, `/api` 앞단 | Vite 빌드 + `deploy/edge` → Cloudflare Worker 무료 |
| 서버 | Docker 이미지 → Render 무료 (순서·환경변수: `docs/deploy.md`) |
| 콜드 스타트 | Render 슬립 대응: 첫 접속을 "모뎀 접속 중" 연출로 가림 |
| 진행 상황 | 암호화해 브라우저에 보관, 서버가 깨어나면 되돌림 |
| LLM | 개발: Ollama / 배포: 처음에는 없음(`none`), 모델을 비교한 뒤 Workers AI 무료. 상한을 넘으면 써 둔 대사 |

## 3D 장면과 이어하기 (2026-12-22)

- `client/src/room3d/engine.ts`: 의존성 없는 WebGL1 로우폴리 엔진(세로 240줄, 꼭짓점 격자, 15비트 디더). `room3d/`는 플레이어 방, `client/src/scenes/`는 나머지 장면(타이틀 골목, 4막 PC방, 동생 방, 밤 끝 방, 2007년 골목)이다. 새 장면은 `SceneDef`(prepaint → build → frame)로 만들고 `SceneCanvas`로 그린다. WebGL이 없으면 예전 그림이나 빈 화면으로 대신한다.
- 회원끼리 떠드는 대사는 `content/chatter/act*.yaml` 대본을 서버(`game/chatter.py`)가 재생한다. LLM을 쓰지 않는다.
- 이어서 접속: 클라이언트가 세션 id·토큰과 장면·자정 선택지를 localStorage에, 대화 줄·쪽지를 sessionStorage에 둔다(`client/src/game/save.ts`). 서버를 다시 켜도 이어 가려면 아래 `SESSION_PERSIST`를 켠다.

---

## 부록: 3D 장면과 대화방 수다 (2026-12-22)

- `client/src/room3d/engine.ts`: WebGL2 엔진 (새 의존성 없음). 장면 → 펜선(`ink.ts`) → 번짐 → 비디오 순으로 거른다. CPU로 그리는 기계에서는 300줄로 낮춘다.
- `client/src/room3d/bake.ts`: 움직이지 않는 물건의 그림자를 Web Worker에서 한 번 굽는다.
- `client/src/room3d/Room.tsx`: 통신 화면을 둘러싼 주인공 방. 방 상태는 클라이언트에만 있고 서버 판정과 상관없다. 이부자리에 누우면 `POST /advance`를 부른다.
- `client/src/scenes/`: 골목(타이틀·엔딩), PC방(4막), 동생 방, 회원 모델(`people.ts`).
- `content/chatter/*.yaml` + `server/app/game/chatter.py`: 회원들끼리의 수다 대본. LLM을 쓰지 않고, 사건 연출 중과 02:22에는 멈춘다. 플레이어가 말하면 대답을 먼저 보낸다.
- `content/chatter/b_recall.yaml` + `server/app/game/recall.py`: 플레이어가 대화방이나 귓속말에서 흘린 자기 얘기(감기, 시험, 라면 등 9가지)를 들은 회원이 다음 밤부터 먼저 꺼낸다. 하룻밤에 하나, 귓속말로 들은 얘기는 귓속말로만. 원문은 저장하지 않고 주제 이름과 들은 사람만 둔다. 입력 기록을 끄면 듣지 않는다. 넷째 밤에는 접속하지 않은 출근중과 날짜가 멈춘 새벽세시가 한 번씩 꺼낸다(`absent`, `again`).
- `content/chatter/a_waited.yaml`: 02:22의 아이디 앞에서 첫마디까지 걸린 시간을 서버가 재 두었다가(`GameSession.waited`) 다음 밤 0000이 접속 통계로 꺼낸다. 쳤다가 지운 것과 아무것도 안 친 것을 구분한다. 입력 기록을 끄면 재지 않는다.
- `content/chatter/c_watched.yaml`: 플레이어가 읽은 글, 연 자료실 파일 수(`logs_opened`), 본 영상, 들춘 서버 로그에 따라 나오는 수다. 조건은 기존 문법(`read_post`, `clue`, `counter_gte`)만 쓴다.
- `game/typo.py` + `content/chatter/d_typo.yaml`: 대화방에서 낸 분명한 오타를 그 말을 본 회원이 하룻밤에 한 번 아는 체한다. 남기는 것은 표의 틀린 말·맞는 말뿐이고, 입력 기록을 끄면 보지 않는다. '몇일'은 일부러 뺐다.
- `game/usage.py` + `content/bbs/act3/bbs_a3_f_usage.md`: 0000의 '이용 현황' 글. 읽는 순간 플레이어의 실제 숫자(보낸 말, 지운 말, 오타 등)를 채운다. 내용은 보이지 않고 수만 센다. 입력 기록을 끄면 '집계 거부'로 적고, 이 글은 모델 근거에 넣지 않는다.
- `game/tally.py` + `content/chatter/e_tally.yaml`: 이용 현황을 읽고 대화방에 오면 별사탕이 지운 말이 몇 줄인지 묻고, 숫자로 답하면 0000이 집계와 견준다(정말 0줄·맞음·그새 늘었음·적음·많음). 숫자가 아니면 아무도 더 묻지 않는다. 4막 `ev_tally_paper`에서 0000이 숫자만 찍힌 종이를 건넨다(`erased_seen` ≥ 1). 0줄이던 사람에게는 `ev_tally_paper_zero`(`erased_none`). 정지 화면 id는 `tally_paper:<수>:<대화명>`이고 `vhs_still`의 `{count}`·`{handle}`은 서버가 채운다(그림은 `client/src/scenes/printout.ts`).
- 조건 `told: {npc, topic}`: 플레이어가 대화방에서 흘린 얘기를 그 사람이 들었나. 4막 `ev_brought`(챙겨 온 물건)가 쓴다.
- 밤 시계는 이벤트 스트림을 읽는 창이 없으면 60초 뒤 멈춘다.
- 마지막 밤(n5)은 시간이나 규칙 위반으로 접속이 끊기지 않는다. 배드 엔딩이거나 엔딩을 골라야 끝난다. 집에서 세 번 어기면 끊는 대신 `ev_leave_home`으로 이어진다. `/events`를 다시 열면 고르지 않은 `choice` step을 맨 먼저 다시 보낸다. 엔딩이 정해지면 스트림은 스스로 닫힌다.
- 고백(`confession`)은 PC방에서 `offline`으로 한 말만 센다. 접속해 있지 않은 사람에게 한 귓속말은 주제(`topic_asked`)로 기록하지 않는다.
- 대답을 만드는 사이 밤·장면·접속 상태가 바뀌면 그 대답은 버린다(`GameSession.place`).
- 어느 주제에도 안 걸린 말은 `written.last_resort`가 받는다: 묻는 말이면 모른다(`dodge_ask`), 상대 본인의 일이거나 4막에서 아직 꺼낼 때가 아닌 주제면 나중에(`dodge_self`), 아니면 들었다(`dodge_say`)고만 한다. 막별 `default`는 그 대사가 없을 때만 쓴다.
- 어떤 일에 대한 써 둔 대사는 그 일이 일어난 뒤에만 쓴다(`written.py` `topic_ready`). 모델 실패 때의 대체 대사도 같다.

- 서버를 다시 켜도 이어 가기: `SESSION_PERSIST=1`이면 `DATABASE_URL` 옆 `*-sessions.db`(0600)에 세션을 남긴다 (`server/app/game/persist.py`). 본명과 지운 문장이 들어 있어 기본은 꺼짐이고, 엔딩을 보거나 유휴 시간이 지나면 지운다. `GameSession`에 프로세스 시계(monotonic) 필드를 더하면 `_TRANSIENT`에도 넣는다.
