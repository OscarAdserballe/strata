// A share link's page: the room's own reader, read-only, for one source and its primer, opened by whoever holds the link.
import "./vendor/fonts/fonts.css";
import "katex/dist/katex.min.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./surfaces/reader/reader.css";
import "./capabilities/live/live.css";
import "./engines/prose/prose.css";
import "./engines/prose/blocks.css";
import "./engines/pdf/pdf.css";
import "./surfaces/share/share.css";
import { createRoot } from "react-dom/client";
import Share from "./surfaces/share/Share.tsx";

// the base comes in an attribute, not an inline script: the room's script policy stays nonce-only
window.STRATA_BASE = document.documentElement.dataset.base || "/";
createRoot(document.getElementById("share")!).render(<Share />);
