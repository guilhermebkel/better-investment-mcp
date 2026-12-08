import { EnvUtil } from "@/Utils/EnvUtil.ts";
import { RedactUtil } from "@/Utils/RedactUtil.ts";

export class SecretUtil {
  private static readonly registered = new Set<string>();

  static register(secret: string): void {
    SecretUtil.registered.add(secret);
  }

  static list(): string[] {
    return RedactUtil.selectSecrets([...EnvUtil.readSecretValues(), ...SecretUtil.registered]);
  }
}
