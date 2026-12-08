import { FreItemCatalogService } from "@/Services/FreItemCatalogService.ts";

const TAGS = [
  "AtividadesEmissor",
  "ComentariosDiretores",
  "Projecoes",
  "FatoresRisco",
  "PoliticaGerenciamentoRiscosEControleInterno",
  "ControleGrupoEconomico",
  "RemuneracaoAdministradores",
  "Auditores",
  "TransacoesPartesRelacionadas",
  "ResponsaveisFormulario",
];
const TAG_LINES = TAGS.map((tag) => `- ${tag}: ${FreItemCatalogService.describeTag(tag)}`).join("\n");

export const FRE_GUIDE = `# FRE guide

An FRE (reference form) is a filing with one PDF per item. Each chunk of an item has two names:

- \`item\`: CVM's item number, written as CVM writes it (\`1.4\`, \`8.20\`). Use it to find an item: \`item = '8.1'\` gives item 8.1 only.
- \`section\`: \`<tag> <label>\`, for example \`FatoresRisco 4.1 - Descrição dos fatores de risco\`. The label is the company's file name (\`IUH - 1.3\`, \`1.04\`, \`Presidente assinada em …\`). It can carry another number, so do not read the item from it, except for the rule below.

\`item\` is set in this order: the element that holds the PDF, when the server's table places it; the label, when it starts with an item number (\`4.6.docx.pdf\` gives 4.6); the first line of the PDF, when it starts with one. A number is kept only when the list below has it under that tag; otherwise \`item\` is NULL. Text with a NULL item is still searchable, by section.

## Items by section tag

Each tag holds the items of the sections of annex C of Resolução CVM 80:

${TAG_LINES}

## filing_id

The filing_id of an FRE has the form \`fre:BR:stock:<code>:<ID_DOC>\`, for example \`fre:BR:stock:WEGE3:156519\`. Take it from the list of FRE filings below, not from memory: a made-up value, such as \`fre-1\`, matches no filing.

FRE filings of a company, newest reference year first:
\`\`\`sql
SELECT filing_id, reference_time_start, published_at, version FROM asset_filings WHERE asset_id = 'BR:stock:WEGE3' AND document_type = 'fre' ORDER BY reference_time_start DESC
\`\`\`

## Examples

The examples use the filing_id of the form above; copy the value from the list of your company.

One FRE item, in page order (item 4.1 is the risk factors):
\`\`\`sql
SELECT section, page, seq, text FROM asset_filing_chunks WHERE asset_id = 'BR:stock:WEGE3' AND filing_id = 'fre:BR:stock:WEGE3:156519' AND item = '4.1' ORDER BY page, seq
\`\`\`

Sections of one filing, in document order:
\`\`\`sql
SELECT section, min(seq) AS first_seq FROM asset_filing_chunks WHERE asset_id = 'BR:stock:WEGE3' AND filing_id = 'fre:BR:stock:WEGE3:156519' GROUP BY section ORDER BY min(seq)
\`\`\`

Wrong, do not write it: \`section = 'FatoresRisco 4.1'\` matches no chunk, because the label follows the number; and \`item LIKE '8.1%'\` also matches items 8.10 to 8.19. Use \`item = '8.1'\`.

## When an item has no text

An item of the list above can have no chunk, because CVM sends no PDF for it. Its structured data may still be in asset_filing_items:

- List the sections of the filing. A section name does not give an item number, so read the rows of the sections to find the one you need.
- Read \`row_json\` of those rows: it holds the whole row as JSON.
- For narrative text, search the filing with search_chunks, inside query_sql.

Sections of one filing, with the number of rows in each:
\`\`\`sql
SELECT section, count(*) AS row_count FROM asset_filing_items WHERE asset_id = 'BR:stock:WEGE3' AND filing_id = 'fre:BR:stock:WEGE3:156519' GROUP BY section ORDER BY section
\`\`\`

## See also

- search: the search rules and the query with variants.
- sources: which provider serves the filings.
`;
