import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Reply {
	/** Pieces of the answer, sent one after another. */
	text?: string[];
	/** Calls the tool that passes a question to a stronger model. */
	handOver?: boolean;
	/** Waits before the last piece, so a test can act in the middle of an answer. */
	pause?: number;
}

/** Stands in for the Claude API and remembers what it was asked. */
export class FakeClaude {
	replies: Reply[] = [];
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	requests: any[] = [];
	url = '';
	private constructor(private server: Server) {}

	static async start(): Promise<FakeClaude> {
		const server = createServer((request, response) => {
			let body = '';
			request.on('data', (part) => (body += part));
			request.on('end', async () => {
				const json = (status: number, value: unknown) => {
					response.writeHead(status, { 'content-type': 'application/json' });
					response.end(JSON.stringify(value));
				};
				if (request.headers.authorization !== 'Bearer sk-good') {
					const error = { type: 'authentication_error', message: 'invalid x-api-key' };
					return json(401, { type: 'error', error });
				}
				if (request.url!.startsWith('/v1/models')) {
					return json(200, { data: [], has_more: false, first_id: null, last_id: null });
				}
				const asked = JSON.parse(body);
				claude.requests.push(asked);
				const reply = claude.replies.shift() ?? { text: ['OK'] };
				response.writeHead(200, { 'content-type': 'text/event-stream' });
				const send = (type: string, data: object) =>
					response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
				const usage = { input_tokens: 2000, output_tokens: 1 };
				const message = { id: 'msg_1', type: 'message', role: 'assistant', model: asked.model, content: [], stop_reason: null, stop_sequence: null, usage };
				send('message_start', { message });
				if (reply.handOver) {
					const block = { type: 'tool_use', id: 'toolu_1', name: 'hand_over', input: {} };
					send('content_block_start', { index: 0, content_block: block });
				} else {
					send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
					for (const [i, text] of (reply.text ?? []).entries()) {
						if (reply.pause && i === reply.text!.length - 1) {
							await new Promise((done) => setTimeout(done, reply.pause));
						}
						send('content_block_delta', { index: 0, delta: { type: 'text_delta', text } });
					}
				}
				send('content_block_stop', { index: 0 });
				const stop_reason = reply.handOver ? 'tool_use' : 'end_turn';
				send('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 300 } });
				send('message_stop', {});
				response.end();
			});
		});
		const claude = new FakeClaude(server);
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		claude.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		return claude;
	}

	stop(): void {
		this.server.closeAllConnections();
		this.server.close();
	}
}
