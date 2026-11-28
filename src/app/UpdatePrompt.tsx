import { useRegisterSW } from "virtual:pwa-register/react";

/** Tells the founder when a new version is ready instead of swapping code mid-task. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-xl bg-obsidian px-4 py-3 text-sm text-ivory shadow-lg md:bottom-6">
      <span className="flex-1">A new version of KINZA HQ is ready.</span>
      <button className="rounded-lg px-2 py-1 text-ivory/70 hover:text-ivory" onClick={() => setNeedRefresh(false)}>
        Later
      </button>
      <button className="rounded-lg bg-ivory px-3 py-1.5 font-medium text-obsidian" onClick={() => void updateServiceWorker(true)}>
        Update
      </button>
    </div>
  );
}
