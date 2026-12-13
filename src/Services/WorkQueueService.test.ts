import { describe, expect, it, vi } from "vitest";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";

const SETTLE_TURNS = 20;
const waitForTasks = async (): Promise<void> => {
  for (let turn = 0; turn < SETTLE_TURNS; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

type Gate = {
  wait: Promise<void>;
  open: () => void;
};

const buildGate = (): Gate => {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    wait,
    open,
  };
};

describe("WorkQueueService.run()", () => {
  describe("when more tasks are added than its concurrency", () => {
    it("runs no more tasks at once than its concurrency", async () => {
      const queue = new WorkQueueService(2);
      const gate = buildGate();
      let started = 0;
      let inFlight = 0;
      let maxInFlight = 0;
      const runTask = async (label: number): Promise<number> => {
        started += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await gate.wait;
        inFlight -= 1;
        return label;
      };

      const running = Promise.all([1, 2, 3, 4].map((label) => queue.run(() => runTask(label))));
      await vi.waitFor(() => {
        expect(started).toBe(2);
      });
      await waitForTasks();
      expect(started).toBe(2);
      gate.open();

      expect(await running).toStrictEqual([1, 2, 3, 4]);
      expect(maxInFlight).toBe(2);
    });
  });

  describe("when a task fails", () => {
    it("gives its slot to the next task", async () => {
      const queue = new WorkQueueService(1);

      await expect(queue.run(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
      await expect(queue.run(() => Promise.resolve("next"))).resolves.toBe("next");
    });
  });
});
