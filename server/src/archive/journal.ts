import fs from "node:fs";
import path from "node:path";
import type { Entry } from "./types.js";

interface Options {
  dir: string;
  /** Saves entries for good. Must be safe to repeat with the same entries. */
  write: (entries: Entry[]) => Promise<void>;
  flushMs?: number;
  maxRetryMs?: number;
}

interface Batch {
  file: string | null;
  /** The file has every entry. If not (the disk failed), the entries must stay in memory until they're written. */
  onDisk: boolean;
  entries: Entry[] | null;
}

const newBatch = (): Batch => ({ file: null, onDisk: false, entries: [] });

/**
 * Saves entries to the database in the background without losing any.
 *
 * `add` appends to a file on disk right away (microseconds) and returns. About once a second the file is closed and
 * its entries are written to the database as one batch; only then is the file deleted. If the database is down the
 * files wait, and if the process crashes the next start picks them up.
 */
export class Journal {
  private fd: number | null = null;
  private current = newBatch();
  private waiting: Batch[] = [];
  private nextFile = 1;
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private retryMs: number;
  private failures = 0;
  private leftovers = 0;
  private onRecovered = () => {};
  /** Done once everything left over from last time is in the database. */
  readonly recovered = new Promise<void>((resolve) => (this.onRecovered = resolve));

  constructor(private options: Options) {
    this.retryMs = this.flushMs;
    try {
      fs.mkdirSync(options.dir, { recursive: true });
      const left = fs
        .readdirSync(options.dir)
        .filter((f) => /^\d+\.jsonl$/.test(f))
        .sort();
      this.waiting = left.map((f) => ({ file: path.join(options.dir, f), onDisk: true, entries: null }));
      this.leftovers = left.length;
      if (left.length) {
        this.nextFile = parseInt(left.at(-1)!, 10) + 1;
        console.log(`Chat history: ${left.length} unsaved file(s) from last time, saving them now`);
        this.schedule();
      }
    } catch (err) {
      console.error("Chat history: journal folder can't be used, keeping unsaved messages in memory only:", err);
    }
    if (!this.leftovers) this.onRecovered();
  }

  private get flushMs() {
    return this.options.flushMs ?? 1000;
  }

  add(entry: Entry) {
    if (!this.current.entries!.length) this.open();
    if (this.fd !== null) {
      try {
        fs.writeSync(this.fd, JSON.stringify(entry) + "\n");
      } catch (err) {
        // Disk full or gone: the rest of this batch counts on memory.
        console.error("Chat history: journal write failed:", err);
        this.close();
        this.current.onDisk = false;
      }
    }
    this.current.entries!.push(entry);
    this.schedule();
  }

  /** Write everything now (used at shutdown). Whatever can't be written stays on disk for the next start. */
  async finish() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.flushing;
    await this.flush();
  }

  private open() {
    const file = path.join(this.options.dir, `${String(this.nextFile++).padStart(12, "0")}.jsonl`);
    try {
      this.fd = fs.openSync(file, "a", 0o600);
      this.current.file = file;
      this.current.onDisk = true;
    } catch {
      this.fd = null;
    }
  }

  private close() {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }

  private schedule() {
    if (this.timer || this.flushing) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.retryMs).unref();
  }

  private flush(): Promise<void> {
    this.flushing ??= this.drain().finally(() => {
      this.flushing = null;
      if (this.waiting.length || this.current.entries!.length) this.schedule();
    });
    return this.flushing;
  }

  private async drain() {
    if (this.current.entries!.length) {
      this.close();
      this.waiting.push(this.current);
      this.current = newBatch();
    }
    // Strictly one after another: a later change to the same message must win.
    while (this.waiting.length) {
      const batch = this.waiting[0];
      try {
        await this.options.write(batch.entries ?? readEntries(batch.file!));
        if (batch.file) await fs.promises.rm(batch.file, { force: true });
        this.waiting.shift();
        if (this.leftovers && --this.leftovers === 0) this.onRecovered();
        if (this.failures) console.log("Chat history: saving works again");
        this.failures = 0;
        this.retryMs = this.flushMs;
      } catch (err) {
        if (batch.onDisk) batch.entries = null; // it's on disk, no need to hold it in memory too
        if (this.failures++ === 0) {
          console.error("Chat history: can't save right now, will keep trying:", (err as Error).message);
        }
        this.retryMs = Math.min(this.retryMs * 2, this.options.maxRetryMs ?? 5000);
        return;
      }
    }
  }
}

function readEntries(file: string): Entry[] {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => {
      if (!line) return [];
      try {
        return [JSON.parse(line) as Entry];
      } catch {
        return []; // half a line: the machine went down in the middle of writing it
      }
    });
}
