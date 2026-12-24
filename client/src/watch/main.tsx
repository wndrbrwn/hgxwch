import { createRoot } from "react-dom/client";
import { WatchGame } from "./WatchGame";
import "../styles.css";
import "./watch.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root 없음");
createRoot(root).render(<WatchGame />);
