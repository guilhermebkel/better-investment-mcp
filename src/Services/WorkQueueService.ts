import PQueue from "p-queue";
import type { WorkQueuePort } from "@/Protocols/WorkQueueProtocol.ts";

export class WorkQueueService implements WorkQueuePort {
  private readonly queue: PQueue;

  constructor(concurrency: number) {
    // Why: a task holds one slot from its start until it settles; a task that throws releases its slot, so one failure never blocks the queue.
    this.queue = new PQueue({ concurrency });
  }

  run<Result>(task: () => Promise<Result>): Promise<Result> {
    return this.queue.add(task);
  }
}
