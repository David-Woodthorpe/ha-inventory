<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import Icon from './Icon.svelte';

  let {
    action,
    targetName,
    targetId,
    kind = 'photo',
    title = 'Upload'
  }: {
    action: string;
    targetName: 'item_id' | 'location_id';
    targetId: string;
    kind?: 'photo' | 'document' | 'auto';
    title?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let selectedKind = $state(kind === 'auto' ? 'photo' : kind);
  let fileInput = $state<HTMLInputElement>();
  let nativeCameraInput = $state<HTMLInputElement>();
  let previewUrl = $state<string | null>(null);
  let previewName = $state('');

  let cameraOpen = $state(false);
  let cameraError = $state('');
  let cameraBusy = $state(false);
  let cameraReady = $state(false);
  let videoEl = $state<HTMLVideoElement>();
  let devices = $state<MediaDeviceInfo[]>([]);
  let deviceId = $state('');

  const isPhoto = $derived(selectedKind === 'photo');
  let stream: MediaStream | null = null;

  function stopStream() {
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (videoEl) videoEl.srcObject = null;
    cameraReady = false;
  }

  function closeCamera() {
    stopStream();
    cameraOpen = false;
    cameraError = '';
  }

  function describeCameraError(error: unknown): string {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return 'Camera access was blocked. Allow it in your browser’s site settings, or choose a file below.';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return 'No camera was found. Connect one, or choose a file below.';
    }
    if (name === 'NotReadableError') {
      return 'The camera could not be started — another app may be using it.';
    }
    return 'The camera could not be started. Choose a file below instead.';
  }

  async function startCamera(id?: string) {
    stopStream();
    cameraBusy = true;
    cameraError = '';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: id
          ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1440 } }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1440 }
            },
        audio: false
      });
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});
      }
      const all = await navigator.mediaDevices.enumerateDevices();
      devices = all.filter((entry) => entry.kind === 'videoinput');
      const settings = stream.getVideoTracks()[0]?.getSettings();
      if (settings?.deviceId) deviceId = settings.deviceId;
    } catch (error) {
      cameraError = describeCameraError(error);
    } finally {
      cameraBusy = false;
    }
  }

  async function openCamera() {
    cameraError = '';
    // getUserMedia needs a secure context. On plain HTTP (a LAN address) fall
    // back to the phone's camera app through a capture input.
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      nativeCameraInput?.click();
      return;
    }
    cameraOpen = true;
    // Wait for the <video> element to exist before attaching the stream.
    await tick();
    await startCamera(deviceId || undefined);
  }

  function stamp(): string {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }

  function showPreview(file: File) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewName = file.name;
    previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    previewName = '';
  }

  function attachFile(file: File) {
    if (!fileInput) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
    showPreview(file);
  }

  function onNativeCameraChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) attachFile(file);
    input.value = '';
  }

  function capturePhoto() {
    const video = videoEl;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          cameraError = 'Could not capture a frame. Try again.';
          return;
        }
        attachFile(
          new File([blob], `photo-${stamp()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
        );
        closeCamera();
      },
      'image/jpeg',
      0.92
    );
  }

  function onFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) showPreview(file);
    else clearPreview();
  }

  function onKindChange() {
    if (!isPhoto) closeCamera();
  }

  onDestroy(() => {
    stopStream();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  });
</script>

<form
  class="upload-zone"
  method="POST"
  {action}
  enctype="multipart/form-data"
  onsubmit={closeCamera}
>
  <input type="hidden" name={targetName} value={targetId} />
  <div class="row-between">
    <strong class="small">{title}</strong>
    {#if kind === 'auto'}
      <select class="select" name="kind" bind:value={selectedKind} onchange={onKindChange} style="width:auto;height:32px;font-size:12px;padding:0 28px 0 9px;">
        <option value="photo">Photo</option>
        <option value="document">Document</option>
      </select>
    {:else}
      <input type="hidden" name="kind" value={kind} />
    {/if}
  </div>

  {#if isPhoto}
    <div class="row">
      <button class="btn btn-sm" type="button" onclick={openCamera}>
        <Icon name="camera" size={14} />
        Take photo
      </button>
      <span class="small faint">or choose a file below</span>
    </div>
  {/if}

  {#if cameraOpen}
    <div class="camera-panel">
      <video
        bind:this={videoEl}
        class="camera-video"
        autoplay
        playsinline
        muted
        hidden={!!cameraError}
        aria-label="Camera preview"
        onloadedmetadata={() => (cameraReady = true)}
      ></video>
      {#if devices.length > 1}
        <select
          class="select"
          value={deviceId}
          onchange={(event) => startCamera(event.currentTarget.value || undefined)}
          aria-label="Camera"
          style="height:32px;font-size:12px;"
        >
          {#each devices as device, index (device.deviceId)}
            <option value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>
          {/each}
        </select>
      {/if}
      {#if cameraError}
        <p class="camera-error">{cameraError}</p>
      {/if}
      <div class="camera-actions">
        <button
          class="btn btn-sm"
          type="button"
          onclick={capturePhoto}
          disabled={cameraBusy || !!cameraError || !cameraReady}
        >
          <Icon name="camera" size={14} />
          Capture
        </button>
        <button class="btn btn-ghost btn-sm" type="button" onclick={closeCamera}>Cancel</button>
      </div>
    </div>
  {/if}

  {#if previewUrl}
    <div class="upload-preview">
      <img src={previewUrl} alt="" />
      <span class="name" title={previewName}>{previewName}</span>
      <button
        class="icon-btn"
        type="button"
        aria-label="Discard selected photo"
        onclick={() => {
          if (fileInput) fileInput.value = '';
          clearPreview();
        }}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  {/if}

  <!-- Used when a live stream is unavailable (plain HTTP): opens the phone's camera app. -->
  <input
    bind:this={nativeCameraInput}
    type="file"
    accept="image/*"
    capture="environment"
    onchange={onNativeCameraChange}
    hidden
  />
  <input
    bind:this={fileInput}
    type="file"
    name="file"
    required
    accept={isPhoto ? 'image/*' : undefined}
    onchange={onFileChange}
  />
  <input class="input" name="caption" placeholder="Caption (optional)" style="height:34px;font-size:12.5px;" />
  <button class="btn btn-sm" type="submit">
    <Icon name="upload" size={14} />
    Upload
  </button>
</form>
