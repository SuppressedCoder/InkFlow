<script lang="ts">
	import { sendSignIn, signIn, signOut, syncSoon, web, type CoreError, type SyncStatus } from '#lib/ipc.ts';
	import { link } from '#lib/web/link.svelte.ts';
	import { attempt } from './toast.svelte.ts';

	let { status }: { status: SyncStatus } = $props();

	const id = $props.id();
	// A phone may close the web app while its owner reads the mail.
	const asked = web ? link.asked : null;
	let email = $state(asked?.email ?? '');
	let code = $state('');
	/** Whether a mail is on its way. */
	let sent = $state(!!asked);
	let working = $state(false);
	let problem = $state<string | null>(null);
	const asking = $derived(!status.email || status.signed_out);
	// The link signs in without this form.
	$effect(() => {
		if (!asking) sent = false;
	});

	async function next(e: SubmitEvent) {
		e.preventDefault();
		const address = status.email ?? email;
		working = true;
		problem = null;
		try {
			if (sent) {
				await signIn(address, code);
				sent = false;
			} else {
				await sendSignIn(address);
				sent = true;
			}
			code = '';
		} catch (e) {
			problem = (e as CoreError).message;
		} finally {
			working = false;
		}
	}

	const time = $derived(
		status.synced_at &&
			new Date(status.synced_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
	);
</script>

{#if status.email}
	<div class="line">
		<p role="status">
			Your notes sync with {status.email}.
			{#if status.signed_out}You need to sign in again.
			{:else if status.problem}{status.problem}
			{:else if status.busy}Syncing…
			{:else if time}Up to date at {time}.{/if}
		</p>
		{#if !asking}<button class="plain" onclick={() => attempt(syncSoon())}>Sync now</button>{/if}
		<button class="plain" onclick={() => attempt(signOut())}>Sign out</button>
	</div>
	{#if status.too_large > 0}
		<p>
			{status.too_large === 1 ? 'One file is' : `${status.too_large} files are`} too large to sync and
			stay on this device.
		</p>
	{/if}
{:else}
	<p>
		Keep the same notes on all your devices. They are stored online under your account. Without
		sync, everything stays on this device.
	</p>
{/if}

{#if asking}
	<form onsubmit={next}>
		{#if sent}
			<p>
				Open the link in the email to {status.email ?? email}
				{web ? 'in this browser' : 'on this computer'}.
			</p>
			<label for="{id}-code">{web
					? 'If it opens somewhere else, type the code from there or from the email'
					: 'Or type the code from that email, if it has one'}</label>
			<div class="line">
				<!-- svelte-ignore a11y_autofocus -->
				<input
					id="{id}-code"
					autofocus
					inputmode={web ? 'text' : 'numeric'}
					autocomplete="one-time-code"
					bind:value={code}
				/>
				<button class="main" disabled={!code.trim() || working}>Sign in</button>
				<button type="button" class="plain" onclick={() => (sent = false)}>Back</button>
			</div>
		{:else}
			{#if !status.email}
				<label for="{id}-email">Email</label>
			{/if}
			<div class="line">
				{#if !status.email}
					<input id="{id}-email" type="email" autocomplete="email" bind:value={email} />
				{/if}
				<button class="main" disabled={(!status.email && !email.trim()) || working}>
					Email me a link
				</button>
			</div>
		{/if}
		{#if problem}<p class="bad" role="alert">{problem}</p>{/if}
	</form>
{/if}

<style>
	form {
		display: grid;
		gap: 7px;
		margin-top: 12px;
	}
	label {
		font-weight: 550;
	}
	p {
		margin: 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.line p {
		flex: 1;
	}
	input {
		flex: 1;
		min-width: 0;
		height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--paper);
	}
	button {
		height: 34px;
		padding: 0 12px;
		border-radius: 8px;
		white-space: nowrap;
	}
	.plain {
		background: var(--hover);
	}
	.plain:hover {
		background: var(--pressed);
	}
	.main {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
	.main:hover:not(:disabled) {
		background: var(--accent-over);
	}
	.main:disabled {
		opacity: 0.5;
	}
	.bad {
		color: var(--danger);
	}
</style>
