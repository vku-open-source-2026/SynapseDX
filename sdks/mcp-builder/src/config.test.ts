// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config";

const TOKEN = "test-token";

describe("loadConfig", () => {
  it("defaults to the public Tier-2 URL", () => {
    const config = loadConfig({ SYNAPSEDX_TOKEN: TOKEN });
    assert.equal(config.baseUrl, "https://synapsedx.sbs");
    assert.equal(config.token, TOKEN);
  });

  it("rejects non-HTTPS dependencies", () => {
    assert.throws(
      () =>
        loadConfig({
          SYNAPSEDX_BASE_URL: "http://synapsedx.sbs",
          SYNAPSEDX_TOKEN: TOKEN,
        }),
      /HTTPS/,
    );
  });

  it("rejects local URLs without the test override", () => {
    assert.throws(
      () =>
        loadConfig({
          SYNAPSEDX_BASE_URL: "http://localhost:8080",
          SYNAPSEDX_TOKEN: TOKEN,
        }),
      /ALLOW_LOCAL_DEPENDENCIES/,
    );
  });

  it("accepts local URLs with the explicit test override", () => {
    const config = loadConfig({
      SYNAPSEDX_BASE_URL: "http://localhost:8080",
      ALLOW_LOCAL_DEPENDENCIES: "true",
      SYNAPSEDX_TOKEN: TOKEN,
    });
    assert.equal(config.baseUrl, "http://localhost:8080");
  });

  it("requires a credential and rejects garbage timeouts", () => {
    assert.throws(() => loadConfig({}), /SYNAPSEDX_TOKEN/);
    assert.throws(
      () =>
        loadConfig({ SYNAPSEDX_TOKEN: TOKEN, SYNAPSEDX_TIMEOUT_MS: "5" }),
      /SYNAPSEDX_TIMEOUT_MS/,
    );
  });

  it("accepts an API key instead of a token", () => {
    const config = loadConfig({ SYNAPSEDX_API_KEY: "key-123" });
    assert.equal(config.apiKey, "key-123");
    assert.equal(config.token, undefined);
  });

  it("prefers the API key when both credentials are present", () => {
    const config = loadConfig({ SYNAPSEDX_API_KEY: "key-123", SYNAPSEDX_TOKEN: TOKEN });
    assert.equal(config.apiKey, "key-123");
    assert.equal(config.token, undefined);
  });
});
