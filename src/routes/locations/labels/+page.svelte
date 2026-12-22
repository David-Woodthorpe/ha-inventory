<script lang="ts">
  import { page } from '$app/state';
  import type { PageData } from './$types';
  import Icon from '$lib/components/Icon.svelte';
  import { plural } from '$lib/format';
  import { withBase } from '$lib/paths';

  let { data }: { data: PageData } = $props();

  const h = (path: string) => withBase(page.data.ingressPath ?? '', path);
  const sizes = { small: 18, medium: 25, large: 40 };
  let size = $state<keyof typeof sizes>('medium');
  let skipped = $state<string[]>([]);
  const chosen = $derived(data.labels.filter((label) => !skipped.includes(label.id)).length);

  function toggle(id: string) {
    skipped = skipped.includes(id) ? skipped.filter((entry) => entry !== id) : [...skipped, id];
  }

  function toggleAll() {
    skipped = chosen === 0 ? [] : data.labels.map((label) => label.id);
  }
</script>

<svelte:head>
  <title>QR labels · Inventory</title>
</svelte:head>

<nav class="breadcrumbs no-print" aria-label="Breadcrumb">
  <a href={h('/locations')}>Locations</a>
  {#if data.root}
    <span class="sep">/</span>
    <a href={h(`/locations/${data.root.id}`)}>{data.root.name}</a>
  {/if}
  <span class="sep">/</span>
  <span>QR labels</span>
</nav>

<div class="page-head no-print">
  <div>
    <h1 class="page-title">QR labels</h1>
    <p class="page-sub">
      Stick one on each drawer, then scan it to see what’s inside.
    </p>
  </div>
</div>

{#if data.labels.length === 0}
  <div class="card"><div class="empty"><h3>No locations to label yet</h3></div></div>
{:else}
  <div class="label-tools no-print">
    <label class="label-size">
      <span class="label">Code size</span>
      <select class="select" bind:value={size}>
        <option value="small">Small (18 mm)</option>
        <option value="medium">Medium (25 mm)</option>
        <option value="large">Large (40 mm)</option>
      </select>
    </label>
    <button class="btn" type="button" onclick={toggleAll}>{chosen === 0 ? 'Select all' : 'Select none'}</button>
    <button class="btn btn-primary" type="button" disabled={chosen === 0} onclick={() => window.print()}>
      <Icon name="printer" size={15} />
      Print {plural(chosen, 'label')}
    </button>
  </div>

  {#if !data.base}
    <div class="alert alert-info no-print label-note" role="status">
      <Icon name="info" size={17} />
      <div>
        <strong>These labels work with the Scan button in this app.</strong>
        For codes your phone’s own camera can open too, give port 3000 a number in the add-on’s Network
        settings and set <code>public_url</code> to that address, for example
        <code>http://homeassistant.local:3000</code>, before printing. Anyone on your network can then
        open the app without signing in.
      </div>
    </div>
  {:else if data.loopback}
    <div class="alert alert-warning no-print label-note" role="status">
      <Icon name="alert" size={17} />
      <div>
        These codes point to <code>{data.base}</code>, which a phone’s own camera can’t open. The Scan
        button in this app still reads them. For both, open this page using the computer’s network
        address, or set <code>PUBLIC_BASE_URL</code>, before printing.
      </div>
    </div>
  {:else}
    <p class="small muted no-print label-note">
      Codes open <code>{data.base}</code>. If that address changes, the Scan button in this app
      still reads the labels, but a phone’s own camera won’t.
    </p>
  {/if}

  <div class="label-sheet" style={`--qr: ${sizes[size]}mm;`}>
    {#each data.labels as label (label.id)}
      {@const included = !skipped.includes(label.id)}
      <label class="qr-label" class:skipped={!included}>
        <input
          class="no-print"
          type="checkbox"
          checked={included}
          onchange={() => toggle(label.id)}
          aria-label={`Print the label for ${label.name}`}
        />
        <svg
          viewBox={`0 0 ${label.qr.size} ${label.qr.size}`}
          shape-rendering="crispEdges"
          role="img"
          aria-label={`QR code for ${label.name}`}
        >
          <path d={label.qr.path} />
        </svg>
        <span class="qr-text">
          <strong>{label.name}</strong>
          {#if label.code && label.code !== label.name}<span class="mono">{label.code}</span>{/if}
          {#if label.parent}<span class="qr-parent">{label.parent}</span>{/if}
        </span>
      </label>
    {/each}
  </div>
{/if}

<style>
  .label-tools {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 9px;
  }

  .label-size {
    display: grid;
    gap: 5px;
  }

  .label-tools :is(.btn, .select) {
    min-height: 44px;
  }

  .label-tools .select {
    font-size: 16px;
  }

  .label-note {
    margin: 14px 0;
    overflow-wrap: anywhere;
  }

  .label-sheet {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--qr) + 42mm)), 1fr));
    gap: 3mm;
  }

  /* Labels stay black on white in dark mode: scanners need the contrast. */
  .qr-label {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2mm;
    padding: 1mm 3mm 1mm 1mm;
    border: 1px dashed #9aa39c;
    border-radius: 2mm;
    background: #fff;
    color: #000;
    cursor: pointer;
    break-inside: avoid;
  }

  .qr-label svg {
    flex: none;
    width: var(--qr);
    height: var(--qr);
  }

  .qr-label input {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 18px;
    height: 18px;
  }

  .qr-label.skipped {
    opacity: 0.4;
  }

  .qr-text {
    display: flex;
    flex-direction: column;
    gap: 0.5mm;
    min-width: 0;
    padding-right: 22px;
    font-size: 9pt;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .qr-text strong {
    font-size: 12pt;
  }

  .qr-parent {
    font-size: 7.5pt;
    color: #444;
  }

  @media print {
    /* Dark mode must not print a black page. */
    :global(html),
    :global(body) {
      background: #fff !important;
    }

    .no-print,
    .qr-label.skipped {
      display: none;
    }

    .qr-text {
      padding-right: 0;
    }
  }
</style>
