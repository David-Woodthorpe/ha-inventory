<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import type { PageData } from './$types';
  import Icon from '$lib/components/Icon.svelte';
  import ItemThumb from '$lib/components/ItemThumb.svelte';
  import LocationSelect from '$lib/components/LocationSelect.svelte';
  import ScanDialog from '$lib/components/ScanDialog.svelte';
  import { formatDate, formatMoney, formatNumber, plural } from '$lib/format';
  import { withBase } from '$lib/paths';

  let { data }: { data: PageData } = $props();

  const h = (path: string) => withBase(page.data.ingressPath ?? '', path);
  const totalPages = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
  const activeFilters = $derived(
    [
      data.filters.category, data.filters.location, data.filters.tag, data.filters.low,
      data.filters.archived, data.filters.sort !== 'name'
    ].filter(Boolean).length
  );
  let enhanced = $state(false);
  let filtersOpen = $state(false);
  let filterToggle: HTMLButtonElement;
  let scanner: ScanDialog;
  let editDialog: HTMLDialogElement;
  let selectedIds = $state<string[]>([]);
  const allSelected = $derived(data.items.length > 0 && selectedIds.length === data.items.length);

  onMount(() => {
    enhanced = true;
  });
  afterNavigate(() => {
    filtersOpen = false;
    selectedIds = [];
  });

  function autoApplyFilters(event: Event) {
    if (filterToggle?.getClientRects().length) return; // Mobile filters apply together.
    const form = (event.currentTarget as HTMLInputElement | HTMLSelectElement).form;
    form?.requestSubmit();
  }

  function catalogueParams(): URLSearchParams {
    const params = new URLSearchParams(page.url.searchParams);
    params.delete('/move');
    params.delete('/update');
    return params;
  }

  function actionHref(action: string): string {
    const params = catalogueParams();
    return h(`/items?/${action}${params.size ? `&${params}` : ''}`);
  }
  const moveHref = $derived(actionHref('move'));
  const updateHref = $derived(actionHref('update'));

  function pageHref(target: number): string {
    const params = catalogueParams();
    params.set('page', String(target));
    return h(`/items?${params.toString()}`);
  }

  const exportHref = $derived.by(() => {
    const params = catalogueParams();
    params.delete('page');
    return h(`/items/export${params.size ? `?${params}` : ''}`);
  });

  function clearHref(): string {
    const params = new URLSearchParams();
    if (data.filters.sort !== 'name') params.set('sort', data.filters.sort);
    return h(params.size ? `/items?${params.toString()}` : '/items');
  }

  const form = $derived(page.form);

  function chooseDestination(id: string): string | void {
    const select = document.getElementById('move-destination') as HTMLSelectElement | null;
    if (!select || !data.options.locations.some((location) => location.id === id)) {
      return 'That location no longer exists. Try another label.';
    }
    select.value = id;
  }

  function toggleAll(event: Event) {
    selectedIds = (event.currentTarget as HTMLInputElement).checked
      ? data.items.map((item) => item.id)
      : [];
  }
</script>

<svelte:head>
  <title>Items · Inventory</title>
</svelte:head>

<div class="page-head catalogue-head">
  <div>
    <h1 class="page-title">Items</h1>
    <p class="page-sub">
      {plural(data.total, 'item')}{#if data.filters.q}{' '}matching “{data.filters.q}”{/if}{#if data.filters.low}&nbsp;· low stock{/if}{#if data.filters.archived}&nbsp;· including archived{/if}
    </p>
  </div>
  <div class="page-actions">
    {#if data.total > 0}
      <a class="btn" href={exportHref} download title="Download these items as a spreadsheet">
        <Icon name="download" size={16} />
        CSV
      </a>
    {/if}
  </div>
</div>

{#if form?.error}
  <div class="alert alert-error" role="alert" style="margin-bottom: 18px;">
    <Icon name="alert" size={17} />
    {form.error}
  </div>
{:else if form?.success}
  <div class="alert alert-success" role="status" style="margin-bottom: 18px;">
    <Icon name="check" size={17} />
    {form.success}
  </div>
{/if}

<form class="filters catalogue-filters" method="GET" action={h('/items')}>
  <div class="search">
    <Icon name="search" size={16} />
    <input
      class="input"
      type="search"
      name="q"
      value={data.filters.q}
      placeholder="Search items"
      aria-label="Search items"
    />
    <button class="icon-btn catalogue-search-submit" type="submit" aria-label="Submit search">
      <Icon name="arrowRight" size={17} />
    </button>
  </div>

  <button
    class="btn catalogue-filter-toggle"
    type="button"
    bind:this={filterToggle}
    aria-expanded={filtersOpen}
    aria-controls="catalogue-filter-fields"
    onclick={() => (filtersOpen = !filtersOpen)}
  >
    <Icon name="sliders" size={16} />
    Filters{activeFilters ? ` (${activeFilters})` : ''}
  </button>

  <div id="catalogue-filter-fields" class="catalogue-filter-fields" class:open={filtersOpen}>
    <select class="select" name="category" aria-label="Filter by category" onchange={autoApplyFilters}>
      <option value="">All categories</option>
      {#each data.options.categories as category (category.category)}
        <option value={category.category} selected={category.category === data.filters.category}>
          {category.category} ({category.count})
        </option>
      {/each}
    </select>

    <div class="catalogue-location-filter">
      <LocationSelect
        locations={data.options.locations}
        value={data.filters.location}
        name="location"
        id="filter-location"
        emptyLabel="All locations"
        label="Filter by location"
        onchange={autoApplyFilters}
        fullPath
      />
    </div>

    {#if data.options.tags.length}
      <select class="select" name="tag" aria-label="Filter by tag" onchange={autoApplyFilters}>
        <option value="">All tags</option>
        {#each data.options.tags as tag (tag.tag)}
          <option value={tag.tag} selected={tag.tag === data.filters.tag}>{tag.tag} ({tag.count})</option>
        {/each}
      </select>
    {/if}

    <select class="select" name="sort" aria-label="Sort items" onchange={autoApplyFilters}>
      <option value="name" selected={data.filters.sort === 'name'}>Name A–Z</option>
      <option value="updated_at" selected={data.filters.sort === 'updated_at'}>Recently updated</option>
      <option value="created_at" selected={data.filters.sort === 'created_at'}>Recently added</option>
      <option value="quantity" selected={data.filters.sort === 'quantity'}>Quantity</option>
      {#if data.pricingEnabled}
        <option value="value" selected={data.filters.sort === 'value'}>Value</option>
      {/if}
      <option value="category" selected={data.filters.sort === 'category'}>Category</option>
    </select>

    <label class="filter-toggle" class:on={data.filters.low}>
      <input type="checkbox" name="low" value="1" checked={data.filters.low} onchange={autoApplyFilters} />
      <Icon name="alert" size={14} />
      Low stock
    </label>

    <label class="filter-toggle" class:on={data.filters.archived}>
      <input
        type="checkbox"
        name="archived"
        value="1"
        checked={data.filters.archived}
        onchange={autoApplyFilters}
      />
      <Icon name="archive" size={14} />
      Archived
    </label>

    <button class="btn btn-primary catalogue-apply" type="submit">Apply filters</button>
  </div>

  {#if data.filtered}
    <div class="catalogue-clear">
      <a class="btn btn-ghost btn-sm" href={clearHref()}>
        <Icon name="x" size={14} />
        Clear filters
      </a>
      {#if data.filters.low && data.total > 0}
        <a class="btn btn-sm" href={h('/items/reorder')}>
          <Icon name="file" size={14} />
          Reorder list
        </a>
      {/if}
    </div>
  {/if}
</form>

<form method="POST" action={moveHref} class="catalogue-results" class:has-selection={selectedIds.length > 0}>
  {#if data.items.length}
    <div class="card bulk-bar">
      {#if enhanced}
        <label class="bulk-select">
          <input
            type="checkbox"
            checked={allSelected}
            indeterminate={selectedIds.length > 0 && !allSelected}
            onchange={toggleAll}
          />
          {selectedIds.length} selected
        </label>
        <button class="btn bulk-scan" type="button" onclick={() => scanner.open()}>
          <Icon name="scan" size={15} />
          Scan drawer
        </button>
        <button
          class="btn bulk-edit"
          type="button"
          disabled={selectedIds.length === 0}
          onclick={() => editDialog.showModal()}
        >
          <Icon name="edit" size={15} />
          Edit
        </button>
      {/if}
      <div class="bulk-dest">
        <LocationSelect
          locations={data.options.locations}
          name="to_location_id"
          id="move-destination"
          emptyLabel="Move to…"
          label="Move to location"
          fullPath
        />
      </div>
      <button class="btn btn-primary" type="submit">
        <Icon name="arrowRight" size={14} />
        {selectedIds.length ? `Move ${plural(selectedIds.length, 'item')}` : 'Move selected'}
      </button>
    </div>
  {/if}

  <div class="card">
  {#if data.items.length}
    <div class="table-wrap">
      <table class="data catalogue-table">
        <thead>
          <tr>
            <th class="catalogue-select-cell">
              {#if enhanced}
                <label class="catalogue-select-item">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    indeterminate={selectedIds.length > 0 && !allSelected}
                    onchange={toggleAll}
                    aria-label="Select all on this page"
                  />
                </label>
              {:else}
                <span class="sr-only">Select</span>
              {/if}
            </th>
            <th>Item</th>
            <th class="hide-sm">Category</th>
            <th class="hide-sm">Location</th>
            <th class="num">Qty</th>
            {#if data.pricingEnabled}
              <th class="num hide-sm">Value</th>
            {/if}
            <th class="hide-sm">Updated</th>
            <th class="catalogue-open"></th>
          </tr>
        </thead>
        <tbody>
          {#each data.items as item (item.id)}
            <tr>
              <td class="catalogue-select-cell">
                <label class="catalogue-select-item">
                  <input
                    type="checkbox"
                    name="item_ids"
                    value={item.id}
                    bind:group={selectedIds}
                    aria-label={`Select ${item.name}`}
                  />
                </label>
              </td>
              <td>
                <a class="cell-main" href={h(`/items/${item.id}`)}>
                  <ItemThumb {item} />
                  <span style="min-width: 0;">
                    <span class="cell-title">{item.name}</span>
                    <span class="cell-sub">
                      {#if item.sku}<span class="mono">{item.sku}</span>{/if}
                      {#if item.archived}<span class="badge badge-outline">Archived</span>{/if}
                      {#if item.low_stock}<span class="badge badge-low">Low</span>{/if}
                      {#if item.signed_out_to.length > 0}
                        <span class="badge badge-accent">
                          <Icon name="arrowRight" size={10} />
                          {item.signed_out_to.length === 1
                            ? item.signed_out_to[0].host_name
                            : `${item.signed_out_to.length} hosts`}
                        </span>
                      {/if}
                      {#if item.attachment_count > 0}
                        <span class="row" style="gap: 3px;">
                          <Icon name="file" size={11} />
                          {item.attachment_count}
                        </span>
                      {/if}
                    </span>
                    <span class="catalogue-mobile-location">
                      {item.location?.path_label ??
                        (item.signed_out_to.length
                          ? `Signed out · ${item.signed_out_to[0].host_location ?? item.signed_out_to[0].host_name}`
                          : 'Unassigned')}
                    </span>
                  </span>
                </a>
              </td>
              <td class="hide-sm">{item.category ?? '—'}</td>
              <td class="hide-sm">
                {#if item.location}
                  <a class="catalogue-location" href={h(`/locations/${item.location.id}`)}>
                    <span>{item.location.name}</span>
                    {#if item.location.path.length > 1}
                      <span class="catalogue-parent">{item.location.path.slice(0, -1).join(' / ')}</span>
                    {/if}
                  </a>
                {:else if item.signed_out_to.length > 0}
                  <span class="small muted">
                    Signed out
                    {#if item.signed_out_to[0].host_location}
                      · {item.signed_out_to[0].host_location}
                    {/if}
                  </span>
                {:else}
                  <span class="faint">Unassigned</span>
                {/if}
              </td>
              <td class="num catalogue-qty">
                <span class="qty" class:low={item.low_stock} class:zero={item.quantity <= 0}>
                  {formatNumber(item.quantity)}
                </span>
                <span class="faint small">{item.unit}</span>
              </td>
              {#if data.pricingEnabled}
                <td class="num hide-sm">{formatMoney(item.total_value, item.currency)}</td>
              {/if}
              <td class="hide-sm muted small">{formatDate(item.updated_at)}</td>
              <td class="catalogue-open">
                <a class="icon-btn" href={h(`/items/${item.id}`)} aria-label={`Open ${item.name}`}>
                  <Icon name="chevronRight" size={16} />
                </a>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <div class="empty">
      <div class="empty-icon"><Icon name={data.filtered ? 'search' : 'box'} size={24} /></div>
      <h3>{data.filtered ? 'No matching items' : 'No items yet'}</h3>
      <p>
        {#if data.filtered}
          Try a different search, or clear the filters to see everything.
        {:else}
          Add your first component, tool or supply to start building the catalogue.
        {/if}
      </p>
      <div class="row" style="justify-content: center; margin-top: 6px;">
        {#if data.filtered}
          <a class="btn" href={clearHref()}>Clear filters</a>
        {:else}
          <a class="btn btn-primary" href={h('/items/new')}>
            <Icon name="plus" size={16} />
            Add item
          </a>
        {/if}
      </div>
    </div>
  {/if}
  </div>
</form>

{#if data.total > data.limit}
  <div class="pagination">
    {#if data.page > 1}
      <a class="btn btn-sm" href={pageHref(data.page - 1)}>
        <Icon name="arrowLeft" size={14} />
        Previous
      </a>
    {:else}
      <span class="btn btn-sm" style="opacity: .45; pointer-events: none;">
        <Icon name="arrowLeft" size={14} />
        Previous
      </span>
    {/if}
    <span class="page-info">Page {data.page} of {totalPages}</span>
    {#if data.page < totalPages}
      <a class="btn btn-sm" href={pageHref(data.page + 1)}>
        Next
        <Icon name="arrowRight" size={14} />
      </a>
    {:else}
      <span class="btn btn-sm" style="opacity: .45; pointer-events: none;">
        Next
        <Icon name="arrowRight" size={14} />
      </span>
    {/if}
  </div>
{/if}

<ScanDialog bind:this={scanner} title="Scan the destination" onlocation={chooseDestination} />

<!-- Its own form, so pressing Enter in a field can never trigger "Move". -->
<dialog bind:this={editDialog} class="edit-dialog" aria-labelledby="bulk-edit-title">
  <form method="POST" action={updateHref}>
    <h2 id="bulk-edit-title">Edit {plural(selectedIds.length, 'item')}</h2>
    <p class="small muted">Only the fields you fill in will change.</p>
    {#each selectedIds as id (id)}
      <input type="hidden" name="item_ids" value={id} />
    {/each}
    <div class="field">
      <label class="label" for="bulk-category">Category</label>
      <input class="input" id="bulk-category" name="category" list="bulk-categories" maxlength="80" autocomplete="off" placeholder="Keep as is" />
      <datalist id="bulk-categories">
        {#each data.options.categories as category (category.category)}
          <option value={category.category}></option>
        {/each}
      </datalist>
    </div>
    <div class="field">
      <label class="label" for="bulk-supplier">Supplier</label>
      <input class="input" id="bulk-supplier" name="supplier" maxlength="160" placeholder="Keep as is" />
    </div>
    <div class="field">
      <label class="label" for="bulk-min">Low-stock threshold</label>
      <input class="input" id="bulk-min" name="min_quantity" type="number" min="0" step="any" inputmode="decimal" placeholder="Keep as is" />
    </div>
    <div class="field">
      <label class="label" for="bulk-add">Add tags</label>
      <input class="input" id="bulk-add" name="add_tags" placeholder="smd, kit" />
    </div>
    <div class="field">
      <label class="label" for="bulk-remove">Remove tags</label>
      <input class="input" id="bulk-remove" name="remove_tags" placeholder="old-stock" />
      <span class="hint">Separate tags with commas.</span>
    </div>
    <div class="edit-actions">
      <button class="btn" type="button" onclick={() => editDialog.close()}>Cancel</button>
      <button class="btn btn-primary" type="submit">Update {plural(selectedIds.length, 'item')}</button>
    </div>
  </form>
</dialog>

<style>
  .edit-dialog {
    width: min(440px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    margin: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
  }

  .edit-dialog::backdrop {
    background: rgba(0, 0, 0, 0.6);
  }

  .edit-dialog h2 {
    margin: 0 0 4px;
    font-size: 17px;
  }

  .edit-dialog .field {
    margin-top: 14px;
  }

  .edit-dialog .input {
    height: 44px;
    font-size: 16px;
  }

  .edit-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }

  .edit-actions .btn {
    min-height: 44px;
  }

  @media (max-width: 720px) {
    .catalogue-results .bulk-bar {
      grid-template-columns: minmax(0, 1fr) auto auto;
    }

    .catalogue-results .bulk-select {
      white-space: normal;
    }

    .catalogue-results .bulk-bar > :global(.btn-primary) {
      grid-column: span 2;
    }
  }
</style>
