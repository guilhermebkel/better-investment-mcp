export const FRE_GUIDE = `# FRE guide

An FRE (reference form) is a filing with one PDF per item. Each chunk of an item has two names:

- \`item\`: CVM's item number, written as CVM writes it (\`1.4\`, \`8.20\`). Use it to find an item: \`item = '8.1'\` gives item 8.1 only.
- \`section\`: \`<tag> <label>\`, for example \`FatoresRisco 4.1 - Descrição dos fatores de risco\`. The label is the company's file name (\`IUH - 1.3\`, \`1.04\`, \`Presidente assinada em …\`). It can carry another number, so do not read the item from it, except for the rule below.

\`item\` is NULL for a PDF that the list below does not place. A PDF directly under the FatoresRisco tag takes its item from its label when the label is 4.1 to 4.7; any other label there gives NULL. Text with a NULL item is still searchable, by section.

## Items by section tag

Each item is listed under the tag where CVM's form holds it.

- AtividadesEmissor: 1.1 to 1.16
- ComentariosDiretores: 2.1 to 2.11
- Projecoes: 3.1, 3.2, 4.1 to 4.7
- FatoresRisco: 4.1 to 4.7 (the rule above)
- PoliticaGerenciamentoRiscosEControleInterno: 5.1 to 5.5
- ControleGrupoEconomico: 6.5, 6.6, 7.1, 7.2, 7.7, 7.8
- RemuneracaoAdministradores: 8.1, 8.4, 8.6 to 8.10, 8.12 to 8.14, 8.16 to 8.20
- Auditores: 9.3, 9.4, 10.1 to 10.5
- TransacoesPartesRelacionadas: 11.1 to 11.3, 12.2, 12.5, 12.8, 12.9
- ResponsaveisFormulario: 13.1, 13.2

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

## See also

- search: the search rules and the query with variants.
- sources: which provider serves the filings.
`;
