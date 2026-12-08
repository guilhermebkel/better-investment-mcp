import { z } from "zod";
import { InvalidEnvError } from "@/Errors/InvalidEnvError.ts";
import type { Env, SecretEnvName } from "@/Protocols/EnvProtocol.ts";
import { RawEnvSchema } from "@/Schemas/EnvSchema.ts";
import { RedactUtil } from "@/Utils/RedactUtil.ts";

export class EnvUtil {
  static readonly SECRET_ENV_NAMES: readonly SecretEnvName[] = ["INVESTMENT_MCP_HTTP_TOKEN"];

  static readSecretValues(): string[] {
    const values = EnvUtil.SECRET_ENV_NAMES.map((name) => process.env[name] ?? "");
    return RedactUtil.selectSecrets(values);
  }

  static read(): Env {
    const result = RawEnvSchema.safeParse(process.env);
    if (!result.success) {
      throw new InvalidEnvError(z.prettifyError(result.error));
    }
    return result.data;
  }
}
