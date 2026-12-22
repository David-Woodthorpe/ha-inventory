<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from './Icon.svelte';
  import { createQrReader, drawScaled, locationIdFromScan, readQrFromFile } from '$lib/scan';

  let {
    title = 'Scan a label',
    onlocation
  }: {
    title?: string;
    /** Return a message to keep scanning, or nothing to accept the label and close. */
    onlocation: (id: string) => string | void;
  } = $props();

  let dialog: HTMLDialogElement;
  let video = $state<HTMLVideoElement>();
  let photoInput: HTMLInputElement;
  let live = $state(false);
  let busy = $state(false);
  let message = $state('');
  let stream: MediaStream | null = null;
  // Bumped on every open and close, so work left over from an earlier session stops.
  let session = 0;

  export async function open() {
    stop();
    const current = session;
    message = '';
    dialog.showModal();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      message = 'Live scanning needs an HTTPS address. Take a photo of the label instead.';
      return;
    }
    busy = true;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      if (current !== session || !video) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = opened;
      live = true;
      video.srcObject = opened;
      await video.play().catch(() => {});
      void scan(current, video);
    } catch (error) {
      if (current !== session) return;
      const name = error instanceof DOMException ? error.name : '';
      message =
        name === 'NotAllowedError'
          ? 'Camera access is blocked here. Allow it, or take a photo of the label instead.'
          : 'The camera could not be started. Take a photo of the label instead.';
    } finally {
      if (current === session) busy = false;
    }
  }

  async function scan(current: number, source: HTMLVideoElement) {
    const canvas = document.createElement('canvas');
    try {
      const read = await createQrReader();
      while (current === session) {
        if (source.videoWidth) {
          drawScaled(canvas, source, source.videoWidth, source.videoHeight, 800);
          const text = await read(canvas);
          if (current !== session) return;
          if (text && accept(text)) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    } catch {
      if (current !== session) return;
      stop();
      message = 'Live scanning stopped working. Take a photo of the label instead.';
    }
  }

  function accept(text: string): boolean {
    const id = locationIdFromScan(text);
    const problem = id ? onlocation(id) : 'That isn’t a location label from this app.';
    if (problem) {
      message = problem;
      return false;
    }
    close();
    return true;
  }

  async function onPhoto() {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (!file) return;
    const current = session;
    busy = true;
    message = '';
    try {
      const text = await readQrFromFile(file);
      if (current !== session) return;
      if (text) accept(text);
      else message = 'No QR code found. Move closer, keep the label flat and try again.';
    } catch {
      if (current === session) message = 'That photo could not be read. Try another one.';
    } finally {
      if (current === session) busy = false;
    }
  }

  function stop() {
    session += 1;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    live = false;
    busy = false;
  }

  // Turn the camera off here rather than waiting for the dialog's close event,
  // which browsers can hold back while the page is not being drawn.
  function close() {
    stop();
    dialog.close();
  }

  onDestroy(stop);
</script>

<dialog bind:this={dialog} class="scan-dialog" aria-labelledby="scan-title" oncancel={stop} onclose={stop}>
  <div class="scan-head">
    <h2 id="scan-title">{title}</h2>
    <button class="icon-btn" type="button" aria-label="Close scanner" onclick={close}>
      <Icon name="x" size={20} />
    </button>
  </div>

  <video bind:this={video} class="camera-video" autoplay playsinline muted hidden={!live} aria-label="Camera preview"
  ></video>

  <p class="scan-message" role="status">
    {message || (live ? 'Point the camera at a QR label.' : busy ? 'Working…' : '')}
  </p>

  <button class="btn" class:btn-primary={!live} type="button" disabled={busy} onclick={() => photoInput.click()}>
    <Icon name="camera" size={16} />
    Take a photo instead
  </button>
  <input bind:this={photoInput} type="file" accept="image/*" capture="environment" onchange={onPhoto} hidden />
</dialog>

<style>
  .scan-dialog {
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    margin: auto;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
  }

  .scan-dialog::backdrop {
    background: rgba(0, 0, 0, 0.6);
  }

  .scan-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }

  .scan-head h2 {
    margin: 0;
    font-size: 17px;
  }

  .scan-head .icon-btn {
    width: 44px;
    height: 44px;
  }

  .scan-dialog .camera-video {
    max-height: 55dvh;
  }

  .scan-message {
    min-height: 1.5em;
    margin: 10px 0;
    font-size: 14px;
    color: var(--text-soft);
  }

  .scan-dialog > .btn {
    width: 100%;
    min-height: 44px;
  }
</style>
