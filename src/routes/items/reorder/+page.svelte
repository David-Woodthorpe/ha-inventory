<script lang="ts">
  import { page } from '$app/state';
  import type { PageData } from './$types';
  import Icon from '$lib/components/Icon.svelte';
  import { formatNumber, plural } from '$lib/format';
  import { withBase } from '$lib/paths';
  import type { Item } from '$lib/types';

  let { data }: { data: PageData } = $props();
  let copied = $state('');

  const h = (path: string) => withBase(page.data.ingressPath ?? '', path);
  const partCode = (item: Item) => [item.manufacturer, item.mpn].filter(Boolean).join(' ') || item.sku;

  const listText = $derived(
    data.groups
      .map((group) =>
        [
          group.supplier,
          ...group.items.map((item) => {
            const code = partCode(item);
            return `- ${item.name}${code ? ` (${code})` : ''}: have ${formatNumber(item.quantity)}, minimum ${formatNumber(item.min_quantity)} ${item.unit}`;
          })
        ].join('\n')
      )
      .join('\n\n')
  );

  async function copyList() {
    try {
      await navigator.clipboard.writeText(listText);
      copied = 'List copied';
    } catch {
      // The clipboard API needs HTTPS; plain HTTP still allows a selection copy.
      const area = document.createElement('textarea');
      area.value = listText;
      document.body.append(area);
      area.select();
      copied = document.execCommand('copy') ? 'List copied' : 'Could not copy the list';
      area.remove();
    }
  }
</script>

<svelte:head>
  <title>Reorder list · Inventory</title>
</svelte:head>

<div class="page-head">
  <div>
    <h1 class="page-title">Reorder list</h1>
    <p class="page-sub">
      {plural(data.total, 'item')} at or below the low-stock threshold, grouped by supplier.
    </p>
  </div>
  {#if data.total}
    <div class="page-actions">
      <button class="btn" type="button" onclick={copyList}>
        <Icon name="file" size={16} />
        Copy list
      </button>
      <button class="btn" type="button" onclick={() => window.print()}>
        <Icon name="printer" size={16} />
        Print
      </button>
    </div>
  {/if}
</div>

<p class="small muted copied" role="status">{copied}</p>

{#each data.groups as group (group.supplier)}
  <section class="card" style="margin-bottom: 16px;">
    <div class="card-head">
      <h2>{group.supplier}</h2>
      <span class="hint">{plural(group.items.length, 'item')}</span>
    </div>
    <ul>
      {#each group.items as item (item.id)}
        <li>
          <div class="what">
            <a class="cell-title" href={h(`/items/${item.id}`)}>{item.name}</a>
            {#if partCode(item)}<div class="small muted mono">{partCode(item)}</div>{/if}
            {#if item.supplier_url}
              <a class="link small" href={item.supplier_url} target="_blank" rel="noopener noreferrer">
                Open supplier page
              </a>
            {/if}
          </div>
          <div class="have">
            <span class="qty" class:zero={item.quantity <= 0} class:low={item.low_stock}>
              {formatNumber(item.quantity)} {item.unit}
            </span>
            <div class="small muted">minimum {formatNumber(item.min_quantity)}</div>
          </div>
        </li>
      {/each}
    </ul>
  </section>
{:else}
  <div class="card">
    <div class="empty">
      <div class="empty-icon"><Icon name="check" size={24} /></div>
      <h3>Nothing to reorder</h3>
      <p>Items appear here when they reach their low-stock threshold.</p>
    </div>
  </div>
{/each}

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 22px;
    break-inside: avoid;
  }

  li + li {
    border-top: 1px solid var(--border);
  }

  .what {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .what a {
    display: inline-block;
    padding-block: 4px;
  }

  .have {
    flex: none;
    text-align: right;
  }

  .copied:empty {
    display: none;
  }
</style>
