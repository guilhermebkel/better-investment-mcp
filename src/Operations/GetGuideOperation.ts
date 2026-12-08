import type { GetGuideInput, GuideDependencies } from "@/Protocols/GetGuideProtocol.ts";
import type { OperationAnnotations, OperationPort, OperationResult } from "@/Protocols/OperationProtocol.ts";
import { GetGuideInputSchema } from "@/Schemas/GetGuideSchema.ts";
import { GuideTexts } from "@/Guides/GuideTexts.ts";

export class GetGuideOperation implements OperationPort<GetGuideInput> {
  static readonly NAME = "getGuide";
  static readonly DESCRIPTION = "Read-only. Returns the text of one guide: the tables and their filters, the metric names and units, "
    + "the query syntax, examples and refusals, the search, the loads, the sources, the limits, and an index of the guides. "
    + "It runs no query and changes nothing. The table list is read from the store, so the call fails when the store cannot be read.";

  readonly name = GetGuideOperation.NAME;
  readonly description = GetGuideOperation.DESCRIPTION;
  readonly annotations: OperationAnnotations = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
    destructiveHint: false,
  };

  readonly inputSchema = GetGuideInputSchema;

  private readonly dependencies: GuideDependencies;

  constructor(dependencies: GuideDependencies) {
    this.dependencies = dependencies;
  }

  async execute(input: GetGuideInput): Promise<OperationResult> {
    if (input.topic !== "tables") {
      return { isError: false, message: GuideTexts.build(input.topic) };
    }
    try {
      const columns = await this.dependencies.readColumns();
      return { isError: false, message: GuideTexts.build("tables", columns) };
    } catch {
      // Why: the cause of a store error is not returned, because it can name a local path; the model is told to try again.
      return { isError: true, message: "The table list cannot be read from the store now. Try again in a moment; the other guides do not need the store." };
    }
  }
}
