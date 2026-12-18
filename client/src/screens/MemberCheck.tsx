// 1막 Y2K 회원정보 재확인. 본명 → 대화명 순으로 묻는다.
// 생년월일은 장식이라 서버로 보내지 않는다 (SignupAction).
import { useState } from "react";
import { useGame } from "../game/GameProvider";
import { Prompt } from "./Prompt";

type Step = "real_name" | "handle";

export function MemberCheck() {
  const { act } = useGame();
  const [step, setStep] = useState<Step>("real_name");
  const [realName, setRealName] = useState("");

  return (
    <div>
      <div className="hi">[공지] Y2K 대비 회원정보 재확인 (12월 31일까지)</div>
      <div> </div>
      <div>2000년 전환에 대비하여 회원정보를 다시 확인합니다.</div>
      <div> </div>
      <div>본명     : {realName}</div>
      {step === "handle" && <div>대화명   : </div>}
      <div className="dim">가입일   : 1999.09.14</div>
      <div> </div>
      {step === "real_name" ? (
        <Prompt
          key="real_name"
          label="본명을 입력하십시오 > "
          maxLength={10}
          onSubmit={(t) => {
            setRealName(t);
            setStep("handle");
          }}
        />
      ) : (
        <Prompt
          key="handle"
          label="대화명을 입력하십시오 > "
          maxLength={12}
          onSubmit={(t) => void act({ type: "signup", real_name: realName, handle: t })}
        />
      )}
    </div>
  );
}
