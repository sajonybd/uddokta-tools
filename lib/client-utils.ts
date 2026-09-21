import { signOut } from "next-auth/react";

const KNOWN_EXTENSION_IDS = [
  "naolbfdgjgfehcjeojagkoipnbokgjni", // Official Chrome Web Store ID
  "bmlbeboaildoiibdnkcighnpfkoobpph", // Local development ID
  "ijdlbkhdajhkdlpjhjhddmnknjmnmlnp", // Backup ID
];

export async function handleSecureLogout(callbackUrl: string = "/login") {
  if (typeof window !== "undefined") {
    try {
      // 1. Direct sendMessage to known IDs
      if (window.chrome && window.chrome.runtime && window.chrome.runtime.sendMessage) {
        for (const extId of KNOWN_EXTENSION_IDS) {
          try {
            (window.chrome.runtime.sendMessage as any)(extId, { type: "LOGOUT" }, () => {});
          } catch (_) {}
        }
      }

      // 2. PostMessage bridge to content script with wipe completion listener
      await new Promise<void>((resolve) => {
        let finished = false;
        const handler = (event: MessageEvent) => {
          if (event.data?.type === "UDDOKTABD_LOGOUT_DONE") {
            finished = true;
            window.removeEventListener("message", handler);
            resolve();
          }
        };

        window.addEventListener("message", handler);
        window.postMessage({ type: "UDDOKTABD_LOGOUT" }, "*");

        setTimeout(() => {
          if (!finished) {
            window.removeEventListener("message", handler);
            resolve();
          }
        }, 500);
      });
    } catch (e) {
      console.error("Failed to notify extension of logout", e);
    }
  }
  
  await signOut({ callbackUrl });
}


