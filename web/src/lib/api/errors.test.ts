import { describe, expect, it } from "vitest";
import { ApiError, toApiError } from "./errors";

describe("toApiError", () => {
  it("reads our own error body", () => {
    const err = toApiError(423, {
      error: { code: "ACCOUNT_LOCKED", message: "Locked", details: { locked_until: "x" } },
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 423, code: "ACCOUNT_LOCKED", message: "Locked" });
    expect(err.details).toEqual({ locked_until: "x" });
  });

  it("falls back to FastAPI's string detail", () => {
    expect(toApiError(404, { detail: "Not Found" })).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
      message: "Not Found",
    });
  });

  it("maps FastAPI validation errors to VALIDATION_ERROR", () => {
    const detail = [{ loc: ["body", "email"], msg: "field required" }];
    const err = toApiError(422, { detail });
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.details).toEqual({ fields: detail });
  });

  it("handles an empty or non-JSON body", () => {
    expect(toApiError(500, undefined)).toMatchObject({ status: 500, code: "SERVER_ERROR" });
    expect(toApiError(403, "oops")).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});
