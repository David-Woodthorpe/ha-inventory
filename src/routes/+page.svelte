<script lang="ts">
  import { page } from '$app/state';
  import type { PageData } from './$types';
  import Icon from '$lib/components/Icon.svelte';
  import ItemThumb from '$lib/components/ItemThumb.svelte';
  import { formatMoney, formatNumber, plural } from '$lib/format';
  import { withBase } from '$lib/paths';

  let { data }: { data: PageData } = $props();

  const h = (path: string) => withBase(page.data.ingressPath ?? '', path);
  const stats = $derived(data.stats);
  const maxCategory = $derived(Math.max(1, ...data.categories.map((category) => category.count)));
  const isEmpty = $derived(stats.item_count === 0);
</script>

<svelte:head>
  <title>Overview · Inventory</title>
</svelte:head>

<section class="hero">
  <div>
    <h1>
      {#if isEmpty}
        Nothing stored yet
      {:else}
        {plural(stats.item_count, 'item')} in {plural(stats.location_count, 'location')}
      {/if}
    </h1>
    {#if !isEmpty}
      <p>
        {#if data.pricingEnabled}Worth {formatMoney(stats.total_value, stats.currency)} at unit price.{/if}
        {#if stats.low_stock_count > 0}
          <a href={h('/items?low=1')}>{plural(stats.low_stock_count, 'item')} running low</a>
        {:else}
          Nothing is running low.
        {/if}
      </p>
    {/if}
  </div>
</section>

{#if isEmpty}
  <div class="card first-run">
    <div class="card-body">
      <div class="empty" style="padding-bottom: 24px;">
        <div class="empty-icon"><Icon name="box" size={24} /></div>
        <h3>Your inventory is empty</h3>
        <p>
          Set up a few nested locations, then start adding parts. Photos, datasheets and manuals can be
          attached to any item.
        </p>
        <div class="row" style="justify-content: center; margin-top: 6px;">
          <a class="btn btn-primary" href={h('/items/new')}>
            <Icon name="plus" size={16} />
            Add your first item
          </a>
          <a class="btn" href={h('/locations/new')}>Create a location</a>
        </div>
      </div>
      <div class="onboarding">
        <div class="onboarding-step">
          <div class="step-num">1</div>
          <strong class="small">Build the location tree</strong>
          <p class="small muted" style="margin-top: 4px;">
            Office → Drawer unit 1 → Drawer 1a. Locations can nest as deep as you like.
          </p>
        </div>
        <div class="onboarding-step">
          <div class="step-num">2</div>
          <strong class="small">Add your parts</strong>
          <p class="small muted" style="margin-top: 4px;">
            Track quantity, unit, low-stock threshold, supplier{data.pricingEnabled ? ', price' : ''} and custom fields.
          </p>
        </div>
        <div class="onboarding-step">
          <div class="step-num">3</div>
          <strong class="small">Attach photos &amp; docs</strong>
          <p class="small muted" style="margin-top: 4px;">
            Upload photos, datasheets and manuals straight from an item or location page.
          </p>
        </div>
      </div>
    </div>
  </div>
{:else}
  <div class="top-row">
    <section class="card">
      <div class="card-head">
        <h2>Running low</h2>
        {#if data.lowStock.length}
          <a class="link" href={h('/items/reorder')}>Reorder list</a>
        {/if}
      </div>
      {#if data.lowStock.length}
        <ul class="rows">
          {#each data.lowStock as item (item.id)}
            <li>
              <a href={h(`/items/${item.id}`)}>
                <ItemThumb {item} />
                <span class="what">
                  <span class="cell-title">{item.name}</span>
                  <span class="where">{item.location?.path_label ?? 'Unassigned'}</span>
                </span>
                <span class="level">
                  <span class="amount">
                    <span class="qty" class:zero={item.quantity <= 0} class:low={item.low_stock}>
                      {formatNumber(item.quantity)} {item.unit}
                    </span>
                    min {formatNumber(item.min_quantity)}
                  </span>
                  <span class="gauge" class:zero={item.quantity <= 0}>
                    <span style={`width: ${Math.max(0, Math.min(100, (item.quantity / item.min_quantity) * 50))}%`}></span>
                  </span>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="empty">
          <div class="empty-icon"><Icon name="check" size={22} /></div>
          <p>Everything is above its low-stock threshold.</p>
        </div>
      {/if}
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Recently added</h2>
        <a class="link" href={h('/items?sort=created_at')}>View all</a>
      </div>
      <ul class="rows">
        {#each data.recent as item (item.id)}
          <li>
            <a href={h(`/items/${item.id}`)}>
              <ItemThumb {item} />
              <span class="what">
                <span class="cell-title">{item.name}</span>
                <span class="where">{item.location?.path_label ?? item.category ?? 'Unassigned'}</span>
              </span>
              <span class="amount"><span class="qty">{formatNumber(item.quantity)}</span> {item.unit}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  </div>

  <section class="block">
    <div class="block-head">
      <h2>Locations</h2>
      <a class="link" href={h('/locations')}>All locations</a>
    </div>
    {#if data.locations.length}
      <div class="cabinet">
        {#each data.locations as location (location.id)}
          <a class="drawer" href={h(`/locations/${location.id}`)}>
            <span class="drawer-label">
              <span class="drawer-name">{location.name}</span>
              <span class="drawer-meta">
                {plural(location.total_item_count, 'item')}{#if location.child_count}, {plural(location.child_count, 'sublocation')}{/if}
              </span>
            </span>
          </a>
        {/each}
      </div>
    {:else}
      <p class="muted">No locations yet. <a class="link" href={h('/locations/new')}>Add a location</a></p>
    {/if}
  </section>

  {#if data.categories.length}
    <section class="block">
      <div class="block-head">
        <h2>Categories</h2>
        <a class="link" href={h('/categories')}>All categories</a>
      </div>
      <div class="category-bar">
          {#each data.categories as category (category.category)}
            <a class="category-row" href={h(`/items?category=${encodeURIComponent(category.category)}`)}>
              <span class="category-name">
                {#if category.image_url}
                  <img class="category-thumb" src={h(category.image_url)} alt="" loading="lazy" />
                {:else}
                  <span class="category-icon">
                    <Icon name={category.icon ?? 'tag'} size={13} />
                  </span>
                {/if}
                <span class="truncate">{category.category}</span>
              </span>
              <span class="category-track">
                <span
                  class="category-fill"
                  style={`width: ${Math.max(4, (category.count / maxCategory) * 100)}%`}
                ></span>
              </span>
              <span class="category-count">{category.count}</span>
            </a>
          {/each}
      </div>
    </section>
  {/if}
{/if}

<style>
  /* The header's dark band carries on behind the headline and the first cards. */
  .hero {
    margin-top: -40px;
    padding: 44px 0 100px;
    background: var(--sidebar-bg);
    color: #fff;
    /* Edge to edge without widening the page: a shadow never adds scrolling. */
    box-shadow: 0 0 0 100vmax var(--sidebar-bg);
    clip-path: inset(0 -100vmax);
  }

  h1 {
    font-size: clamp(30px, 4.6vw, 52px);
    font-weight: 740;
    letter-spacing: -0.04em;
    line-height: 1.05;
  }

  .hero p {
    margin-top: 12px;
    font-size: 16px;
    color: var(--sidebar-text);
  }

  .hero p a {
    color: #f7c66b;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    white-space: nowrap;
  }

  .top-row {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 20px;
    align-items: start;
    margin-top: -64px;
  }

  .first-run {
    position: relative;
    margin-top: -64px;
  }

  .rows {
    margin: 8px 0 0;
    padding: 0 10px 10px;
    list-style: none;
  }

  .rows a {
    display: flex;
    align-items: center;
    gap: 13px;
    min-height: 62px;
    padding: 8px 12px;
    border-radius: 9px;
  }

  .rows a:hover {
    background: var(--surface-3);
  }

  .what {
    flex: 1;
    min-width: 0;
  }

  .what > span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .where,
  .amount {
    font-size: 13px;
    color: var(--muted);
  }

  .amount {
    flex: none;
    white-space: nowrap;
  }

  .level {
    flex: none;
    width: 128px;
  }

  /* Twice the threshold is full, so the notch halfway along marks the threshold. */
  .gauge {
    position: relative;
    display: block;
    height: 6px;
    margin-top: 5px;
    border-radius: 3px;
    background: var(--warning-soft);
    overflow: hidden;
  }

  .gauge.zero {
    background: var(--danger-soft);
  }

  .gauge span {
    display: block;
    height: 100%;
    background: var(--warning);
  }

  .gauge::after {
    content: '';
    position: absolute;
    inset: 0 auto 0 50%;
    width: 2px;
    margin-left: -1px;
    background: var(--surface);
  }

  .block {
    margin-top: 44px;
  }

  .block-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 14px;
  }

  h2 {
    font-size: 22px;
    font-weight: 700;
  }

  .card-head h2 {
    font-size: 18px;
  }

  .block .category-bar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 48px;
  }

  @media (max-width: 960px) {
    .hero {
      margin-top: -24px;
      padding: 24px 0 84px;
    }

    .top-row,
    .block .category-bar {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 480px) {
    .rows {
      padding-inline: 4px;
    }

    .level {
      width: 92px;
    }
  }
</style>
