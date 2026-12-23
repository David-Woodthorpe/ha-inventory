<script lang="ts">
  import { page } from '$app/state';
  import Icon from '$lib/components/Icon.svelte';
  import { withBase } from '$lib/paths';

  const h = (path: string) => withBase(page.data.ingressPath ?? '', path);
  const missing = $derived(page.status === 404);
</script>

<svelte:head>
  <title>{missing ? 'Not found' : 'Something went wrong'} · Inventory</title>
</svelte:head>

<div class="card">
  <div class="empty">
    <div class="empty-icon"><Icon name={missing ? 'search' : 'alert'} size={24} /></div>
    <h1 style="font-size: 20px;">{missing ? 'We can’t find that' : 'Something went wrong'}</h1>
    <p>
      {#if missing}
        It may have been deleted, or the link may be out of date.
      {:else}
        Your inventory data is still saved. Try again, and check the app’s log if it keeps happening.
      {/if}
    </p>
    <div class="row" style="justify-content: center; margin-top: 6px;">
      <a class="btn btn-primary" href={h('/items')}><Icon name="box" size={16} /> Browse items</a>
      <a class="btn" href={h('/locations')}><Icon name="pin" size={16} /> Browse locations</a>
    </div>
    <p class="small faint" style="margin-top: 14px;">Error {page.status}</p>
  </div>
</div>
