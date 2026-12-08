# The FRE item comes from the element, the label or the first line, checked against a catalog

Date: 2026-12-08.

Status: accepted; implemented with this decision (issue #76). It replaces the amendment of ADR 0043 (2026-12-08), which allowed only the labels 4.1 to 4.7 under the tag FatoresRisco.

## Context

A PDF of a reference form (FRE) is placed by CVM under a section tag. Most PDFs sit under an element that names their item (ADR 0043). Some do not: CVM puts the risk factors directly under `FatoresRisco`, and the label is the only hint. The label is written by the company and can carry any number (`IUH - 1.3`, `6.5new`, `9.4. [ok]`, `1.01`). A reader filtering `item = '4.6'` must find the risk factor 4.6, and must not find an item with the same digits under another tag.

## Decision

The item of each PDF is read in three layers, in this order, and each one is checked against the catalog and the tag:

1. The element that holds the PDF inside its section tag, through the table of `FormReferenceService` (`FRE_ITEM_ROWS`). The element wins over the label.
2. The label, when it starts with an item number (`4.6.docx.pdf` gives `4.6`; `IUH - 1.3` gives nothing). The match stops before a digit, so `1.01` is not read as `1.0`.
3. The first non-empty line of the text extracted from the PDF, when it starts with an item number. A line that names another catalog item as well is ambiguous and gives NULL.

A number is kept only when:

- it is in the catalog (`FreItemCatalogService`), and
- its section is one of the sections the tag holds (`TAG_TO_SECTIONS`).

Any other result is NULL. The text is still stored and searchable by section; the load does not fail.

## The catalog and its sources

The catalog is annex C to Resolução CVM 80, de 29 de março de 2022, in the consolidated text published by the CVM (`conteudo.cvm.gov.br/.../legislacao/resolucoes/anexos/001/resol080consolid.pdf`), which includes the changes of Resolução CVM 59, de 22 de dezembro de 2021. It was read on 2026-12-08 from the text of the PDF, from the heading "ANEXO C" to the list of item 13.2. The items are 98:

| Section | Title in annex C | Items |
| --- | --- | --- |
| 1 | Atividades do emissor | 1.1 to 1.16 |
| 2 | Comentários dos diretores | 2.1 to 2.11 |
| 3 | Projeções | 3.1, 3.2 |
| 4 | Fatores de risco | 4.1 to 4.7 |
| 5 | Política de gerenciamento de riscos e controles internos | 5.1 to 5.5 |
| 6 | Controle e grupo econômico | 6.1 to 6.6 |
| 7 | Assembleia geral e administração | 7.1 to 7.8 |
| 8 | Remuneração dos administradores | 8.1 to 8.20 |
| 9 | Auditores | 9.1 to 9.4 |
| 10 | Recursos humanos | 10.1 to 10.5 |
| 11 | Transações com partes relacionadas | 11.1 to 11.3 |
| 12 | Capital social e valores mobiliários | 12.1 to 12.9 |
| 13 | Identificação das pessoas responsáveis pelo conteúdo do formulário | 13.1, 13.2 |

Each section's items were counted from the numbered paragraphs of the annex, and the counts were checked for gaps (no missing number in a section). The items 13.1 and 13.2 are in the catalog; ADR 0043 had them as inferred.

The tag map (the section numbers a tag holds) is not in the norm. It follows the element table, which was read from the labels of real forms (ADR 0043): `Projecoes` holds 3 and 4, `FatoresRisco` holds 4, `ControleGrupoEconomico` holds 6 and 7, `Auditores` holds 9 and 10, `TransacoesPartesRelacionadas` holds 11 and 12. A test checks that every row of the element table is in the catalog and in its tag.

## Consequences

- A tag allows every item of its sections, not only the items its forms show. A label such as `6.1` under `ControleGrupoEconomico` is therefore accepted, although the element table does not list 6.1 there. This is the coarse part of the rule; a narrower map needs real forms per tag.
- A number of another tag gives NULL (`4.6` under `ComentariosDiretores`), and a number that is not in the catalog gives NULL (`4.8`, `1.01`).
- The first line of the PDF is read only when the label gives nothing. The first line of a PDF with no text gives NULL.
- The guide (`get_guide` topic `fre`) lists the items per tag from the catalog, so it cannot drift from it.
- Filings loaded before this change keep their item, and their NULL items, while their file hash does not change: the loader writes the chunks of a filing only when the hash changes. A reload of those filings needs the hash to change or the cache to be rebuilt.
- The source of the catalog is the consolidated text of the norm read on 2026-12-08. A change of annex C needs a change of the catalog and of this ADR.
- An item of the catalog with no chunk is a valid item: CVM sends no PDF for some items. An answer with no row says the item is valid, names `asset_filing_items` and gives the query that lists the sections of the filing; the `fre` guide says how to read it.
