import type { PdfToolsPort } from "@/Protocols/PdfToolsProtocol.ts";
import { HTMLElement, parse } from "node-html-parser";
import type { ExtractedDocument, ExtractedSegment, FormItem } from "@/Protocols/DocumentTextProtocol.ts";
import type { FreSectionTag } from "@/Protocols/FreProtocol.ts";
import { FreItemCatalogService } from "@/Services/FreItemCatalogService.ts";
import { PdfTextService } from "@/Services/PdfTextService.ts";
import { TextUtil } from "@/Utils/TextUtil.ts";
import { ZipFileUtil } from "@/Utils/ZipFileUtil.ts";

const XML_SUFFIX = ".xml";
const FORM_PATH = ["XmlFormularioReferencia", "DadosFRE", "Formulario"] as const;
const NAME_TAG = "NomeArquivoPdf";
const CONTENT_TAG = "ImagemObjetoArquivoPdf";
const WINDOWS_1252 = "windows-1252";
const PDF_SUFFIX = /\.pdf$/iu;
const DOCX_SUFFIX = /(?: docx|\.docx)+$/iu;
const UNNAMED_ITEM = "documento";
const FRE_ROOT = "<XmlFormularioReferencia";
// Why: an item number starts a label or the first line of a PDF, optionally after the word "item" and with one lowercase letter glued to it (10.3d); the match stops before a digit or another letter, so 1.01 is read as 1.01 (not in the catalog), never as 1.0, and 10.3dd gives no item.
const ITEM_PREFIX = /^(?:item\s+)?(\d{1,2}\.\d{1,2})[a-z]?(?![a-z\d])/u;
const ITEM_TOKEN = /(?<!\d)\d{1,2}\.\d{1,2}(?!\d)/gu;
const LINE_BREAK = /\r?\n/u;
// Why: the item number is CVM's, not the company's: it is read first from the element that holds each item PDF inside its section tag, through this table (issue #61, S11; ADR 0043). The rows were read from the labels of five forms measured on 2026-11-15; the items 13.1 and 13.2 were checked against annex C of Resolução CVM 80 (ADR 0052).
const FRE_ITEM_ROWS: readonly (readonly [FreSectionTag, string, string])[] = [
  ["AtividadesEmissor", "HistoricoEmissor", "1.1"],
  ["AtividadesEmissor", "AtividadesEmissorControladas", "1.2"],
  ["AtividadesEmissor", "InfoSegmentosOperacionais", "1.3"],
  ["AtividadesEmissor", "ProducaoComercializacaoMercados", "1.4"],
  ["AtividadesEmissor", "PrincipaisClientes", "1.5"],
  ["AtividadesEmissor", "EfeitosRegulacaoEstatal", "1.6"],
  ["AtividadesEmissor", "ReceitasRelevantes", "1.7"],
  ["AtividadesEmissor", "EfeitosRegulacaoEstrangeira", "1.8"],
  ["AtividadesEmissor", "InfoASG", "1.9"],
  ["AtividadesEmissor", "InfoSociedadeEconomiaMista", "1.10"],
  ["AtividadesEmissor", "AtivoRelevante", "1.11"],
  ["AtividadesEmissor", "OperacoesSocietarias", "1.12"],
  ["AtividadesEmissor", "AcordosAcionistas", "1.13"],
  ["AtividadesEmissor", "AlteracoesNegocios", "1.14"],
  ["AtividadesEmissor", "ContratosRelevantes", "1.15"],
  ["AtividadesEmissor", "OutrasInfoRelevantes", "1.16"],
  ["ComentariosDiretores", "CondicoesFinanceirasPatrimoniais", "2.1"],
  ["ComentariosDiretores", "ResultadosOperFinanceiros", "2.2"],
  ["ComentariosDiretores", "MudancasPraticasContabeis", "2.3"],
  ["ComentariosDiretores", "EfeitosRelevantesDF", "2.4"],
  ["ComentariosDiretores", "MedicoesNaoContabeis", "2.5"],
  ["ComentariosDiretores", "EventosSubsequentesDF", "2.6"],
  ["ComentariosDiretores", "DestinacaoResultados", "2.7"],
  ["ComentariosDiretores", "ItensRelevantesNaoEvidenciadosDF", "2.8"],
  ["ComentariosDiretores", "ComentariosItensNaoEvidenciados", "2.9"],
  ["ComentariosDiretores", "PlanoNegocios", "2.10"],
  ["ComentariosDiretores", "FatoresInfluenciaDesempenhoOperacional", "2.11"],
  ["Projecoes", "ProjecoesDivulgadasPremissas", "3.1"],
  ["Projecoes", "AcompanhamentoProjecoes", "3.2"],
  ["Projecoes", "DescricaoFatoresRisco", "4.1"],
  ["Projecoes", "Descricao5PrincipaisFatoresRisco", "4.2"],
  ["Projecoes", "DescricaoRiscosMercado", "4.3"],
  ["Projecoes", "ProcessosNaoSigilosos", "4.4"],
  ["Projecoes", "ValorProvisionadoProcessosNaoSigilosos", "4.5"],
  ["Projecoes", "ProcessosSigilosos", "4.6"],
  ["Projecoes", "ContingenciasRelevantes", "4.7"],
  ["PoliticaGerenciamentoRiscosEControleInterno", "DescricaoGerenciamentoRiscos", "5.1"],
  ["PoliticaGerenciamentoRiscosEControleInterno", "DescricaoControlesInternos", "5.2"],
  ["PoliticaGerenciamentoRiscosEControleInterno", "ProgramaIntegridade", "5.3"],
  ["PoliticaGerenciamentoRiscosEControleInterno", "AlteracoesSignificativas", "5.4"],
  ["PoliticaGerenciamentoRiscosEControleInterno", "OutrasInfRelev", "5.5"],
  ["ControleGrupoEconomico", "OrganogramaAcionistasGrupoEconomico", "6.5"],
  ["ControleGrupoEconomico", "OutrasInfRelev", "6.6"],
  ["ControleGrupoEconomico", "CaracteristicasOrgaosAdmECF", "7.1"],
  ["ControleGrupoEconomico", "InformacoesConselhoAdm", "7.2"],
  ["ControleGrupoEconomico", "AcordosSegurosAdministradores", "7.7"],
  ["ControleGrupoEconomico", "OutrasInfRelev", "7.8"],
  ["RemuneracaoAdministradores", "PoliticaPraticaRemuneracao", "8.1"],
  ["RemuneracaoAdministradores", "PlanoRemuneracaoBaseadoAcoes", "8.4"],
  ["RemuneracaoAdministradores", "OutorgaOpcoesCompraAcao", "8.6"],
  ["RemuneracaoAdministradores", "OpcoesAberto", "8.7"],
  ["RemuneracaoAdministradores", "OpcoesExercidasAcoesEntregues", "8.8"],
  ["RemuneracaoAdministradores", "RemunBaseadaAcoesASeremEntregues", "8.9"],
  ["RemuneracaoAdministradores", "OutorgaAcoes", "8.10"],
  ["RemuneracaoAdministradores", "PrecificacaoAcoesOpcoes", "8.12"],
  ["RemuneracaoAdministradores", "ParticipacaoDetidaOrgao", "8.13"],
  ["RemuneracaoAdministradores", "PlanosPrevidencia", "8.14"],
  ["RemuneracaoAdministradores", "MecanismosRemuneracaoIndenizacao", "8.16"],
  ["RemuneracaoAdministradores", "PercentualPartesRelacionadas", "8.17"],
  ["RemuneracaoAdministradores", "RemuneracaoOutrasFuncoes", "8.18"],
  ["RemuneracaoAdministradores", "RemuneracaoReconhecidaControlador", "8.19"],
  ["RemuneracaoAdministradores", "OutrasInfRelev", "8.20"],
  ["Auditores", "IndependConflitoInteresse", "9.3"],
  ["Auditores", "OutrasInfRelev", "9.4"],
  ["Auditores", "DescricaoRH", "10.1"],
  ["Auditores", "AlteracoesRelev", "10.2"],
  ["Auditores", "RemuneracaoEmpregados", "10.3"],
  ["Auditores", "RelacaoEmissorSindicato", "10.4"],
  ["Auditores", "OutrasInfRelev", "10.5"],
  ["TransacoesPartesRelacionadas", "RegrasPoliticasPraticas", "11.1"],
  ["TransacoesPartesRelacionadas", "OutrasInfRelevNO", "11.2"],
  ["TransacoesPartesRelacionadas", "OutrasInfRelev", "11.3"],
  ["TransacoesPartesRelacionadas", "EmissoresEstrangeiros", "12.2"],
  ["TransacoesPartesRelacionadas", "MercadosNegociacaoBR", "12.5"],
  ["TransacoesPartesRelacionadas", "DestinacaoRecursosOfertasPublicas", "12.8"],
  ["TransacoesPartesRelacionadas", "OutrasInfRelev", "12.9"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorPresidente", "13.1"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorRelacoes", "13.1"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorPresidenteRelacoes", "13.1"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorPresidente132", "13.2"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorRelacoes132", "13.2"],
  ["ResponsaveisFormulario", "DeclaracaoDiretorPresidenteRelacoes132", "13.2"],
];
const groupItemRows = (
  rows: readonly (readonly [FreSectionTag, string, string])[],
): ReadonlyMap<string, ReadonlyMap<string, string | null>> => {
  const sectionToItems = new Map<string, Map<string, string | null>>();
  for (const [section, element, item] of rows) {
    const elementToItem = sectionToItems.get(section) ?? new Map<string, string | null>();
    // Why: an element that the table lists twice in one tag (OutrasInfRelev in 6.6 and 7.8, 9.4 and 10.5, 11.3 and 12.9) names no item; it maps to null, so layers 2 and 3 decide.
    elementToItem.set(element, elementToItem.has(element) ? null : item);
    sectionToItems.set(section, elementToItem);
  }
  return sectionToItems;
};
const SECTION_TO_ELEMENT_TO_ITEM = groupItemRows(FRE_ITEM_ROWS);
export class FormReferenceService {
  // Why: the rows are exposed so a test checks each one against the catalog and its tag.
  static readonly ELEMENT_ITEM_ROWS: readonly (readonly [FreSectionTag, string, string])[] = FRE_ITEM_ROWS;

  static async extract(bytes: Uint8Array, tools: PdfToolsPort): Promise<ExtractedDocument> {
    // Why: a CVM reference form is a zip with one XML; the text of each item is a PDF inside that XML, so every chunk names its section and item, and its page is the page of that PDF.
    const xmls = ZipFileUtil.listEntriesFromBuffer(bytes)
      .filter((candidate) => candidate.name.toLowerCase().endsWith(XML_SUFFIX))
      .map((entry) => FormReferenceService.decodeXml(ZipFileUtil.readEntryFromBuffer(bytes, entry)));
    if (xmls.length === 0) {
      throw new Error("the form zip has no XML; no text was stored");
    }
    // Why: a real zip also holds FormularioCadastral.xml; the FRE is the XML whose root is XmlFormularioReferencia, not the first XML of the zip (issue #61, S10).
    const xml = xmls.find((text) => text.includes(FRE_ROOT));
    if (xml === undefined) {
      throw new Error("the form zip has no FRE XML (XmlFormularioReferencia); no text was stored");
    }
    const items = FormReferenceService.readItems(xml);
    if (items.length === 0) {
      throw new Error("the form XML has no PDF item; no text was stored");
    }
    const segments: ExtractedSegment[] = [];
    let pagesWithoutText = 0;
    for (const item of items) {
      // Why: the PDF reader takes a Uint8Array; a Buffer is refused, so the decoded bytes are copied into one.
      const document = await PdfTextService.extract(new Uint8Array(Buffer.from(item.content, "base64")), tools);
      pagesWithoutText += document.pagesWithoutText;
      // Why: a PDF whose name and element give no item is read from its first line (layer 3); a number that is not in the catalog or not of the tag gives NULL.
      const resolved = item.item ?? FormReferenceService.readHeaderItem(item.section, document.segments[0]?.text);
      for (const segment of document.segments) {
        segments.push({ section: `${item.section} ${item.label}`, item: resolved, page: segment.page, text: segment.text });
      }
    }
    return { format: "form", pagesWithoutText, segments };
  }

  static readItems(xml: string): FormItem[] {
    const form = FormReferenceService.findForm(parse(xml));
    const items: FormItem[] = [];
    for (const section of FormReferenceService.readElements(form)) {
      for (const parent of FormReferenceService.walk(section)) {
        const children = FormReferenceService.readElements(parent);
        const names = children.filter((child) => child.rawTagName === NAME_TAG);
        const contents = children.filter((child) => child.rawTagName === CONTENT_TAG);
        names.forEach((name, index) => {
          const content = contents[index];
          // Why: an empty pair is a blank slot of the form, with no document in it; it is skipped, not read.
          if (content !== undefined && content.text.trim() !== "") {
            const label = FormReferenceService.readLabel(name.text);
            items.push({
              section: section.rawTagName,
              content: content.text,
              item: FormReferenceService.readItemNumber(section, parent, label),
              label,
            });
          }
        });
      }
    }
    return items;
  }

  static readItemNumber(section: HTMLElement, parent: HTMLElement, label: string): string | null {
    // Why: the item number has three sources in this order: the element that holds the PDF (layer 1), then the label when it starts with an item number (layer 2), then the first line of the PDF text (layer 3, readHeaderItem). Each one is checked against the catalog and the tag (ADR 0052).
    if (parent !== section) {
      const fromElement = SECTION_TO_ELEMENT_TO_ITEM.get(section.rawTagName)?.get(parent.rawTagName);
      if (fromElement !== undefined && fromElement !== null) {
        return fromElement;
      }
    }
    return FormReferenceService.readLabelItem(section.rawTagName, label);
  }

  static readHeaderItem(tag: string, text: string | undefined): string | null {
    // Why: the first line of the PDF names its item when it starts with one; a line that names another catalog item as well is ambiguous, so it gives NULL.
    const header = (text ?? "").split(LINE_BREAK).map((line) => line.trim()).find((line) => line !== "");
    const lead = ITEM_PREFIX.exec(header ?? "")?.[1];
    if (header === undefined || lead === undefined) {
      return null;
    }
    const tokens = [...header.matchAll(ITEM_TOKEN)].map((match) => match[0]);
    const otherItems = tokens.filter((token) => token !== lead && FreItemCatalogService.isItem(token));
    return otherItems.length === 0 && FreItemCatalogService.isAllowedItem(tag, lead) ? lead : null;
  }

  private static readLabelItem(tag: string, label: string): string | null {
    const lead = ITEM_PREFIX.exec(label)?.[1];
    return lead !== undefined && FreItemCatalogService.isAllowedItem(tag, lead) ? lead : null;
  }

  private static decodeXml(bytes: Uint8Array): string {
    // Why: the XML is cp1252 although it declares UTF-8; reading it as UTF-8 would garble every accent of the body.
    return new TextDecoder(WINDOWS_1252).decode(bytes);
  }

  private static findForm(root: HTMLElement): HTMLElement {
    let node: HTMLElement | undefined = root;
    for (const tag of FORM_PATH) {
      node = FormReferenceService.readElements(node).find((child) => child.rawTagName === tag);
      if (node === undefined) {
        throw new Error(`the form XML has no ${FORM_PATH.join("/")}; no text was stored`);
      }
    }
    return node;
  }

  private static readLabel(name: string): string {
    // Why: the label is the item number as CVM names the file (for example 4.1), so a reader finds the item of the form it talks about.
    const label = TextUtil.repairUtf8(name.trim()).replace(PDF_SUFFIX, "").replace(DOCX_SUFFIX, "").trim();
    return label === "" ? UNNAMED_ITEM : label;
  }

  private static readElements(node: HTMLElement): HTMLElement[] {
    return node.childNodes.filter((child): child is HTMLElement => child instanceof HTMLElement);
  }

  private static walk(node: HTMLElement): HTMLElement[] {
    return [node, ...FormReferenceService.readElements(node).flatMap((child) => FormReferenceService.walk(child))];
  }
}
