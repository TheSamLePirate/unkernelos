import { createAudioOut, type AudioOut } from "unkernel";

/**
 * The guest's speaker: unkernel's Web Audio sink (an AudioWorklet fed from a
 * shared ring in worker mode). It outlives the machine, so it is made once and
 * handed to every boot.
 */
export class GuestAudioEngine {
  private out: AudioOut | null = null;
  private muted = false;

  /** The sink for createKernel({ sound }). */
  public get sink(): AudioOut {
    this.out ??= createAudioOut({ muted: this.muted });
    return this.out;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.out) this.out.muted = muted;
  }

  public getState(): { muted: boolean; playing: boolean; state: AudioOut["state"] } {
    return {
      muted: this.muted,
      playing: this.out?.playing ?? false,
      state: this.out?.state ?? "idle",
    };
  }

  public dispose(): void {
    void this.out?.close();
    this.out = null;
  }
}
