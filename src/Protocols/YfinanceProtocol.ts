import type { WorkQueuePort } from "@/Protocols/WorkQueueProtocol.ts";

export type YfinanceOptions = {
  python?: string;
  workQueue: WorkQueuePort;
  run?: (symbol: string) => Promise<string>;
};
