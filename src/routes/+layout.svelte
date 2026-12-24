<script lang="ts">
  import '../app.css';
  import { page } from '$app/state';
  import { beforeNavigate } from '$app/navigation';
  import { onMount, tick } from 'svelte';
  import Icon from '$lib/components/Icon.svelte';
  import ScanDialog from '$lib/components/ScanDialog.svelte';
  import { withBase } from '$lib/paths';

  let { children, data } = $props();
  let moreOpen = $state(false);
  let theme = $state<'light' | 'dark'>('light');
  let moreMenu: HTMLDivElement;
  let moreTrigger: HTMLElement | null = null;
  let scanner: ScanDialog;

  const h = (path: string) => withBase(data.ingressPath, path);
  const currentPath = $derived.by(() => {
    const pathname = page.url.pathname;
    if (data.ingressPath && pathname.startsWith(data.ingressPath)) {
      return pathname.slice(data.ingressPath.length) || '/';
    }
    return pathname;
  });

  onMount(() => {
    theme = (document.documentElement.dataset.theme as 'light' | 'dark') ?? 'light';
  });

  // Home Assistant ingress puts the app under a changing path prefix. SvelteKit
  // cannot know that prefix at build time, so use normal full-page navigation
  // while ingress is active instead of the client-side router.
  beforeNavigate(({ to, cancel }) => {
    if (!data.ingressPath || !to) return;
    if (to.url.pathname === location.pathname && to.url.search === location.search && to.url.hash) return;
    cancel();
    const target = to.url;
    const prefix = data.ingressPath;
    if (
      target.origin === window.location.origin &&
      target.pathname !== prefix &&
      !target.pathname.startsWith(`${prefix}/`)
    ) {
      window.location.assign(`${prefix}${target.pathname}${target.search}${target.hash}`);
    } else {
      window.location.assign(target.href);
    }
  });

  $effect(() => {
    page.url.href;
    moreOpen = false;
  });

  async function toggleMore(event: MouseEvent) {
    if (moreOpen) return closeMore();
    moreTrigger = event.currentTarget as HTMLElement;
    moreOpen = true;
    await tick();
    // The first entry that is showing: Categories is only listed on phones.
    [...moreMenu.querySelectorAll<HTMLElement>('a, button')].find((entry) => entry.offsetParent)?.focus();
  }

  function closeMore() {
    moreOpen = false;
    moreTrigger?.focus();
  }

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // ignore private-mode storage errors
    }
  }

  const links = [
    { href: '/', label: 'Overview' },
    { href: '/items', label: 'Items' },
    { href: '/categories', label: 'Categories' },
    { href: '/locations', label: 'Locations' }
  ];
  const moreLinks = [
    { href: '/categories', label: 'Categories', icon: 'tag' },
    { href: '/api', label: 'API & AI', icon: 'code' },
    { href: '/backup', label: 'Backup & restore', icon: 'archive' }
  ];

  const isActive = (prefix: string) =>
    prefix === '/' ? currentPath === '/' : currentPath.startsWith(prefix);
</script>

<svelte:head>
  <title>Inventory</title>
</svelte:head>

<svelte:window onkeydown={(event) => {
  if (moreOpen && event.key === 'Escape') closeMore();
}} />

<header class="header" class:catalogue={currentPath === '/items'}>
  <div class="header-in">
    <a class="brand" href={h('/')} aria-label="Inventory home">
      <span class="brand-mark"><Icon name="box" size={20} strokeWidth={1.8} /></span>
      <span class="brand-name">Inventory</span>
    </a>

    <nav class="main-nav" aria-label="Main navigation">
      {#each links as link (link.href)}
        <a class:active={isActive(link.href)} aria-current={isActive(link.href) ? 'page' : undefined} href={h(link.href)}>
          {link.label}
        </a>
      {/each}
    </nav>

    <form class="header-search" action={h('/items')} method="GET" role="search">
      <Icon name="search" size={17} />
      <input
        type="search"
        name="q"
        placeholder="Search inventory"
        aria-label="Search inventory"
        value={currentPath.startsWith('/items') ? (page.url.searchParams.get('q') ?? '') : ''}
      />
    </form>

    <button class="header-btn scan" type="button" aria-label="Scan a label" onclick={() => scanner.open()}>
      <Icon name="scan" size={18} />
      <span>Scan</span>
    </button>
    <a class="header-btn add" href={h('/items/new')} aria-label="Add item">
      <Icon name="plus" size={18} />
      <span>Add item</span>
    </a>
    <button
      class="header-btn more"
      type="button"
      aria-label="More"
      aria-expanded={moreOpen}
      aria-controls="more-menu"
      onclick={toggleMore}
    >
      <Icon name="menu" size={20} />
    </button>
  </div>
</header>

<main class="page">
  {@render children()}
</main>

<nav class="tab-bar" aria-label="Main navigation">
  <a class:active={isActive('/')} href={h('/')}><Icon name="dashboard" size={20} />Overview</a>
  <a class:active={isActive('/items')} href={h('/items')}><Icon name="box" size={20} />Items</a>
  <button type="button" onclick={() => scanner.open()}>
    <span class="scan-mark"><Icon name="scan" size={20} /></span>Scan
  </button>
  <a class:active={isActive('/locations')} href={h('/locations')}><Icon name="pin" size={20} />Locations</a>
  <button
    type="button"
    class:active={moreOpen || moreLinks.some((link) => isActive(link.href))}
    aria-expanded={moreOpen}
    aria-controls="more-menu"
    onclick={toggleMore}
  >
    <Icon name="menu" size={20} />More
  </button>
</nav>

{#if moreOpen}
  <button class="more-scrim" type="button" tabindex="-1" aria-label="Close menu" onclick={closeMore}></button>
{/if}
<div id="more-menu" class="more-menu" bind:this={moreMenu} hidden={!moreOpen}>
  {#if data.stats.low_stock_count > 0}
    <a class="low" href={h('/items?low=1')}>
      <Icon name="alert" size={18} />
      {data.stats.low_stock_count} item{data.stats.low_stock_count === 1 ? '' : 's'} running low
    </a>
  {/if}
  {#each moreLinks as link (link.href)}
    <a class:active={isActive(link.href)} class:phone-only={link.href === '/categories'} href={h(link.href)}>
      <Icon name={link.icon} size={18} />
      {link.label}
    </a>
  {/each}
  <button onclick={toggleTheme} type="button">
    <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
  </button>
  <div class="version">Version {data.appVersion}</div>
</div>

<ScanDialog
  bind:this={scanner}
  onlocation={(id) => window.location.assign(h(`/locations/${id}#contents`))}
/>
