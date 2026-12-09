import { describe, expect, it } from "vitest";
import { originFromHeaders } from "@/lib/origin";

const h = (init: Record<string, string>) => new Headers(init);

describe("접속한 사이트 주소", () => {
  it("프록시 뒤에서는 전달 헤더의 도메인을 쓴다 (localhost:3000이 아니라)", () => {
    expect(originFromHeaders(h({ host: "localhost:3000", "x-forwarded-host": "bookhive.skillflo.app", "x-forwarded-proto": "https" }))).toBe(
      "https://bookhive.skillflo.app",
    );
  });

  it("전달 헤더가 여러 값이면 첫 번째(사용자 쪽)를 쓴다", () => {
    expect(originFromHeaders(h({ "x-forwarded-host": "bookhive.skillflo.app, internal", "x-forwarded-proto": "https,http" }))).toBe(
      "https://bookhive.skillflo.app",
    );
  });

  it("전달 헤더가 없으면 host를 쓰고, 로컬은 http", () => {
    expect(originFromHeaders(h({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(originFromHeaders(h({ host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000");
    expect(originFromHeaders(h({ host: "bookhive-lovat.vercel.app" }))).toBe("https://bookhive-lovat.vercel.app");
  });
});
