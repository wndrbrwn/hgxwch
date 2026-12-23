// 1막 Y2K 회원정보 재확인. 본명 → 대화명 순으로 묻는다.
// 생년월일은 장식이라 서버로 보내지 않는다 (SignupAction).
import * as T from "../text/front";
import { useRef, useState } from "react";
import { useGame } from "../game/GameProvider";
import { Prompt } from "./Prompt";

type Step = "real_name" | "handle";

/**
 * 동호회 회원이 이미 쓰는 대화명 (content/characters의 handle). 같은 대화명으로 가입하면 대화방에서 누가 말했는지 섞인다.
 * 서버가 따로 막기 전까지 가입 화면에서 막는다. 영문은 대소문자를 가리지 않는다
 */
export const TAKEN_HANDLES = ["브릿팝", "별사탕", "출근중", "새벽세시", "은하수", "HGXWCH", "물고기자리", "0000", "PC방 사장"];

export function handleTaken(h: string): boolean {
  const k = h.trim().replace(/★/g, "").toLowerCase();
  return TAKEN_HANDLES.some((x) => x.toLowerCase() === k);
}

export function MemberCheck() {
  const { act } = useGame();
  const [step, setStep] = useState<Step>("real_name");
  const [realName, setRealName] = useState("");
  const sending = useRef(false);
  const [note, setNote] = useState<string | null>(null);

  return (
    <div>
      <div className="hi">{T.SIGNUP.title}</div>
      <div> </div>
      <div>{T.SIGNUP.body}</div>
      <div> </div>
      <div>{T.realNameLine(step === "handle" ? realName : "")}</div>
      {step === "handle" && <div>{T.SIGNUP.handle}</div>}
      <div className="dim">{T.SIGNUP.joined}</div>
      <div> </div>
      {step === "real_name" ? (
        <Prompt
          key="real_name"
          label={T.SIGNUP.askName}
          maxLength={10}
          onSubmit={(t) => {
            setRealName(t);
            setStep("handle");
          }}
        />
      ) : (
        <>
          {note && <div className="sys">{note}</div>}
          <Prompt
            key="handle"
            label={T.SIGNUP.askHandle}
            maxLength={12}
            onBack={() => {
              setNote(null);
              setStep("real_name");
            }}
            onSubmit={(t) => {
              if (handleTaken(t)) return setNote(T.HANDLE_TAKEN);
              if (sending.current) return;
              sending.current = true;
              setNote(null);
              void act({ type: "signup", real_name: realName, handle: t }).then((res) => {
                sending.current = false;
                if (!res?.accepted) setNote(T.SIGNUP_FAILED);
              });
            }}
          />
        </>
      )}
    </div>
  );
}
