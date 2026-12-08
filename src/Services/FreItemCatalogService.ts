import type { FreCatalogSection, FreSectionTag } from "@/Protocols/FreProtocol.ts";

// Why: the catalog is the list of the items of the FRE (CVM's annex C to Resolução CVM 80/2022, consolidated with the changes of Resolução CVM 59/2021), sections 1 to 13; a number that is not in it is never written as an item (ADR 0052).
const SECTIONS: readonly FreCatalogSection[] = [
  {
    number: 1,
    title: "Atividades do emissor",
    items: [
      "1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "1.11", "1.12", "1.13", "1.14", "1.15",
      "1.16",
    ],
  },
  {
    number: 2,
    title: "Comentários dos diretores",
    items: [
      "2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11",
    ],
  },
  {
    number: 3,
    title: "Projeções",
    items: [
      "3.1", "3.2",
    ],
  },
  {
    number: 4,
    title: "Fatores de risco",
    items: [
      "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7",
    ],
  },
  {
    number: 5,
    title: "Política de gerenciamento de riscos e controles internos",
    items: [
      "5.1", "5.2", "5.3", "5.4", "5.5",
    ],
  },
  {
    number: 6,
    title: "Controle e grupo econômico",
    items: [
      "6.1", "6.2", "6.3", "6.4", "6.5", "6.6",
    ],
  },
  {
    number: 7,
    title: "Assembleia geral e administração",
    items: [
      "7.1", "7.2", "7.3", "7.4", "7.5", "7.6", "7.7", "7.8",
    ],
  },
  {
    number: 8,
    title: "Remuneração dos administradores",
    items: [
      "8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "8.8", "8.9", "8.10", "8.11", "8.12", "8.13", "8.14", "8.15",
      "8.16", "8.17", "8.18", "8.19", "8.20",
    ],
  },
  {
    number: 9,
    title: "Auditores",
    items: [
      "9.1", "9.2", "9.3", "9.4",
    ],
  },
  {
    number: 10,
    title: "Recursos humanos",
    items: [
      "10.1", "10.2", "10.3", "10.4", "10.5",
    ],
  },
  {
    number: 11,
    title: "Transações com partes relacionadas",
    items: [
      "11.1", "11.2", "11.3",
    ],
  },
  {
    number: 12,
    title: "Capital social e valores mobiliários",
    items: [
      "12.1", "12.2", "12.3", "12.4", "12.5", "12.6", "12.7", "12.8", "12.9",
    ],
  },
  {
    number: 13,
    title: "Identificação das pessoas responsáveis pelo conteúdo do formulário",
    items: [
      "13.1", "13.2",
    ],
  },
];

// Why: a tag holds the sections of the form it can carry; the element table of FormReferenceService places each known element, and this map is the tag's check for a number read from a label or from the first line of the PDF (ADR 0052). Sections 4 (risk factors) are held by both Projecoes and FatoresRisco, as CVM's forms show.
const ACTIVITIES = 1;
const DIRECTORS_COMMENTS = 2;
const PROJECTIONS = 3;
const RISK_FACTORS = 4;
const RISK_MANAGEMENT = 5;
const ECONOMIC_GROUP = 6;
const GENERAL_MEETING = 7;
const REMUNERATION = 8;
const AUDITORS = 9;
const HUMAN_RESOURCES = 10;
const RELATED_PARTIES = 11;
const SHARE_CAPITAL = 12;
const RESPONSIBLE_PERSONS = 13;
const TAG_TO_SECTIONS: ReadonlyMap<FreSectionTag, readonly number[]> = new Map<FreSectionTag, readonly number[]>([
  ["AtividadesEmissor", [ACTIVITIES]],
  ["ComentariosDiretores", [DIRECTORS_COMMENTS]],
  ["Projecoes", [PROJECTIONS, RISK_FACTORS]],
  ["FatoresRisco", [RISK_FACTORS]],
  ["PoliticaGerenciamentoRiscosEControleInterno", [RISK_MANAGEMENT]],
  ["ControleGrupoEconomico", [ECONOMIC_GROUP, GENERAL_MEETING]],
  ["AssembleiaGeralEAdm", [GENERAL_MEETING]],
  ["RemuneracaoAdministradores", [REMUNERATION]],
  ["Auditores", [AUDITORS, HUMAN_RESOURCES]],
  ["RecursosHumanos", [HUMAN_RESOURCES]],
  ["TransacoesPartesRelacionadas", [RELATED_PARTIES, SHARE_CAPITAL]],
  ["CapitalSocialValoresMobiliarios", [SHARE_CAPITAL]],
  ["ResponsaveisFormulario", [RESPONSIBLE_PERSONS]],
]);

export class FreItemCatalogService {
  static readonly ITEMS: readonly string[] = SECTIONS.flatMap((section) => section.items);

  static isItem(value: string): boolean {
    return FreItemCatalogService.ITEMS.includes(value);
  }

  static isAllowedItem(tag: string, item: string): boolean {
    // Why: an item is allowed under a tag only when it is in the catalog and its section is one of the tag's sections; a number of another tag gives false.
    if (!FreItemCatalogService.isItem(item)) {
      return false;
    }
    const sections = TAG_TO_SECTIONS.get(tag as FreSectionTag) ?? [];
    return sections.includes(FreItemCatalogService.readSectionNumber(item));
  }

  static describeTag(tag: string): string {
    const sections = TAG_TO_SECTIONS.get(tag as FreSectionTag) ?? [];
    return SECTIONS
      .filter((section) => sections.includes(section.number))
      .map((section) => `${section.title} (items ${section.items[0]} to ${section.items[section.items.length - 1]})`)
      .join("; ");
  }

  private static readSectionNumber(item: string): number {
    return Number(item.split(".")[0]);
  }
}
