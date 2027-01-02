/**
 * Measures the part of pen latency that InkFlow controls: from the moment the system
 * stamped a pen event to the moment its ink was drawn. The display adds its own delay
 * on top, which software can't see.
 */
export interface LatencyReport {
	samples: number;
	median: number;
	p95: number;
	worst: number;
	/** Pen positions reported per second while drawing. */
	rate: number;
	/** Typical time spent drawing per event. */
	drawing: number;
	/** Frames shown per second while writing, and the longest wait for one. */
	frames: number;
	slowest: number;
	/** What the system does to show the line sooner. */
	help: { trail: boolean; direct: boolean; faster: boolean };
}

const LIMIT = 4000;

export class LatencyMeter {
	private delays: number[] = [];
	private work: number[] = [];
	private points = 0;
	private drawingTime = 0;
	private lastEvent = 0;
	private waits: number[] = [];
	help = { trail: false, direct: false, faster: false };

	strokeStarted(time: number): void {
		this.lastEvent = time;
	}

	/** Times the frames for as long as someone is `writing`. */
	watchFrames(writing: () => boolean): void {
		let last: number | null = null;
		const frame = (now: number) => {
			if (!writing()) return;
			if (last !== null) this.waits.push(now - last);
			if (this.waits.length > LIMIT) this.waits.shift();
			last = now;
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}

	record(eventTime: number, startedAt: number, drawnAt: number, points: number): void {
		if (this.delays.length >= LIMIT) {
			this.delays.shift();
			this.work.shift();
		}
		this.delays.push(drawnAt - eventTime);
		this.work.push(drawnAt - startedAt);
		this.points += points;
		this.drawingTime += Math.max(0, eventTime - this.lastEvent);
		this.lastEvent = eventTime;
	}

	reset(): void {
		this.delays = [];
		this.work = [];
		this.waits = [];
		this.points = 0;
		this.drawingTime = 0;
	}

	report(): LatencyReport | null {
		if (this.delays.length < 20) return null;
		const sorted = this.delays.toSorted((a, b) => a - b);
		const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
		const work = this.work.toSorted((a, b) => a - b);
		const total = this.waits.reduce((a, b) => a + b, 0);
		return {
			samples: sorted.length,
			median: at(0.5),
			p95: at(0.95),
			worst: at(1),
			rate: this.drawingTime > 0 ? (this.points / this.drawingTime) * 1000 : 0,
			drawing: work[Math.floor(work.length / 2)]!,
			frames: total > 0 ? (this.waits.length / total) * 1000 : 0,
			slowest: Math.max(0, ...this.waits),
			help: this.help
		};
	}
}
