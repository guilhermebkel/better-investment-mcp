import type { GetGuideInput } from "@/Protocols/GetGuideProtocol.ts";
import type { OperationAnnotations, OperationPort, OperationResult } from "@/Protocols/OperationProtocol.ts";
import { GetGuideInputSchema } from "@/Schemas/GetGuideSchema.ts";
import { GuideTexts } from "@/Guides/GuideTexts.ts";

export class GetGuideOperation implements OperationPort<GetGuideInput> {
  static readonly NAME = "getGuide";

  readonly name = GetGuideOperation.NAME;
  readonly description = "Read-only. Returns the guide for one topic, with examples that run. For the tables, the metric names and the refusals, use get_query_docs. It returns text only.";
  readonly annotations: OperationAnnotations = {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
    destructiveHint: false,
  };

  readonly inputSchema = GetGuideInputSchema;

  execute(input: GetGuideInput): Promise<OperationResult> {
    return Promise.resolve({ isError: false, message: GuideTexts.topicToText[input.topic] });
  }
}
