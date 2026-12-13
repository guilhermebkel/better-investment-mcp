export interface WorkQueuePort { run<Result>(task: () => Promise<Result>): Promise<Result> }
