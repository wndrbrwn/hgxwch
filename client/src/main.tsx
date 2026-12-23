import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createApiClient } from "./api";
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root 없음");

// 확인용 시험판(vite --mode tour)에서만 밤을 고르는 막대가 붙는다. 다른 빌드에는 이 코드가 들어가지 않는다
const screen =
  import.meta.env.VITE_API_MODE === "tour"
    ? import("./tour/TourApp").then(({ TourApp }) => <TourApp />)
    : createApiClient().then((api) => <App api={api} title />);
void screen.then((el) => createRoot(root).render(<StrictMode>{el}</StrictMode>));
