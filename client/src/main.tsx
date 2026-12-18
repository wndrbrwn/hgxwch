import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

function Boot() {
  return <pre className="term">누리넷</pre>;
}

const root = document.getElementById("root");
if (!root) throw new Error("#root 없음");
createRoot(root).render(
  <StrictMode>
    <Boot />
  </StrictMode>,
);
