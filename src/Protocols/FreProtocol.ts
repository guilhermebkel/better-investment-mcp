export type FreSectionTag
  = "AtividadesEmissor"
    | "ComentariosDiretores"
    | "Projecoes"
    | "FatoresRisco"
    | "PoliticaGerenciamentoRiscosEControleInterno"
    | "ControleGrupoEconomico"
    | "AssembleiaGeralEAdm"
    | "RemuneracaoAdministradores"
    | "Auditores"
    | "RecursosHumanos"
    | "TransacoesPartesRelacionadas"
    | "CapitalSocialValoresMobiliarios"
    | "ResponsaveisFormulario";

export type FreCatalogSection = {
  number: number;
  title: string;
  items: readonly string[];
};
