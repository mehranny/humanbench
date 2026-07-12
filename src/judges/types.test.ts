import { describe, it, expect, vi } from "vitest";
import {
  JudgeSchemaError,
  validateAgainstSchema,
  callWithSchemaRetry,
} from "./types";

const schema = {
  type: "object",
  properties: { n: { type: "integer" } },
  required: ["n"],
  additionalProperties: false,
} as Record<string, unknown>;

describe("validateAgainstSchema", () => {
  it("returns void for valid json", () => {
    expect(validateAgainstSchema({ n: 1 }, schema)).toBeUndefined();
  });
  it("throws JudgeSchemaError with errors for invalid json", () => {
    try {
      validateAgainstSchema({ n: "x" }, schema);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(JudgeSchemaError);
      expect((e as JudgeSchemaError).errors.length).toBeGreaterThan(0);
    }
  });
});

describe("callWithSchemaRetry", () => {
  it("returns a JudgeResponse when the first attempt validates", async () => {
    const attempt = vi.fn().mockResolvedValue({ json: { n: 1 }, modelVersion: "m1", raw: { ok: true } });
    const res = await callWithSchemaRetry(schema, attempt);
    expect(res).toEqual({ json: { n: 1 }, modelVersion: "m1", raw: { ok: true } });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
  it("retries exactly once when the first attempt is invalid, then succeeds", async () => {
    const attempt = vi
      .fn()
      .mockResolvedValueOnce({ json: { n: "bad" }, modelVersion: "m1", raw: {} })
      .mockResolvedValueOnce({ json: { n: 2 }, modelVersion: "m2", raw: {} });
    const res = await callWithSchemaRetry(schema, attempt);
    expect(res.modelVersion).toBe("m2");
    expect(attempt).toHaveBeenCalledTimes(2);
  });
  it("throws JudgeSchemaError after one retry if still invalid", async () => {
    const attempt = vi.fn().mockResolvedValue({ json: { n: "bad" }, modelVersion: "m", raw: {} });
    await expect(callWithSchemaRetry(schema, attempt)).rejects.toBeInstanceOf(JudgeSchemaError);
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
