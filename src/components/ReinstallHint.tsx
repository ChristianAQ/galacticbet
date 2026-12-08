import { X } from "lucide-react";
import { useState } from "react";

const KEY = "galacticbet:reinstall-hint";

/**
 * Installed before the status bar became solid (index.html): iOS keeps the old
 * «black-translucent» bar until the app is added to the home screen again, and
 * iOS 26.1+ draws a grey fade over the top of the app there. Only that install
 * runs under the status bar (a top safe area in portrait), so only it is told.
 */
function staleInstall() {
  try {
    if (!("standalone" in navigator) || !(navigator as Navigator & { standalone?: boolean }).standalone) return false;
    if (localStorage.getItem(KEY) === "seen") return false;
    if (window.innerWidth > window.innerHeight) return false;
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top)";
    document.body.append(probe);
    const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
    probe.remove();
    return top > 20;
  } catch {
    return false;
  }
}

/** Whether to show the hint, and how to put it away for good. */
export function useReinstallHint() {
  const [show, setShow] = useState(staleInstall);
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, "seen");
    } catch {
      /* Private mode: it just shows again next time. */
    }
    setShow(false);
  };
  return [show, dismiss] as const;
}

export function ReinstallHint({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="toast is-update" role="status">
      <p>
        Para quitar el velo gris de arriba, borra GalacticBet de la pantalla de inicio y añádela otra vez desde
        Safari. Tendrás que volver a iniciar sesión.
      </p>
      <button type="button" className="toast-action" onClick={onDismiss}>
        Entendido
      </button>
      <button type="button" onClick={onDismiss} aria-label="Cerrar aviso">
        <X size={16} />
      </button>
    </div>
  );
}
