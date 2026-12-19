// 환경 설정. 소리, 화면 효과, 입력 기록. 브라우저에만 저장하고 서버로 보내지 않는다.
export interface Settings {
  /** 소리 0~5 (0이면 끔) */
  sound: number;
  /** 화면 효과 0~5 (0이면 끔) */
  fx: number;
  /** 입력 기록 남기기. 끄면 지운 문장 등을 서버로 보내지 않는다. */
  record: boolean;
}

export const LEVELS = 5;
export const DEFAULT_SETTINGS: Settings = { sound: 3, fx: 3, record: true };
const KEY = "hgxwch.settings";

const level = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= LEVELS ? v : d);

export function parseSettings(raw: string | null): Settings {
  try {
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return {
      sound: level(o.sound, DEFAULT_SETTINGS.sound),
      fx: level(o.fx, DEFAULT_SETTINGS.fx),
      record: typeof o.record === "boolean" ? o.record : DEFAULT_SETTINGS.record,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export const loadSettings = (): Settings => parseSettings(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));
export const saveSettings = (s: Settings) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 저장이 막혀도 이번 접속에서는 적용된다 */
  }
};

/** 번호 메뉴에서 항목을 고를 때마다 한 칸 올라가고, 끝에서 0(끔)으로 돌아간다. */
export const cycle = (v: number) => (v >= LEVELS ? 0 : v + 1);

/** 표시용 막대. 예: ●●●○○ */
export const bar = (v: number) => "●".repeat(v) + "○".repeat(LEVELS - v);

/** 화면 효과 단계를 CRT 강도(0~1)로. 단계 3이 기존 기본값 0.6. */
export const fxIntensity = (fx: number) => Math.min(1, Math.max(0, fx / LEVELS));
/** 소리 단계를 층 음량으로. 상한(MAX_GAIN)은 엔진이 다시 자른다. */
export const soundGain = (sound: number) => (Math.min(LEVELS, Math.max(0, sound)) / LEVELS) * 0.5;
