import { buildPdfToolsFixture } from "@/Testing/LoadRuntimeFixture.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HTMLElement, parse } from "node-html-parser";
import { describe, expect, it } from "vitest";
import { FormReferenceService } from "@/Services/FormReferenceService.ts";

const FIXTURE = join(import.meta.dirname, "..", "Testing", "fixtures", "fre", "form-sample.zip");
// Why: the layout fixture is built from the real XML layout (issue #61, S17); it holds FormularioCadastral.xml before the FRE XML.
const LAYOUT_FIXTURE = join(import.meta.dirname, "..", "Testing", "fixtures", "fre", "item-layout-sample.zip");
const readFixture = (): Uint8Array => new Uint8Array(readFileSync(FIXTURE));
const readLayoutFixture = (): Uint8Array => new Uint8Array(readFileSync(LAYOUT_FIXTURE));

describe("FormReferenceService.extract()", () => {
  it("reads the PDF of each item, named by its form section and item number, page by page", async () => {
    const extracted = await FormReferenceService.extract(readFixture(), buildPdfToolsFixture());

    expect(extracted.format).toBe("form");
    expect(extracted.segments).toContainEqual({
      section: "FatoresRisco 4.6", item: "4.6", page: 1, text: "A Companhia não está envolvida em processos sigilosos relevantes.",
    });
  });

  it("restores the accents of an item name that CVM keeps in UTF-8", async () => {
    const extracted = await FormReferenceService.extract(readFixture(), buildPdfToolsFixture());

    expect(extracted.segments.map((segment) => segment.section)).toContain("ResponsaveisFormulario Declaração do diretor");
  });

  it("skips a blank slot of the form, with no document in it", async () => {
    const extracted = await FormReferenceService.extract(readFixture(), buildPdfToolsFixture());

    expect(extracted.segments.some((segment) => segment.section?.includes("documento") === true)).toBe(false);
  });

  it("refuses a zip that holds no XML", async () => {
    const fixture = join(import.meta.dirname, "..", "Testing", "fixtures", "cvm-registry", "fre-sample-2024.zip");
    const notForm = new Uint8Array(readFileSync(fixture));

    const extracting = FormReferenceService.extract(notForm, buildPdfToolsFixture());
    await expect(extracting).rejects.toThrow("the form zip has no XML");
  });

  it("reads the item number from the element that holds the PDF, not from its label (AC8, AC9)", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());
    const readItemOf = (prefix: string) => {
      const segment = extracted.segments.find((candidate) => candidate.section?.startsWith(prefix));
      return segment?.item;
    };

    expect(readItemOf("AtividadesEmissor IUH - 1.3")).toBe("1.3");
    expect(readItemOf("AtividadesEmissor FRE - IUH 1.9")).toBe("1.4");
    expect(readItemOf("AtividadesEmissor 1.04")).toBe("1.1");
  });

  it("keeps CVM's item when the label carries another number (AC10)", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());
    const segment = extracted.segments.find((candidate) => candidate.section?.startsWith("ControleGrupoEconomico 2.4"));

    expect(segment?.item).toBe("6.5");
  });

  it("gives the item of a PDF directly under FatoresRisco from its label, and NULL to an element that is not in the table (AC12)", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());
    const direct = extracted.segments.find((candidate) => candidate.section?.startsWith("FatoresRisco "));
    const unmapped = extracted.segments.find((candidate) => candidate.section?.startsWith("ControleGrupoEconomico Nao"));

    expect(direct?.item).toBe("4.6");
    expect(unmapped?.item).toBeNull();
  });

  it("reads the FRE XML even when FormularioCadastral.xml comes first in the zip (AC13)", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());

    expect(extracted.segments.length).toBeGreaterThan(0);
  });

  it("gives item 13.1 to a declaration signed by the president (AC11)", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());
    const segment = extracted.segments.find((candidate) => candidate.section?.startsWith("ResponsaveisFormulario"));

    expect(segment?.item).toBe("13.1");
  });

  it("writes item 8.10 as 8.10, not 8.1, when the element is OutorgaAcoes", async () => {
    const extracted = await FormReferenceService.extract(readLayoutFixture(), buildPdfToolsFixture());
    const segment = extracted.segments.find((candidate) => candidate.section?.startsWith("RemuneracaoAdministradores 8.10"));

    expect(segment?.item).toBe("8.10");
  });
});

describe("FormReferenceService.readItemNumber()", () => {
  const readFatoresRisco = (): HTMLElement => {
    const [section] = parse("<FatoresRisco><NomeArquivoPdf>x</NomeArquivoPdf></FatoresRisco>").childNodes
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    return section!;
  };

  it.each([
    ["4.1"],
    ["4.7"],
  ])("reads the item of a PDF directly under FatoresRisco from its label %s", (label) => {
    const section = readFatoresRisco();

    const item = FormReferenceService.readItemNumber(section, section, label);

    expect(item).toBe(label);
  });

  it.each([
    ["10.3"],
    ["10.3d"],
    ["item 10.3d"],
  ])("reads the item of a PDF under RecursosHumanos from its label %s", (label) => {
    const [section] = parse("<RecursosHumanos><NomeArquivoPdf>x</NomeArquivoPdf></RecursosHumanos>").childNodes
      .filter((node): node is HTMLElement => node instanceof HTMLElement);

    const item = FormReferenceService.readItemNumber(section!, section!, label);

    expect(item).toBe("10.3");
  });

  it.each([
    ["10.3dd"],
    ["IUH - 1.3"],
  ])("gives NULL to the label %s under RecursosHumanos", (label) => {
    const [section] = parse("<RecursosHumanos><NomeArquivoPdf>x</NomeArquivoPdf></RecursosHumanos>").childNodes
      .filter((node): node is HTMLElement => node instanceof HTMLElement);

    const item = FormReferenceService.readItemNumber(section!, section!, label);

    expect(item).toBeNull();
  });

  it.each([
    ["IUH - 1.3"],
    ["4.8"],
    ["FRE 2026"],
  ])("gives NULL to the label %s, which is not an item of FatoresRisco", (label) => {
    const section = readFatoresRisco();

    const item = FormReferenceService.readItemNumber(section, section, label);

    expect(item).toBeNull();
  });

  const readSectionAndElement = (tag: string, element: string): [HTMLElement, HTMLElement] => {
    const [section] = parse(`<${tag}><${element}><NomeArquivoPdf>x</NomeArquivoPdf></${element}></${tag}>`).childNodes
      .filter((node): node is HTMLElement => node instanceof HTMLElement);
    const [child] = section!.childNodes.filter((node): node is HTMLElement => node instanceof HTMLElement);
    return [section!, child!];
  };

  it("gives the element's item over a label that names another one (layer 1)", () => {
    const [section, element] = readSectionAndElement("RemuneracaoAdministradores", "OutorgaAcoes");

    const item = FormReferenceService.readItemNumber(section, element, "8.1");
    expect(item).toBe("8.10");
  });

  it("gives the item named by the label of an element that is not in the table (layer 2)", () => {
    const [section, element] = readSectionAndElement("ComentariosDiretores", "ElementoNaoMapeado");

    const item = FormReferenceService.readItemNumber(section, element, "2.11 Fatores");
    expect(item).toBe("2.11");
  });

  it.each([
    ["1.01"],
    ["IUH - 1.3"],
    ["4.8"],
  ])("gives NULL to the label %s of an element that is not in the table, when the number is not in the catalog or not in the section", (label) => {
    const [section, element] = readSectionAndElement("AtividadesEmissor", "ElementoNaoMapeado");

    const item = FormReferenceService.readItemNumber(section, element, label);
    expect(item).toBeNull();
  });

  it("gives NULL to a number of another tag in the label, though the catalog has it (tag check)", () => {
    const [section, element] = readSectionAndElement("ComentariosDiretores", "ElementoNaoMapeado");

    const item = FormReferenceService.readItemNumber(section, element, "4.6");
    expect(item).toBeNull();
  });

  // Why: OutrasInfRelev appears twice in each of these tags, so the element names no item; the label decides (layer 2).
  it.each([
    ["ControleGrupoEconomico", "6.6"],
    ["ControleGrupoEconomico", "7.8"],
    ["Auditores", "9.4"],
    ["Auditores", "10.5"],
    ["TransacoesPartesRelacionadas", "11.3"],
    ["TransacoesPartesRelacionadas", "12.9"],
  ])("does not give the duplicated element of %s the item of its twin; the label %s decides", (tag, label) => {
    const [section, element] = readSectionAndElement(tag, "OutrasInfRelev");

    const item = FormReferenceService.readItemNumber(section, element, label);

    expect(item).toBe(label);
  });

  it("gives NULL to a duplicated element whose label names no item (layers 2 and 3 are the only sources)", () => {
    const [section, element] = readSectionAndElement("ControleGrupoEconomico", "OutrasInfRelev");

    const item = FormReferenceService.readItemNumber(section, element, "Outras informações");

    expect(item).toBeNull();
  });

  it("still gives the item of an element that the table lists once (layer 1 is kept)", () => {
    const [section, element] = readSectionAndElement("ControleGrupoEconomico", "OrganogramaAcionistasGrupoEconomico");

    const item = FormReferenceService.readItemNumber(section, element, "Outro rótulo");

    expect(item).toBe("6.5");
  });
});

describe("FormReferenceService.readHeaderItem()", () => {
  it("gives the item the first line of the PDF starts with, when the tag holds it", () => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", "4.2 Indicar os 5 principais fatores de risco")).toBe("4.2");
  });

  it("skips the blank lines before the first line", () => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", "\n\n  4.2 Indicar os 5 principais fatores\n")).toBe("4.2");
  });

  it("gives NULL to a first line that names two catalog items, which is ambiguous", () => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", "4.2 Ver também o item 4.3 deste formulário")).toBeNull();
  });

  it("gives NULL to a first line that names another catalog item of another section", () => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", "4.2 Conforme o item 1.1")).toBeNull();
  });

  it("gives NULL to an item of another tag", () => {
    expect(FormReferenceService.readHeaderItem("AtividadesEmissor", "4.2 Fatores de risco")).toBeNull();
  });

  it.each([
    ["4.8 Algo"],
    ["1.01 Algo"],
    ["FRE 2026"],
  ])("gives NULL to the first line %s, which is not a catalog item at its start", (line) => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", line)).toBeNull();
  });

  it.each([
    [undefined],
    [""],
    [" \n \n"],
  ])("gives NULL when the PDF has no text (%s)", (text) => {
    expect(FormReferenceService.readHeaderItem("FatoresRisco", text)).toBeNull();
  });
});
