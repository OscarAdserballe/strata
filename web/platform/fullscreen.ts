/** Fills the screen with Strata, or gives the screen back. */
export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else if (document.fullscreenEnabled) void document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}
