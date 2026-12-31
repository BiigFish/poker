import { createRoot } from "react-dom/client";
import { Home } from "./Home.tsx";
import { Room } from "./Room.tsx";
import "@fontsource-variable/archivo";
import "./styles.css";

const code = location.pathname.match(/^\/t\/([A-Za-z]{6})\/?$/)?.[1]?.toUpperCase();
createRoot(document.getElementById("root")!).render(code ? <Room code={code} /> : <Home />);
