import { describe, expect, it } from "vitest";
import { FormReferenceService } from "@/Services/FormReferenceService.ts";
import { FreItemCatalogService } from "@/Services/FreItemCatalogService.ts";

describe("FreItemCatalogService.isItem()", () => {
  it("holds the 98 items of annex C, from 1.1 to 13.2 (ADR 0052)", () => {
    expect(FreItemCatalogService.ITEMS).toHaveLength(98);
    expect(FreItemCatalogService.ITEMS[0]).toBe("1.1");
    expect(FreItemCatalogService.ITEMS[FreItemCatalogService.ITEMS.length - 1]).toBe("13.2");
  });

  it("holds the items 13.1 and 13.2 that ADR 0043 had not checked", () => {
    expect(FreItemCatalogService.isItem("13.1")).toBe(true);
    expect(FreItemCatalogService.isItem("13.2")).toBe(true);
  });
});

describe("FreItemCatalogService.isAllowedItem()", () => {
  it.each([
    ["FatoresRisco", "4.6"],
    ["Projecoes", "4.1"],
    ["RemuneracaoAdministradores", "8.20"],
  ])("allows the item %s under the tag %s", (tag, item) => {
    expect(FreItemCatalogService.isAllowedItem(tag, item)).toBe(true);
  });

  it.each([
    ["ComentariosDiretores", "4.6"],
    ["AtividadesEmissor", "4.8"],
    ["ResponsaveisFormulario", "8.1"],
  ])("gives false to the item %s under the tag %s, which does not hold it", (tag, item) => {
    expect(FreItemCatalogService.isAllowedItem(tag, item)).toBe(false);
  });

  it("gives false to an unknown tag", () => {
    expect(FreItemCatalogService.isAllowedItem("TagInexistente", "1.1")).toBe(false);
  });
});

describe("FreItemCatalogService.describeTag()", () => {
  it("names the sections and the first and last item of a tag", () => {
    expect(FreItemCatalogService.describeTag("FatoresRisco")).toBe("Fatores de risco (items 4.1 to 4.7)");
  });

  it("gives an empty text for a tag with no section", () => {
    expect(FreItemCatalogService.describeTag("TagInexistente")).toBe("");
  });

  it.each(FormReferenceService.ELEMENT_ITEM_ROWS)("places the element %s of the tag %s at an item the tag holds", (tag, element, item) => {
    expect(FreItemCatalogService.isAllowedItem(tag, item)).toBe(true);
    expect(element).not.toBe("");
  });
});
