# 외부 도구용 프롬프트 (사진·목소리·손글씨)

코드로 만들 수 없는 에셋용 프롬프트예요. 이미지·음성 생성 서비스에 그대로 넣고, 결과가 마음에 안 들면 괄호 안 값만 바꿔 다시 돌리세요.
생성물은 `docs/`에 적힌 "AI 에셋 금지" 규칙과 충돌하니, 쓰기 전에 사람이 `docs/` 규칙을 먼저 고쳐야 해요.

## 1. VHS 스틸 (이미지 생성)

공통 접미사: `1999 home video camcorder footage, VHS tape, low resolution 640x480, interlacing artifacts, color bleeding, tracking noise, slightly overexposed flash, grainy, no text, no watermark`

- 거실: `A cramped Korean apartment living room at night, a CRT television glowing in the dark, floral wallpaper, a corded phone on a low table, nobody visible, ` + 공통 접미사
- PC방 카운터: `Interior of a late-1990s Korean PC bang, rows of beige CRT monitors, cigarette haze, fluorescent ceiling light, empty counter in the foreground, ` + 공통 접미사
- 복도: `A narrow apartment hallway at night, single flickering fluorescent tube, one door slightly open at the end, ` + 공통 접미사
- 스티커사진: `Korean photo sticker booth strip from 1999, four small frames of two friends in school uniforms, faces blurred by low resolution, glittery heart borders, faded print, ` (인물은 얼굴이 흐리게)

팁: 사람 얼굴이 선명하면 "AI 느낌"이 나요. `faces out of focus` 또는 `back turned to camera`를 넣어 얼굴을 숨기세요.

## 2. 목소리 (음성 생성)

- 런던.wav: `A calm adult woman reading a short English sentence over a bad telephone line, low bitrate, hiss, slight echo, flat unemotional delivery.`
- 테이프 끝 목소리: `A tired middle-aged man whispering in Korean close to the microphone, tape hiss, slowed slightly, long pauses between words.`
- 설정 팁: 음성은 감정을 억누른 낭독 톤이 가장 오싹해요. 생성 후 `tape_hiss.wav`를 겹치고 8kHz로 다운샘플하면 오래된 녹음처럼 들려요.

```bash
ffmpeg -i voice.wav -ar 8000 -ac 1 voice_lofi.wav
```

## 3. 손글씨

이미지 생성보다 **손글씨 폰트**가 안정적이에요. 인물마다 다른 폰트를 배정하세요.

- 편지: 얇고 불안정한 펜글씨체
- 수첩: 둥글고 어린 필체
- 테이프 라벨: 굵은 네임펜체

폰트 서비스에서 라이선스가 상업 이용 가능한지 확인하고, 파일에 출처를 적어 두세요.
