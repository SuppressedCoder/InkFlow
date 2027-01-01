<script lang="ts">
	import Dialog from '#lib/ui/Dialog.svelte';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { link } from './link.svelte.ts';

	let { code }: { code: string } = $props();
	let copied = $state(false);
</script>

<!-- The link was opened in another browser than the one that asked for it, such as Safari
     instead of the app on the Home Screen. The code is worthless anywhere else. -->
<Dialog title="One more step" width={420} onclose={() => (link.code = null)}>
	<p>Copy this code, go back to where you asked for the email, and paste it there to sign in.</p>
	<output>{code}</output>
	<button
		onclick={() => attempt(navigator.clipboard.writeText(code).then(() => (copied = true)))}
	>
		{copied ? 'Copied' : 'Copy code'}
	</button>
</Dialog>

<style>
	p {
		margin: 0;
	}
	output {
		display: block;
		margin: 14px 0;
		padding: 12px;
		border-radius: 10px;
		background: var(--hover);
		font-family: var(--mono);
		overflow-wrap: anywhere;
		user-select: text;
		-webkit-user-select: text;
	}
	button {
		width: 100%;
		height: 44px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	button:hover {
		background: var(--accent-over);
	}
</style>
