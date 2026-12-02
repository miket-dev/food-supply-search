import { describe, expect, it } from "vitest";
import { formatSupplierKey, parseKeyList, parseSupplierKey } from "./supplier-key";

describe("supplier keys", () => {
  it("parses and formats every kind", () => {
    for (const key of ["c12", "i7701234567", "i770123456789", "o345", "m7"]) {
      const parsed = parseSupplierKey(key);
      expect(parsed).not.toBeNull();
      expect(formatSupplierKey(parsed!)).toBe(key);
    }
  });

  it.each(["", "c", "c0", "c01", "c-1", "c1.5", "c99999999999", "i123", "i77012345678", "x1", "c1;drop", "o1 "])(
    "rejects %j",
    (key) => {
      expect(parseSupplierKey(key)).toBeNull();
    },
  );

  it("keeps at most four distinct valid keys", () => {
    expect(parseKeyList("c1, c2,bad,c1,i7701234567,o3,m4")).toEqual(["c1", "c2", "i7701234567", "o3"]);
    expect(parseKeyList(null)).toEqual([]);
  });
});
