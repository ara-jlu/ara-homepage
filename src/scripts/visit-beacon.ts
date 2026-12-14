// 演出の main.ts とは別のスクリプトにして、演出が失敗しても送れるようにする。
import { sendVisit } from "./visit";

let storage: Storage | null = null;
try {
  storage = window.sessionStorage;
} catch {
  storage = null;
}
if (typeof navigator.sendBeacon === "function") sendVisit(location, storage, (url, body) => navigator.sendBeacon(url, body));
