import "./surfaces/lake/lake.css";
import { createRoot } from "react-dom/client";
import { beacon, stampSession, StrataPath } from "./data/api.ts";
import { watchLake } from "./data/entities/lake.ts";
import { sendSamplesWith } from "./platform/rum.ts";
import Lake from "./surfaces/lake/Lake.tsx";

stampSession();
watchLake();
sendSamplesWith(beacon);
// the worker keeps the page and its last answer, so the next new tab opens without waiting on the server
if ("serviceWorker" in navigator) { void navigator.serviceWorker.register(StrataPath("/sw.js"), { scope: StrataPath("/"), updateViaCache: "none" }).catch(() => {}); }
createRoot(document.getElementById("lake")!).render(<Lake />);
