"use client";
import { useCreateParam } from "@/lib/use-create-param";
import { openQuickCapture, openVoiceCapture } from "@/lib/ui-store";
import { openFocus } from "@/components/focus/focus-timer";

/**
 * Home-screen shortcuts (manifest.webmanifest) open pages with `?do=…`:
 * capture → Quick capture, voice → Quick capture listening, focus → Start focus.
 */
export function LaunchActions() {
  useCreateParam("do", (v) => {
    if (v === "capture") openQuickCapture();
    else if (v === "voice") openVoiceCapture();
    else if (v === "focus") openFocus();
  });
  return null;
}
