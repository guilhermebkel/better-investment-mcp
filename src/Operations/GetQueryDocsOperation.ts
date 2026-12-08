import type { GetQueryDocsInput, QueryDocsDependencies, QueryDocsTopic } from "@/Protocols/GetQueryDocsProtocol.ts";
import type { OperationAnnotations, OperationPort, OperationResult } from "@/Protocols/OperationProtocol.ts";
import { GetQueryDocsInputSchema } from "@/Schemas/GetQueryDocsSchema.ts";
import { QueryDocsService } from "@/Services/QueryDocsService.ts";

export class GetQueryDocsOperation implements OperationPort<GetQueryDocsInput> {
  static readonly NAME = "getQueryDocs";
  static readonly DESCRIPTION = "Read-only. Returns the reference for query_sql: its tables and filters, metric names and units, "
    + "examples, practices, refusals and hints, slow loads and known gaps. Read one part with topic; without topic it returns "
    + "the index of the parts. It runs no query and changes nothing. The table part is read from the store, so it fails when the store cannot be read.";

  readonly name = GetQueryDocsOperation.NAME;
  readonly description = GetQueryDocsOperation.DESCRIPTION;
  readonly annotations: OperationAnnotations = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
    destructiveHint: false,
  };

  readonly inputSchema = GetQueryDocsInputSchema;

  private readonly dependencies: QueryDocsDependencies;

  constructor(dependencies: QueryDocsDependencies) {
    this.dependencies = dependencies;
  }

  async execute(input: GetQueryDocsInput): Promise<OperationResult> {
    if (input.topic === undefined) {
      return GetQueryDocsOperation.answer(QueryDocsService.buildOverview(), "overview");
    }
    if (input.topic !== "tables") {
      return GetQueryDocsOperation.answer(QueryDocsService.buildTopic(input.topic, []), input.topic);
    }
    return this.answerTables();
  }

  private async answerTables(): Promise<OperationResult> {
    try {
      const columns = await this.dependencies.readColumns();
      return GetQueryDocsOperation.answer(QueryDocsService.buildTopic("tables", columns), "tables");
    } catch {
      // Why: the cause of a store error is not returned, because it can name a local path; the model is told to try again.
      return { isError: true, message: "The table list cannot be read from the store now. Try again in a moment; the other parts do not need the store." };
    }
  }

  private static answer(message: string, topic: QueryDocsTopic | "overview"): OperationResult {
    return {
      message,
      isError: false,
      structuredResult: { topic, characterCount: message.length },
    };
  }
}
