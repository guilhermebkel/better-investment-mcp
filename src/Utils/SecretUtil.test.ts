import { afterEach, describe, expect, it, vi } from "vitest";
import { SecretUtil } from "@/Utils/SecretUtil.ts";

describe("SecretUtil.list()", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("includes a URL registered by an operation, even when it is long", () => {
    const callbackUrl = "https://receiver.example.com/hooks/fake-callback-456";
    SecretUtil.register(callbackUrl);

    expect(SecretUtil.list()).toContain(callbackUrl);
  });

  it("includes the token of the environment when it is long enough", () => {
    vi.stubEnv("INVESTMENT_MCP_HTTP_TOKEN", "fake-http-token-12345");

    expect(SecretUtil.list()).toContain("fake-http-token-12345");
  });
});
