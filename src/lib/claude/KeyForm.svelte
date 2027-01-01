<script lang="ts">
	import { preview, setClaudeKey, web, type CoreError } from '#lib/ipc.ts';
	import { openLink } from '#lib/open-link.ts';

	let { onsaved }: { onsaved: () => void } = $props();

	const id = $props.id();
	let key = $state('');
	let checking = $state(false);
	let problem = $state<string | null>(null);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		checking = true;
		problem = null;
		try {
			await setClaudeKey(key);
			key = '';
			onsaved();
		} catch (e) {
			problem = (e as CoreError).message;
		} finally {
			checking = false;
		}
	}
</script>

{#if web}
	<p>Asking Claude works in the desktop app for now.</p>
{:else if preview}
	<p>Claude answers here when the preview is open on claude.ai and may use your Claude plan.</p>
{:else}
	<form onsubmit={save}>
		<label for={id}>Claude API key</label>
		<input
			{id}
			type="password"
			autocomplete="off"
			spellcheck="false"
			placeholder="sk-ant-…"
			bind:value={key}
		/>
		{#if problem}<p class="bad" role="alert">{problem}</p>{/if}
		<div class="row">
			<button type="submit" class="save" disabled={!key.trim() || checking}>
				{checking ? 'Checking…' : 'Save key'}
			</button>
			<button
				type="button"
				class="link"
				onclick={() => openLink('https://platform.claude.com/settings/keys')}>Get a key</button
			>
		</div>
		<p>
			The key is kept in this computer’s password store. Questions are billed to your Claude Console
			account, usually well under a cent each.
		</p>
	</form>
{/if}

<style>
	form {
		display: grid;
		gap: 7px;
	}
	label {
		font-weight: 550;
	}
	input {
		height: calc(var(--press) + 2px);
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--paper);
	}
	p {
		margin: 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.bad {
		color: var(--danger);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.save {
		height: var(--press);
		padding: 0 14px;
		border-radius: 8px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
	.save:hover:not(:disabled) {
		background: var(--accent-over);
	}
	.save:disabled {
		opacity: 0.45;
	}
	.link {
		min-height: var(--press);
		padding: 0 4px;
		color: var(--accent);
	}
	.link:hover {
		text-decoration: underline;
	}
</style>
